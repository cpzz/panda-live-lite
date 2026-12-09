import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";

const tokenize = vi.hoisted(() => vi.fn(async () => [[]]));
vi.mock("../../src/render/code-highlight", () => ({ tokenizeCode: tokenize }));

import { shikiHighlight } from "../../src/source/shiki-highlight";

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
  tokenize.mockClear();
  vi.useRealTimers();
});

function mount(): EditorView {
  const host = document.createElement("div");
  document.body.appendChild(host);
  view = new EditorView({
    parent: host,
    state: EditorState.create({ doc: "const value = 1", extensions: [shikiHighlight("javascript")] }),
  });
  return view;
}

describe("Shiki highlight timing", () => {
  it("tokenizes on construction without waiting for the debounce timer", async () => {
    vi.useFakeTimers();
    mount();
    expect(tokenize).toHaveBeenCalledTimes(1);
    expect(tokenize).toHaveBeenCalledWith("const value = 1", "javascript");
  });

  it("debounces later document changes", async () => {
    vi.useFakeTimers();
    const editor = mount();
    tokenize.mockClear();
    editor.dispatch({ changes: { from: 0, insert: "x" } });
    expect(tokenize).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(130);
    expect(tokenize).toHaveBeenCalledTimes(1);
  });
});
