import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  openSession: vi.fn(async () => ({ id: "session-1", url: "http://127.0.0.1:4321/page.html" })),
  updateSession: vi.fn(async () => undefined),
  closeSession: vi.fn(async () => undefined),
  openExternal: vi.fn(async () => undefined),
}));
const { openSession, updateSession, closeSession, openExternal } = mocks;

vi.mock("../../wailsjs/go/backend/App", () => ({
  GetSettings: vi.fn(async () => null),
  SaveSettings: vi.fn(async () => undefined),
  GetSession: vi.fn(async () => null),
  SaveSession: vi.fn(async () => undefined),
  OpenFileDialog: vi.fn(async () => ""),
  OpenDirectoryDialog: vi.fn(async () => ""),
  ReadTextFile: vi.fn(async () => ""),
  ReadMarkdownDocument: vi.fn(async () => ({ content: "", hash: "", eol: "lf", bom: false, encoding: "utf-8", readOnly: false, size: 0, modifiedAt: 0 })),
  WriteMarkdownDocument: vi.fn(async () => ({ hash: "", size: 0, modifiedAt: 0 })),
  StatFile: vi.fn(async () => ({ size: 0, modifiedAt: 0 })),
  ListMarkdownDirectory: vi.fn(async () => []),
  ClassifyDroppedPaths: vi.fn(async () => []),
  WatchDocument: vi.fn(async () => "watch-1"),
  UnwatchDocument: vi.fn(async () => undefined),
  OpenExternal: mocks.openExternal,
  GetFileAssociation: vi.fn(async () => false),
  SetFileAssociation: vi.fn(async () => undefined),
  GetPendingOpenPaths: vi.fn(async (): Promise<string[]> => []),
  ConfirmAction: vi.fn(async () => true),
  ConfirmChoice: vi.fn(async () => ""),
  SetUnsavedCount: vi.fn(async () => undefined),
  ApproveQuit: vi.fn(async () => undefined),
  CancelQuit: vi.fn(async () => undefined),
  OpenHtmlPreview: mocks.openSession,
  UpdateHtmlPreview: mocks.updateSession,
  CloseHtmlPreview: mocks.closeSession,
}));

import { HtmlPreviewPane } from "../../src/app/HtmlPreviewPane";
import { installBridge } from "../../src/shared/bridge";
import {
  MSG_HTML_APPLY,
  MSG_HTML_FIT_REQUEST,
  MSG_HTML_FIT_RESULT,
  MSG_HTML_GESTURE,
  MSG_HTML_NAVIGATE,
  MSG_HTML_READY,
  MSG_HTML_THEME,
} from "../../src/shared/html-preview-protocol";
import type { PageZoomController } from "../../src/app/usePageZoom";

