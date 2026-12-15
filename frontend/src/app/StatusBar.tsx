import { useEffect, useState } from "react";
import { localeTag, t } from "../i18n";
import type { FileStat } from "../shared/bridge";
import { isUntitledPath } from "../shared/untitled";
import { VIEWER_ZOOM_MAX, VIEWER_ZOOM_MIN, type ViewerZoomMode } from "../shared/viewer-zoom";
import { Icon } from "./icons";
import type { OpenDocument } from "./TabBar";

/** Status-bar zoom controls; only supplied for standalone rendered files. */
export interface StatusZoomControls {
  zoom: number;
  mode: ViewerZoomMode;
  changeZoom(value: number): void;
  zoomIn(): void;
  zoomOut(): void;
  applyDefault(): void;
  applyFitWidth(): void;
}

interface StatusBarProps {
  document: OpenDocument | undefined;
  fileStat: FileStat | null;
  fileUnavailable?: boolean;
  dirty: boolean;
  savedOnce: boolean;
  cursor?: { line: number; column: number } | null;
  /** Null hides the line count (preview mode). */
  lineCount: number | null;
  zoomControls?: StatusZoomControls | null;
  /** Optional Git diff toggle; hidden when no document or in Git view. */
  gitControls?: {
    enabled: boolean;
    label: string;
    tooltip: string;
    disabled?: boolean;
    onToggle(): void;
  } | null;
  /** Notification history entry: unread count and popover toggle. */
  noticeControls?: {
    count: number;
    open: boolean;
    onToggle(): void;
  } | null;
}

/** Compact byte count for the status bar. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Localised timestamp; the backend supplies Unix milliseconds. */
export function formatModifiedAt(millis: number): string {
  if (!Number.isFinite(millis) || millis <= 0) return "-";
  return new Date(millis).toLocaleString(localeTag(), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** Bottom status bar: path on the left, optional zoom in the center, state on the right. */
export function StatusBar({
  document,
  fileStat,
  fileUnavailable = false,
  dirty,
  savedOnce,
  cursor = null,
  lineCount,
  zoomControls = null,
  gitControls = null,
  noticeControls = null,
}: StatusBarProps) {
  const showSaveState = dirty || savedOnce;
  const [zoomInput, setZoomInput] = useState(String(zoomControls?.zoom ?? 100));
  useEffect(() => setZoomInput(String(zoomControls?.zoom ?? 100)), [zoomControls?.zoom]);
  const commitZoomInput = (): void => {
    if (!zoomControls) return;
    const parsed = Number(zoomInput);
    if (zoomInput.trim() !== "" && Number.isFinite(parsed)) zoomControls.changeZoom(parsed);
    else setZoomInput(String(zoomControls.zoom));
  };
  const meta = fileUnavailable
    ? t("文件不可用")
    : fileStat
      ? `${t("大小")} ${formatFileSize(fileStat.size)}`
      : "";
  const hasStats = Boolean(document && lineCount !== null) || Boolean(meta);
  const hasInfoAfterZoom = Boolean(cursor) || hasStats;

  const zoomGroup = zoomControls ? (
    <div className="status-zoom" role="group" aria-label={t("缩放")}>
      <button
        type="button"
        className="status-zoom-button"
        aria-label={t("缩小")}
        title={t("缩小")}
        onClick={zoomControls.zoomOut}
      >
        <Icon name="zoom-out" size={12} />
      </button>
      <input
        type="number"
        className="status-zoom-input"
        min={VIEWER_ZOOM_MIN}
        max={VIEWER_ZOOM_MAX}
        value={zoomInput}
        aria-label={t("缩放")}
        onChange={(event) => setZoomInput(event.target.value)}
        onBlur={commitZoomInput}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commitZoomInput();
          }
        }}
      />
      <span aria-hidden="true">%</span>
      <button
        type="button"
        className="status-zoom-button"
        aria-label={t("放大")}
        title={t("放大")}
        onClick={zoomControls.zoomIn}
      >
        <Icon name="zoom-in" size={12} />
      </button>
      <span className="status-zoom-spacer" aria-hidden="true" />
      <button
        type="button"
        className="status-zoom-button"
        aria-label={t("默认显示")}
        title={t("默认显示")}
        disabled={zoomControls.mode === "default"}
        onClick={zoomControls.applyDefault}
      >
        <Icon name="default-view" size={12} />
      </button>
      <button
        type="button"
        className="status-zoom-button"
        aria-label={t("页宽显示")}
        title={t("页宽显示")}
        disabled={zoomControls.mode === "fit-width"}
        onClick={zoomControls.applyFitWidth}
      >
        <Icon name="fit-width" size={12} />
      </button>
    </div>
  ) : null;

  return (
    <footer className="statusbar">
      <span className="status-path" title={document?.path ?? ""}>
        {document ? (isUntitledPath(document.path) ? document.name : document.path) : t("未打开文件")}
      </span>
      <div className="status-right">
        {dirty && <span className="status-state unsaved">{t("未保存")}</span>}
        {!dirty && savedOnce && <span className="status-state saved">{t("已保存")}</span>}
        {showSaveState && (
          <span className="status-pipe" aria-hidden="true">
            |
          </span>
        )}
        {gitControls && (
          <button
            type="button"
            className={gitControls.enabled ? "statusbar-button diff-toggle active" : "statusbar-button diff-toggle"}
            aria-label={gitControls.label}
            aria-pressed={gitControls.enabled}
            title={gitControls.tooltip}
            disabled={gitControls.disabled}
            onClick={gitControls.onToggle}
          >
            <Icon name="split" size={12} />
            <span>{gitControls.label}</span>
          </button>
        )}
        {gitControls && (
          <span className="status-pipe" aria-hidden="true">
            |
          </span>
        )}
        {zoomGroup}
        {zoomControls && hasInfoAfterZoom && (
          <span className="status-pipe" aria-hidden="true">
            |
          </span>
        )}
        {cursor && (
          <span className="status-cursor">{t("行 {0}，列 {1}", cursor.line, cursor.column)}</span>
        )}
        {zoomControls && cursor && hasStats && (
          <span className="status-pipe" aria-hidden="true">
            |
          </span>
        )}
        {document && lineCount !== null && <span className="status-lines">{lineCount} {t("行")}</span>}
        {meta && <span className="status-meta">{meta}</span>}
        {noticeControls && (
          <>
            <span className="status-pipe" aria-hidden="true">
              |
            </span>
            <button
              type="button"
              className={
                noticeControls.open
                  ? "statusbar-button notice-button active"
                  : "statusbar-button notice-button"
              }
              aria-expanded={noticeControls.open}
              aria-label={t("通知历史")}
              title={t("通知历史")}
              onClick={noticeControls.onToggle}
            >
              <Icon name="bell" size={12} />
              {noticeControls.count > 0 && (
                <span className="notice-badge">
                  {noticeControls.count > 99 ? "99+" : noticeControls.count}
                </span>
              )}
            </button>
          </>
        )}
      </div>
    </footer>
  );
}
