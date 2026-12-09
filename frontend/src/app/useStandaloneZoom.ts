import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from "react";
import {
  VIEWER_ZOOM_DEFAULT,
  VIEWER_ZOOM_STEP,
  clampViewerZoom,
  resolveInitialZoom,
  type ViewerZoomMode,
} from "../shared/viewer-zoom";

interface ZoomState {
  key: string;
  zoom: number;
  mode: ViewerZoomMode;
  contentWidth: number;
  contentHeight: number;
  viewportWidth: number;
  initialized: boolean;
}

/** Zoom state shared by the standalone preview pane and the status bar. */
export interface StandaloneZoomController {
  enabled: boolean;
  zoom: number;
  mode: ViewerZoomMode;
  scale: number;
  frameStyle: CSSProperties | undefined;
  changeZoom(value: number): void;
  zoomIn(): void;
  zoomOut(): void;
  applyDefault(): void;
  applyFitWidth(): void;
  reportContentSize(width: number, height: number): void;
  reportViewportWidth(width: number): void;
}

function initialState(key: string): ZoomState {
  return {
    key,
    zoom: VIEWER_ZOOM_DEFAULT,
    mode: "default",
    contentWidth: 0,
    contentHeight: 0,
    viewportWidth: 0,
    initialized: false,
  };
}

/**
 * Standalone previews open at the smaller of natural size and page width.
 * Explicit zoom switches to manual mode; fit-width keeps tracking resize.
 */
export function useStandaloneZoom(key: string, enabled: boolean): StandaloneZoomController {
  const [state, setState] = useState<ZoomState>(() => initialState(key));

  // A new document starts clean; measurements from the previous one are dropped.
  useLayoutEffect(() => {
    setState((previous) => {
      if (previous.key !== key) return initialState(key);
      if (!enabled || previous.initialized) return previous;
      if (previous.contentWidth <= 0 || previous.viewportWidth <= 0) return previous;
      const initial = resolveInitialZoom(previous.contentWidth, previous.viewportWidth);
      return { ...previous, ...initial, initialized: true };
    });
  }, [key, enabled, state.contentWidth, state.viewportWidth, state.initialized]);

  // Keep fit-width mode glued to the pane size (including split dragging).
  useEffect(() => {
    if (!enabled || state.mode !== "fit-width" || state.key !== key) return;
    setState((previous) => {
      if (previous.mode !== "fit-width" || previous.contentWidth <= 0 || previous.viewportWidth <= 0) {
        return previous;
      }
      const percent = clampViewerZoom((previous.viewportWidth / previous.contentWidth) * 100);
      return percent === previous.zoom ? previous : { ...previous, zoom: percent };
    });
  }, [enabled, key, state.mode, state.contentWidth, state.viewportWidth]);

  const changeZoom = useCallback((value: number): void => {
    setState((previous) => ({ ...previous, zoom: clampViewerZoom(value), mode: "manual" }));
  }, []);

  const stepZoom = useCallback((delta: number): void => {
    setState((previous) => ({
      ...previous,
      zoom: clampViewerZoom(previous.zoom + delta),
      mode: "manual",
    }));
  }, []);

  const zoomIn = useCallback(() => stepZoom(VIEWER_ZOOM_STEP), [stepZoom]);
  const zoomOut = useCallback(() => stepZoom(-VIEWER_ZOOM_STEP), [stepZoom]);

  const applyDefault = useCallback((): void => {
    setState((previous) => ({ ...previous, zoom: VIEWER_ZOOM_DEFAULT, mode: "default" }));
  }, []);

  const applyFitWidth = useCallback((): void => {
    setState((previous) => {
      const percent =
        previous.contentWidth > 0 && previous.viewportWidth > 0
          ? clampViewerZoom((previous.viewportWidth / previous.contentWidth) * 100)
          : VIEWER_ZOOM_DEFAULT;
      return { ...previous, zoom: percent, mode: "fit-width" };
    });
  }, []);

  const reportContentSize = useCallback(
    (width: number, height: number): void => {
      setState((previous) =>
        previous.key === key && previous.contentWidth === width && previous.contentHeight === height
          ? previous
          : { ...previous, contentWidth: width, contentHeight: height },
      );
    },
    [key],
  );

  const reportViewportWidth = useCallback(
    (width: number): void => {
      setState((previous) =>
        previous.key === key && previous.viewportWidth === width
          ? previous
          : { ...previous, viewportWidth: width },
      );
    },
    [key],
  );

  const frameStyle = useMemo<CSSProperties | undefined>(() => {
    if (!enabled || state.key !== key || state.contentWidth <= 0) return undefined;
    const scale = state.zoom / 100;
    return {
      width: `${Math.round(state.contentWidth * scale)}px`,
      ...(state.contentHeight > 0 ? { height: `${Math.round(state.contentHeight * scale)}px` } : {}),
    };
  }, [enabled, key, state.key, state.zoom, state.contentWidth, state.contentHeight]);

  return {
    enabled,
    zoom: state.key === key ? state.zoom : VIEWER_ZOOM_DEFAULT,
    mode: state.key === key ? state.mode : "default",
    scale: state.zoom / 100,
    frameStyle,
    changeZoom,
    zoomIn,
    zoomOut,
    applyDefault,
    applyFitWidth,
    reportContentSize,
    reportViewportWidth,
  };
}
