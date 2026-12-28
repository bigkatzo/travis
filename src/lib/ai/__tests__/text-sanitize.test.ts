import { describe, expect, it } from "vitest";
import { stripEmDashes } from "@/lib/ai/text-sanitize";

describe("stripEmDashes", () => {
  it("turns em dashes into comma-space, never bare hyphens", () => {
    expect(stripEmDashes("call—you're")).toBe("call, you're");
    expect(stripEmDashes("crew—walkable")).toBe("crew, walkable");
    expect(stripEmDashes("it is—walkable")).toBe("it is, walkable");
    expect(stripEmDashes("call — you're")).toBe("call, you're");
    expect(stripEmDashes("crew–walkable")).toBe("crew, walkable");
  });
});
