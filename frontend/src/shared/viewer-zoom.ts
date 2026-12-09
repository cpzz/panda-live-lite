/** Zoom limits shared by the enlarged viewer and standalone preview files. */
export const VIEWER_ZOOM_MIN = 30;
export const VIEWER_ZOOM_MAX = 1000;
export const VIEWER_ZOOM_DEFAULT = 100;
export const VIEWER_ZOOM_STEP = 10;

export type ViewerZoomMode = "default" | "fit-width" | "manual";

export function clampViewerZoom(value: number): number {
  if (!Number.isFinite(value)) return VIEWER_ZOOM_DEFAULT;
  return Math.min(VIEWER_ZOOM_MAX, Math.max(VIEWER_ZOOM_MIN, Math.round(value)));
}

/** Default view is natural size; fit-to-width scales it into the viewport. */
export function resolveInitialZoom(
  contentWidth: number,
  viewportWidth: number,
): { zoom: number; mode: ViewerZoomMode } {
  if (!(contentWidth > 0) || !(viewportWidth > 0)) {
    return { zoom: VIEWER_ZOOM_DEFAULT, mode: "default" };
  }
  if (contentWidth <= viewportWidth) {
    return { zoom: VIEWER_ZOOM_DEFAULT, mode: "default" };
  }
  return {
    zoom: clampViewerZoom((viewportWidth / contentWidth) * 100),
    mode: "fit-width",
  };
}
