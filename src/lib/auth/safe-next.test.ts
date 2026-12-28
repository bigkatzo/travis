import { describe, expect, it } from "vitest";
import { SAFE_NEXT_DEFAULT, safeNextPath } from "./safe-next";

describe("safeNextPath", () => {
  it("defaults empty or missing values to /app", () => {
    expect(safeNextPath(null)).toBe(SAFE_NEXT_DEFAULT);
    expect(safeNextPath(undefined)).toBe("/app");
    expect(safeNextPath("")).toBe("/app");
    expect(safeNextPath("   ")).toBe("/app");
  });

  it("accepts safe relative paths", () => {
    expect(safeNextPath("/app")).toBe("/app");
    expect(safeNextPath("/app/create")).toBe("/app/create");
    expect(safeNextPath("/t/mad-9k4x7p2q")).toBe("/t/mad-9k4x7p2q");
    expect(safeNextPath("/app?tab=1")).toBe("/app?tab=1");
  });

  it("rejects open redirects", () => {
    expect(safeNextPath("//evil.example")).toBe("/app");
    expect(safeNextPath("https://evil.example")).toBe("/app");
    expect(safeNextPath("http://evil.example/x")).toBe("/app");
    expect(safeNextPath("/\\evil.example")).toBe("/app");
    expect(safeNextPath("/https://evil.example")).toBe("/app");
    expect(safeNextPath("app")).toBe("/app");
    expect(safeNextPath("javascript:alert(1)")).toBe("/app");
    expect(safeNextPath("/\t/evil.example")).toBe("/app");
    expect(safeNextPath("/%2F/evil.example")).toBe("/app");
    expect(safeNextPath("/%5Cevil.example")).toBe("/app");
    expect(safeNextPath("/app?to=https://evil.example")).toBe("/app");
  });
});