const themeMocks = vi.hoisted(() => ({
  resolveTheme: vi.fn(() => "light" as "light" | "dark"),
  listeners: [] as Array<(theme: "light" | "dark") => void>,
}));
vi.mock("../../src/services/theme", () => ({
  resolveTheme: () => themeMocks.resolveTheme(),
  onThemeChange: (listener: (theme: "light" | "dark") => void) => {
    themeMocks.listeners.push(listener);
    return () => {
      const index = themeMocks.listeners.indexOf(listener);
      if (index >= 0) themeMocks.listeners.splice(index, 1);
    };
  },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function zoom(): PageZoomController {
  return {
    enabled: true,
    zoom: 100,
    mode: "default",
    scale: 1,
    changeZoom: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    applyDefault: vi.fn(),
    applyFitWidth: vi.fn(),
    reportContentSize: vi.fn(),
    reportViewportWidth: vi.fn(),
    reportFitResult: vi.fn(),
    registerFitRequester: vi.fn(),
  };
}

function mount(node: ReactNode): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  openSession.mockClear();
  updateSession.mockClear();
  closeSession.mockClear();
  openExternal.mockClear();
  themeMocks.listeners.length = 0;
  installBridge();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("HtmlPreviewPane", () => {
  it("opens a loopback session and closes it on unmount", async () => {
    mount(<HtmlPreviewPane path="C:/docs/page.html" content="<p>hi</p>" zoom={zoom()} active />);
    await flush();
    expect(openSession).toHaveBeenCalledWith("C:/docs/page.html", "<p>hi</p>");
    const frame = container?.querySelector("iframe");
    expect(frame?.getAttribute("src")).toContain("http://127.0.0.1:4321/page.html?rev=0");
    expect(frame?.getAttribute("sandbox")).toContain("allow-scripts");
    act(() => root!.unmount());
    root = null;
    expect(closeSession).toHaveBeenCalledWith("session-1");
  });

  it("replays zoom on READY and reports iframe fit results", async () => {
    const controller = zoom();
    mount(<HtmlPreviewPane path="C:/docs/page.html" content="<p>hi</p>" zoom={controller} active />);
    await flush();
    const frame = container!.querySelector("iframe")!;
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: MSG_HTML_READY }, source: frame.contentWindow }));
    });
    expect(post).toHaveBeenCalledWith({ type: MSG_HTML_APPLY, zoom: 100 }, "*");
    expect(post).toHaveBeenCalledWith({ type: MSG_HTML_THEME, theme: "light" }, "*");
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: MSG_HTML_FIT_RESULT, zoom: 80 }, source: frame.contentWindow }));
    });
    expect(controller.reportFitResult).toHaveBeenCalledWith(80);
  });

  it("forwards gestures and delegates fit-width requests", async () => {
    const controller = zoom();
    const register = controller.registerFitRequester as ReturnType<typeof vi.fn>;
    mount(<HtmlPreviewPane path="C:/docs/page.html" content="<p>hi</p>" zoom={controller} active />);
    await flush();
    expect(register).toHaveBeenCalled();
    const request = register.mock.calls.at(-1)?.[0] as (() => void) | null;
    expect(typeof request).toBe("function");
    const frame = container!.querySelector("iframe")!;
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    act(() => request!());
    expect(post).toHaveBeenCalledWith({ type: MSG_HTML_FIT_REQUEST }, "*");

    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: MSG_HTML_GESTURE, action: "in" }, source: frame.contentWindow }));
      window.dispatchEvent(new MessageEvent("message", { data: { type: MSG_HTML_NAVIGATE, href: "https://example.com" }, source: frame.contentWindow }));
    });
    expect(controller.changeZoom).toHaveBeenCalledWith(110);
    expect(openExternal).toHaveBeenCalledWith("https://example.com");
  });

  it("forwards theme changes to the iframe", async () => {
    themeMocks.resolveTheme.mockReturnValue("dark");
    mount(<HtmlPreviewPane path="C:/docs/page.html" content="<p>hi</p>" zoom={zoom()} active />);
    await flush();
    const frame = container!.querySelector("iframe")!;
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    // READY replays the theme so a document loading after the initial send
    // still receives it.
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: MSG_HTML_READY }, source: frame.contentWindow }));
    });
    expect(post).toHaveBeenCalledWith({ type: MSG_HTML_THEME, theme: "dark" }, "*");

    act(() => {
      for (const listener of [...themeMocks.listeners]) listener("light");
    });
    expect(post).toHaveBeenCalledWith({ type: MSG_HTML_THEME, theme: "light" }, "*");
  });

  it("ignores messages from other sources", async () => {
    const controller = zoom();
    mount(<HtmlPreviewPane path="C:/docs/page.html" content="<p>hi</p>" zoom={controller} active />);
    await flush();
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: MSG_HTML_FIT_RESULT, zoom: 50 } }));
    });
    expect(controller.reportFitResult).not.toHaveBeenCalled();
  });

  it("suspends the global wheel zoom while inactive", async () => {
    const activeController = zoom();
    mount(<HtmlPreviewPane path="C:/docs/page.html" content="<p>hi</p>" zoom={activeController} active />);
    await flush();
    act(() => window.dispatchEvent(new WheelEvent("wheel", { ctrlKey: true, deltaY: -100 })));
    expect(activeController.changeZoom).toHaveBeenCalledWith(110);

    act(() => root!.unmount());
    const hiddenController = zoom();
    mount(<HtmlPreviewPane path="C:/docs/page.html" content="<p>hi</p>" zoom={hiddenController} active={false} />);
    await flush();
    act(() => window.dispatchEvent(new WheelEvent("wheel", { ctrlKey: true, deltaY: -100 })));
    expect(hiddenController.changeZoom).not.toHaveBeenCalled();
  });
});
