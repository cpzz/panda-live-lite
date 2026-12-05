import { t } from "../i18n";
import type { OpenDocument } from "./TabBar";

interface StatusBarProps {
  document: OpenDocument | undefined;
  lineCount: number;
}

/** Bottom status bar: read-only badge, active document path and line count. */
export function StatusBar({ document, lineCount }: StatusBarProps) {
  return (
    <footer className="statusbar">
      <span className="status-readonly">{t("只读")}</span>
      <span className="status-path" title={document?.path ?? ""}>
        {document?.path || t("未打开文件")}
      </span>
      <span className="status-lines">
        {document ? `${lineCount} ${t("行")}` : ""}
      </span>
    </footer>
  );
}
