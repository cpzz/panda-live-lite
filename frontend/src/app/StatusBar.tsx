import { t } from "../i18n";
import type { OpenDocument } from "./TabBar";
import { Icon } from "./icons";

interface StatusBarProps {
  document: OpenDocument | undefined;
  lineCount: number;
  onOpenSettings(): void;
}

/** Bottom status bar: settings action, full document path, then line count. */
export function StatusBar({ document, lineCount, onOpenSettings }: StatusBarProps) {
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
      <span className="status-lines">
        {document ? `${lineCount} ${t("行")}` : ""}
      </span>
    </footer>
  );
}
