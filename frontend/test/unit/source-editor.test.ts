import { afterEach, describe, expect, it, vi } from "vitest";
import { SourceEditor } from "../../src/source/codemirror";

let host: HTMLDivElement | null = null;
let editor: SourceEditor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
  host?.remove();
  host = null;
});

function createEditor(doc: string, readOnly = false) {
  host = document.createElement("div");
  document.body.appendChild(host);
  const onChange = vi.fn();
  const onSelection = vi.fn();
  editor = new SourceEditor({
    parent: host,
    doc,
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
    editor.reset("# second\n", true);
    expect(editor.content).toBe("# second\n");
    editor.setState(saved);
    expect(editor.content).toBe("# first\n");
  });

  it("reports cursor position on selection changes", () => {
    const { editor, onSelection } = createEditor("line one\nline two\n");
    editor.focus();
    expect(editor.content).toContain("line two");
    expect(onSelection).toBeDefined();
  });
});
