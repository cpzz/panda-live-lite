import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import type { DirectoryEntry, PandaBridge } from "../shared/bridge";

interface FileTreeProps {
  bridge: PandaBridge;
  rootPath: string;
  activePath: string;
  onOpenFile(path: string): void;
  onPickRoot(): void;
}

function compareEntries(a: DirectoryEntry, b: DirectoryEntry): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

/** Recursive Markdown-only file tree. Directory children are loaded on expand. */
export function FileTree({ bridge, rootPath, activePath, onOpenFile, onPickRoot }: FileTreeProps) {
  const [children, setChildren] = useState<Map<string, DirectoryEntry[]>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  // Keep a ref so loadDirectory has a stable identity and the root effect runs once.
  const loadedRef = useRef<Set<string>>(new Set());

  const loadDirectory = useCallback(
    async (path: string): Promise<void> => {
      if (loadedRef.current.has(path)) return;
      loadedRef.current.add(path);
      setLoading((previous) => new Set(previous).add(path));
      setError("");
      try {
        const entries = await bridge.fs.listDirectory(path);
        setChildren((previous) => new Map(previous).set(path, entries.sort(compareEntries)));
      } catch (err) {
        loadedRef.current.delete(path);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading((previous) => {
          const next = new Set(previous);
          next.delete(path);
          return next;
        });
      }
    },
    [bridge],
  );

  useEffect(() => {
    loadedRef.current = new Set();
    setChildren(new Map());
    setExpanded(new Set());
    setError("");
    if (rootPath) void loadDirectory(rootPath);
  }, [rootPath, loadDirectory]);

  const toggle = (path: string): void => {
    const next = new Set(expanded);
    if (next.has(path)) next.delete(path);
    else {
      next.add(path);
      void loadDirectory(path);
    }
    setExpanded(next);
  };

  const renderNode = (entry: DirectoryEntry, depth: number): ReactNode => {
    const isOpen = expanded.has(entry.path);
    const isLoading = loading.has(entry.path);
    const entryChildren = children.get(entry.path) ?? [];
    return (
      <div key={entry.path} className="tree-node">
        <div
          className={entry.path === activePath ? "tree-row active" : "tree-row"}
          style={{ paddingLeft: 8 + depth * 14 }}
        >
          {entry.isDir ? (
            <button
              type="button"
              className="tree-toggle"
              aria-label={isOpen ? t("折叠") : t("展开")}
              aria-expanded={isOpen}
              onClick={() => toggle(entry.path)}
            >
              {isLoading ? "…" : isOpen ? "▾" : "▸"}
            </button>
          ) : (
            <span className="tree-toggle placeholder" aria-hidden="true" />
          )}
          <button
            type="button"
            className="tree-label"
            title={entry.path}
            onClick={() => (entry.isDir ? toggle(entry.path) : onOpenFile(entry.path))}
          >
            {entry.isDir ? "📁" : "📄"} {entry.name}
          </button>
        </div>
        {entry.isDir && isOpen && entryChildren.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <aside className="sidebar" aria-label={t("文件树")}>
      <div className="sidebar-header">
        <span className="sidebar-title">{t("文件")}</span>
        <button type="button" className="icon-button" onClick={onPickRoot} title={t("选择根目录")}>
          ⋯
        </button>
      </div>
      <div className="sidebar-root" title={rootPath}>
        {rootPath || t("未选择文件夹")}
      </div>
      {error && <div className="sidebar-error">{error}</div>}
      <div className="sidebar-scroll">
        {rootPath ? (
          (children.get(rootPath) ?? []).map((entry) => renderNode(entry, 0))
        ) : (
          <p className="sidebar-empty">{t("点击「打开文件夹」选择 Markdown 目录。")}</p>
        )}
      </div>
    </aside>
  );
}
