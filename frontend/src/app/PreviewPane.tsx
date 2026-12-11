import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { renderMarkdownToHtml } from "../formats/markdown/preview";
import { t } from "../i18n";
import { renderStandalonePreview } from "../render/standalone-preview";
import { createTexRenderOptions } from "../render/tex/resources";
import { extractOutline, type OutlineItem } from "../services/outline";
import { onThemeChange, resolveTheme, type AppTheme } from "../services/theme";
import type { PreviewTarget } from "../shared/preview-kind";
import { VIEWER_ZOOM_STEP } from "../shared/viewer-zoom";
import type { RecentEntry } from "../shared/session";
import { HtmlPreviewPane } from "./HtmlPreviewPane";
import { ImagePreviewPane } from "./ImagePreviewPane";
import { PreviewSearchPanel } from "./PreviewSearchPanel";
import { RenderedMarkdown } from "./RenderedMarkdown";
import type { StandaloneZoomController } from "./useStandaloneZoom";
import type { PageZoomController } from "./usePageZoom";
import { WelcomePane } from "./WelcomePane";

interface PreviewPaneProps {
  documents: Array<{ path: string; name: string }>;
  activePath: string;
  content: string;
  /** Rendered file kind; markdown keeps the full enhancement pipeline. */
  previewTarget?: PreviewTarget | null;
  mathSignature: string;
  findToken: number;
  /** Annotate block elements with source lines for split-view scrolling. */
  annotateSource: boolean;
  hidden: boolean;
  onFindDismiss(): void;
  onOpenLocalFile(href: string, fromPath: string): void;
  onOutlineChange(items: OutlineItem[]): void;
  /** Supplied by App for non-Markdown standalone previews. */
  zoom?: StandaloneZoomController;
  /** Supplied by App for Markdown/HTML/image page-wide zoom. */
  pageZoom?: PageZoomController;
  /** Welcome state data and actions; omitted in isolated unit tests. */
  recent?: RecentEntry[];
  onNewDocument?(): void;
  onOpenFile?(): void;
  onOpenFolder?(): void;
  onOpenRecent?(path: string): void;
  onRemoveRecent?(path: string): void;
  onClearRecent?(): void;
}

