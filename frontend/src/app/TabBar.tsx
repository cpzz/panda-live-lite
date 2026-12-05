import { t } from "../i18n";

export interface OpenDocument {
  path: string;
  name: string;
}

interface TabBarProps {
  documents: OpenDocument[];
  activePath: string;
  onSelect(path: string): void;
  onClose(path: string): void;
  onOpen(): void;
  onOpenFolder(): void;
  onSettings(): void;
}

/** Document tab strip: read-only tabs with a close button and viewer actions. */
export function TabBar({
  documents,
  activePath,
  onSelect,
  onClose,
  onOpen,
  onOpenFolder,
  onSettings,
}: TabBarProps) {
  return (
    <div className="tabstrip" role="tablist" aria-label={t("文档标签")}>
      <div className="tabstrip-tabs">
        {documents.map((document) => (
          <div
            key={document.path}
            className={document.path === activePath ? "tab-item active" : "tab-item"}
            role="tab"
            aria-selected={document.path === activePath}
            title={document.path}
          >
            <button
              type="button"
              className="tab-label"
              onClick={() => onSelect(document.path)}
              title={document.path}
            >
              {document.name}
            </button>
            <button
              type="button"
              className="tab-close"
              aria-label={t("关闭 {0}", document.name)}
              title={t("关闭")}
              onClick={() => onClose(document.path)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="tabstrip-modes">
        <button type="button" className="toolbar-button" onClick={onOpen} title={t("打开 Markdown 文件")}>
          {t("打开文件")}
        </button>
        <button type="button" className="toolbar-button" onClick={onOpenFolder} title={t("选择文件树根目录")}>
          {t("打开文件夹")}
        </button>
        <button
          type="button"
          className="toolbar-button"
          onClick={onSettings}
          title={t("设置")}
          aria-label={t("设置")}
        >
          ⚙
        </button>
      </div>
    </div>
  );
}
