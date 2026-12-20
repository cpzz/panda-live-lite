import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ViewerDialog } from "../../src/app/ViewerDialog";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no layout; give the viewer body a fixed visible width.
Object.defineProperty(HTMLElement.prototype, "clientWidth", {
  configurable: true,
  get(this: HTMLElement) {
    return this.classList?.contains("diagram-viewer-body") ? 800 : 0;
  },
});

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
(globalThis as typeof globalThis & { ResizeObserver?: unknown }).ResizeObserver = ResizeObserverStub;

const wideSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect width="1200" height="400"/></svg>';
const smallSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200"/></svg>';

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
});

function renderViewer(svg: string): void {
  act(() => {
    root.render(<ViewerDialog svg={svg} title="diagram" onClose={() => {}} />);
  });
}

function zoomInput(): HTMLInputElement {
  const input = host.querySelector<HTMLInputElement>(".diagram-zoom-input");
  if (!input) throw new Error("zoom input not found");
  return input;
}

describe("viewer initial fit", () => {
  it("opens a diagram wider than the viewport at fit-to-width zoom", () => {
    renderViewer(wideSvg);
    expect(zoomInput().value).toBe("67");
  });

  it("opens a diagram that fits at natural size", () => {
    renderViewer(smallSvg);
    expect(zoomInput().value).toBe("100");
  });

  it("keeps the default button at full natural size", () => {
    renderViewer(wideSvg);
    expect(zoomInput().value).toBe("67");
    const buttons = host.querySelectorAll<HTMLButtonElement>(".zoom-action-button");
    act(() => buttons[0]!.click());
    expect(zoomInput().value).toBe("100");
  });
});
