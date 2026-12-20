import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { t } from "../i18n";
import { svgNaturalWidth } from "../render/diagram/sanitize";
import {
  VIEWER_ZOOM_DEFAULT as ZOOM_DEFAULT,
  VIEWER_ZOOM_MAX as ZOOM_MAX,
  VIEWER_ZOOM_MIN as ZOOM_MIN,
  VIEWER_ZOOM_STEP as ZOOM_STEP,
  clampViewerZoom,
  resolveInitialZoom,
  type ViewerZoomMode as ZoomMode,
} from "../shared/viewer-zoom";
import { Icon } from "./icons";

export { clampViewerZoom };

/** Fit content width into viewport (minus padding), clamped to the zoom range. */
function zoomToFitWidth(viewport: HTMLElement | null, baseWidth: number): number | null {
  if (!viewport || !(baseWidth > 0)) return null;
  const style = getComputedStyle(viewport);
  const available =
    viewport.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
  if (!(available > 0)) return null;
  return clampViewerZoom((available / baseWidth) * 100);
}

export interface ViewerDialogProps {
  /** Sanitized SVG string (diagram), mutually exclusive with imageSrc. */
  svg?: string;
  /** Inline image src, mutually exclusive with svg. */
  imageSrc?: string;
  /** Alt text for images; falls back to the title. */
  imageAlt?: string;
  title: string;
  onClose(): void;
}

/**
 * Enlarged viewer dialog shared by inline images and diagram SVGs. Supports
 * 30–1000% zoom, Ctrl+/-/0 and Ctrl+wheel, drag panning (double-click reset),
 * fit-to-width with viewport resize, and Escape to close.
 */
