import { describe, expect, it } from "vitest";
import { clampViewerZoom } from "../../src/app/ViewerDialog";
import {
  attachViewerExpandButton,
  jumpPdfPage,
  openViewer,
  PDF_PAGE_JUMP_EVENT,
  VIEWER_OPEN_EVENT,
} from "../../src/shared/viewer-events";

describe("viewer zoom bounds", () => {
  it("clamps to 30–1000%", () => {
    expect(clampViewerZoom(10)).toBe(30);
    expect(clampViewerZoom(2000)).toBe(1000);
    expect(clampViewerZoom(137.6)).toBe(138);
    expect(clampViewerZoom(100)).toBe(100);
  });
});

describe("viewer expand button", () => {
  it("dispatches a viewer request with resolved detail on click", () => {
    const host = document.createElement("span");
    document.body.append(host);
    const image = document.createElement("img");
    image.src = "data:image/png;base64,AAA";
    image.alt = "chart";
    host.append(image);

    const received: unknown[] = [];
    const onOpen = (event: Event): void => {
      received.push((event as CustomEvent).detail);
    };
    window.addEventListener(VIEWER_OPEN_EVENT, onOpen);

    attachViewerExpandButton(host, () => {
      const current = host.querySelector("img");
      return current ? { kind: "image", src: current.src, alt: current.alt } : null;
    });
    const button = host.querySelector("button.diagram-expand");
    expect(button).not.toBeNull();
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    window.removeEventListener(VIEWER_OPEN_EVENT, onOpen);
    expect(received).toEqual([{ kind: "image", src: image.src, alt: "chart" }]);
    host.remove();
  });

  it("does not dispatch when detail cannot be resolved", () => {
    const host = document.createElement("span");
    document.body.append(host);
    const received: unknown[] = [];
    const onOpen = (event: Event): void => {
      received.push((event as CustomEvent).detail);
    };
    window.addEventListener(VIEWER_OPEN_EVENT, onOpen);

    attachViewerExpandButton(host, () => null);
    host.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    window.removeEventListener(VIEWER_OPEN_EVENT, onOpen);
    expect(received).toHaveLength(0);
    host.remove();
  });

  it("openViewer dispatches svg payload", () => {
    const received: unknown[] = [];
    const onOpen = (event: Event): void => {
      received.push((event as CustomEvent).detail);
    };
    window.addEventListener(VIEWER_OPEN_EVENT, onOpen);
    openViewer({ kind: "svg", svg: "<svg></svg>" });
    window.removeEventListener(VIEWER_OPEN_EVENT, onOpen);
    expect(received).toEqual([{ kind: "svg", svg: "<svg></svg>" }]);
  });

  it("jumpPdfPage dispatches a 1-based page request", () => {
    const received: unknown[] = [];
    const onJump = (event: Event): void => {
      received.push((event as CustomEvent).detail);
    };
    window.addEventListener(PDF_PAGE_JUMP_EVENT, onJump);
    jumpPdfPage(7);
    window.removeEventListener(PDF_PAGE_JUMP_EVENT, onJump);
    expect(received).toEqual([7]);
  });
});
