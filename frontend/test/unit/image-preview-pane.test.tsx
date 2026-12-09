import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  readImage: vi.fn(async () => ({ mime: "image/png", data: "YWJj" })),
}));
const { readImage } = mocks;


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
  OpenExternal: vi.fn(async () => undefined),
  GetFileAssociation: vi.fn(async () => false),
  SetFileAssociation: vi.fn(async () => undefined),
  GetPendingOpenPaths: vi.fn(async (): Promise<string[]> => []),
  ConfirmAction: vi.fn(async () => true),
  ConfirmChoice: vi.fn(async () => ""),
  SetUnsavedCount: vi.fn(async () => undefined),
  ApproveQuit: vi.fn(async () => undefined),
  CancelQuit: vi.fn(async () => undefined),
  OpenHtmlPreview: vi.fn(async () => ({ id: "", url: "" })),
  UpdateHtmlPreview: vi.fn(async () => undefined),
  CloseHtmlPreview: vi.fn(async () => undefined),
  ReadImageFile: mocks.readImage,
}));

import { ImagePreviewPane } from "../../src/app/ImagePreviewPane";
import { installBridge } from "../../src/shared/bridge";
import type { PageZoomController } from "../../src/app/usePageZoom";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function zoom(): PageZoomController {
  return {
    enabled: true,
    zoom: 75,
    mode: "manual",
    scale: 0.75,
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

beforeEach(() => {
  readImage.mockClear();
  installBridge();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("ImagePreviewPane", () => {
  it("loads bytes as a data URL and applies CSS zoom", async () => {
    const controller = zoom();
    mount(<ImagePreviewPane path="C:/docs/photo.png" zoom={controller} />);
    await act(async () => { await Promise.resolve(); });
    const image = container?.querySelector("img");
    expect(readImage).toHaveBeenCalledWith("C:/docs/photo.png");
    expect(image?.getAttribute("src")).toBe("data:image/png;base64,YWJj");
    expect((image as HTMLImageElement | undefined)?.style.zoom).toBe("0.75");
  });

  it("reports a load failure without an image element", async () => {
    readImage.mockRejectedValueOnce(new Error("missing"));
    mount(<ImagePreviewPane path="missing.png" zoom={zoom()} />);
    await act(async () => { await Promise.resolve(); });
    expect(container?.querySelector("img")).toBeNull();
    expect(container?.textContent).toContain("missing");
  });
});
