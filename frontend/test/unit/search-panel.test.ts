import type { EditorView } from "@codemirror/view";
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

function createEditor(readOnly = false) {
  host = document.createElement("div");
  document.body.appendChild(host);
  editor = new SourceEditor({
    parent: host,
    doc: "const value = 1;\nconst other = 2;\n",
    language: "typescript",
    readOnly,
    tabSize: 2,
    insertSpaces: true,
    showLineNumbers: true,
    onChange: vi.fn(),
    onSelection: vi.fn(),
  });
  return editor!;
}

function panel(): HTMLElement {
  const element = host?.querySelector<HTMLElement>(".cm-panda-search");
  if (!element) throw new Error("search panel not found");
  return element;
}

function setSelection(source: SourceEditor, from: number, to: number): void {
  const view = (source as unknown as { view: EditorView }).view;
  view.dispatch({ selection: { anchor: from, head: to } });
  view.focus();
}

describe("source search panel", () => {
  it("uses icon-only buttons and hides the replace row for Ctrl+F", () => {
    const source = createEditor();
    source.openSearch();
    const root = panel();
    const buttons = Array.from(root.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThan(4);
    for (const button of buttons) {
      expect(button.querySelector("svg")).not.toBeNull();
      expect(button.textContent).toBe("");
      expect(button.getAttribute("aria-label")).toBeTruthy();
    }
    expect(root.querySelector<HTMLElement>(".cm-replace-row")?.hidden).toBe(true);
  });

  it("shows the replace row for Ctrl+H on writable documents", () => {
    const source = createEditor();
    source.openSearch(true);
    expect(panel().querySelector<HTMLElement>(".cm-replace-row")?.hidden).toBe(false);
    expect(panel().querySelector(".cm-search-replace")).not.toBeNull();
  });

  it("keeps the replace row unavailable for read-only documents", () => {
    const source = createEditor(true);
    source.openSearch(true);
    const root = panel();
    expect(root.querySelector<HTMLElement>(".cm-replace-row")?.hidden).toBe(true);
    expect(root.querySelector<HTMLButtonElement>(".cm-search-toggle-replace")?.disabled).toBe(true);
  });

  it("tracks query text and match count", () => {
    const source = createEditor();
    source.openSearch();
    const input = panel().querySelector<HTMLInputElement>(".cm-search-input")!;
    input.value = "const";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(panel().querySelector(".cm-search-count")?.textContent).toBe("1/2");
  });

  it("uses the custom panel instead of CodeMirror's default buttons", () => {
    createEditor().openSearch();
    expect(panel().querySelector(".cm-button")).toBeNull();
  });

  it("renders Lucide outlines and keeps clear buttons in both fields", () => {
    const source = createEditor();
    source.openSearch(true);
    const root = panel();
    const fields = Array.from(root.querySelectorAll<HTMLElement>(".cm-search-field"));
    expect(fields).toHaveLength(2);
    for (const field of fields) {
      const clear = field.querySelector<HTMLButtonElement>(".cm-search-clear");
      expect(clear).not.toBeNull();
      expect(clear?.hidden).toBe(false);
      expect(clear?.disabled).toBe(true);
    }
    for (const svg of Array.from(root.querySelectorAll("svg"))) {
      expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svg.getAttribute("fill")).toBe("none");
      expect(svg.getAttribute("stroke")).toBe("currentColor");
    }
    const input = fields[0].querySelector<HTMLInputElement>(".cm-search-input")!;
    input.value = "const";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(fields[0].querySelector<HTMLButtonElement>(".cm-search-clear")?.disabled).toBe(false);
  });

  it("fills the search field from the selection and focuses it for Ctrl+F", () => {
    const source = createEditor();
    setSelection(source, 6, 11);
    source.openSearch();
    const input = panel().querySelector<HTMLInputElement>(".cm-search-input")!;
    expect(input.value).toBe("value");
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe("value".length);
  });

  it("fills the search field from the selection and focuses replace for Ctrl+H", () => {
    const source = createEditor();
    setSelection(source, 6, 11);
    source.openSearch(true);
    const root = panel();
    const inputs = root.querySelectorAll<HTMLInputElement>(".cm-search-input");
    expect(inputs[0].value).toBe("value");
    expect(document.activeElement).toBe(inputs[1]);
  });

  it("focuses the search field for Ctrl+H without a selection", () => {
    const source = createEditor();
    source.openSearch(true);
    const root = panel();
    const inputs = root.querySelectorAll<HTMLInputElement>(".cm-search-input");
    expect(inputs[0].value).toBe("");
    expect(document.activeElement).toBe(inputs[0]);
  });

  it("floats the panel in the editor instead of reserving a panel row", () => {
    const source = createEditor();
    source.openSearch();
    const root = panel();
    expect(root.parentElement?.classList.contains("cm-panels-top")).toBe(true);
    expect(root.classList.contains("cm-panel")).toBe(true);
  });

  it("switches the toggle chevron between right and down", () => {
    const source = createEditor();
    source.openSearch();
    const toggle = panel().querySelector<HTMLButtonElement>(".cm-search-toggle-replace")!;
    const collapsed = toggle.innerHTML;
    toggle.click();
    expect(toggle.innerHTML).not.toBe(collapsed);
    expect(toggle.getAttribute("aria-pressed")).toBeNull();
  });
});
