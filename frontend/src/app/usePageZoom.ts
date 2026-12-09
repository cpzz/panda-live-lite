import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  VIEWER_ZOOM_DEFAULT,
  VIEWER_ZOOM_STEP,
  clampViewerZoom,
  resolveInitialZoom,
  type ViewerZoomMode,
} from "../shared/viewer-zoom";

interface PageZoomState {
  key: string;
  zoom: number;
  mode: ViewerZoomMode;
  contentWidth: number;
  viewportWidth: number;
  /** Fit percentage measured by an HTML iframe; overrides local measurement. */
  externalFit: number | null;
  initialized: boolean;
}

/** Page-level zoom controller: CSS zoom for Markdown, images and HTML pages. */
export interface PageZoomController {
  enabled: boolean;
  zoom: number;
  mode: ViewerZoomMode;
  scale: number;
  changeZoom(value: number): void;
  zoomIn(): void;
  zoomOut(): void;
  applyDefault(): void;
  applyFitWidth(): void;
  reportContentSize(width: number): void;
  reportViewportWidth(width: number): void;
  /** Called with the fit percentage measured inside an HTML preview iframe. */
  reportFitResult(percent: number): void;
  /** Register a callback that asks the HTML iframe to measure fit width. */
  registerFitRequester(request: (() => void) | null): void;
}

function initialState(key: string): PageZoomState {
  return {
    key,
    zoom: VIEWER_ZOOM_DEFAULT,
    mode: "default",
    contentWidth: 0,
    viewportWidth: 0,
    externalFit: null,
    initialized: false,
  };
}

/**
 * Page zoom starts at the smaller of natural size and page width. HTML reports
 * its fit percentage from inside the iframe; other pages report measured sizes.
 */
export function usePageZoom(key: string, enabled: boolean): PageZoomController {
  const [state, setState] = useState<PageZoomState>(() => initialState(key));
  const fitRequesterRef = useRef<(() => void) | null>(null);

  // A new document starts clean; the first measurement initializes its zoom.
  useLayoutEffect(() => {
    setState((previous) => {
      if (previous.key !== key) return initialState(key);
      if (!enabled || previous.initialized) return previous;
      if (previous.externalFit !== null) {
        const fit = clampViewerZoom(previous.externalFit);
        return {
          ...previous,
          zoom: Math.min(VIEWER_ZOOM_DEFAULT, fit),
          mode: fit < VIEWER_ZOOM_DEFAULT ? "fit-width" : "default",
          initialized: true,
        };
      }
      if (previous.contentWidth <= 0 || previous.viewportWidth <= 0) return previous;
      return {
        ...previous,
        ...resolveInitialZoom(previous.contentWidth, previous.viewportWidth),
        initialized: true,
      };
    });
  }, [key, enabled, state.contentWidth, state.viewportWidth, state.externalFit, state.initialized]);

  // Keep locally-measured fit-width glued to the pane size (split drags/resizes).
  useEffect(() => {
    if (!enabled || state.mode !== "fit-width" || state.key !== key || state.externalFit !== null) return;
    setState((previous) => {
      if (previous.mode !== "fit-width" || previous.contentWidth <= 0 || previous.viewportWidth <= 0) {
        return previous;
      }
      const percent = clampViewerZoom((previous.viewportWidth / previous.contentWidth) * 100);
      return percent === previous.zoom ? previous : { ...previous, zoom: percent };
    });
  }, [enabled, key, state.mode, state.contentWidth, state.viewportWidth, state.externalFit]);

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
    if (fitRequesterRef.current) {
      setState((previous) => ({ ...previous, mode: "fit-width" }));
      fitRequesterRef.current();
      return;
    }
    setState((previous) => {
      const percent =
        previous.contentWidth > 0 && previous.viewportWidth > 0
          ? clampViewerZoom((previous.viewportWidth / previous.contentWidth) * 100)
          : VIEWER_ZOOM_DEFAULT;
      return { ...previous, zoom: percent, mode: "fit-width" };
    });
  }, []);

  const reportContentSize = useCallback(
    (width: number): void => {
      setState((previous) =>
        previous.key === key && previous.contentWidth === width
          ? previous
          : { ...previous, contentWidth: width },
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

  const reportFitResult = useCallback(
    (percent: number): void => {
      const fit = clampViewerZoom(percent);
      setState((previous) => {
        if (previous.key !== key) return previous;
        // An explicit fit-width request (button, resize, or frame load) always
        // applies the measured value, even when this is the first measurement.
        if (previous.mode === "fit-width") {
          if (previous.zoom === fit && previous.externalFit === fit && previous.initialized) {
            return previous;
          }
          return { ...previous, zoom: fit, externalFit: fit, initialized: true };
        }
        if (!previous.initialized) {
          return {
            ...previous,
            zoom: Math.min(VIEWER_ZOOM_DEFAULT, fit),
            mode: fit < VIEWER_ZOOM_DEFAULT ? "fit-width" : "default",
            externalFit: fit,
            initialized: true,
          };
        }
        return { ...previous, externalFit: fit };
      });
    },
    [key],
  );

  const registerFitRequester = useCallback((request: (() => void) | null): void => {
    fitRequesterRef.current = request;
  }, []);

  return {
    enabled,
    zoom: state.key === key ? state.zoom : VIEWER_ZOOM_DEFAULT,
    mode: state.key === key ? state.mode : "default",
    scale: state.zoom / 100,
    changeZoom,
    zoomIn,
    zoomOut,
    applyDefault,
    applyFitWidth,
    reportContentSize,
    reportViewportWidth,
    reportFitResult,
    registerFitRequester,
  };
}
