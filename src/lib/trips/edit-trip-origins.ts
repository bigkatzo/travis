type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};

export const placeKey = (v: unknown): string =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();

export function cleanOrigins(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const city = item.trim();
    const key = placeKey(city);
    if (!city || seen.has(key)) continue;
    seen.add(key);
    out.push(city);
  }
  return out;
}

/** Read separate departure cities, including trips saved before plan.origins existed. */
export function tripOrigins(metadata: Record<string, unknown> | null | undefined): string[] {
  const meta = obj(metadata);
  const plan = obj(meta.plan);
  const stored = cleanOrigins(plan.origins);
  if (stored.length) return stored;

  const origin = obj(plan.origin);
  const raw = String(origin.raw || origin.label || "");
  const label = String(origin.label || "");
  const candidates = [
    cleanOrigins(obj(meta.intakeProfile).origins),
    cleanOrigins(obj(obj(meta.tripBrief).profile).origins),
  ];
  for (const list of candidates) {
    if (!list.length) continue;
    if (!raw) return list;
    const first = placeKey(list[0]);
    const current = placeKey(raw);
    if (
      current === first ||
      placeKey(label) === first ||
      (list.length > 1 &&
        [", ", ",", " / ", "; "].some((sep) => placeKey(list.join(sep)) === current))
    ) return list;
  }
  // Never split an arbitrary place: "Mexico City, CDMX, Mexico" is one origin.
  if (raw) return [raw];
  return typeof meta.origin === "string" && meta.origin.trim() ? [meta.origin.trim()] : [];
}
