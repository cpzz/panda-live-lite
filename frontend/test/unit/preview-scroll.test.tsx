import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/formats/markdown/preview", () => ({
  renderMarkdownToHtml: vi.fn(async (content: string) => `<p>${content}</p>`),
}));

vi.mock("../../src/app/RenderedMarkdown", async () => {
  const React = await import("react");
  return {
    RenderedMarkdown: ({ html }: { html: string }) =>
      React.createElement("div", { dangerouslySetInnerHTML: { __html: html } }),
  };
});

import { PreviewPane } from "../../src/app/PreviewPane";
import { renderMarkdownToHtml } from "../../src/formats/markdown/preview";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

const documents = [
  { path: "C:\\docs\\a.md", name: "a.md" },
  { path: "C:\\docs\\b.md", name: "b.md" },
  { path: "C:\\docs\\c.md", name: "c.md" },
];

function props(activePath: string, content: string, openDocuments = documents) {
  return {
    documents: openDocuments,
    activePath,
    content,
    mathSignature: "",
    findToken: 0,
    annotateSource: false,
    hidden: false,
    onFindDismiss: () => {},
    onOpenLocalFile: () => {},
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

async function flushRender(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function scroller(): HTMLElement {
  const element = container?.querySelector<HTMLElement>(".preview-scroll");
  if (!element) throw new Error("preview scroller not found");
  return element;
}

function scrollTo(element: HTMLElement, top: number): void {
  act(() => {
    element.scrollTop = top;
    element.dispatchEvent(new Event("scroll"));
  });
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.restoreAllMocks();
  vi.mocked(renderMarkdownToHtml).mockImplementation(async (content) => `<p>${content}</p>`);
});

describe("preview scroll positions", () => {
  it("starts a newly opened file at the top and restores previously opened tabs", async () => {
    mount(<PreviewPane {...props(documents[0]!.path, "A content")} />);
    await flushRender();
    expect(scroller().textContent).toContain("A content");

    scrollTo(scroller(), 120);
    expect(scroller().scrollTop).toBe(120);

    render(<PreviewPane {...props(documents[1]!.path, "B content")} />);
    await flushRender();
    expect(scroller().textContent).toContain("B content");
    expect(scroller().scrollTop).toBe(0);

    scrollTo(scroller(), 80);
    render(<PreviewPane {...props(documents[0]!.path, "A content")} />);
    await flushRender();
    expect(scroller().scrollTop).toBe(120);

    render(<PreviewPane {...props(documents[1]!.path, "B content")} />);
    await flushRender();
    expect(scroller().scrollTop).toBe(80);
  });

  it("forgets a closed tab so reopening it starts at the top", async () => {
    mount(<PreviewPane {...props(documents[0]!.path, "A content")} />);
    await flushRender();
    render(<PreviewPane {...props(documents[1]!.path, "B content")} />);
    await flushRender();
    scrollTo(scroller(), 90);

    render(
      <PreviewPane {...props(documents[0]!.path, "A content", [documents[0]!])} />,
    );
    await flushRender();

    render(<PreviewPane {...props(documents[1]!.path, "B content")} />);
    await flushRender();
    expect(scroller().scrollTop).toBe(0);
  });

  it("keeps a saved offset when switching away during a pending render", async () => {
    const resolvers = new Map<string, () => void>();
    vi.mocked(renderMarkdownToHtml).mockImplementation(
      (content: string) =>
        new Promise<string>((resolve) => {
          resolvers.set(content, () => resolve(`<p>${content}</p>`));
        }),
    );
    const settle = async (content: string): Promise<void> => {
      await act(async () => {
        resolvers.get(content)!();
        await Promise.resolve();
        await Promise.resolve();
      });
    };

    mount(<PreviewPane {...props(documents[0]!.path, "A content")} />);
    await settle("A content");
    render(<PreviewPane {...props(documents[1]!.path, "B content")} />);
    await settle("B content");
    scrollTo(scroller(), 70);

    render(<PreviewPane {...props(documents[2]!.path, "C content")} />);
    render(<PreviewPane {...props(documents[1]!.path, "B content")} />);
    await settle("B content");
    expect(scroller().scrollTop).toBe(70);
  });

  it("hides the scroller until the incoming tab is ready to be positioned", async () => {
    const resolvers = new Map<string, () => void>();
    vi.mocked(renderMarkdownToHtml).mockImplementation(
      (content: string) =>
        new Promise<string>((resolve) => {
          resolvers.set(content, () => resolve(`<p>${content}</p>`));
        }),
    );
    const settle = async (content: string): Promise<void> => {
      await act(async () => {
        resolvers.get(content)!();
        await Promise.resolve();
        await Promise.resolve();
      });
    };

    mount(<PreviewPane {...props(documents[0]!.path, "A content")} />);
    await settle("A content");
    expect(scroller().style.visibility).toBe("");

    render(<PreviewPane {...props(documents[1]!.path, "B content")} />);
    await flushRender();
    expect(scroller().style.visibility).toBe("hidden");

    await settle("B content");
    expect(scroller().style.visibility).toBe("");
  });
});
