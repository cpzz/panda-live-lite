import { localeTag, t } from "../i18n";
import type { FileStat } from "../shared/bridge";
import type { OpenDocument } from "./TabBar";
import { Icon } from "./icons";

interface StatusBarProps {
  document: OpenDocument | undefined;
  fileStat: FileStat | null;
  fileUnavailable?: boolean;
  dirty: boolean;
  savedOnce: boolean;
  cursor?: { line: number; column: number } | null;
  lineCount: number;
  onSavePrompt(): void;
  onOpenSettings(): void;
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

/** Bottom status bar: settings and path on the left, document state on the right. */
export function StatusBar({
  document,
  fileStat,
  fileUnavailable = false,
  dirty,
  savedOnce,
  cursor = null,
  lineCount,
  onSavePrompt,
  onOpenSettings,
}: StatusBarProps) {
  const showSaveState = dirty || savedOnce;
  const meta = fileUnavailable
    ? t("文件不可用")
    : fileStat
      ? `${t("大小")} ${formatFileSize(fileStat.size)}`
      : "";

  return (
    <footer className="statusbar">
      <button
        type="button"
        className="status-action"
        aria-label={t("设置")}
        title={t("设置")}
        onClick={onOpenSettings}
      >
        <Icon name="settings" size={14} />
      </button>
      <span className="status-divider" aria-hidden="true" />
      <span className="status-path" title={document?.path ?? ""}>
        {document?.path || t("未打开文件")}
      </span>
      <div className="status-right">
        {dirty && (
          <button
            type="button"
            className="status-save"
            aria-label={t("保存")}
            title={t("保存")}
            onClick={onSavePrompt}
          >
            <Icon name="save" size={13} />
          </button>
        )}
        {dirty && <span className="status-state unsaved">{t("未保存")}</span>}
        {!dirty && savedOnce && <span className="status-state saved">{t("已保存")}</span>}
        {showSaveState && (
          <span className="status-pipe" aria-hidden="true">
            |
          </span>
        )}
        {cursor && (
          <span className="status-cursor">{t("行 {0}，列 {1}", cursor.line, cursor.column)}</span>
        )}
        {document && <span className="status-lines">{lineCount} {t("行")}</span>}
        {meta && <span className="status-meta">{meta}</span>}
      </div>
    </footer>
  );
}
