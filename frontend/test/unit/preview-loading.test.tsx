import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

let resolveRender: ((html: string) => void) | null = null;

vi.mock("../../src/formats/markdown/preview", () => ({
  renderMarkdownToHtml: vi.fn(
    () =>
      new Promise<string>((resolve) => {
        resolveRender = resolve;
      }),
  ),
}));

vi.mock("../../src/app/RenderedMarkdown", async () => {
  const React = await import("react");
  return {
    RenderedMarkdown: ({ html }: { html: string }) =>
      React.createElement("div", { className: "rendered", dangerouslySetInnerHTML: { __html: html } }),
  };
});

vi.mock("../../src/render/standalone-preview", () => ({
  renderStandalonePreview: vi.fn(async () => "<p>standalone</p>"),
}));

import { PreviewPane } from "../../src/app/PreviewPane";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function props(activePath: string, content: string) {
  return {
    documents: [{ path: activePath, name: activePath }],
    activePath,
    content,
    previewTarget: { kind: "markdown" as const },
    mathSignature: "",
    findToken: 0,
    annotateSource: false,
    hidden: false,
    onFindDismiss: () => {},
    onOpenLocalFile: () => {},
    onOutlineChange: () => {},
  };
}

function mount(node: ReactNode): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
}

function render(node: ReactNode): void {
  act(() => root!.render(node));
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  resolveRender = null;
});

describe("PreviewPane render intermediate state", () => {
  it("clears the previous document and shows a loading hint while rendering", async () => {
    mount(<PreviewPane {...props("a.md", "first")} />);
    await act(async () => {
      await Promise.resolve();
    });
    resolveRender?.("<p>first rendered</p>");
    await act(async () => {
      await Promise.resolve();
    });
    expect(container?.querySelector(".rendered")?.innerHTML).toContain("first rendered");

    render(<PreviewPane {...props("b.md", "second")} />);
    // Old HTML is cleared immediately; a loading hint replaces it.
    expect(container?.querySelector(".rendered")).toBeNull();
    expect(container?.querySelector(".preview-loading")?.textContent).toContain("加载中");

    resolveRender?.("<p>second rendered</p>");
    await act(async () => {
      await Promise.resolve();
    });
    expect(container?.querySelector(".preview-loading")).toBeNull();
    expect(container?.querySelector(".rendered")?.innerHTML).toContain("second rendered");
  });

  it("shows the welcome actions and empty recent list when no file is open", () => {
    mount(
      <PreviewPane
        {...props("", "")}
        activePath=""
        documents={[]}
        previewTarget={null}
      />,
    );
    const empty = container?.querySelector(".app-empty");
    expect(empty?.querySelector("h2")?.textContent).toBe("欢迎使用 Panda Live Lite");
    expect(empty?.querySelectorAll(".welcome-action")).toHaveLength(3);
    expect(empty?.querySelector(".recent")).toBeNull();
    expect(container?.querySelector(".preview-scroll")?.classList.contains("empty")).toBe(true);
  });
});
