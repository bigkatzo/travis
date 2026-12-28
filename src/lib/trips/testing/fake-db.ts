/**
 * Minimal in-memory stand-in for the Drizzle calls used by trip membership code.
 */
import { randomUUID } from "node:crypto";
import { getTableColumns, type SQL, type Table } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type { TravisDb } from "@/db";

type Row = Record<string, unknown>;

const dialect = new PgDialect();

function camel(name: string) {
  return name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

function matches(row: Row, condition: SQL | undefined): boolean {
  if (!condition) return true;
  const { sql, params } = dialect.sqlToQuery(condition);
  const param = (ref: string) => params[Number(ref.slice(1)) - 1];
  const checks: boolean[] = [];
  const re = /"[a-z_]+"\."([a-z_]+)" (?:= (\$\d+)|in \(([^)]+)\)|(is null))/g;
  for (const m of sql.matchAll(re)) {
    const value = row[camel(m[1]!)];
    if (m[2]) checks.push(value === param(m[2]));
    else if (m[3]) checks.push(m[3].split(",").map((r) => param(r.trim())).includes(value));
    else checks.push(value == null);
  }
  if (!checks.length) throw new Error(`Unsupported condition: ${sql}`);
  return checks.every(Boolean);
}

export function createFakeDb() {
  const tables = new Map<Table, Row[]>();
  const rows = (table: Table) => {
    let list = tables.get(table);
    if (!list) tables.set(table, (list = []));
    return list;
  };

  const thenable = <T>(run: () => T, extra: Record<string, unknown> = {}) => {
    const chain: Record<string, unknown> = {
      then: (ok: (v: T) => unknown, fail?: (e: unknown) => unknown) =>
        Promise.resolve().then(run).then(ok, fail),
      ...extra,
    };
    for (const key of ["limit", "orderBy", "for", "innerJoin", "returning"]) {
      chain[key] ??= () => chain;
    }
    return chain;
  };

  const db = {
    rows,
    select(fields?: Record<string, { name: string; table: Table }>) {
      return {
        from(table: Table) {
          let joined: Table | null = null;
          const build = (condition?: SQL) => {
            const chain = thenable(() =>
              rows(table)
                .filter((r) => matches(r, condition))
                .map((r) => {
                  if (!fields) return { ...r };
                  const other = joined
                    ? rows(joined).find((o) => o.id === r.memberId) ?? {}
                    : {};
                  return Object.fromEntries(
                    Object.entries(fields).map(([k, col]) => [
                      k,
                      (col.table === table ? r : other)[camel(col.name)],
                    ]),
                  );
                }),
            );
            chain.innerJoin = (t: Table) => {
              joined = t;
              return { where: (c: SQL) => build(c) };
            };
            chain.where = (c: SQL) => build(c);
            return chain;
          };
          return build();
        },
      };
    },
    insert(table: Table) {
      return {
        values(value: Row) {
          let upsert: { target: Array<{ name: string }>; set: Row } | null = null;
          const chain = thenable(() => {
            const list = rows(table);
            if (upsert) {
              const keys = upsert.target.map((c) => camel(c.name));
              const hit = list.find((r) => keys.every((k) => r[k] === value[k]));
              if (hit) return [{ ...Object.assign(hit, upsert.set) }];
            }
            const base: Row = {};
            for (const key of Object.keys(getTableColumns(table))) base[key] = null;
            const row = { ...base, id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...value };
            list.push(row);
            return [{ ...row }];
          });
          chain.onConflictDoUpdate = (opts: typeof upsert) => {
            upsert = opts;
            return chain;
          };
          return chain;
        },
      };
    },
    update(table: Table) {
      return {
        set(patch: Row) {
          return {
            where: (condition: SQL) =>
              thenable(() =>
                rows(table)
                  .filter((r) => matches(r, condition))
                  .map((r) => ({ ...Object.assign(r, patch) })),
              ),
          };
        },
      };
    },
    delete(table: Table) {
      return {
        where: (condition: SQL) =>
          thenable(() => {
            const list = rows(table);
            const gone = list.filter((r) => matches(r, condition));
            tables.set(table, list.filter((r) => !gone.includes(r)));
            return gone;
          }),
      };
    },
    transaction<T>(fn: (tx: unknown) => Promise<T>) {
      return fn(db);
    },
  };

  return Object.assign(db, { asDb: db as unknown as TravisDb });
}
