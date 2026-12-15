import { t } from "../i18n";
import type { OutlineItem } from "../formats/outline";
import type { PandaBridge } from "../shared/bridge";
import { FileTree, type TreeDocument } from "./FileTree";
import { GitSourcePanel } from "./GitSourcePanel";
import { Icon } from "./icons";
import { OutlinePanel } from "./OutlinePanel";

export type SidebarTab = "files" | "outline" | "source";

interface SidebarProps {
  bridge: PandaBridge;
  tab: SidebarTab;
  onTabChange(tab: SidebarTab): void;
  rootPaths: string[];
  activePath: string;
  outline: OutlineItem[];
  onOpenFile(path: string): void;
  onOpenFileDialog(): void;
  onNewDocument(): void;
  onAddRoot(): void;
  onRename(path: string, isDir: boolean, newName: string): void;
  onRemoveRoot(path: string): void;
  onSelectHeading(item: OutlineItem): void;
  refreshToken: number;
  renamedNode: { from: string; to: string; token: number } | null;
  documents: TreeDocument[];
  onActivateDocument(path: string): void;
  onRenameUntitled(path: string, newName: string): void;
  /** Path used to discover the Git repository (active document or first root). */
  gitPath: string;
  gitRefreshToken: number;
  onGitOpenFile(path: string): void;
  onGitNotice(kind: "info" | "error", message: string): void;
}

/** Left sidebar with workspace and outline tabs. */
export function Sidebar({
  bridge,
  tab,
  onTabChange,
  rootPaths,
  activePath,
  outline,
  onOpenFile,
  onOpenFileDialog,
  onNewDocument,
  onAddRoot,
  onRename,
  onRemoveRoot,
  onSelectHeading,
  refreshToken,
  renamedNode,
  documents,
  onActivateDocument,
  onRenameUntitled,
  gitPath,
  gitRefreshToken,
  onGitOpenFile,
  onGitNotice,
}: SidebarProps) {
  return (
    <aside className="sidebar" aria-label={t("边栏")}>
      <div className="sidebar-tabs" role="tablist" aria-label={t("边栏标签")}>
        <button
          type="button"
          className={tab === "files" ? "sidebar-tab active" : "sidebar-tab"}
          role="tab"
          aria-selected={tab === "files"}
          aria-label={t("工作区")}
          title={t("工作区")}
          onClick={() => onTabChange("files")}
        >
          <Icon name="folder" size={15} />
          <span>{t("工作区")}</span>
        </button>
        <button
          type="button"
          className={tab === "outline" ? "sidebar-tab active" : "sidebar-tab"}
          role="tab"
          aria-selected={tab === "outline"}
          aria-label={t("大纲")}
          title={t("大纲")}
          onClick={() => onTabChange("outline")}
        >
          <Icon name="list-tree" size={15} />
          <span>{t("大纲")}</span>
        </button>
        <button
          type="button"
          className={tab === "source" ? "sidebar-tab active" : "sidebar-tab"}
          role="tab"
          aria-selected={tab === "source"}
          aria-label={t("Git")}
          title={t("Git")}
          onClick={() => onTabChange("source")}
        >
          <Icon name="code" size={15} />
          <span>{t("Git")}</span>
        </button>
      </div>
      {tab === "source" ? (
        <GitSourcePanel
          bridge={bridge}
          path={gitPath}
          refreshToken={gitRefreshToken}
          onOpenFile={onGitOpenFile}
          onNotice={onGitNotice}
        />
      ) : tab === "files" ? (
        <FileTree
          bridge={bridge}
          rootPaths={rootPaths}
          activePath={activePath}
          onOpenFile={onOpenFile}
          onOpenFileDialog={onOpenFileDialog}
          onNewDocument={onNewDocument}
          onAddRoot={onAddRoot}
          onRename={onRename}
          onRemoveRoot={onRemoveRoot}
          refreshToken={refreshToken}
          renamedNode={renamedNode}
          documents={documents}
          onActivateDocument={onActivateDocument}
          onRenameUntitled={onRenameUntitled}
        />
      ) : (
        <OutlinePanel items={outline} onSelect={onSelectHeading} />
      )}
    </aside>
  );
}
