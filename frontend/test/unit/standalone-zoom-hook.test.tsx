import { act, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useStandaloneZoom,
  type StandaloneZoomController,
} from "../../src/app/useStandaloneZoom";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function Harness({
  fileKey,
  contentWidth,
  viewportWidth,
  latest,
}: {
  fileKey: string;
  contentWidth: number;
  viewportWidth: number;
  latest(zoom: StandaloneZoomController): void;
}) {
  const zoom = useStandaloneZoom(fileKey, true);
  useEffect(() => {
    zoom.reportViewportWidth(viewportWidth);
    zoom.reportContentSize(contentWidth, 300);
  }, [viewportWidth, contentWidth, zoom.reportViewportWidth, zoom.reportContentSize]);
  useEffect(() => latest(zoom), [zoom, latest]);
  return <div data-zoom={zoom.zoom} data-mode={zoom.mode} />;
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
});

describe("useStandaloneZoom", () => {
  it("opens larger content at fit-width and smaller content at 100%", () => {
    const latest = vi.fn();
    mount(<Harness fileKey="a" contentWidth={1200} viewportWidth={800} latest={latest} />);
    let zoom = latest.mock.calls.at(-1)?.[0] as StandaloneZoomController;
    expect(zoom.zoom).toBe(67);
    expect(zoom.mode).toBe("fit-width");

    act(() => {
      root!.render(<Harness fileKey="b" contentWidth={400} viewportWidth={800} latest={latest} />);
    });
    zoom = latest.mock.calls.at(-1)?.[0] as StandaloneZoomController;
    expect(zoom.zoom).toBe(100);
    expect(zoom.mode).toBe("default");
  });

  it("keeps manual zoom until the file changes", () => {
    const latest = vi.fn();
    mount(<Harness fileKey="a" contentWidth={1200} viewportWidth={800} latest={latest} />);
    let zoom = latest.mock.calls.at(-1)?.[0] as StandaloneZoomController;
    act(() => zoom.changeZoom(180));
    zoom = latest.mock.calls.at(-1)?.[0] as StandaloneZoomController;
    expect(zoom.zoom).toBe(180);
    expect(zoom.mode).toBe("manual");

    act(() => {
      root!.render(<Harness fileKey="a" contentWidth={1200} viewportWidth={600} latest={latest} />);
    });
    zoom = latest.mock.calls.at(-1)?.[0] as StandaloneZoomController;
    expect(zoom.zoom).toBe(180);
  });
});
