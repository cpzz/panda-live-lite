import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import type { DirectoryEntry, PandaBridge } from "../shared/bridge";
import { isUntitledPath } from "../shared/untitled";
import { documentPathKey, isPathUnderRoot, rebasePath } from "../utils/paths";
import { FileTypeIcon, Icon } from "./icons";

/** Minimal document identity needed by the virtual "default" folder. */
export interface TreeDocument {
  path: string;
  name: string;
}

interface FileTreeProps {
  bridge: PandaBridge;
  /** Keep the tree mounted while another sidebar tab is active. */
  hidden?: boolean;
  rootPaths: string[];
  activePath: string;
  onOpenFile(path: string): void;
  onOpenFileDialog(): void;
  onNewDocument(): void;
  onAddRoot(): void;
  onRename(path: string, isDir: boolean, newName: string): void;
  onRemoveRoot(path: string): void;
  /** Persist a new root folder order after a drag. */
  onReorderRoots(nextRoots: string[]): void;
  /** Increment to reload all workspace directories after an external change. */
  refreshToken: number;
  /** Last completed rename, used to migrate cached directory state. */
  renamedNode: { from: string; to: string; token: number } | null;
  /** Open documents; untitled and paths outside every root show under "default". */
  documents?: TreeDocument[];
  /** Activate an already-open document without re-reading it from disk. */
  onActivateDocument?(path: string): void;
  /** Rename an in-memory untitled document without touching the disk. */
  onRenameUntitled?(path: string, newName: string): void;
  /** Open the standalone workspace search dialog. */
  onOpenSearch?(): void;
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

/** Move one workspace root before or after another; unrecognized paths are a no-op. */
export function reorderRoots(
  paths: string[],
  from: string,
  to: string,
  position: "before" | "after",
): string[] {
  if (from === to) return paths;
  const fromIndex = paths.findIndex((path) => documentPathKey(path) === documentPathKey(from));
  if (fromIndex < 0) return paths;
  const next = [...paths];
  const [moved] = next.splice(fromIndex, 1);
  const target = next.findIndex((path) => documentPathKey(path) === documentPathKey(to));
  if (target < 0) return paths;
  next.splice(position === "before" ? target : target + 1, 0, moved);
  return next;
}

/**
 * Documents shown in the virtual "default" folder: untitled drafts plus files
 * outside every workspace root. Purely derived from open documents, so closing
 * a tab or saving into a workspace root removes the entry automatically.
 */
export function detachedDocuments(documents: TreeDocument[], rootPaths: string[]): TreeDocument[] {
  return documents.filter(
    (document) =>
      isUntitledPath(document.path) || !rootPaths.some((root) => isPathUnderRoot(document.path, root)),
  );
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

/** Entry path relative to its owning root; "." for the root itself. */
export function relativePathToRoot(root: string, path: string): string {
  const rootKey = normalizePath(root);
  const pathKey = normalizePath(path);
  if (pathKey === rootKey) return ".";
  if (!pathKey.startsWith(`${rootKey}/`)) return path;
  const trimmedRoot = root.replace(/[\\/]+$/, "");
  return path.slice(trimmedRoot.length).replace(/^[\\/]+/, "") || ".";
}

interface PathMenu {
  path: string;
  root: string;
  isRoot: boolean;
  isDir: boolean;
  /** Untitled drafts can only be renamed in memory. */
  isUntitled: boolean;
  /** Explicit relative label for virtual entries that have no owning root. */
  relativePath?: string;
  /** Name currently shown on the row, used as the inline edit initial value. */
  displayName: string;
  anchorLeft: number;
  anchorRight: number;
  anchorBottom: number;
}

/** Sentinel select value for the virtual "default" folder; never a real path. */
const DEFAULT_ROOT_VALUE = "virtual:default";

/** Portal popup: keeps the menu outside the sidebar's layout and clipping. */
function PathMenuPopup({
  menu,
  onCopy,
  onReveal,
  onRename,
  onRemoveRoot,
}: {
  menu: PathMenu;
  onCopy(absolute: boolean): void;
  onReveal(): void;
  onRename(): void;
  onRemoveRoot(): void;
}) {
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!popup) return;
    const width = popup.offsetWidth;
    const height = popup.offsetHeight;
    const margin = 8;
    const left =
      menu.anchorLeft + width > window.innerWidth - margin
        ? Math.max(margin, menu.anchorRight - width)
        : Math.max(margin, menu.anchorLeft);
    const below = menu.anchorBottom + 2;
    const top =
      below + height > window.innerHeight - margin
        ? Math.max(margin, below - height - 4)
        : below;
    setPosition({ left, top });
  }, [menu]);

  return createPortal(
    <div
      ref={popupRef}
      className="tree-menu"
      role="menu"
      style={position ? { left: position.left, top: position.top } : { left: -9999, top: -9999 }}
    >
      {menu.isUntitled ? (
        <button type="button" role="menuitem" onClick={onRename}>
          <Icon name="pencil" size={14} />
          <span>{t("重命名")}</span>
        </button>
      ) : (
        <>
          <button type="button" role="menuitem" onClick={onReveal}>
            <Icon name="folder-open" size={14} />
            <span>{t("在文件浏览器中打开")}</span>
          </button>
          {!menu.isRoot && (
            <button type="button" role="menuitem" onClick={onRename}>
              <Icon name="pencil" size={14} />
              <span>{t("重命名")}</span>
            </button>
          )}
          <div className="tree-menu-divider" role="separator" />
          <button type="button" role="menuitem" onClick={() => onCopy(true)}>
            <Icon name="copy" size={14} />
            <span>{t("复制路径")}</span>
          </button>
          <button type="button" role="menuitem" onClick={() => onCopy(false)}>
            <Icon name="copy" size={14} />
            <span>{t("复制相对路径")}</span>
          </button>
        </>
      )}
      {menu.isRoot && (
        <>
          <div className="tree-menu-divider" role="separator" />
          <button type="button" role="menuitem" className="tree-menu-danger" onClick={onRemoveRoot}>
            <Icon name="close" size={14} />
            <span>{t("从工作区移除")}</span>
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}

/** Multi-root file tree for editable text files with active-file highlight and reveal. */
export function FileTree({
  bridge,
  hidden = false,
  rootPaths,
  activePath,
  onOpenFile,
  onOpenFileDialog,
  onNewDocument,
  onAddRoot,
  onRename,
  onRemoveRoot,
  onReorderRoots,
  refreshToken,
  renamedNode,
  documents = [],
  onActivateDocument,
  onRenameUntitled,
  onOpenSearch,
}: FileTreeProps) {
  const [children, setChildren] = useState<Map<string, DirectoryEntry[]>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [defaultExpanded, setDefaultExpanded] = useState(true);
  const virtualDocuments = detachedDocuments(documents, rootPaths);
  const virtualDocumentsRef = useRef(virtualDocuments);
  virtualDocumentsRef.current = virtualDocuments;
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  /** Bumped on every error so repeated identical messages restart the dismiss timer. */
  const [errorSeq, setErrorSeq] = useState(0);
  const loadedRef = useRef<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastRefreshRef = useRef(refreshToken);
  const [menu, setMenu] = useState<PathMenu | null>(null);
  const [dragRoot, setDragRoot] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ root: string; before: boolean } | null>(null);
  /** Inline rename editor; path identifies the single row being edited. */
  const [renaming, setRenaming] = useState<{
    path: string;
    initial: string;
    isDir: boolean;
    isUntitled: boolean;
  } | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const [renameValue, setRenameValue] = useState("");
  const rootPathsRef = useRef(rootPaths);
  rootPathsRef.current = rootPaths;
  const previousRootsRef = useRef<string[]>([]);

  const showError = useCallback((message: string): void => {
    setError(message);
    setErrorSeq((previous) => previous + 1);
  }, []);

  // Auto-dismiss sidebar errors after a few seconds so they never linger.
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(""), 4000);
    return () => window.clearTimeout(timer);
  }, [error, errorSeq]);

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
        showError(err instanceof Error ? err.message : String(err));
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

  const closeMenu = useCallback((): void => {
    setMenu(null);
  }, []);

  const openMenu = useCallback(
    (
      path: string,
      root: string,
      isRoot: boolean,
      isDir: boolean,
      anchor: HTMLButtonElement,
      displayName: string,
      isUntitled = false,
      relativePath?: string,
    ): void => {
      const rect = anchor.getBoundingClientRect();
      closeMenu();
      setRenaming(null);
      setMenu({
        path,
        root,
        isRoot,
        isDir,
        isUntitled,
        relativePath,
        displayName,
        anchorLeft: rect.left,
        anchorRight: rect.right,
        anchorBottom: rect.bottom,
      });
    },
    [closeMenu],
  );

  const copyPath = useCallback(
    async (absolute: boolean): Promise<void> => {
      if (!menu) return;
      const value = absolute
        ? menu.path
        : menu.relativePath ?? relativePathToRoot(menu.root, menu.path);
      closeMenu();
      try {
        await navigator.clipboard.writeText(value);
      } catch (err) {
        showError(err instanceof Error ? err.message : String(err));
      }
    },
    [menu, closeMenu, showError],
  );

  const revealPath = useCallback((): void => {
    if (!menu) return;
    const path = menu.path;
    closeMenu();
    void bridge.shell.revealInFileManager(path).catch((err: unknown) => {
      showError(err instanceof Error ? err.message : String(err));
    });
  }, [menu, closeMenu, bridge, showError]);

  const renameFromMenu = useCallback((): void => {
    if (!menu || menu.isRoot) return;
    setRenameValue(menu.displayName);
    setRenaming({
      path: menu.path,
      initial: menu.displayName,
      isDir: menu.isDir,
      isUntitled: menu.isUntitled,
    });
    closeMenu();
  }, [menu, closeMenu]);

  const commitRename = useCallback((): void => {
    if (!renaming) return;
    const next = renameValue.trim();
    setRenaming(null);
    if (!next || next === renaming.initial) return;
    if (
      /[\\/:*?"<>|]/.test(next) ||
      next === "." ||
      next === ".." ||
      next.endsWith(".")
    ) {
      showError(t("名称无效"));
      return;
    }
    if (renaming.isUntitled) onRenameUntitled?.(renaming.path, next);
    else onRename(renaming.path, renaming.isDir, next);
  }, [renaming, renameValue, onRename, onRenameUntitled, showError]);

  const cancelRename = useCallback((): void => {
    setRenaming(null);
  }, []);

  useEffect(() => {
    if (!renaming) return;
    const input = renameInputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [renaming]);

  const removeRootFromMenu = useCallback((): void => {
    if (!menu) return;
    const root = menu.root;
    closeMenu();
    onRemoveRoot(root);
  }, [menu, closeMenu, onRemoveRoot]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Element && target.closest(".tree-menu, .tree-more")) return;
      closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") closeMenu();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menu, closeMenu]);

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
    const previous = previousRootsRef.current;
    const currentKeys = new Set(rootPaths.map(normalizePath));
    const previousKeys = new Set(previous.map(normalizePath));
    const added = rootPaths.filter((root) => !previousKeys.has(normalizePath(root)));
    const removed = previous.filter((root) => !currentKeys.has(normalizePath(root)));
    previousRootsRef.current = rootPaths;

    if (removed.length > 0) {
      const removedKeys = removed.map(normalizePath);
      const isOwned = (key: string): boolean =>
        removedKeys.some((prefix) => key === prefix || key.startsWith(`${prefix}/`));
      setChildren((old) => {
        const next = new Map(old);
        for (const key of [...next.keys()]) {
          if (isOwned(normalizePath(key))) next.delete(key);
        }
        return next;
      });
      for (const key of [...loadedRef.current]) {
        if (isOwned(normalizePath(key))) loadedRef.current.delete(key);
      }
    }
    if (added.length > 0 || removed.length > 0) {
      setExpanded((old) => {
        const next = new Set(old);
        for (const root of added) next.add(root);
        for (const root of removed) next.delete(root);
        return next;
      });
    }
    // Force-reload added roots so a re-added folder never shows stale entries.
    for (const root of added) void loadDirectory(root, true);
    // rootKey changes only when the workspace folder set changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootKey, loadDirectory]);

  // Follow the active tab: expand every parent directory, then scroll the
  // highlighted row into view. Manual expand/collapse never moves the viewport.
  // Re-run when the tree becomes visible again so returning to this tab
  // re-reveals the focused file without expanding unrelated folders.
  useEffect(() => {
    if (hidden || !activePath) return;
    let cancelled = false;
    const owner = rootPathsRef.current.find((root) =>
      normalizePath(activePath).startsWith(`${normalizePath(root)}/`),
    );
    if (!owner) {
      // Detached documents live in the virtual "default" folder, which has no
      // disk directory to load. Expand it and reveal the active row there.
      const isVirtual = virtualDocumentsRef.current.some(
        (doc) => documentPathKey(doc.path) === documentPathKey(activePath),
      );
      if (isVirtual) {
        setDefaultExpanded(true);
        requestAnimationFrame(() => {
          if (!cancelled) {
            scrollToRow(
              (row) =>
                documentPathKey(row.dataset["path"] ?? "") === documentPathKey(activePath),
            );
          }
        });
      }
      return () => {
        cancelled = true;
      };
    }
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
  }, [activePath, hidden, loadDirectory, scrollToRow]);

  const locateRoot = (rootPath: string): void => {
    setExpanded((previous) => new Set(previous).add(rootPath));
    void loadDirectory(rootPath);
    requestAnimationFrame(() => {
      scrollToRow((row) => row.dataset["root"] === rootPath);
    });
  };

  const locateDefault = (): void => {
    setDefaultExpanded(true);
    requestAnimationFrame(() => {
      scrollToRow((row) => row.dataset["defaultRoot"] === "true");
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

  const dropBefore = (event: ReactDragEvent<HTMLDivElement>): boolean => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY < rect.top + rect.height / 2;
  };

  const onRootDragStart = (event: ReactDragEvent<HTMLDivElement>, root: string): void => {
    setDragRoot(root);
    setDropHint(null);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", root);
  };

  const onRootDragOver = (event: ReactDragEvent<HTMLDivElement>, root: string): void => {
    if (!dragRoot || dragRoot === root) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const before = dropBefore(event);
    setDropHint((previous) =>
      previous?.root === root && previous.before === before ? previous : { root, before },
    );
  };

  const onRootDrop = (event: ReactDragEvent<HTMLDivElement>, root: string): void => {
    // External file drops must keep bubbling to the app-level open handler.
    if (!dragRoot) return;
    event.preventDefault();
    const before = dropHint?.root === root ? dropHint.before : dropBefore(event);
    setDragRoot(null);
    setDropHint(null);
    if (dragRoot === root) return;
    const next = reorderRoots(rootPaths, dragRoot, root, before ? "before" : "after");
    if (next.some((path, index) => path !== rootPaths[index])) onReorderRoots(next);
  };

  const onRootDragEnd = (): void => {
    setDragRoot(null);
    setDropHint(null);
  };

  // Re-key cached directory state after a rename so the renamed node keeps its
  // expanded children and loaded entries instead of showing a stale empty tree.
  // Declared before the refresh effect so a concurrent token bump sees new keys.
  useEffect(() => {
    if (!renamedNode) return;
    const { from, to } = renamedNode;
    const rebase = (path: string): string => rebasePath(path, from, to) ?? path;
    setChildren((previous) => {
      const next = new Map<string, DirectoryEntry[]>();
      for (const [path, entries] of previous) next.set(rebase(path), entries);
      return next;
    });
    setExpanded((previous) => new Set([...previous].map(rebase)));
    setLoading((previous) => new Set([...previous].map(rebase)));
    loadedRef.current = new Set([...loadedRef.current].map(rebase));
  }, [renamedNode]);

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

  /** Inline rename input replaces the label only on the row being edited. */
  const renderName = (path: string, displayName: string): ReactNode => {
    if (renaming && documentPathKey(renaming.path) === documentPathKey(path)) {
      return (
        <input
          ref={renameInputRef}
          className="tree-rename-input"
          aria-label={t("新名称")}
          value={renameValue}
          onChange={(event) => setRenameValue(event.target.value)}
          onBlur={() => commitRename()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitRename();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              cancelRename();
            }
          }}
          onClick={(event) => event.stopPropagation()}
        />
      );
    }
    return <span className="tree-name">{displayName}</span>;
  };

  const renderNode = (entry: DirectoryEntry, depth: number, root: string): ReactNode => {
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
            onClick={() => {
              if (renaming && documentPathKey(renaming.path) === documentPathKey(entry.path)) return;
              if (entry.isDir) toggle(entry.path);
              else onOpenFile(entry.path);
            }}
          >
            {entry.isDir ? (
              <Icon name={isOpen ? "folder-open" : "folder"} size={14} />
            ) : (
              <FileTypeIcon path={entry.path} size={14} />
            )}
            {renderName(entry.path, entry.name)}
          </button>
          <button
            type="button"
            className="tree-action tree-more"
            aria-label={t("更多")}
            title={t("更多")}
            onClick={(event) =>
              openMenu(entry.path, root, false, entry.isDir, event.currentTarget, entry.name)
            }
          >
            <Icon name="more-vertical" size={12} />
          </button>
        </div>
        {entry.isDir && isOpen && entryChildren.map((child) => renderNode(child, depth + 1, root))}
      </div>
    );
  };

  return (
    <div className="file-tree" hidden={hidden}>
      <div className="workspace-toolbar" role="toolbar" aria-label={t("工作区工具栏")}>
        <select
          className="folder-select"
          aria-label={t("定位文件夹")}
          title={
            rootPaths.length === 0 && virtualDocuments.length === 0
              ? t("未选择文件夹")
              : [...rootPaths, ...(virtualDocuments.length > 0 ? [t("默认")] : [])].join("\n")
          }
          value=""
          disabled={rootPaths.length === 0 && virtualDocuments.length === 0}
          onChange={(event) => {
            const rootPath = event.target.value;
            if (rootPath === DEFAULT_ROOT_VALUE) locateDefault();
            else if (rootPath) locateRoot(rootPath);
            event.target.value = "";
          }}
        >
          <option value="">{`${t("文件夹")} (${rootPaths.length})`}</option>
          {virtualDocuments.length > 0 && (
            <option value={DEFAULT_ROOT_VALUE}>{t("默认")}</option>
          )}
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
            title={t("添加文件夹")}
            onClick={onAddRoot}
          >
            <Icon name="folder-open" size={16} />
          </button>
          <span className="toolbar-divider" aria-hidden="true" />
          <button
            type="button"
            className="icon-button toolbar-icon"
            aria-label={t("工作区搜索")}
            title={t("工作区搜索")}
            onClick={onOpenSearch}
          >
            <Icon name="search" size={16} />
          </button>
        </div>
      </div>
      {error && <div className="sidebar-error">{error}</div>}
      <div className="sidebar-scroll" ref={scrollRef} onScroll={closeMenu}>
        {virtualDocuments.length > 0 && (
          <div className="tree-root virtual-root" data-default-root="true">
            <div className="tree-row root-row" data-default-root="true">
              <button
                type="button"
                className="tree-toggle"
                aria-label={defaultExpanded ? t("折叠") : t("展开")}
                aria-expanded={defaultExpanded}
                onClick={() => setDefaultExpanded((previous) => !previous)}
              >
                <Icon name={defaultExpanded ? "chevron-down" : "chevron-right"} size={13} />
              </button>
              <button
                type="button"
                className="tree-label"
                title={t("默认")}
                onClick={() => setDefaultExpanded((previous) => !previous)}
              >
                <Icon name={defaultExpanded ? "folder-open" : "folder"} size={14} />
                <span className="tree-name">{t("默认")}</span>
              </button>
            </div>
            {defaultExpanded &&
              virtualDocuments.map((document) => {
                const isDraft = isUntitledPath(document.path);
                return (
                  <div
                    key={document.path}
                    className={
                      documentPathKey(document.path) === documentPathKey(activePath)
                        ? "tree-row active"
                        : "tree-row"
                    }
                    data-path={document.path}
                    data-virtual="true"
                    style={{ paddingLeft: 8 + 14 }}
                  >
                    <span className="tree-toggle placeholder" aria-hidden="true" />
                    <button
                      type="button"
                      className="tree-label"
                      title={document.path}
                      onClick={() => {
                        if (renaming && documentPathKey(renaming.path) === documentPathKey(document.path)) return;
                        onActivateDocument?.(document.path);
                      }}
                    >
                      <FileTypeIcon path={document.path} size={14} />
                      {renderName(document.path, document.name)}
                    </button>
                    <button
                      type="button"
                      className="tree-action tree-more"
                      aria-label={t("更多")}
                      title={t("更多")}
                      onClick={(event) =>
                        openMenu(
                          document.path,
                          document.path,
                          false,
                          false,
                          event.currentTarget,
                          document.name,
                          isDraft,
                          document.name,
                        )
                      }
                    >
                      <Icon name="more-vertical" size={12} />
                    </button>
                  </div>
                );
              })}
          </div>
        )}
        {rootPaths.map((root) => {
          const isOpen = expanded.has(root);
          const dropClass =
            dragRoot && dropHint?.root === root
              ? dropHint.before
                ? " drop-before"
                : " drop-after"
              : dragRoot === root
                ? " dragging"
                : "";
          return (
            <div key={root} className="tree-root">
              <div
                className={`tree-row root-row${dropClass}`}
                data-root={root}
                draggable
                onDragStart={(event) => onRootDragStart(event, root)}
                onDragOver={(event) => onRootDragOver(event, root)}
                onDrop={(event) => onRootDrop(event, root)}
                onDragEnd={onRootDragEnd}
              >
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
                  className="tree-action tree-more"
                  aria-label={t("更多")}
                  title={t("更多")}
                  onClick={(event) =>
                    openMenu(root, root, true, true, event.currentTarget, baseName(root))
                  }
                >
                  <Icon name="more-vertical" size={12} />
                </button>
              </div>
              {isOpen && (children.get(root) ?? []).map((entry) => renderNode(entry, 1, root))}
            </div>
          );
        })}
      </div>
      {menu && (
        <PathMenuPopup
          menu={menu}
          onCopy={(absolute) => void copyPath(absolute)}
          onReveal={revealPath}
          onRename={renameFromMenu}
          onRemoveRoot={removeRootFromMenu}
        />
      )}
    </div>
  );
}
