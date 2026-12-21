import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreviewSearchPanel } from "../../src/app/PreviewSearchPanel";
import { WysiwygPane } from "../../src/app/WysiwygPane";
import type { PandaBridge } from "../../src/shared/bridge";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: ReactNode): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
  return container;
}

function rerender(node: ReactNode): void {
  act(() => root!.render(node));
}

function testBridge(): PandaBridge {
  return {
    fs: {
      stat: vi.fn(async () => ({ size: 10, modifiedAt: 0 })),
      readBase64: vi.fn(async () => ({ mime: "image/png", data: "" })),
      saveImage: vi.fn(async () => ({ path: "assets/pic.png" })),
    },
  } as unknown as PandaBridge;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("find panel contract", () => {
  it("preview panel has no close button and carries the seed into the query", () => {
    const host = document.createElement("div");
    host.innerHTML = "<p>hello world</p>";
    const ref = { current: host };
    mount(
      <PreviewSearchPanel
        containerRef={ref}
        contentKey="html"
        requestToken={1}
        seed="world"
        onClose={() => undefined}
      />,
    );
    const input = container!.querySelector<HTMLInputElement>(".search-input");
    expect(input?.value).toBe("world");
    const closeButtons = [...container!.querySelectorAll("button")].filter(
      (button) => button.getAttribute("aria-label") === "关闭",
    );
    expect(closeButtons).toHaveLength(0);
  });

  it("keeps the WYSIWYG find panel open while hidden on a mode switch", () => {
    const documentData = {
      id: "C:/docs/note.md",
      revision: 0,
      path: "C:/docs/note.md",
      content: "# Hello\n\nSome text.\n",
      readOnly: false,
      format: "markdown",
    };
    const node = (hidden: boolean) => (
      <WysiwygPane
        bridge={testBridge()}
        document={documentData}
        hidden={hidden}
        searchRequest={{ mode: "find", token: 1, editorMode: "wysiwyg" }}
        findDismissToken={0}
        jump={null}
        onChange={() => undefined}
      />
    );
    mount(node(false));
    expect(container!.querySelector(".search-panel")).not.toBeNull();
    rerender(node(true));
    expect(container!.querySelector(".search-panel")).not.toBeNull();
  });

  it("disables the replace toggle for read-only WYSIWYG documents", () => {
    const documentData = {
      id: "C:/docs/ro.md",
      revision: 0,
      path: "C:/docs/ro.md",
      content: "# Read only\n",
      readOnly: true,
      format: "markdown",
    };
    mount(
      <WysiwygPane
        bridge={testBridge()}
        document={documentData}
        hidden={false}
        searchRequest={{ mode: "replace", token: 1, editorMode: "wysiwyg" }}
        findDismissToken={0}
        jump={null}
        onChange={() => undefined}
      />,
    );
    const toggle = container!.querySelector<HTMLButtonElement>(".find-toggle");
    expect(toggle?.disabled).toBe(true);
    expect(container!.querySelector(".search-replace-row")).toBeNull();
  });

  it("closes the WYSIWYG find panel when the dismiss token advances", () => {
    const documentData = {
      id: "C:/docs/note2.md",
      revision: 0,
      path: "C:/docs/note2.md",
      content: "# Hello\n",
      readOnly: false,
      format: "markdown",
    };
    const node = (dismiss: number) => (
      <WysiwygPane
        bridge={testBridge()}
        document={documentData}
        hidden={false}
        searchRequest={{ mode: "find", token: 1, editorMode: "wysiwyg" }}
        findDismissToken={dismiss}
        jump={null}
        onChange={() => undefined}
      />
    );
    mount(node(0));
    expect(container!.querySelector(".search-panel")).not.toBeNull();
    rerender(node(1));
    expect(container!.querySelector(".search-panel")).toBeNull();
  });
});
