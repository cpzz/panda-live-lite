import { EditorState } from "@codemirror/state";
import { foldable, getIndentation } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { codeFoldService, codeIndentService } from "../../src/source/structure";

function state(doc: string): EditorState {
  return EditorState.create({ doc, extensions: [codeIndentService, codeFoldService] });
}

describe("structural editing", () => {
  it("folds bracketed blocks in code", () => {
    const editor = state("function f() {\n  return 1;\n}\nconst x = 2;\n");
    const line = editor.doc.line(1);
    const range = foldable(editor, line.from, line.to);
    expect(range).not.toBeNull();
    expect(editor.sliceDoc(range!.from, range!.to)).toBe("\n  return 1;\n");
  });

  it("folds indented blocks without delimiters", () => {
    const editor = state("items:\n  - one\n  - two\nnext: 1\n");
    const line = editor.doc.line(1);
    const range = foldable(editor, line.from, line.to);
    expect(range).not.toBeNull();
    expect(editor.sliceDoc(range!.from, range!.to)).toBe("\n  - one\n  - two\n");
  });

  it("does not fold a line without children", () => {
    const editor = state("const a = 1;\nconst b = 2;\n");
    const line = editor.doc.line(1);
    expect(foldable(editor, line.from, line.to)).toBeNull();
  });

  it("indents one level after an opening delimiter", () => {
    const editor = state("if (ok) {\n\n  run();\n");
    expect(getIndentation(editor, editor.doc.line(2).from)).toBe(2);
  });

  it("outdents a indented line following a closing delimiter", () => {
    const editor = state("if (ok) {\n  run();\n}\n  done();\n");
    expect(getIndentation(editor, editor.doc.line(4).from)).toBe(0);
  });
});
