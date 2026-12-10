import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import type { DirectoryEntry, PandaBridge } from "../shared/bridge";
import { FileTypeIcon, Icon } from "./icons";

interface FileTreeProps {
  bridge: PandaBridge;
  rootPaths: string[];
  activePath: string;
  onOpenFile(path: string): void;
  onOpenFileDialog(): void;
  onNewDocument(): void;
  onAddRoot(): void;
  onRemoveRoot(path: string): void;
  /** Increment to reload all workspace directories after an external change. */
  refreshToken: number;
}

function compareEntries(a: DirectoryEntry, b: DirectoryEntry): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

/** Root plus its expanded descendants, used to refresh one workspace folder. */
export function refreshPathsForRoot(root: string, expanded: Iterable<string>): string[] {
  const rootKey = normalizePath(root);
  const targets = [root];
  for (const path of expanded) {
    const key = normalizePath(path);
    if (key !== rootKey && key.startsWith(`${rootKey}/`)) targets.push(path);
  }
  return targets;
}

/** Directories from the owning root down to the file's parent, in order. */
export function parentDirectories(root: string, filePath: string): string[] {
  // Case-insensitive normalization is only for matching. The segments must
  // keep their original case: Go's filepath.Join preserves the case of the
  // directory it lists, so lowercased keys would not match entry.path.
  const rootKey = normalizePath(root);
  const fileKey = normalizePath(filePath);
  if (!fileKey.startsWith(`${rootKey}/`)) return [];
  const trimmedRoot = root.replace(/[\\/]+$/, "");
  const relative = filePath.slice(trimmedRoot.length).replace(/^[\\/]+/, "");
  const parts = relative.split(/[\\/]/);
  const separator = filePath.includes("\\") ? "\\" : "/";
  const dirs: string[] = [root];
  let cursor = trimmedRoot;
  for (let index = 0; index < parts.length - 1; index += 1) {
    cursor = `${cursor}${separator}${parts[index]}`;
    dirs.push(cursor);
  }
  return dirs;
}

