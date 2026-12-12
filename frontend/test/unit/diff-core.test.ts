import { describe, expect, it } from "vitest";
import {
  buildAlignedRows,
  changeHint,
  computeLineDiff,
  inlineWordSegments,
  normalizeDiffText,
  textsEquivalentForDiff,
  wordMarksForLine,
  type DiffFlags,
} from "../../src/shared/diff";

const FLAGS: DiffFlags = {
  ignoreWhitespace: false,
  ignoreBlankLines: false,
  ignoreCrAtEol: true,
};

describe("diff core", () => {
  it("normalizes BOM, CRLF and trailing newlines", () => {
    expect(normalizeDiffText("\uFEFFa\r\nb\r\n\r\n")).toBe("a\nb\n");
    expect(normalizeDiffText("a\rb")).toBe("a\nb\n");
    expect(normalizeDiffText("a\r\nb", { ignoreCrAtEol: false })).toBe("a\r\nb\n");
    expect(normalizeDiffText("")).toBe("");
  });

  it("computes per-side word marks for a changed line", () => {
    const marks = wordMarksForLine("the quick brown fox", "the slow brown fox");
    expect(marks.old.map((mark) => mark.kind)).toEqual(["del"]);
    expect(marks.new.map((mark) => mark.kind)).toEqual(["add"]);
    const oldWord = "the quick brown fox".slice(marks.old[0]!.from, marks.old[0]!.to);
    const newWord = "the slow brown fox".slice(marks.new[0]!.from, marks.new[0]!.to);
    expect(oldWord).toBe("quick");
    expect(newWord).toBe("slow");
  });

  it("keeps removed and added text in ordered inline segments", () => {
    expect(inlineWordSegments("the quick brown fox", "the slow brown fox")).toEqual([
      { kind: "same", text: "the " },
      { kind: "del", text: "quick" },
      { kind: "ins", text: "slow" },
      { kind: "same", text: " brown fox" },
    ]);
    expect(inlineWordSegments("same", "same")).toEqual([{ kind: "same", text: "same" }]);
  });

  it("classifies add, delete and change hunks with word segments", () => {
    const diff = computeLineDiff("one\ntwo\nthree\n", "one\nTWO\nthree\nfour\n", FLAGS);
    expect(diff.hunks.map((hunk) => hunk.kind)).toEqual(["change", "add"]);
    expect(diff.hunks[0]?.words?.some((part) => part.kind === "del")).toBe(true);
    expect(diff.hunks[0]?.words?.some((part) => part.kind === "ins")).toBe(true);
    expect(diff.stats).toEqual({ added: 1, removed: 1, changed: 1 });
  });

  it("summarizes changed words as old → new", () => {
    expect(changeHint("hello world", "hello there")).toBe("world → there");
    expect(changeHint("old", "new")).toBe("old → new");
    expect(changeHint("", "added")).toBe("∅ → added");
    expect(changeHint("removed", "")).toBe("removed → ∅");
  });

  it("ignores whitespace and blank lines when requested", () => {
    const diff = computeLineDiff("a  b\n\nend\n", "a b\nend\n", {
      ignoreWhitespace: true,
      ignoreBlankLines: true,
      ignoreCrAtEol: true,
    });
    expect(diff.hunks).toEqual([]);
  });

  it("detects equivalence without computing a full diff", () => {
    expect(textsEquivalentForDiff("a\r\nb\n", "a\nb\n", FLAGS)).toBe(true);
    expect(textsEquivalentForDiff("a\r\nb\n", "a\nc\n", FLAGS)).toBe(false);
    expect(
      textsEquivalentForDiff("a  b\n\nend\n", "a b\nend\n", {
        ignoreWhitespace: true,
        ignoreBlankLines: true,
        ignoreCrAtEol: true,
      }),
    ).toBe(true);
  });

  it("keeps new line numbers stable while ignoring CR at EOL", () => {
    const diff = computeLineDiff("a\r\nb\r\n", "a\nc\n", FLAGS);
    expect(diff.hunks).toHaveLength(1);
    expect(diff.hunks[0]?.newStart).toBe(2);
  });

  it("builds aligned rows with one-sided fillers", () => {
    const oldText = "a\nb\nc\nd\n";
    const newText = "a\nB\nc\nd\ne\n";
    const diff = computeLineDiff(oldText, newText, FLAGS);
    const rows = buildAlignedRows(oldText, newText, diff);
    const kinds = rows.map((row) => row.kind);
    expect(kinds).toEqual(["context", "change", "context", "context", "add"]);
    expect(rows[1]).toMatchObject({ oldLine: 2, newLine: 2, oldText: "b", newText: "B" });
    expect(rows[4]).toMatchObject({ oldLine: null, newLine: 5, newText: "e" });
  });

  it("pairs unequal change hunks and emits extra one-sided rows", () => {
    const oldText = "x\nold1\nold2\ny\n";
    const newText = "x\nnew1\ny\n";
    const diff = computeLineDiff(oldText, newText, FLAGS);
    const rows = buildAlignedRows(oldText, newText, diff);
    expect(rows.map((row) => row.kind)).toEqual(["context", "change", "delete", "context"]);
    expect(rows[1]).toMatchObject({ oldLine: 2, newLine: 2, oldText: "old1", newText: "new1" });
    expect(rows[2]).toMatchObject({ oldLine: 3, newLine: null, oldText: "old2" });
    expect(rows[3]).toMatchObject({ oldLine: 4, newLine: 3 });
  });

  it("represents a pure deletion without a new line number", () => {
    const oldText = "a\nremoved\nb\n";
    const newText = "a\nb\n";
    const diff = computeLineDiff(oldText, newText, FLAGS);
    const rows = buildAlignedRows(oldText, newText, diff);
    expect(rows.map((row) => row.kind)).toEqual(["context", "delete", "context"]);
    expect(rows[1]).toMatchObject({ oldLine: 2, newLine: null, oldText: "removed" });
    expect(rows[2]).toMatchObject({ oldLine: 3, newLine: 2 });
  });
});
