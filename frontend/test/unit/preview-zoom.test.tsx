import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/render/standalone-preview", () => ({
  renderStandalonePreview: vi.fn(async () => '<svg viewBox="0 0 10 10"></svg>'),
}));

import { PreviewPane } from "../../src/app/PreviewPane";
import type { StandaloneZoomController } from "../../src/app/useStandaloneZoom";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const originalWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
const originalHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
const originalClientWidth = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth");

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function controller(): StandaloneZoomController {
  return {
    enabled: true,
    zoom: 100,
    mode: "default",
    scale: 2 / 3,
    frameStyle: { width: "800px", height: "300px" },
    changeZoom: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    applyDefault: vi.fn(),
    applyFitWidth: vi.fn(),
    reportContentSize: vi.fn(),
    reportViewportWidth: vi.fn(),
  };
}

function props(zoom: StandaloneZoomController) {
  return {
    documents: [{ path: "shape.svg", name: "shape.svg" }],
    activePath: "shape.svg",
    content: "<svg></svg>",
    previewTarget: { kind: "svg" as const },
    mathSignature: "",
    findToken: 0,
    annotateSource: false,
    hidden: false,
    onFindDismiss: () => {},
    onOpenLocalFile: () => {},
    onOutlineChange: () => {},
    zoom,
  };
}

function mount(node: ReactNode): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  if (originalWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", originalWidth);
  if (originalHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", originalHeight);
  if (originalClientWidth) Object.defineProperty(Element.prototype, "clientWidth", originalClientWidth);
});

describe("standalone preview zoom", () => {
  it("renders in a sized frame, reports measurements and zooms on Ctrl+wheel", async () => {
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("standalone-zoom-content") ? 1200 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("standalone-zoom-content") ? 450 : 0;
      },
    });
    Object.defineProperty(Element.prototype, "clientWidth", {
      configurable: true,
      get(this: Element) {
        return this.classList.contains("preview-scroll") ? 800 : 0;
      },
    });

    const zoom = controller();
    mount(<PreviewPane {...props(zoom)} />);
    await act(async () => {
      await Promise.resolve();
    });

    const frame = container?.querySelector<HTMLElement>(".standalone-zoom-frame");
    expect(frame?.style.width).toBe("800px");
    expect(frame?.style.height).toBe("300px");
    expect(container?.querySelector<HTMLElement>(".standalone-zoom-content")?.style.transform).toContain(
      "scale(0.666",
    );
    expect(zoom.reportViewportWidth).toHaveBeenCalledWith(800);
    expect(zoom.reportContentSize).toHaveBeenCalledWith(1200, 450);

    const scroller = container?.querySelector(".preview-scroll");
    act(() => {
      scroller?.dispatchEvent(
        new WheelEvent("wheel", { ctrlKey: true, deltaY: -1, bubbles: true, cancelable: true }),
      );
    });
    expect(zoom.changeZoom).toHaveBeenCalledWith(110);

    act(() => {
      scroller?.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
    });
    expect(zoom.changeZoom).toHaveBeenCalledTimes(1);
  });
});
