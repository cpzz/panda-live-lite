import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SourcePane } from "../../src/app/SourcePane";
import { SourceEditor } from "../../src/source/codemirror";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";
import type { StateEffect } from "@codemirror/state";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

function render(activePath: string, content: string, reloadToken = 0): void {
  act(() => {
    root.render(
      <SourcePane
        activePath={activePath}
        content={content}
        language="markdown"
        readOnly={false}
        settings={DEFAULT_SETTINGS}
        reloadToken={reloadToken}
        hidden={false}
        openPaths={["/a.md", "/b.md"]}
        onChange={() => {}}
        onSelection={() => {}}
        onFontZoom={() => {}}
      />,
    );
  });
}

describe("SourcePane per-tab scroll", () => {
  it("captures the outgoing tab's scroll and restores it when switching back", () => {
    const aSnapshot = { tag: "a-scroll" } as unknown as StateEffect<unknown>;
    const bSnapshot = { tag: "b-scroll" } as unknown as StateEffect<unknown>;
    let captureCount = 0;
    const capture = vi
      .spyOn(SourceEditor.prototype, "captureScroll")
      .mockImplementation(() => (captureCount++ === 0 ? aSnapshot : bSnapshot));
    const restore = vi
      .spyOn(SourceEditor.prototype, "restoreScroll")
      .mockImplementation(() => {});

    render("/a.md", "A content\n");
    // Initial mount restores with no saved snapshot.
    expect(restore).toHaveBeenLastCalledWith(undefined);

    // Leaving A captures A's scroll; first open of B restores nothing.
    render("/b.md", "B content\n");
    expect(capture).toHaveBeenCalledTimes(1);
    expect(restore).toHaveBeenLastCalledWith(undefined);

    // Returning to A captures B and restores A's captured snapshot.
    render("/a.md", "A content\n");
    expect(capture).toHaveBeenCalledTimes(2);
    expect(restore).toHaveBeenLastCalledWith(aSnapshot);
  });

  it("does not reset a tab whose reload token differs from the outgoing tab", () => {
    vi.spyOn(SourceEditor.prototype, "captureScroll").mockReturnValue(undefined as never);
    vi.spyOn(SourceEditor.prototype, "restoreScroll").mockImplementation(() => {});
    const reset = vi.spyOn(SourceEditor.prototype, "reset");

    // Visit both tabs so each has a stored state (first open resets by design).
    render("/a.md", "A content\n", 0);
    render("/b.md", "B content\n", 0);
    reset.mockClear();

    // B reloads externally while active (token 0 -> 1).
    render("/b.md", "B content\n", 1);
    expect(reset).toHaveBeenCalledTimes(1);
    reset.mockClear();

    // Switching back to A (token 0) must not be mistaken for another reload.
    render("/a.md", "A content\n", 0);
    expect(reset).not.toHaveBeenCalled();
  });
});
