import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderMarkdownToHtml } from "../../src/formats/markdown/preview";
import { highlightCodeBlocks } from "../../src/render/code-highlight";
import {
  HTML_FILE_DRAG_EVENT,
  MSG_HTML_FILE_DRAG,
  MSG_HTML_HEIGHT,
  MSG_HTML_NAVIGATE,
  MSG_HTML_READY,
  MSG_HTML_THEME,
} from "../../src/shared/html-preview-protocol";

const mocks = vi.hoisted(() => ({
  openSession: vi.fn(async (_path: string, _content: string) => ({
    id: "block-session-1",
    url: "http://127.0.0.1:4321/note.html",
  })),
  closeSession: vi.fn(async (_id: string) => undefined),
  openExternal: vi.fn(async (_url: string) => undefined),
}));

type MockPanda = {
  html: { openSession: typeof mocks.openSession; closeSession: typeof mocks.closeSession };
  shell: { openExternal: typeof mocks.openExternal };
};

let mountHtmlBlocks: typeof import("../../src/render/markdown/html-blocks").mountHtmlBlocks;

beforeEach(async () => {
  vi.clearAllMocks();
  (globalThis as unknown as { panda: MockPanda }).panda = {
    html: { openSession: mocks.openSession, closeSession: mocks.closeSession },
    shell: { openExternal: mocks.openExternal },
  };
  ({ mountHtmlBlocks } = await import("../../src/render/markdown/html-blocks"));
});

afterEach(() => {
  delete (globalThis as unknown as { panda?: MockPanda }).panda;
});

