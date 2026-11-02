import { describe, expect, it } from "bun:test";
import { buildShellBatch } from "../mcp/desktop.ts";
describe("keyboard-safe batching", () => {
  it("joins commands into ONE adb transaction", () => {
    expect(buildShellBatch(["a", "b", "c"])).toBe("a && b && c");
  });
});