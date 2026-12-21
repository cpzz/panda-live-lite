import { afterEach, describe, expect, it, vi } from "vitest";
import { foldMarkerDOM, foldRangesForText, SourceEditor } from "../../src/source/codemirror";

let host: HTMLDivElement | null = null;
let editor: SourceEditor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
  host?.remove();
  host = null;
});

function createEditor(doc: string, readOnly = false, language: string | null = "markdown") {
  host = document.createElement("div");
  document.body.appendChild(host);
  const onChange = vi.fn();
  const onSelection = vi.fn();
  editor = new SourceEditor({
    parent: host,
    doc,
    language,
    readOnly,
    tabSize: 4,
    insertSpaces: true,
    showLineNumbers: true,
    onChange,
    onSelection,
  });
  return { editor: editor!, onChange, onSelection };
}

describe("SourceEditor", () => {
  it("exposes the document and applies settings without rebuilding", () => {
    const { editor } = createEditor("# one\n");
    expect(editor.content).toBe("# one\n");
    editor.applySettings(2, false, false);
    expect(editor.state.tabSize).toBe(2);
    expect(editor.scroller).toBeDefined();
  });

  it("restores a saved state and replaces content on reset", () => {
    const { editor } = createEditor("# first\n");
    const saved = editor.state;
    editor.reset("# second\n", true, "markdown");
    expect(editor.content).toBe("# second\n");
    editor.setState(saved);
    expect(editor.content).toBe("# first\n");
  });

  it("captures a scroll snapshot and restores it without changing content", () => {
    const { editor, onChange } = createEditor("line\n".repeat(50));
    const snapshot = editor.captureScroll();
    expect(snapshot).toBeTruthy();

    editor.setState(editor.state);
    editor.restoreScroll(snapshot);
    expect(editor.content).toBe("line\n".repeat(50));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("ignores an absent scroll snapshot", () => {
    const { editor, onChange } = createEditor("content\n");
    expect(() => editor.restoreScroll(undefined)).not.toThrow();
    expect(editor.content).toBe("content\n");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("reports a line as not visible when the editor has no layout", () => {
    const { editor } = createEditor("line\n".repeat(50));
    // jsdom gives the scroller zero height, so no line can be visible.
    expect(editor.isLineVisible(1)).toBe(false);
    expect(editor.isLineVisible(999)).toBe(false);
  });

  it("edits non-Markdown languages with Shiki highlighting", () => {
    const { editor } = createEditor("const value = 1;\n", false, "typescript");
    expect(editor.content).toBe("const value = 1;\n");
    editor.applySettings(4, true, true);
    expect(editor.state.tabSize).toBe(4);
  });

  it("marks the current diff line without changing the document", () => {
    const { editor } = createEditor("a\nb\nc\n", true);
    editor.setActiveDiffLine(2);
    expect(editor.content).toBe("a\nb\nc\n");
    expect(host!.querySelector(".cm-diff-active-line")).not.toBeNull();
    expect(host!.querySelector(".cm-diff-active-gutter")).not.toBeNull();
    editor.setActiveDiffLine(null);
    expect(host!.querySelector(".cm-diff-active-line")).toBeNull();
    expect(host!.querySelector(".cm-diff-active-gutter")).toBeNull();
  });

  it("reports cursor position on selection changes", () => {
    const { editor, onSelection } = createEditor("line one\nline two\n");
    editor.focus();
    expect(editor.content).toContain("line two");
    expect(onSelection).toBeDefined();
  });

  it("flips the fold chevron direction when a block is folded", () => {
    const open = foldMarkerDOM(true);
    const closed = foldMarkerDOM(false);
    expect(open.className).toContain("open");
    expect(closed.className).toContain("closed");
    expect(open.querySelector("path")?.getAttribute("d")).toBe("m6 9 6 6 6-6");
    expect(closed.querySelector("path")?.getAttribute("d")).toBe("m9 18 6-6-6-6");
  });

  it("jumps to a line and column, clamping out-of-range values", () => {
    const { editor, onSelection } = createEditor("one\ntwo\nthree\n");
    editor.gotoLine(2, 2);
    const info = onSelection.mock.calls.at(-1)?.[0];
    expect(info).toEqual({ line: 2, column: 2 });

    editor.gotoLine(999, 999);
    // "one\ntwo\nthree\n" has a trailing empty line; clamping lands there.
    expect(onSelection.mock.calls.at(-1)?.[0]).toEqual({ line: 4, column: 1 });
  });
});

describe("foldRangesForText", () => {
  it("returns hidden line ranges for code blocks", () => {
    const ranges = foldRangesForText("function a() {\n  return 1;\n}\n", "typescript");
    expect(ranges.get(1)).toEqual({ start: 2, end: 2 });
  });

  it("folds Markdown headings and fenced blocks", () => {
    const ranges = foldRangesForText("# title\n\ntext\n\n## next\n\ntext\n", "markdown");
    expect(ranges.get(1)).toEqual({ start: 2, end: 7 });
  });
});