/** Rendered Markdown pane with a Ctrl+F find toolbar. */
export function PreviewPane({
  documents,
  activePath,
  content,
  previewTarget,
  mathSignature,
  findToken,
  annotateSource,
  hidden,
  onFindDismiss,
  onOpenLocalFile,
  onOutlineChange,
  zoom,
  pageZoom,
  recent = [],
  onNewDocument,
  onOpenFile,
  onOpenFolder,
  onOpenRecent,
  onRemoveRecent,
  onClearRecent,
}: PreviewPaneProps) {
  const [html, setHtml] = useState("");
  const [rendering, setRendering] = useState(false);
  const [theme, setTheme] = useState<AppTheme>(resolveTheme);
  const [renderError, setRenderError] = useState("");
  const [findOpen, setFindOpen] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const zoomContentRef = useRef<HTMLDivElement>(null);
  const markdownContentRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pageZoomRef = useRef(pageZoom);
  pageZoomRef.current = pageZoom;
  const handledFindRef = useRef(0);
  const scrollPositionsRef = useRef(new Map<string, number>());
  const lastPathRef = useRef(activePath);
  const lastHtmlRef = useRef(html);
  const htmlPathRef = useRef("");

  useEffect(() => onThemeChange(setTheme), []);
  // Markdown enhances diagrams in-place on theme change; standalone diagrams
  // are rendered here, so only they need to rebuild when the theme changes.
  const renderTheme = previewTarget && previewTarget.kind !== "markdown" ? theme : "light";
  const isHtml = previewTarget?.kind === "html";
  const isImage = previewTarget?.kind === "image";
  const isStandalone = Boolean(
    previewTarget &&
      previewTarget.kind !== "markdown" &&
      previewTarget.kind !== "html" &&
      previewTarget.kind !== "image",
  );
  const zoomActive = Boolean(isStandalone && zoom?.enabled);
  const pageZoomActive = Boolean(
    (previewTarget?.kind === "markdown" || isHtml || isImage) && pageZoom?.enabled,
  );

  useEffect(() => {
    if (!content) {
      htmlPathRef.current = activePath;
      setHtml("");
      setRendering(false);
      setRenderError("");
      onOutlineChange([]);
      return;
    }
    // Clear the previous document's output immediately so a new file never
    // flashes stale content while its render is in flight.
    setHtml("");
    setRendering(true);
    setRenderError("");
    let cancelled = false;
    const render = async (): Promise<string> => {
      // HTML uses an iframe session and images load binary bytes; neither is
      // rendered through the text pipeline.
      if (isHtml || isImage) return "";
      if (previewTarget && previewTarget.kind !== "markdown") {
        return renderStandalonePreview(content, previewTarget, {
          id: `standalone:${activePath}`,
          isCancelled: () => cancelled,
          tex: createTexRenderOptions(activePath),
        });
      }
      return renderMarkdownToHtml(content, { annotateSource });
    };
    void render()
      .then((output) => {
        if (cancelled) return;
        htmlPathRef.current = activePath;
        setHtml(output);
        setRendering(false);
        setRenderError("");
        onOutlineChange(
          previewTarget?.kind === "markdown" || !previewTarget ? extractOutline(output) : [],
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setRendering(false);
        setRenderError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [
    activePath,
    content,
    previewTarget,
    mathSignature,
    annotateSource,
    renderTheme,
    isHtml,
    isImage,
    onOutlineChange,
  ]);

  useEffect(() => {
    if (findToken === 0 || findToken === handledFindRef.current) return;
    handledFindRef.current = findToken;
    setFindOpen(true);
  }, [findToken]);

  // Measure the usable pane width; fit-width follows split drags and resizes.
  useLayoutEffect(() => {
    if (!zoomActive && !pageZoomActive) return;
    const scroller = previewRef.current;
    if (!scroller) return;
    const measure = (): void => {
      const style = getComputedStyle(scroller);
      const inset =
        Number.parseFloat(style.paddingLeft || "0") + Number.parseFloat(style.paddingRight || "0");
      const width = Math.max(0, scroller.clientWidth - inset);
      if (zoomActive) zoom?.reportViewportWidth(width);
      if (pageZoomActive && previewTarget?.kind === "markdown" && pageZoom) {
        // Markdown is fluid: natural and page width coincide, so the initial
        // smaller-of rule resolves to 100% without a feedback loop from zoom.
        pageZoom.reportViewportWidth(width);
        pageZoom.reportContentSize(width);
      }
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(scroller);
    return () => observer?.disconnect();
  }, [
    zoomActive,
    pageZoomActive,
    previewTarget?.kind,
    zoom?.reportViewportWidth,
    pageZoom?.reportViewportWidth,
    pageZoom?.reportContentSize,
  ]);

  // The inner node keeps its natural layout size; transform scales it visually.
  useLayoutEffect(() => {
    if (!zoomActive || !zoom || rendering || renderError) return;
    const content = zoomContentRef.current;
    if (!content) return;
    const measure = (): void => zoom.reportContentSize(content.offsetWidth, content.offsetHeight);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(content);
    return () => observer?.disconnect();
  }, [zoomActive, zoom?.reportContentSize, html, rendering, renderError]);

  // Ctrl+wheel zoom is scoped to the preview scroller. HTML binds its own
  // handler globally (including inside the cross-origin iframe).
  useEffect(() => {
    if (!zoomActive && !(pageZoomActive && !isHtml)) return;
    const scroller = previewRef.current;
    if (!scroller) return;
    const onWheel = (event: WheelEvent): void => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      const controller = zoomActive ? zoomRef.current : pageZoomRef.current;
      if (!controller) return;
      controller.changeZoom(controller.zoom + (event.deltaY < 0 ? VIEWER_ZOOM_STEP : -VIEWER_ZOOM_STEP));
    };
    scroller.addEventListener("wheel", onWheel, { passive: false });
    return () => scroller.removeEventListener("wheel", onWheel);
  }, [zoomActive, pageZoomActive, isHtml]);

  // Preview panes share one scroller. Remember each tab's offset so switching
  // back restores it; a file with no stored offset (first open) starts at 0.
  useLayoutEffect(() => {
    const scroller = previewRef.current;
    if (!scroller) return;
    const pathChanged = lastPathRef.current !== activePath;
    const htmlChanged = lastHtmlRef.current !== html;
    if (!pathChanged && !htmlChanged) return;
    // While the async render is pending, html still belongs to the previous
    // tab. Do not overwrite positions with a transient scroll offset.
    const staleHtml = htmlPathRef.current !== lastPathRef.current;
    if (pathChanged && lastPathRef.current && !staleHtml) {
      scrollPositionsRef.current.set(lastPathRef.current, scroller.scrollTop);
    }
    lastPathRef.current = activePath;
    lastHtmlRef.current = html;
    const stored = scrollPositionsRef.current.get(activePath);
    if (htmlPathRef.current === activePath || stored === undefined) {
      scroller.scrollTop = stored ?? 0;
    }
  }, [activePath, html]);

  // A closed tab loses its saved offset, so reopening it starts from the top.
  useEffect(() => {
    const open = new Set(documents.map((document) => document.path));
    for (const path of scrollPositionsRef.current.keys()) {
      if (!open.has(path)) scrollPositionsRef.current.delete(path);
    }
  }, [documents]);

  const jumpToHeading = (id: string): void => {
    const host = previewRef.current;
    if (!host) return;
    const target = [...host.querySelectorAll<HTMLElement>("[id]")].find((element) => element.id === id);
    if (!target) return;
    target.scrollIntoView({ block: "start", behavior: "smooth" });
    target.classList.add("anchor-target");
    window.setTimeout(() => target.classList.remove("anchor-target"), 900);
  };

  // Expose heading navigation to the outline tab through a small custom event.
  useEffect(() => {
    const listener = (event: Event): void => {
      const id = (event as CustomEvent<string>).detail;
      if (id) jumpToHeading(id);
    };
    window.addEventListener("panda:jump-heading", listener);
    return () => window.removeEventListener("panda:jump-heading", listener);
  }, []);

  const closeFind = (): void => {
    setFindOpen(false);
    onFindDismiss();
  };

  return (
    <section className="preview-pane" hidden={hidden}>
      {renderError && <div className="app-error">{renderError}</div>}
      {findOpen && (
        <PreviewSearchPanel
          containerRef={previewRef}
          contentKey={html}
          requestToken={findToken}
          onClose={closeFind}
        />
      )}
      <div
        className={
          activePath
            ? isHtml
              ? "preview-scroll html-preview-scroll"
              : "preview-scroll"
            : "preview-scroll empty"
        }
        ref={previewRef}
        onScroll={(event) => {
          if (activePath) scrollPositionsRef.current.set(activePath, event.currentTarget.scrollTop);
        }}
      >
        {activePath ? (
          isHtml ? (
            pageZoom ? (
              <HtmlPreviewPane path={activePath} content={content} zoom={pageZoom} />
            ) : null
          ) : isImage ? (
            pageZoom ? <ImagePreviewPane path={activePath} zoom={pageZoom} /> : null
          ) : rendering && !html && !renderError ? (
            <div className="preview-loading" role="status">
              {previewTarget?.kind === "diagram" ? t("正在渲染图表…") : `${t("加载中")}…`}
            </div>
          ) : previewTarget && previewTarget.kind !== "markdown" ? (
            zoomActive && zoom ? (
              <div className="standalone-zoom-frame" style={zoom.frameStyle}>
                <div
                  ref={zoomContentRef}
                  className="standalone-zoom-content"
                  style={{ transform: `scale(${zoom.scale})` }}
                >
                  <article
                    className="standalone-preview markdown-body"
                    data-kind={previewTarget.kind}
                    dangerouslySetInnerHTML={{ __html: html }}
                  />
                </div>
              </div>
            ) : (
              <article
                className="standalone-preview markdown-body"
                data-kind={previewTarget.kind}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            )
          ) : pageZoomActive && pageZoom ? (
            <div
              ref={markdownContentRef}
              className="page-zoom-content"
              style={{ zoom: pageZoom.scale }}
            >
              <RenderedMarkdown
                html={html}
                filePath={activePath}
                onOpenLocalFile={(href) => onOpenLocalFile(href, activePath)}
              />
            </div>
          ) : (
            <RenderedMarkdown
              html={html}
              filePath={activePath}
              onOpenLocalFile={(href) => onOpenLocalFile(href, activePath)}
            />
          )
        ) : (
          <WelcomePane
            recent={recent}
            onNewDocument={() => onNewDocument?.()}
            onOpenFile={() => onOpenFile?.()}
            onOpenFolder={() => onOpenFolder?.()}
            onOpenRecent={(path) => onOpenRecent?.(path)}
            onRemoveRecent={(path) => onRemoveRecent?.(path)}
            onClearRecent={() => onClearRecent?.()}
          />
        )}
      </div>
    </section>
  );
}

/** Helper used by the sidebar outline to jump in the preview pane. */
export function jumpToActiveHeading(id: string): void {
  window.dispatchEvent(new CustomEvent("panda:jump-heading", { detail: id }));
}