/** Multi-root file tree for editable text files with active-file highlight and reveal. */
export function FileTree({
  bridge,
  rootPaths,
  activePath,
  onOpenFile,
  onOpenFileDialog,
  onNewDocument,
  onAddRoot,
  onRemoveRoot,
  refreshToken,
}: FileTreeProps) {
  const [children, setChildren] = useState<Map<string, DirectoryEntry[]>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const loadedRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastRefreshRef = useRef(refreshToken);

  const loadDirectory = useCallback(
    async (path: string, force = false): Promise<void> => {
      if (loadedRef.current.has(path) && !force) return;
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

  const scrollToRow = useCallback((match: (row: HTMLElement) => boolean): void => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const row = [...scroller.querySelectorAll<HTMLElement>(".tree-row")].find(match);
    if (!row) return;
    const rowTop =
      row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    const centered = rowTop - (scroller.clientHeight - row.offsetHeight) / 2;
    scroller.scrollTo({ top: Math.max(0, centered) });
  }, []);

  const rootKey = rootPaths.join("\n");
  useEffect(() => {
    setExpanded((previous) => {
      const next = new Set(previous);
      for (const root of rootPaths) next.add(root);
      return next;
    });
    for (const root of rootPaths) void loadDirectory(root);
    // rootKey changes only when the workspace folder set changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootKey, loadDirectory]);

  // Follow the active tab: expand every parent directory, then scroll the
  // highlighted row into view. Manual expand/collapse never moves the viewport.
  useEffect(() => {
    if (!activePath) return;
    let cancelled = false;
    const owner = rootPaths.find((root) =>
      normalizePath(activePath).startsWith(`${normalizePath(root)}/`),
    );
    if (!owner) return;
    const dirs = parentDirectories(owner, activePath);
    void (async () => {
      for (const dir of dirs) await loadDirectory(dir);
      if (cancelled) return;
      setExpanded((previous) => {
        const next = new Set(previous);
        for (const dir of dirs) next.add(dir);
        return next;
      });
      requestAnimationFrame(() => {
        if (!cancelled) scrollToRow((row) => row.dataset["path"] === activePath);
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [activePath, rootPaths, loadDirectory, scrollToRow]);

  const locateRoot = (rootPath: string): void => {
    setExpanded((previous) => new Set(previous).add(rootPath));
    void loadDirectory(rootPath);
    requestAnimationFrame(() => {
      scrollToRow((row) => row.dataset["root"] === rootPath);
    });
  };

  const refreshRoot = useCallback(
    async (rootPath: string): Promise<void> => {
      setError("");
      // Include collapsed directories that were loaded earlier; otherwise
      // expanding them after a refresh would still show stale children.
      for (const path of refreshPathsForRoot(rootPath, loadedRef.current)) {
        await loadDirectory(path, true);
      }
    },
    [loadDirectory],
  );

  useEffect(() => {
    if (lastRefreshRef.current === refreshToken) return;
    lastRefreshRef.current = refreshToken;
    for (const root of rootPaths) void refreshRoot(root);
  }, [refreshToken, refreshRoot, rootPaths]);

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
    const entryChildren = children.get(entry.path) ?? [];
    return (
      <div key={entry.path} className="tree-node">
        <div
          className={entry.path === activePath ? "tree-row active" : "tree-row"}
          data-path={entry.path}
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
              <Icon name={isOpen ? "chevron-down" : "chevron-right"} size={13} />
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
            {entry.isDir ? (
              <Icon name={isOpen ? "folder-open" : "folder"} size={14} />
            ) : (
              <FileTypeIcon path={entry.path} size={14} />
            )}
            <span className="tree-name">{entry.name}</span>
          </button>
        </div>
        {entry.isDir && isOpen && entryChildren.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="file-tree">
      <div className="workspace-toolbar" role="toolbar" aria-label={t("工作区工具栏")}>
        <select
          className="folder-select"
          aria-label={t("定位文件夹")}
          title={rootPaths.length === 0 ? t("未选择文件夹") : rootPaths.join("\n")}
          value=""
          disabled={rootPaths.length === 0}
          onChange={(event) => {
            const rootPath = event.target.value;
            if (rootPath) locateRoot(rootPath);
            event.target.value = "";
          }}
        >
          <option value="">{`${t("文件夹")} (${rootPaths.length})`}</option>
          {rootPaths.map((root) => (
            <option key={root} value={root}>
              {baseName(root)}
            </option>
          ))}
        </select>
        <div className="toolbar-actions">
          <button
            type="button"
            className="icon-button toolbar-icon"
            aria-label={t("新建文档")}
            title={t("新建文档")}
            onClick={onNewDocument}
          >
            <Icon name="file-plus" size={16} />
          </button>
          <button
            type="button"
            className="icon-button toolbar-icon"
            aria-label={t("打开文件")}
            title={t("打开文件")}
            onClick={onOpenFileDialog}
          >
            <Icon name="file-text" size={16} />
          </button>
          <button
            type="button"
            className="icon-button toolbar-icon"
            aria-label={t("添加文件夹")}
            title={t("添加工作区文件夹")}
            onClick={onAddRoot}
          >
            <Icon name="folder-open" size={16} />
          </button>
        </div>
      </div>
      {error && <div className="sidebar-error">{error}</div>}
      <div className="sidebar-scroll" ref={scrollRef}>
        {rootPaths.map((root) => {
          const isOpen = expanded.has(root);
          return (
            <div key={root} className="tree-root">
              <div className="tree-row root-row" data-root={root}>
                <button
                  type="button"
                  className="tree-toggle"
                  aria-label={isOpen ? t("折叠") : t("展开")}
                  aria-expanded={isOpen}
                  onClick={() => toggle(root)}
                >
                  <Icon name={isOpen ? "chevron-down" : "chevron-right"} size={13} />
                </button>
                <button
                  type="button"
                  className="tree-label"
                  title={root}
                  onClick={() => toggle(root)}
                >
                  <Icon name={isOpen ? "folder-open" : "folder"} size={14} />
                  <span className="tree-name">{baseName(root)}</span>
                  {loading.has(root) && <span className="tree-loading">{t("加载中")}…</span>}
                </button>
                <button
                  type="button"
                  className="tree-action"
                  aria-label={t("刷新 {0}", root)}
                  title={t("刷新 {0}", root)}
                  onClick={() => void refreshRoot(root)}
                >
                  <Icon name="refresh" size={12} />
                </button>
                <button
                  type="button"
                  className="tree-action"
                  aria-label={t("移除 {0}", root)}
                  title={t("移除 {0}", root)}
                  onClick={() => onRemoveRoot(root)}
                >
                  <Icon name="close" size={12} />
                </button>
              </div>
              {isOpen && (children.get(root) ?? []).map((entry) => renderNode(entry, 1))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
