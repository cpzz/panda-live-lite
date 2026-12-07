import { localeTag, t } from "../i18n";
import type { FileStat } from "../shared/bridge";
import type { OpenDocument } from "./TabBar";
import { Icon } from "./icons";

interface StatusBarProps {
  document: OpenDocument | undefined;
  fileStat: FileStat | null;
  fileUnavailable?: boolean;
  lineCount: number;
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

/** Bottom status bar: settings, path, file metadata, then line count. */
export function StatusBar({
  document,
  fileStat,
  fileUnavailable = false,
  lineCount,
  onOpenSettings,
}: StatusBarProps) {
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
      <span className="status-meta">
        {fileUnavailable
          ? t("文件不可用")
          : fileStat
            ? `${t("大小")} ${formatFileSize(fileStat.size)} · ${t("最后修改")} ${formatModifiedAt(fileStat.modifiedAt)}`
            : ""}
      </span>
      <span className="status-lines">
        {document ? `${lineCount} ${t("行")}` : ""}
      </span>
    </footer>
  );
}
