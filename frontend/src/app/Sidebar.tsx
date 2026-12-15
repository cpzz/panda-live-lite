import { t } from "../i18n";
import type { OutlineItem } from "../formats/outline";
import type { PandaBridge } from "../shared/bridge";
import { FileTree, type TreeDocument } from "./FileTree";
import { Icon } from "./icons";
import { OutlinePanel } from "./OutlinePanel";

export type SidebarTab = "files" | "outline";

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
      </div>
      {tab === "files" ? (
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