function htmlBlock(code: string): string {
  return `<pre><code class="language-html">${code}</code></pre>`;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function message(type: string, extra: Record<string, unknown>, frame: HTMLIFrameElement): MessageEvent {
  const event = new MessageEvent("message", { data: { type, ...extra } });
  Object.defineProperty(event, "source", { value: frame.contentWindow });
  return event;
}

describe("Markdown embedded html blocks", () => {
  it("replaces html fences with sandboxed preview iframes and closes sessions on dispose", async () => {
    const host = document.createElement("div");
    host.innerHTML = `<p>before</p>${htmlBlock("&lt;style&gt;p{color:red}&lt;/style&gt;")}<pre><code class="language-js">let x = 1;</code></pre>`;

    const dispose = mountHtmlBlocks(host, "C:\\docs\\note.md", () => "light", () => false);

    // The code block is replaced synchronously; other fences stay untouched.
    expect(host.querySelector("code.language-html")).toBeNull();
    expect(host.querySelector("code.language-js")).not.toBeNull();
    expect(host.querySelectorAll(".html-block")).toHaveLength(1);
    expect(host.querySelector<HTMLElement>(".html-block")?.dataset.copySource).toBe(
      "<style>p{color:red}</style>",
    );

    await flush();

    expect(mocks.openSession).toHaveBeenCalledWith(
      "C:\\docs\\note.html",
      expect.stringContaining("<style>p{color:red}</style>"),
    );
    const frame = host.querySelector<HTMLIFrameElement>(".html-block-frame");
    expect(frame).not.toBeNull();
    expect(frame!.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin allow-forms");
    expect(frame!.src).toBe("http://127.0.0.1:4321/note.html");

    dispose();
    dispose(); // idempotent
    expect(mocks.closeSession).toHaveBeenCalledWith("block-session-1");
    expect(mocks.closeSession).toHaveBeenCalledTimes(1);
  });

  it("fits iframe height and forwards theme and external navigation", async () => {
    const host = document.createElement("div");
    host.innerHTML = htmlBlock("&lt;p&gt;hi&lt;/p&gt;");
    document.body.append(host);
    const dispose = mountHtmlBlocks(host, null, () => "dark", () => false);
    await flush();

    const frame = host.querySelector<HTMLIFrameElement>(".html-block-frame")!;
    const postMessage = vi.spyOn(frame.contentWindow!, "postMessage");

    window.dispatchEvent(message(MSG_HTML_HEIGHT, { height: 240 }, frame));
    expect(frame.style.height).toBe("240px");

    // A fractional content height must round up, never down: rounding down
    // leaves the frame shorter than the content and shows a stuck scrollbar.
    window.dispatchEvent(message(MSG_HTML_HEIGHT, { height: 240.4 }, frame));
    expect(frame.style.height).toBe("241px");

    window.dispatchEvent(message(MSG_HTML_READY, {}, frame));
    expect(postMessage).toHaveBeenCalledWith({ type: MSG_HTML_THEME, theme: "dark" }, "*");

    window.dispatchEvent(message(MSG_HTML_NAVIGATE, { href: "https://example.com" }, frame));
    expect(mocks.openExternal).toHaveBeenCalledWith("https://example.com");

    const onFileDrag = vi.fn();
    window.addEventListener(HTML_FILE_DRAG_EVENT, onFileDrag);
    window.dispatchEvent(message(MSG_HTML_FILE_DRAG, {}, frame));
    expect(onFileDrag).toHaveBeenCalledTimes(1);
    window.removeEventListener(HTML_FILE_DRAG_EVENT, onFileDrag);

    dispose();
    host.remove();
  });

  it("measures the body box without the viewport-floored documentElement height", async () => {
    const host = document.createElement("div");
    host.innerHTML = htmlBlock("&lt;p&gt;hi&lt;/p&gt;");
    const dispose = mountHtmlBlocks(host, null, () => "light", () => false);
    await flush();

    const injected = mocks.openSession.mock.calls[0]![1];
    // documentElement.scrollHeight is floored by the iframe viewport, which
    // ratchets the height upward and stops it from shrinking on pane widen.
    expect(injected).not.toContain("documentElement.scrollHeight");
    expect(injected).toContain("getBoundingClientRect().height");
    expect(injected).toContain("observe(document.body)");
    expect(injected).not.toContain("requestAnimationFrame");
    expect(injected).not.toContain("setTimeout(send, 150)");
    // Stale scrollbars are hidden inside the frame since its height is fitted
    // to the content; wheel scrolling still works.
    expect(injected).toContain("scrollbar-width:none");
    expect(injected).toContain("::-webkit-scrollbar");
    // File dragover inside the frame is reported so the host can let the drop
    // reach the host document, where Wails resolves local paths.
    expect(injected).toContain('"dragover"');
    expect(injected).toContain(MSG_HTML_FILE_DRAG);

    dispose();
    host.remove();
  });

  it("clamps an oversized reported height to the maximum", async () => {
    const host = document.createElement("div");
    host.innerHTML = htmlBlock("&lt;p&gt;hi&lt;/p&gt;");
    document.body.append(host);
    const dispose = mountHtmlBlocks(host, null, () => "light", () => false);
    await flush();

    const frame = host.querySelector<HTMLIFrameElement>(".html-block-frame")!;
    window.dispatchEvent(message(MSG_HTML_HEIGHT, { height: 9000 }, frame));
    expect(frame.style.height).toBe("4000px");

    dispose();
    host.remove();
  });

  it("restores the original code block when the session cannot open", async () => {
    mocks.openSession.mockRejectedValueOnce(new Error("session failed"));
    const host = document.createElement("div");
    host.innerHTML = htmlBlock("&lt;script&gt;alert(1)&lt;/script&gt;");
    const dispose = mountHtmlBlocks(host, "note.md", () => "light", () => false);
    await flush();

    expect(host.querySelector("code.language-html")?.textContent).toContain("<script>");
    expect(host.querySelector(".html-block-frame")).toBeNull();
    expect(mocks.closeSession).not.toHaveBeenCalled();
    dispose();
  });

  it("closes a late session when disposed during async open", async () => {
    let resolveSession: ((value: { id: string; url: string }) => void) | null = null;
    mocks.openSession.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSession = resolve;
        }),
    );
    const host = document.createElement("div");
    host.innerHTML = htmlBlock("&lt;b&gt;late&lt;/b&gt;");
    const dispose = mountHtmlBlocks(host, "note.md", () => "light", () => false);
    expect(resolveSession).not.toBeNull();
    dispose();
    resolveSession!({ id: "late-session", url: "http://127.0.0.1:4322/note.html" });
    await flush();

    expect(mocks.closeSession).toHaveBeenCalledWith("late-session");
    expect(host.querySelector(".html-block-frame")).toBeNull();
  });

  it("matches fence languages case-insensitively (HTML, Html)", async () => {
    const host = document.createElement("div");
    host.innerHTML =
      `<pre><code class="language-HTML">upper</code></pre>` +
      `<pre><code class="language-Html">mixed</code></pre>` +
      `<pre><code class="language-js">script</code></pre>`;

    const dispose = mountHtmlBlocks(host, "note.md", () => "light", () => false);

    expect(host.querySelectorAll(".html-block")).toHaveLength(2);
    expect(host.querySelector("code.language-js")).not.toBeNull();

    await flush();

    expect(mocks.openSession).toHaveBeenCalledTimes(2);
    expect(host.querySelectorAll(".html-block-frame")).toHaveLength(2);
    dispose();
  });

  it("strips the untitled scheme so the backend gets a plain file name", async () => {
    const host = document.createElement("div");
    host.innerHTML = htmlBlock("&lt;p&gt;hi&lt;/p&gt;");

    const dispose = mountHtmlBlocks(host, "untitled:/untitled.md", () => "light", () => false);
    await flush();

    expect(mocks.openSession).toHaveBeenCalledWith(
      "untitled.html",
      expect.stringContaining("<p>hi</p>"),
    );
    dispose();
  });

  it("runs the full RenderedMarkdown pipeline with an uppercase fence", async () => {
    // Mirrors the real RenderedMarkdown ordering: Effect A mounts html blocks
    // synchronously, then Effect B runs diagrams + highlighting + copy buttons.
    const markdown = [
      "# Demo",
      "",
      "```HTML",
      "<style>p { color: red; }</style>",
      "<p>hello</p>",
      "```",
      "",
      "```js",
      "let x = 1;",
      "```",
    ].join("\n");
    const html = await renderMarkdownToHtml(markdown);
    const host = document.createElement("article");
    host.className = "markdown-body";
    host.innerHTML = html;
    document.body.append(host);

    const dispose = mountHtmlBlocks(host, "C:\\docs\\note.md", () => "light", () => false);
    await highlightCodeBlocks(host, "light");
    await flush();

    // The uppercase fence is picked up by mountHtmlBlocks before highlighting.
    expect(host.querySelectorAll(".html-block")).toHaveLength(1);
    expect(host.querySelectorAll(".html-block-frame")).toHaveLength(1);
    expect(mocks.openSession).toHaveBeenCalledWith(
      "C:\\docs\\note.html",
      expect.stringContaining("<p>hello</p>"),
    );
    // The js fence stays a code block and survives highlighting untouched.
    expect(host.textContent).toContain("let x = 1;");

    dispose();
    host.remove();
  });

  it("renders every html fence with its own session and iframe", async () => {
    mocks.openSession
      .mockImplementationOnce(async () => ({ id: "session-a", url: "http://127.0.0.1:4323/a.html" }))
      .mockImplementationOnce(async () => ({ id: "session-b", url: "http://127.0.0.1:4324/b.html" }));
    const host = document.createElement("div");
    host.innerHTML = htmlBlock("&lt;b&gt;one&lt;/b&gt;") + htmlBlock("&lt;i&gt;two&lt;/i&gt;");

    const dispose = mountHtmlBlocks(host, "note.md", () => "light", () => false);
    expect(host.querySelectorAll(".html-block")).toHaveLength(2);

    await vi.waitFor(() => expect(host.querySelectorAll(".html-block-frame")).toHaveLength(2));
    expect(mocks.openSession).toHaveBeenCalledTimes(2);
    expect(
      [...host.querySelectorAll<HTMLIFrameElement>(".html-block-frame")].map((frame) => frame.src),
    ).toEqual(["http://127.0.0.1:4323/a.html", "http://127.0.0.1:4324/b.html"]);

    dispose();
    expect(mocks.closeSession).toHaveBeenCalledWith("session-a");
    expect(mocks.closeSession).toHaveBeenCalledWith("session-b");
  });
});
