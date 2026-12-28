import { describe, expect, it } from "vitest";
import { MADRID_SHARE_CODE } from "@/lib/share-code";
import {
  classifyShareCode,
  shouldRewriteShareCodeToPlanShell,
  tripNotFoundCopy,
} from "./resolve-share";

describe("classifyShareCode", () => {
  it("marks Madrid as the static demo (rewrite to plan shell)", () => {
    expect(classifyShareCode(MADRID_SHARE_CODE)).toEqual({
      kind: "madrid_demo",
      code: MADRID_SHARE_CODE,
    });
    expect(classifyShareCode("MADR27")).toEqual({
      kind: "madrid_demo",
      code: MADRID_SHARE_CODE,
    });
    expect(shouldRewriteShareCodeToPlanShell("mad-9k4x7p2q")).toBe(true);
  });

  it("routes other valid codes to Postgres lookup (no Madrid fallback)", () => {
    const decision = classifyShareCode("bcn-2k8n4p7q");
    expect(decision.kind).toBe("postgres_lookup");
    expect(decision.code).toBe("bcn-2k8n4p7q");
    expect(shouldRewriteShareCodeToPlanShell("bcn-2k8n4p7q")).toBe(false);
  });

  it("rejects invalid formats", () => {
    expect(classifyShareCode("")).toEqual({ kind: "invalid", code: null });
    expect(classifyShareCode("??")).toEqual({ kind: "invalid", code: null });
    expect(classifyShareCode("not a code")).toEqual({ kind: "invalid", code: null });
    expect(shouldRewriteShareCodeToPlanShell("nope")).toBe(false);
  });
});

describe("tripNotFoundCopy", () => {
  it("returns Travis-branded 404 copy without em dashes", () => {
    const copy = tripNotFoundCopy();
    expect(copy.title).toBe("Trip not found");
    expect(copy.primaryHref).toBe("/app/create");
    expect(copy.secondaryHref).toBe("/app");
    const blob = `${copy.title} ${copy.body} ${copy.primaryLabel} ${copy.secondaryLabel}`;
    expect(blob.includes("\u2014")).toBe(false);
    expect(blob.includes("—")).toBe(false);
  });
});
