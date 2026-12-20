import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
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

function testBridge(): PandaBridge {
  return {
    fs: {
      stat: vi.fn(async () => ({ size: 10, modifiedAt: 0 })),
      readBase64: vi.fn(async () => ({ mime: "image/png", data: "" })),
      saveImage: vi.fn(async () => ({ path: "assets/pic.png" })),
    },
  } as unknown as PandaBridge;
}

const doc = {
  id: "C:/docs/note.md",
  revision: 0,
  path: "C:/docs/note.md",
  content: "# Hello\n\nSome **bold** text.\n",
  readOnly: false,
  format: "markdown",
};

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("WysiwygPane", () => {
  it("mounts a ProseMirror editor with the block toolbar when visible", () => {
    const element = mount(
      <WysiwygPane
        bridge={testBridge()}
        document={doc}
        hidden={false}
        searchRequest={null}
        jump={null}
        onChange={() => undefined}
      />,
    );
    expect(element.querySelector(".wysiwyg-host .ProseMirror")).not.toBeNull();
    expect(element.querySelector(".wysiwyg-toolbar")).not.toBeNull();
    const editor = element.querySelector(".ProseMirror")!;
    expect(editor.querySelector("h1")?.textContent).toBe("Hello");
    expect(editor.querySelector("strong")?.textContent).toBe("bold");
  });

  it("does not mount the editor while hidden", () => {
    const element = mount(
      <WysiwygPane
        bridge={testBridge()}
        document={doc}
        hidden
        searchRequest={null}
        jump={null}
        onChange={() => undefined}
      />,
    );
    expect(element.querySelector(".ProseMirror")).toBeNull();
  });

  it("rebuilds the editor when the document id changes", () => {
    const element = mount(
      <WysiwygPane
        bridge={testBridge()}
        document={doc}
        hidden={false}
        searchRequest={null}
        jump={null}
        onChange={() => undefined}
      />,
    );
    expect(element.querySelector("h1")?.textContent).toBe("Hello");
    act(() =>
      root!.render(
        <WysiwygPane
          bridge={testBridge()}
          document={{ ...doc, id: "C:/docs/other.md", path: "C:/docs/other.md", content: "# Other\n" }}
          hidden={false}
          searchRequest={null}
          jump={null}
          onChange={() => undefined}
        />,
      ),
    );
    expect(element.querySelector("h1")?.textContent).toBe("Other");
  });

  it("reloads latest content when returning from another mode", () => {
    const render = (content: string, hidden: boolean) => (
      <WysiwygPane
        bridge={testBridge()}
        document={{ ...doc, content }}
        hidden={hidden}
        searchRequest={null}
        jump={null}
        onChange={() => undefined}
      />
    );
    const element = mount(render("# Original\n", false));
    expect(element.querySelector("h1")?.textContent).toBe("Original");

    // Content changes while hidden (edited in source mode), then wysiwyg is shown again.
    act(() => root!.render(render("# Changed In Source\n", true)));
    act(() => root!.render(render("# Changed In Source\n", false)));
    expect(element.querySelector("h1")?.textContent).toBe("Changed In Source");
  });

  it("restores the saved scroll offset when switching tabs", () => {
    const render = (path: string, content: string) => (
      <WysiwygPane
        bridge={testBridge()}
        document={{ ...doc, id: path, path, content }}
        hidden={false}
        searchRequest={null}
        jump={null}
        onChange={() => undefined}
      />
    );
    const first = "C:/docs/wysiwyg-scroll-a.md";
    const second = "C:/docs/wysiwyg-scroll-b.md";
    const element = mount(render(first, "# Scroll A\n\nA content.\n"));
    const host = element.querySelector<HTMLElement>(".wysiwyg-host")!;
    act(() => {
      host.scrollTop = 140;
      host.dispatchEvent(new Event("scroll"));
    });

    act(() => root!.render(render(second, "# Scroll B\n\nB content.\n")));
    expect(host.scrollTop).toBe(0);

    act(() => root!.render(render(first, "# Scroll A\n\nA content.\n")));
    expect(host.scrollTop).toBe(140);
    expect(host.style.visibility).toBe("");
  });
});