export function ViewerDialog({ svg, imageSrc, imageAlt, title, onClose }: ViewerDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(ZOOM_DEFAULT);
  const [mode, setMode] = useState<ZoomMode>("default");
  const [imageNaturalWidth, setImageNaturalWidth] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [maximized, setMaximized] = useState(true);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; baseX: number; baseY: number } | null>(null);
  const initialFitDoneRef = useRef(false);
  const contentKey = imageSrc ?? svg ?? "";
  const natural = useMemo(
    () => (imageSrc ? imageNaturalWidth : svgNaturalWidth(svg ?? "")),
    [imageSrc, svg, imageNaturalWidth],
  );

  const baseWidth = useCallback((): number => {
    if (natural > 0) return natural;
    const content = contentRef.current;
    if (!content) return 0;
    const visual = content.getBoundingClientRect().width;
    const currentZoom = zoom / 100;
    return visual > 0 && currentZoom > 0 ? visual / currentZoom : 0;
  }, [natural, zoom]);

  const changeZoom = useCallback((value: number): void => {
    setOffset({ x: 0, y: 0 });
    setMode("manual");
    setZoom(clampViewerZoom(value));
  }, []);

  const applyDefault = useCallback((): void => {
    setOffset({ x: 0, y: 0 });
    setMode("default");
    setZoom(ZOOM_DEFAULT);
  }, []);

  const applyFitWidth = useCallback((): void => {
    setOffset({ x: 0, y: 0 });
    const percent = zoomToFitWidth(bodyRef.current, baseWidth());
    setZoom(percent ?? ZOOM_DEFAULT);
    setMode("fit-width");
  }, [baseWidth]);

  // Ctrl +/-/0 and Ctrl+wheel, captured so the underlying preview does not
  // also react. Escape closes the dialog.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key;
      if (key === "=" || key === "+") {
        event.preventDefault();
        event.stopPropagation();
        changeZoom(zoom + ZOOM_STEP);
      } else if (key === "-" || key === "_") {
        event.preventDefault();
        event.stopPropagation();
        changeZoom(zoom - ZOOM_STEP);
      } else if (key === "0") {
        event.preventDefault();
        event.stopPropagation();
        applyDefault();
      }
    };
    const onWheel = (event: WheelEvent): void => {
      if (!(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      event.stopPropagation();
      changeZoom(zoom + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP));
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("wheel", onWheel, true);
    };
  }, [zoom, changeZoom, applyDefault, onClose]);

  // Re-fit on viewport changes while in fit-width mode; stop after manual zoom.
  useEffect(() => {
    if (mode !== "fit-width") return;
    const viewport = bodyRef.current;
    if (!viewport) return;
    let frame = 0;
    const schedule = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const percent = zoomToFitWidth(viewport, baseWidth());
        if (percent !== null) setZoom(percent);
      });
    };
    schedule();
    const observer = new ResizeObserver(schedule);
    observer.observe(viewport);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [mode, contentKey, baseWidth]);

  // Focus the dialog so keyboard shortcuts work immediately.
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  // On open, fit the content into the viewport when its natural width is
  // larger, i.e. min(natural width, viewport width). Images report their
  // natural width on load, so this runs once that value becomes available.
  // The "default" button still restores full natural size on demand.
  useEffect(() => {
    if (initialFitDoneRef.current || !(natural > 0)) return;
    const viewport = bodyRef.current;
    if (!viewport) return;
    const style = getComputedStyle(viewport);
    const padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
    const available = viewport.clientWidth - padding;
    if (!(available > 0)) return;
    initialFitDoneRef.current = true;
    const initial = resolveInitialZoom(natural, available);
    setZoom(initial.zoom);
    setMode(initial.mode);
  }, [natural]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseX: offset.x,
      baseY: offset.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setOffset({ x: drag.baseX + event.clientX - drag.startX, y: drag.baseY + event.clientY - drag.startY });
  };
  const endDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const [input, setInput] = useState(String(zoom));
  useEffect(() => setInput(String(zoom)), [zoom]);
  const commitInput = (): void => {
    const parsed = Number(input);
    if (input.trim() !== "" && Number.isFinite(parsed)) changeZoom(parsed);
    else setInput(String(zoom));
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className={`modal diagram-viewer-modal${maximized ? " maximized" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={imageSrc ? t("图片查看") : t("图表查看")}
        tabIndex={-1}
        style={maximized ? { width: "100vw", height: "100vh", maxHeight: "100vh" } : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-header">
          <h2>{title || (imageSrc ? t("图片") : t("图表"))}</h2>
          <span className="diagram-viewer-esc-hint">{t("按Esc键返回")}</span>
          <div className="modal-header-actions">
            <button
              type="button"
              className="icon-button"
              onClick={() => setMaximized((value) => !value)}
              aria-label={maximized ? t("还原") : t("最大化")}
              title={maximized ? t("还原") : t("最大化")}
            >
              <Icon name={maximized ? "minimize" : "maximize"} />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label={t("关闭")}
              title={t("关闭")}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        </header>
        <div className="zoom-toolbar diagram-viewer-toolbar">
          <div className="diagram-zoom-primary">
            <span className="diagram-zoom-value">
              <input
                type="number"
                className="diagram-zoom-input"
                min={ZOOM_MIN}
                max={ZOOM_MAX}
                value={input}
                aria-label={imageSrc ? t("图片缩放") : t("图表缩放")}
                onChange={(event) => setInput(event.target.value)}
                onBlur={commitInput}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    commitInput();
                  }
                }}
              />
              <span className="diagram-zoom-label">%</span>
            </span>
            <input
              type="range"
              className="diagram-zoom-range"
              min={ZOOM_MIN}
              max={ZOOM_MAX}
              step={ZOOM_STEP}
              value={zoom}
              aria-label={imageSrc ? t("图片缩放") : t("图表缩放")}
              onChange={(event) => changeZoom(Number(event.target.value))}
            />
            <button
              type="button"
              className="icon-button zoom-step-button"
              aria-label={t("缩小")}
              title={t("缩小")}
              disabled={zoom <= ZOOM_MIN}
              onClick={() => changeZoom(zoom - ZOOM_STEP)}
            >
              <Icon name="zoom-out" />
            </button>
            <button
              type="button"
              className="icon-button zoom-step-button"
              aria-label={t("放大")}
              title={t("放大")}
              disabled={zoom >= ZOOM_MAX}
              onClick={() => changeZoom(zoom + ZOOM_STEP)}
            >
              <Icon name="zoom-in" />
            </button>
          </div>
          <div className="diagram-zoom-actions">
            <button
              type="button"
              className="icon-button zoom-action-button"
              aria-label={t("默认显示")}
              title={t("默认显示")}
              disabled={mode === "default"}
              onClick={applyDefault}
            >
              <Icon name="default-view" />
            </button>
            <button
              type="button"
              className="icon-button zoom-action-button"
              aria-label={t("页宽显示")}
              title={t("页宽显示")}
              disabled={mode === "fit-width"}
              onClick={applyFitWidth}
            >
              <Icon name="fit-width" />
            </button>
          </div>
        </div>
        <div className="diagram-viewer-body" ref={bodyRef}>
          <div
            ref={contentRef}
            className={`diagram-viewer-sizing${dragging ? " dragging" : ""}`}
            style={{
              ...(natural > 0 ? { width: `${Math.round((natural * zoom) / 100)}px` } : undefined),
              transform: `translate(${offset.x}px, ${offset.y}px)`,
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={() => setOffset({ x: 0, y: 0 })}
          >
            {imageSrc ? (
              <img
                src={imageSrc}
                alt={imageAlt || title || t("图片")}
                draggable={false}
                onLoad={(event) => setImageNaturalWidth(event.currentTarget.naturalWidth)}
              />
            ) : (
              <div dangerouslySetInnerHTML={{ __html: svg ?? "" }} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
