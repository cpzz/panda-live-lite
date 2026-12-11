/**
 * Welcome state shown when no document is open: primary actions, the only
 * bound shortcut hint (Ctrl+N), and recently opened files kept in the session.
 * Mirrors panda-live's welcome layout without coupling to Electron.
 */
import { Icon } from "./icons";
import { t } from "../i18n";
import type { RecentEntry } from "../shared/session";

export interface WelcomePaneProps {
  recent: RecentEntry[];
  onNewDocument(): void;
  onOpenFile(): void;
  onOpenFolder(): void;
  onOpenRecent(path: string): void;
  onRemoveRecent(path: string): void;
  onClearRecent(): void;
}

export function WelcomePane({
  recent,
  onNewDocument,
  onOpenFile,
  onOpenFolder,
  onOpenRecent,
  onRemoveRecent,
  onClearRecent,
}: WelcomePaneProps) {
  return (
    <div className="app-empty welcome-pane">
      <h2>{t("欢迎使用 Panda Live Lite")}</h2>
      <p>{t("打开受支持的文本文件或选择文件夹开始阅读与编辑。")}</p>
      <div className="welcome-actions">
        <button type="button" className="welcome-action" onClick={onNewDocument}>
          <Icon name="file-plus" size={14} />
          <span>{t("新建 Markdown 文件")}</span>
          <kbd>Ctrl+N</kbd>
        </button>
        <button type="button" className="welcome-action" onClick={onOpenFile}>
          <Icon name="file" size={14} />
          <span>{t("打开文件")}</span>
        </button>
        <button type="button" className="welcome-action" onClick={onOpenFolder}>
          <Icon name="folder-open" size={14} />
          <span>{t("打开文件夹")}</span>
        </button>
      </div>
      {recent.length > 0 && (
        <div className="recent">
          <div className="recent-header">
            <h3>{t("最近文件")}</h3>
            <button
              type="button"
              className="recent-clear"
              aria-label={t("删除所有最近文件")}
              onClick={onClearRecent}
            >
              {t("删除所有")}
            </button>
          </div>
          <ul>
            {recent.map((entry) => (
              <li key={entry.path}>
                <button
                  type="button"
                  className="recent-item"
                  title={entry.path}
                  onClick={() => onOpenRecent(entry.path)}
                >
                  {entry.name}
                </button>
                <button
                  type="button"
                  className="recent-remove icon-button"
                  aria-label={t("从最近文件移除 {0}", entry.name)}
                  title={t("从最近文件移除")}
                  onClick={() => onRemoveRecent(entry.path)}
                >
                  <Icon name="trash" size={13} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
