import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePageZoom, type PageZoomController } from "../../src/app/usePageZoom";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function Harness({
  fileKey,
  enabled = true,
  latest,
}: {
  fileKey: string;
  enabled?: boolean;
  latest(zoom: PageZoomController): void;
}) {
  const zoom = usePageZoom(fileKey, enabled);
  useEffect(() => latest(zoom), [zoom, latest]);
  return <div data-zoom={zoom.zoom} data-mode={zoom.mode} />;
}

function mount(node: React.ReactNode): void {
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
});

function current(latest: ReturnType<typeof vi.fn>): PageZoomController {
  return latest.mock.calls.at(-1)?.[0] as PageZoomController;
}

describe("usePageZoom", () => {
  it("opens wide content at fit-width and narrow content at 100%", () => {
    const latest = vi.fn();
    mount(<Harness fileKey="a" latest={latest} />);
    let zoom = current(latest);
    act(() => {
      zoom.reportViewportWidth(800);
      zoom.reportContentSize(1600);
    });
    zoom = current(latest);
    expect(zoom.zoom).toBe(50);
    expect(zoom.mode).toBe("fit-width");

    act(() => {
      root!.render(<Harness fileKey="b" latest={latest} />);
      const next = current(latest);
      next.reportViewportWidth(800);
      next.reportContentSize(400);
    });
    zoom = current(latest);
    expect(zoom.zoom).toBe(100);
    expect(zoom.mode).toBe("default");
  });

  it("uses the iframe fit result as the initial zoom", () => {
    const latest = vi.fn();
    mount(<Harness fileKey="html" latest={latest} />);
    act(() => current(latest).reportFitResult(64.5));
    const zoom = current(latest);
    expect(zoom.zoom).toBe(65);
    expect(zoom.mode).toBe("fit-width");
  });

  it("delegates fit-width to a registered requester", () => {
    const latest = vi.fn();
    const request = vi.fn();
    mount(<Harness fileKey="html2" latest={latest} />);
    act(() => current(latest).registerFitRequester(request));
    act(() => current(latest).applyFitWidth());
    expect(request).toHaveBeenCalledOnce();
    act(() => current(latest).reportFitResult(140));
    expect(current(latest).zoom).toBe(140);
  });

  it("manual zoom clamps to the supported range and default resets to 100", () => {
    const latest = vi.fn();
    mount(<Harness fileKey="manual" latest={latest} />);
    act(() => current(latest).changeZoom(5000));
    expect(current(latest).zoom).toBe(1000);
    act(() => current(latest).applyDefault());
    expect(current(latest).zoom).toBe(100);
    expect(current(latest).mode).toBe("default");
  });
});
