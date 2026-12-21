import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import type { OutlineItem } from "../formats/outline";
import { t } from "../i18n";
import { buildPdfOutline } from "../services/pdf-outline";
import { onThemeChange, resolveTheme, type AppTheme } from "../services/theme";
import { installBridge } from "../shared/bridge";
import { PDF_PAGE_JUMP_EVENT } from "../shared/viewer-events";
import { Icon } from "./icons";

const PAGE_MAX_WIDTH = 820;
const ZOOM_MIN = 50;
const ZOOM_MAX = 300;
const ZOOM_STEP = 10;

interface PageSlot {
  pageNumber: number;
  ratio: number;
}

interface PdfPreviewProps {
  path: string;
  mtimeMs: number;
  /** Reported PDF bookmarks; App owns the sidebar outline state. */
  onOutline(items: OutlineItem[]): void;
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function clampZoom(value: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value / ZOOM_STEP) * ZOOM_STEP));
}

/** Read-only PDF preview with page navigation, zoom and bookmark reporting. */
export function PdfPreview({ path, mtimeMs, onOutline }: PdfPreviewProps) {
  const bridge = installBridge();
  const [data, setData] = useState<Uint8Array | null>(null);
  const [error, setError] = useState("");
  const [slots, setSlots] = useState<PageSlot[]>([]);
  const [zoom, setZoom] = useState(100);
  const [baseWidth, setBaseWidth] = useState(PAGE_MAX_WIDTH);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [continuous, setContinuous] = useState(false);
  const [theme, setTheme] = useState<AppTheme>(resolveTheme);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const documentRef = useRef<PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<ReturnType<typeof import("pdfjs-dist")["getDocument"]> | null>(null);
  const onOutlineRef = useRef(onOutline);
  onOutlineRef.current = onOutline;

  useEffect(() => onThemeChange(setTheme), []);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError("");
    void bridge.fs
      .readBase64(path)
      .then((file) => {
        if (cancelled) return;
        setData(base64ToBytes(file.data));
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : String(reason));
        onOutlineRef.current([]);
      });
    return () => {
      cancelled = true;
    };
  }, [bridge, path, mtimeMs]);

  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    setSlots([]);
    setError("");
    setCurrentPage(1);
    setPageInput("1");

    const load = async (): Promise<void> => {
      const [pdfjs, workerModule] = await Promise.all([
        import("pdfjs-dist"),
        import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
      const task = pdfjs.getDocument({
        data: new Uint8Array(data),
        cMapUrl: "/pdfjs/cmaps/",
        cMapPacked: true,
      });
      loadingTaskRef.current = task;
      const pdf = await task.promise;
      if (cancelled) {
        void task.destroy();
        return;
      }
      documentRef.current = pdf;

      const dimensions: PageSlot[] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1 });
        dimensions.push({ pageNumber, ratio: viewport.height / viewport.width });
        if (cancelled) {
          void task.destroy();
          return;
        }
      }
      setSlots(dimensions);
      const bookmarks = await buildPdfOutline(pdf as unknown as Parameters<typeof buildPdfOutline>[0]);
      if (!cancelled) onOutlineRef.current(bookmarks);
    };

    void load().catch((reason: unknown) => {
      if (cancelled) return;
      setError(reason instanceof Error ? reason.message : String(reason));
      onOutlineRef.current([]);
    });

    return () => {
      cancelled = true;
      void documentRef.current?.cleanup();
      void loadingTaskRef.current?.destroy();
      documentRef.current = null;
      loadingTaskRef.current = null;
    };
  }, [data]);

  useEffect(() => {
    const host = scrollRef.current;
    if (!host) return;
    const measure = (): void => {
      const style = window.getComputedStyle(host);
      const available =
        host.clientWidth -
        Number.parseFloat(style.paddingLeft || "0") -
        Number.parseFloat(style.paddingRight || "0");
      const width = Math.round(available > 0 ? Math.min(available, PAGE_MAX_WIDTH) : PAGE_MAX_WIDTH);
      setBaseWidth((previous) => (previous === width ? previous : width));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(host);
    return () => observer?.disconnect();
  }, []);

  useEffect(() => {
    const host = pagesRef.current;
    const pdf = documentRef.current;
    if (!host || !pdf || slots.length === 0) return;
    let cancelled = false;
    const tasks = new Set<RenderTask>();

    const renderPage = async (target: HTMLElement): Promise<void> => {
      if (target.dataset.rendered) return;
      const pageNumber = Number(target.dataset.page);
      if (!pageNumber) return;
      target.dataset.rendered = "1";
      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;
      target.querySelector(".pdf-page-canvas")?.remove();
      target.querySelector(".pdf-text-layer")?.remove();
      const baseViewport = page.getViewport({ scale: 1 });
      const width = Math.round((target.clientWidth || PAGE_MAX_WIDTH) * (zoom / 100));
      const pixelRatio = Math.max(window.devicePixelRatio || 1, 2);
      const scale = (width / baseViewport.width) * pixelRatio;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.className = "pdf-page-canvas";
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = "100%";
      canvas.style.display = "block";
      canvas.setAttribute("aria-label", t("第 {0} 页", String(pageNumber)));
      const context = canvas.getContext("2d");
      if (!context) return;
      const task = page.render({ canvasContext: context, viewport, canvas });
      tasks.add(task);
      try {
        await task.promise;
      } catch (reason) {
        if (!cancelled) {
          target.dataset.rendered = "";
          console.warn("PDF page render failed", reason);
        }
        return;
      } finally {
        tasks.delete(task);
      }
      if (cancelled) return;
      target.appendChild(canvas);

      const textLayer = document.createElement("div");
      textLayer.className = "pdf-text-layer";
      target.appendChild(textLayer);
      const cssScale = (target.clientWidth || PAGE_MAX_WIDTH) / baseViewport.width;
      textLayer.style.setProperty("--total-scale-factor", String(cssScale));
      try {
        const { TextLayer } = await import("pdfjs-dist");
        const layer = new TextLayer({
          textContentSource: page.streamTextContent(),
          container: textLayer,
          viewport: page.getViewport({ scale: cssScale }),
        });
        await layer.render();
      } catch (reason) {
        if (!cancelled) console.warn("PDF text layer render failed", reason);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target as HTMLElement;
          observer.unobserve(target);
          void renderPage(target);
        }
      },
      { root: scrollRef.current, rootMargin: "600px 0px" },
    );
    for (const slot of host.children) {
      const target = slot as HTMLElement;
      if (!target.dataset.page) continue;
      target.dataset.rendered = "";
      observer.observe(target);
    }

    return () => {
      cancelled = true;
      observer.disconnect();
      for (const task of tasks) task.cancel();
      tasks.clear();
    };
  }, [slots, zoom, baseWidth, continuous, continuous ? 0 : currentPage]);

  // Continuous mode follows the page at the top of the viewport without
  // rebuilding render tasks on every scroll event.
  useEffect(() => {
    if (!continuous || slots.length === 0) return;
    const scroller = scrollRef.current;
    const host = pagesRef.current;
    if (!scroller || !host) return;
    const sync = (): void => {
      const top = scroller.getBoundingClientRect().top;
      let page = 1;
      for (const child of host.children) {
        const element = child as HTMLElement;
        const value = Number(element.dataset.page);
        if (!value) continue;
        if (element.getBoundingClientRect().top - top <= 96) page = value;
        else break;
      }
      setCurrentPage((previous) => (previous === page ? previous : page));
      setPageInput((previous) => (previous === String(page) ? previous : String(page)));
    };
    scroller.addEventListener("scroll", sync, { passive: true });
    sync();
    return () => scroller.removeEventListener("scroll", sync);
  }, [continuous, slots.length]);

  const goToPage = useCallback(
    (raw: string): void => {
      const target = Number.parseInt(raw, 10);
      if (!Number.isFinite(target)) return;
      const bounded = Math.min(Math.max(1, target), Math.max(1, slots.length));
      setPageInput(String(bounded));
      setCurrentPage(bounded);
      if (!continuous) {
        scrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
        return;
      }
      pagesRef.current
        ?.querySelector<HTMLElement>(`[data-page="${bounded}"]`)
        ?.scrollIntoView({ block: "start", behavior: "auto" });
    },
    [continuous, slots.length],
  );

  useEffect(() => {
    const listener = (event: Event): void => {
      const page = (event as CustomEvent<number>).detail;
      if (typeof page === "number") goToPage(String(page));
    };
    window.addEventListener(PDF_PAGE_JUMP_EVENT, listener);
    return () => window.removeEventListener(PDF_PAGE_JUMP_EVENT, listener);
  }, [goToPage]);

  const visibleSlots = continuous ? slots : slots.filter((slot) => slot.pageNumber === currentPage);
  const total = slots.length;

  if (error) {
    return (
      <div className="pdf-viewer">
        <div className="app-error">{t("PDF 加载失败：{0}", error)}</div>
      </div>
    );
  }

  return (
    <div className="pdf-stack">
      {total > 0 && (
        <div className="zoom-toolbar pdf-toolbar">
          <button
            type="button"
            className="icon-button"
            aria-label={t("连续模式")}
            title={t("连续模式")}
            disabled={continuous}
            onClick={() => setContinuous(true)}
          >
            <Icon name="list" size={14} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={t("单页模式")}
            title={t("单页模式")}
            disabled={!continuous}
            onClick={() => setContinuous(false)}
          >
            <Icon name="file" size={14} />
          </button>
          <span className="pdf-page-jump">
            <button
              type="button"
              className="icon-button"
              aria-label={t("上一页")}
              title={t("上一页")}
              disabled={currentPage <= 1}
              onClick={() => goToPage(String(currentPage - 1))}
            >
              <Icon name="chevron-left" size={14} />
            </button>
            <input
              type="number"
              min={1}
              max={total}
              value={pageInput}
              aria-label={t("跳转到页")}
              onChange={(event) => setPageInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") goToPage(pageInput);
              }}
              onBlur={() => goToPage(pageInput)}
            />
            <span>/ {total} {t("页")}</span>
            <button
              type="button"
              className="icon-button"
              aria-label={t("下一页")}
              title={t("下一页")}
              disabled={currentPage >= total}
              onClick={() => goToPage(String(currentPage + 1))}
            >
              <Icon name="chevron-right" size={14} />
            </button>
          </span>
          <span className="pdf-zoom-controls">
            <button
              type="button"
              className="icon-button"
              aria-label={t("缩小")}
              title={t("缩小")}
              onClick={() => setZoom((previous) => clampZoom(previous - ZOOM_STEP))}
            >
              <Icon name="zoom-out" size={14} />
            </button>
            <input
              type="number"
              min={ZOOM_MIN}
              max={ZOOM_MAX}
              step={ZOOM_STEP}
              value={zoom}
              aria-label={t("页面缩放")}
              onChange={(event) => setZoom(clampZoom(Number(event.target.value) || 100))}
            />
            <button
              type="button"
              className="icon-button"
              aria-label={t("放大")}
              title={t("放大")}
              onClick={() => setZoom((previous) => clampZoom(previous + ZOOM_STEP))}
            >
              <Icon name="zoom-in" size={14} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={t("适合宽度")}
              title={t("适合宽度")}
              onClick={() => setZoom(100)}
            >
              <Icon name="fit-width" size={14} />
            </button>
          </span>
        </div>
      )}
      <div className={`pdf-viewer${theme === "dark" ? " pdf-invert" : ""}`} ref={scrollRef}>
        {!data || total === 0 ? (
          <div className="preview-loading" role="status">{t("正在加载 PDF…")}</div>
        ) : (
          <div className="pdf-pages" ref={pagesRef} style={{ width: baseWidth, zoom: zoom / 100 }}>
            {visibleSlots.map((slot) => (
              <div
                key={slot.pageNumber}
                className="pdf-page"
                data-page={slot.pageNumber}
                style={{ aspectRatio: `${1 / slot.ratio}` }}
              >
                <span className="pdf-page-label">{slot.pageNumber}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
