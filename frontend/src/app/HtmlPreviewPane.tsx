import { useCallback, useEffect, useRef, useState } from "react";
import { installBridge } from "../shared/bridge";
import {
  MSG_HTML_APPLY,
  MSG_HTML_FIT_REQUEST,
  MSG_HTML_FIT_RESULT,
  MSG_HTML_GESTURE,
  MSG_HTML_NAVIGATE,
  MSG_HTML_READY,
  MSG_HTML_THEME,
  type HtmlZoomGesture,
} from "../shared/html-preview-protocol";
import { VIEWER_ZOOM_STEP } from "../shared/viewer-zoom";
import { onThemeChange, resolveTheme, type AppTheme } from "../services/theme";
import { t } from "../i18n";
import type { PageZoomController } from "./usePageZoom";

interface HtmlPreviewPaneProps {
  path: string;
  /** In-memory editor content, including unsaved edits. */
  content: string;
  zoom: PageZoomController;
  /** False while the preview pane is hidden; suspends global wheel/shortcut zoom. */
  active: boolean;
}

/** Render a full HTML document in a sandboxed iframe served by a local HTTP session. */
export function HtmlPreviewPane({ path, content, zoom, active }: HtmlPreviewPaneProps) {
  const bridge = installBridge();
  const [session, setSession] = useState<{ id: string; url: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const sessionIdRef = useRef("");
  const syncedContentRef = useRef(content);
  const zoomRef = useRef(zoom);
  const revisionRef = useRef(revision);
  const [theme, setTheme] = useState<AppTheme>(() => resolveTheme());
  const themeRef = useRef(theme);
  zoomRef.current = zoom;
  revisionRef.current = revision;
  themeRef.current = theme;

  useEffect(() => onThemeChange(setTheme), []);

  // Open one loopback session per document; close it when the pane changes file
  // or unmounts so no listener ports leak.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setSession(null);
    syncedContentRef.current = content;
    void bridge.html
      .openSession(path, content)
      .then((result) => {
        if (cancelled) {
          void bridge.html.closeSession(result.id).catch(() => undefined);
          return;
        }
        sessionIdRef.current = result.id;
        setSession(result);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setLoading(false);
        setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      cancelled = true;
      const id = sessionIdRef.current;
      sessionIdRef.current = "";
      if (id) void bridge.html.closeSession(id).catch(() => undefined);
    };
    // Content changes are applied by the effect below, not by reopening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, bridge]);

  // Push editor changes into the in-memory document and reload the iframe.
  useEffect(() => {
    if (!session || content === syncedContentRef.current) return;
    const timer = window.setTimeout(() => {
      const id = session.id;
      void bridge.html
        .updateSession(id, content)
        .then(() => {
          if (sessionIdRef.current !== id) return;
          syncedContentRef.current = content;
          setLoading(true);
          setRevision((value) => value + 1);
        })
        .catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [content, session, bridge]);

  const postToFrame = useCallback((message: unknown): void => {
    try {
      frameRef.current?.contentWindow?.postMessage(message, "*");
    } catch {
      // A detached frame simply drops the message.
    }
  }, []);

  const applyZoom = useCallback(
    (controller: PageZoomController): void => {
      postToFrame({ type: MSG_HTML_APPLY, zoom: controller.zoom });
    },
    [postToFrame],
  );

  // Parent holds zoom as the single source of truth; every frame load replays it.
  const zoomValue = zoom.zoom;
  const zoomMode = zoom.mode;
  useEffect(() => {
    if (!session) return;
    if (zoomMode === "fit-width") postToFrame({ type: MSG_HTML_FIT_REQUEST });
    else postToFrame({ type: MSG_HTML_APPLY, zoom: zoomValue });
  }, [session, revision, zoomValue, zoomMode, postToFrame]);

  // Replay the current app theme on each load and on theme changes. Documents
  // with data-theme styles follow; others ignore the attribute.
  useEffect(() => {
    if (!session) return;
    postToFrame({ type: MSG_HTML_THEME, theme });
  }, [session, revision, theme, postToFrame]);

  // The fit-width button delegates measurement to the injected iframe script.
  useEffect(() => {
    zoom.registerFitRequester(() => postToFrame({ type: MSG_HTML_FIT_REQUEST }));
    return () => zoom.registerFitRequester(null);
  }, [zoom, postToFrame]);

  // Messages come only from this iframe; accept the documented types only.
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { type?: string; action?: HtmlZoomGesture; zoom?: number; href?: string } | null;
      if (!data || typeof data !== "object") return;
      if (data.type === MSG_HTML_READY) {
        setLoading(false);
        const controller = zoomRef.current;
        if (controller.mode === "fit-width") postToFrame({ type: MSG_HTML_FIT_REQUEST });
        else applyZoom(controller);
        postToFrame({ type: MSG_HTML_THEME, theme: themeRef.current });
      } else if (data.type === MSG_HTML_GESTURE) {
        const controller = zoomRef.current;
        if (data.action === "reset") controller.applyDefault();
        else if (data.action === "in") controller.changeZoom(controller.zoom + VIEWER_ZOOM_STEP);
        else if (data.action === "out") controller.changeZoom(controller.zoom - VIEWER_ZOOM_STEP);
      } else if (data.type === MSG_HTML_FIT_RESULT && typeof data.zoom === "number") {
        zoomRef.current.reportFitResult(data.zoom);
      } else if (data.type === MSG_HTML_NAVIGATE && typeof data.href === "string") {
        void bridge.shell.openExternal(data.href).catch(() => undefined);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [applyZoom, postToFrame, bridge]);

  // Parent-side shortcuts and Ctrl+wheel mirror the iframe's own gestures.
  // Suspended while hidden so source/diff wheel zoom is not double-handled.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      const controller = zoomRef.current;
      const key = event.key;
      if (key === "=" || key === "+") {
        event.preventDefault();
        controller.zoomIn();
      } else if (key === "-" || key === "_") {
        event.preventDefault();
        controller.zoomOut();
      } else if (key === "0") {
        event.preventDefault();
        controller.applyDefault();
      }
    };
    const onWheel = (event: WheelEvent): void => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      const controller = zoomRef.current;
      controller.changeZoom(controller.zoom + (event.deltaY < 0 ? VIEWER_ZOOM_STEP : -VIEWER_ZOOM_STEP));
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onWheel);
    };
  }, [active]);

  return (
    <div className="html-preview-host">
      {session ? (
        <iframe
          ref={frameRef}
          className="html-preview-frame"
          title={t("HTML 预览")}
          sandbox="allow-scripts allow-same-origin allow-forms"
          src={`${session.url}?rev=${revision}`}
          onLoad={() => {
            if (revisionRef.current === revision) setLoading(false);
          }}
        />
      ) : null}
      {loading && !error ? (
        <div className="preview-loading" role="status">
          {t("正在加载 HTML…")}
        </div>
      ) : null}
      {error ? <div className="app-error">{error}</div> : null}
    </div>
  );
}
