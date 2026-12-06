/**
 * Diff decorations of the script editor (#325): the changed blocks against the saved version, the lines their gutter
 * marks cover, and "Discard changes".
 */
import { describe, expect, it } from "vitest";
import { diffLines, markedLines, revertHunk } from "../line-diff";

const saved = ["a", "b", "c", "d", "e"].join("\n");

describe("diffLines", () => {
  it("finds nothing in the same text", () => {
    expect(diffLines(saved, saved)).toEqual([]);
  });

  it("finds a modified line", () => {
    const now = ["a", "B", "c", "d", "e"].join("\n");
    expect(diffLines(saved, now)).toEqual([{ kind: "modified", origStart: 2, origCount: 1, modStart: 2, modCount: 1 }]);
  });

  it("finds added and removed blocks apart", () => {
    const now = ["a", "x", "y", "b", "c", "e"].join("\n");
    expect(diffLines(saved, now)).toEqual([
      { kind: "added", origStart: 2, origCount: 0, modStart: 2, modCount: 2 },
      { kind: "removed", origStart: 4, origCount: 1, modStart: 6, modCount: 0 },
    ]);
  });

  it("marks a removal on the line above the gap, the first line at the top", () => {
    const [h] = diffLines(saved, ["b", "c", "d", "e"].join("\n"));
    expect(h.kind).toBe("removed");
    expect(markedLines(h)).toEqual({ from: 1, to: 1 });
    const [mid] = diffLines(saved, ["a", "b", "d", "e"].join("\n"));
    expect(markedLines(mid)).toEqual({ from: 2, to: 2 });
  });

  it("puts a block back as saved", () => {
    const now = ["a", "x", "y", "b", "c", "e"].join("\n");
    const [added, removed] = diffLines(saved, now);
    expect(revertHunk(saved, now, removed)).toBe(["a", "x", "y", "b", "c", "d", "e"].join("\n"));
    expect(revertHunk(saved, now, added)).toBe(["a", "b", "c", "e"].join("\n"));
  });
});
