import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import {
  EventsOn,
  OnFileDrop,
  OnFileDropOff,
  Quit,
  WindowIsMaximised,
  WindowMinimise,
  WindowToggleMaximise,
} from "../wailsjs/runtime/runtime";
import { ConfirmDialog } from "./app/ConfirmDialog";
import { ExportMenu } from "./app/ExportMenu";
import { Icon, PandaMark } from "./app/icons";
import { NewDocumentDialog, type NewDocumentRequest } from "./app/NewDocumentDialog";
import { PromptDialog } from "./app/PromptDialog";
import {
  DEFAULT_VIEW_MODE,
  initialModeForNewDocument,
  ModeBar,
  shouldFocusNewDocument,
  type ViewMode,
  viewModeForPath,
} from "./app/ModeBar";
import { GitPane } from "./app/GitPane";
import { PreviewPane, jumpToActiveHeading } from "./app/PreviewPane";
import { SettingsDialog } from "./app/SettingsDialog";
import { Sidebar, type SidebarTab } from "./app/Sidebar";
import { SourcePane, type SourcePaneHandle } from "./app/SourcePane";
import { WysiwygPane } from "./app/WysiwygPane";
import { StatusBar } from "./app/StatusBar";
import { initialDiffViewForPath, useGitDiff, type DocDiffState } from "./app/useGitDiff";
import { usePageZoom } from "./app/usePageZoom";
import { useStandaloneZoom } from "./app/useStandaloneZoom";
import {
  orderDocuments,
  reorderDocuments,
  TabBar,
  type OpenDocument,
  type TabDropPosition,
} from "./app/TabBar";
import { ViewerDialog } from "./app/ViewerDialog";
import { WorkspaceSearchPanel } from "./app/WorkspaceSearchPanel";
import {
  collectPreviewAnchors,
  headingIndexForLine,
  isHeadingVisibleInWysiwyg,
  isLineVisibleInPreview,
  lineForHeadingIndex,
  previewLineAtRatio,
  revealLineInPreview,
  VIEW_ANCHOR_RATIO,
  wysiwygHeadingAtRatio,
} from "./app/view-position";
import { buildOutline, outlineFormatForPath, type OutlineItem } from "./formats/outline";
import { getLocale, localeTag, t } from "./i18n";
import { exportCapabilitiesForPath, exportDocument, type ExportFormat } from "./services/export-service";
import { mathOptionsSignature } from "./services/math-settings";
import { noticeStore, selectNoticeMessage, type NoticeKind } from "./services/notice-store";
import type { SearchMode } from "./services/search";
import { promptStore } from "./services/prompt";
import { resolveTheme } from "./services/theme";
import { loadSession, restoreSession, saveSession } from "./services/session-store";
import { settingsStore } from "./services/settings-store";
import {
  installBridge,
  type FileStat,
  type MarkdownDocument,
  type PandaBridge,
  type WriteResult,
} from "./shared/bridge";
import { DOCUMENT_CHANGED_EVENT, parseDocumentChange } from "./shared/document-change";
import { HTML_FILE_DRAG_EVENT } from "./shared/html-preview-protocol";
import { WORKSPACE_CHANGED_EVENT, parseWorkspaceChanges } from "./shared/workspace-change";
import { editorLanguageForPath } from "./shared/languages";
import { previewTargetForPath, type PreviewTarget } from "./shared/preview-kind";
import {
  elementScrollRatio,
  isEchoScroll,
  LineAnchorGeometry,
  nearestAnchorForLine,
  nearestAnchorForViewportTop,
  ratioScrollTop,
  scrollTopForRatio,
} from "./shared/scroll";
import { addRecent, buildSession, maxLockOrder, type RecentEntry } from "./shared/session";
import { DEFAULT_SETTINGS, stepFontSize, type Settings } from "./shared/settings";
import {
  DEFAULT_UNTITLED_NAME,
  isUntitledPath,
  makeUntitledPath,
  nextUntitledName,
  untitledName,
  withNameOrdinal,
} from "./shared/untitled";
import type { SelectionInfo } from "./source/codemirror";
import { documentPathKey, joinDocumentPath, normalizeDocumentPath, rebasePath } from "./utils/paths";
import {
  clampSidebarWidth,
  parseStoredSidebarWidth,
  sidebarMaxWidth,
  SIDEBAR_WIDTH_KEY,
} from "./utils/sidebar-width";
import { activePathAfterClose } from "./utils/tabs";
import { jumpPdfPage, VIEWER_OPEN_EVENT, type ViewerOpenDetail } from "./shared/viewer-events";
import "./styles/theme.css";
import "./App.css";

const bridge: PandaBridge = installBridge();

const fileChangedPrefix = "E_FILE_CHANGED: ";
const fileExistsPrefix = "E_FILE_EXISTS: ";
const encodingUnsupportedPrefix = "E_ENCODING_UNSUPPORTED: ";
const unsavedExitEvent = "app:unsaved-exit";

/** Working state for one tab: current text plus the on-disk baseline. */
interface DocumentState {
  content: string;
  savedContent: string;
  savedOnce: boolean;
  hash: string;
  eol: string;
  encoding: string;
  readOnly: boolean;
  /** The backing file disappeared; the tab keeps its content until Save As. */
  missing: boolean;
  conflict: boolean;
  size: number;
  modifiedAt: number;
}

function isDirty(state: DocumentState | undefined): boolean {
  if (!state) return false;
  if (state.missing) return true;
  return !state.readOnly && state.content !== state.savedContent;
}

function documentStateFrom(doc: MarkdownDocument, savedOnce = false): DocumentState {
  return {
    content: doc.content,
    savedContent: doc.content,
    savedOnce,
    hash: doc.hash,
    eol: doc.eol,
    encoding: doc.encoding,
    readOnly: doc.readOnly,
    missing: false,
    conflict: false,
    size: doc.size,
    modifiedAt: doc.modifiedAt,
  };
}

/** Binary documents (images, PDFs) have no editable text; keep a read-only placeholder tab state. */
function binaryDocumentState(): DocumentState {
  return {
    content: "",
    savedContent: "",
    savedOnce: false,
    hash: "",
    eol: "lf",
    encoding: "binary",
    readOnly: true,
    missing: false,
    conflict: false,
    size: 0,
    modifiedAt: 0,
  };
}

/** Binary preview targets bypass the text pipeline and file watcher. */
function isBinaryPreviewTarget(target: PreviewTarget | null): boolean {
  return target?.kind === "image" || target?.kind === "pdf";
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split(/\r\n|\n|\r/).length;
}

/** Notification kind/level labels in the history popover. */
const NOTICE_KIND_LABELS: Record<NoticeKind, string> = { info: "信息", error: "错误" };
const NOTICE_LEVEL_LABELS: Record<string, { zh: string; en: string }> = {
  low: { zh: "低", en: "Low" },
  medium: { zh: "中", en: "Medium" },
  high: { zh: "高", en: "High" },
};

/** Notification history clock column: time of day only. */
function formatNoticeClock(ms: number): string {
  return new Date(ms).toLocaleTimeString(localeTag(), { hour12: false });
}

function Main() {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.getState);
  const notices = useSyncExternalStore(noticeStore.subscribe, noticeStore.getState);
  const [documents, setDocuments] = useState<OpenDocument[]>([]);
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [activePath, setActivePath] = useState("");
  const [docStates, setDocStates] = useState<Map<string, DocumentState>>(new Map());
  const [rootPaths, setRootPaths] = useState<string[]>([]);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("files");
  /** Bumped after writes so the source control panel reloads repository state. */
  const [gitRefreshToken, setGitRefreshToken] = useState(0);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      return parseStoredSidebarWidth(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    } catch {
      return parseStoredSidebarWidth(null);
    }
  });
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [workspaceSearchOpen, setWorkspaceSearchOpen] = useState(false);
  const [restored, setRestored] = useState(false);
  const [maximised, setMaximised] = useState(false);
  const [fileStat, setFileStat] = useState<FileStat | null>(null);
  const [unavailableKeys, setUnavailableKeys] = useState<Set<string>>(new Set());
  const [modeByPath, setModeByPath] = useState<Map<string, ViewMode>>(new Map());
  const [splitRatio, setSplitRatio] = useState(50);
  const [resizing, setResizing] = useState(false);
  const [selection, setSelection] = useState<SelectionInfo>({ line: 1, column: 1 });
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [reloadTokens, setReloadTokens] = useState<Map<string, number>>(new Map());
  const [findToken, setFindToken] = useState(0);
  const [findMode, setFindMode] = useState<SearchMode>("find");
  const [findSeed, setFindSeed] = useState<string | undefined>(undefined);
  /** Increment to dismiss all find panels (unsupported views). */
  const [findDismissToken, setFindDismissToken] = useState(0);
  const [wysiwygJump, setWysiwygJump] = useState<{ index: number; token: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newDocRequest, setNewDocRequest] = useState<NewDocumentRequest | null>(null);
  const pendingUntitledSaveRef = useRef<{
    sourcePath: string;
    resolve: (choice: { name: string; directory: string } | null) => void;
  } | null>(null);
  const [treeRefreshToken, setTreeRefreshToken] = useState(0);
  const [dropActive, setDropActive] = useState(false);
  const [viewer, setViewer] = useState<(ViewerOpenDetail & { id: number }) | null>(null);
  const [gitStates, setGitStates] = useState<Map<string, DocDiffState>>(new Map());
  const [renamedNode, setRenamedNode] = useState<{ from: string; to: string; token: number } | null>(
    null,
  );

  const dropDepthRef = useRef(0);
  const dropTimerRef = useRef<number | null>(null);
  const documentPathsRef = useRef(new Map<string, string>());
  const documentWatchersRef = useRef(new Map<string, string>());
  const workspaceWatcherRef = useRef("");
  const workspaceWatchGenerationRef = useRef(0);
  const pendingWatchRef = useRef(new Map<string, { generation: number; promise: Promise<string> }>());
  const watchGenerationRef = useRef(new Map<string, number>());
  const reloadSequenceRef = useRef(new Map<string, number>());
  const conflictPromptRef = useRef(new Set<string>());
  const lockSequenceRef = useRef(0);
  const launchPathsRef = useRef<string[]>([]);
  const restoredRef = useRef(false);
  const settingsRef = useRef(settings);
  const docStatesRef = useRef(docStates);
  const appRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const sourcePaneRef = useRef<SourcePaneHandle>(null);
  // Which pane owns the find panel in split mode, tracked from pointer and keyboard focus.
  const findSurfaceRef = useRef<"source" | "preview" | "wysiwyg">("source");
  // Logical scroll position (source line) captured across a mode switch.
  const pendingModeRestoreRef = useRef<{ path: string; line: number } | null>(null);
  const pendingFocusPathRef = useRef<string | null>(null);
  const sidebarWidthRef = useRef(sidebarWidth);

  settingsRef.current = settings;
  docStatesRef.current = docStates;
  sidebarWidthRef.current = sidebarWidth;

  const activeState = activePath ? docStates.get(activePath) : undefined;
  const activeContent = activeState?.content ?? "";
  const activeDirty = isDirty(activeState);
  // With no document open the empty state still uses the Markdown preview pane.
  const activePreviewTarget = useMemo(
    () => (activePath ? previewTargetForPath(activePath) : null),
    [activePath],
  );
  const previewAvailable = !activePath || activePreviewTarget !== null;
  const wysiwygAvailable = activePreviewTarget?.kind === "markdown";
  const activeLanguage = useMemo(() => editorLanguageForPath(activePath), [activePath]);
  const exportCapabilities = useMemo(() => exportCapabilitiesForPath(activePath), [activePath]);
  const storedMode = viewModeForPath(modeByPath, activePath);
  const mode = !previewAvailable
    ? "source"
    : storedMode === "wysiwyg" && !wysiwygAvailable
      ? "preview"
      : storedMode;
  const standaloneZoomKey = activePath
    ? `${documentPathKey(activePath)}:${activePreviewTarget?.kind ?? "none"}:${
        activePreviewTarget?.kind === "diagram" ? activePreviewTarget.diagram : ""
      }`
    : "none";
  const pageKind = activePreviewTarget?.kind === "markdown" ||
    activePreviewTarget?.kind === "html" ||
    activePreviewTarget?.kind === "image";
  const standalonePreviewActive = Boolean(
    activePreviewTarget &&
      !pageKind &&
      activePreviewTarget.kind !== "pdf" &&
      activePreviewTarget.kind !== undefined,
  );
  const standaloneZoom = useStandaloneZoom(
    standaloneZoomKey,
    standalonePreviewActive && mode !== "source" && mode !== "wysiwyg",
  );
  const pageZoomKey = activePath ? `${documentPathKey(activePath)}:${activePreviewTarget?.kind ?? "none"}` : "none";
  const pageZoom = usePageZoom(pageZoomKey, Boolean(pageKind) && mode !== "source" && mode !== "wysiwyg");
  const activeGitState = activePath ? gitStates.get(documentPathKey(activePath)) : undefined;
  const gitEnabled = Boolean(activeGitState?.enabled && activePath && !isUntitledPath(activePath));
  const modeBarVisible = Boolean(
    activePath && !gitEnabled && previewAvailable && activePreviewTarget?.kind !== "image",
  );
  const gitFlags = activeGitState?.flags ?? settings.git.flags;
  const gitView = useGitDiff({
    bridge,
    path: activePath,
    content: activeContent,
    enabled: gitEnabled,
    leftSelection: activeGitState?.left ?? null,
    rightSelection: activeGitState?.right ?? null,
    flags: gitFlags,
    settings: settings.git,
  });
  const toggleGit = (): void => {
    if (!activePath || isUntitledPath(activePath)) return;
    if (activeDirty && !gitEnabled) return;
    const key = documentPathKey(activePath);
    const initialView = initialDiffViewForPath(activePath);
    setGitStates((previous) => {
      const next = new Map(previous);
      const current = previous.get(key) ?? {
        enabled: false,
        left: null,
        right: null,
        flags: settings.git.flags,
        view: initialView,
      };
      next.set(key, { ...current, enabled: !current.enabled });
      return next;
    });
  };
  const patchGitDiff = (patch: Partial<DocDiffState>): void => {
    if (!activePath) return;
    const key = documentPathKey(activePath);
    const initialView = initialDiffViewForPath(activePath);
    setGitStates((previous) => {
      const next = new Map(previous);
      const current = previous.get(key) ?? {
        enabled: false,
        left: null,
        right: null,
        flags: settings.git.flags,
        view: initialView,
      };
      next.set(key, { ...current, ...patch });
      return next;
    });
  };
  // Read the current mode's viewport as a source line, so the same place can be
  // restored after switching. WYSIWYG has no source-line map, so it goes through
  // the nearest heading ordinal.
  const captureViewLine = useCallback(
    (from: ViewMode): number | null => {
      if (from === "source" || from === "split") {
        return sourcePaneRef.current?.getViewportLineAtRatio(VIEW_ANCHOR_RATIO) ?? null;
      }
      if (from === "preview") {
        const scroller = workspaceRef.current?.querySelector<HTMLElement>(".preview-scroll");
        return scroller ? previewLineAtRatio(scroller) : null;
      }
      const host = workspaceRef.current?.querySelector<HTMLElement>(".wysiwyg-host");
      if (!host) return null;
      const index = wysiwygHeadingAtRatio(host);
      return index === null ? null : lineForHeadingIndex(outline, index);
    },
    [outline],
  );

  const changeMode = useCallback(
    (next: ViewMode): void => {
      if (!activePath) return;
      if (!previewAvailable && next !== "source") return;
      if (next === "wysiwyg" && !wysiwygAvailable) return;
      const key = documentPathKey(activePath);
      if (next !== mode) {
        const line = captureViewLine(mode);
        if (line !== null) pendingModeRestoreRef.current = { path: key, line };
      }
      setGitStates((previous) => {
        const current = previous.get(key);
        if (!current?.enabled) return previous;
        const updated = new Map(previous);
        updated.set(key, { ...current, enabled: false });
        return updated;
      });
      setModeByPath((previous) => {
        if ((previous.get(key) ?? DEFAULT_VIEW_MODE) === next) return previous;
        const updated = new Map(previous);
        updated.set(key, next);
        return updated;
      });
    },
    [previewAvailable, wysiwygAvailable, activePath, mode, captureViewLine],
  );

  const handleExport = async (format: ExportFormat): Promise<void> => {
    if (!activePath) return;
    try {
      const saved = await exportDocument(
        { path: activePath, content: activeContent, outline },
        format,
        resolveTheme(),
      );
      if (saved) noticeStore.showNotice("info", t("已导出 {0}：{1}", format.toUpperCase(), saved));
    } catch (reason) {
      noticeStore.showNotice("error", reason instanceof Error ? reason.message : String(reason));
    }
  };

  const jumpToOutline = (item: OutlineItem): void => {
    if (!activePath) return;
    if (item.page && activePreviewTarget?.kind === "pdf") {
      const jump = (): void => jumpPdfPage(item.page ?? 1);
      if (mode === "preview") jump();
      else {
        changeMode("preview");
        window.setTimeout(jump, 0);
      }
      return;
    }
    if (mode === "wysiwyg") {
      setWysiwygJump({ index: item.index, token: Date.now() });
      return;
    }
    if (mode === "source" || mode === "split") {
      sourcePaneRef.current?.revealLineAtRatio(item.line, 1 / 3);
      return;
    }
    // Preview: rendered headings can be located by their outline ordinal.
    // Formats without a heading DOM (code, data, diagrams) fall back to source.
    const headings = workspaceRef.current?.querySelectorAll<HTMLElement>(
      ".preview-pane:not([hidden]) .markdown-body :is(h1, h2, h3, h4, h5, h6)",
    );
    if (headings && headings[item.index]) {
      jumpToActiveHeading(item.index);
      return;
    }
    changeMode("source");
    window.setTimeout(() => sourcePaneRef.current?.revealLineAtRatio(item.line, 1 / 3), 0);
  };

  // Rebuild the outline from source text, debounced. PDF bookmarks are supplied
  // asynchronously by the PDF viewer; unsupported or binary formats clear it.
  const outlineFormat = useMemo(
    () => (activePath ? outlineFormatForPath(activePath) : null),
    [activePath],
  );
  useEffect(() => {
    if (activePreviewTarget?.kind === "pdf") return;
    if (!activePath || !outlineFormat || gitEnabled) {
      setOutline([]);
      return;
    }
    const timer = setTimeout(() => setOutline(buildOutline(activeContent, outlineFormat)), 200);
    return () => clearTimeout(timer);
  }, [activePath, activeContent, outlineFormat, gitEnabled, activePreviewTarget]);

  useEffect(() => {
    if (activePreviewTarget?.kind === "pdf") setOutline([]);
  }, [activePath, activePreviewTarget]);

  const displayDocuments = useMemo(
    () =>
      documents.map((document) => {
        const state = docStates.get(document.path);
        return {
          ...document,
          dirty: isDirty(state),
          missing: Boolean(state?.missing),
        };
      }),
    [documents, docStates],
  );
  const dirtyCount = displayDocuments.filter((document) => document.dirty).length;
  const activeDocument = documents.find((document) => document.path === activePath);
  const gitToggleBlocked = activeDirty && !gitEnabled;
  const wailsWindow = typeof (window as Window & { runtime?: unknown }).runtime !== "undefined";

  const workspaceStyle = useMemo(
    () => ({ "--split-ratio": `${splitRatio}%` }) as CSSProperties,
    [splitRatio],
  );

  // Write through a CSS variable instead of inline style so drag updates do not
  // get overwritten by unrelated re-renders. Clamp against the live container
  // width so a width persisted on a wider window is reduced when the window shrinks.
  useLayoutEffect(() => {
    const app = appRef.current;
    if (!app) return;
    const container = app.querySelector<HTMLElement>(".app-main");
    const limit = sidebarMaxWidth(container?.clientWidth ?? 0);
    const clamped = clampSidebarWidth(sidebarWidth, limit);
    if (clamped !== sidebarWidth) {
      setSidebarWidth(clamped);
      return;
    }
    app.style.setProperty("--sidebar-width", `${clamped}px`);
  }, [sidebarWidth]);

  const startWatchingDocument = useCallback((path: string): void => {
    const key = documentPathKey(path);
    if (documentWatchersRef.current.has(key)) return;
    const pending = pendingWatchRef.current.get(key);
    if (pending) {
      pending.generation = watchGenerationRef.current.get(key) ?? 0;
      return;
    }
    const promise = bridge.fs.watchDocument(path);
    const entry = { generation: watchGenerationRef.current.get(key) ?? 0, promise };
    pendingWatchRef.current.set(key, entry);
    void promise
      .then((id) => {
        if (entry.generation !== (watchGenerationRef.current.get(key) ?? 0)) {
          void bridge.fs.unwatchDocument(id).catch(() => undefined);
          return;
        }
        documentWatchersRef.current.set(key, id);
      })
      .catch(() => undefined)
      .finally(() => {
        if (pendingWatchRef.current.get(key) === entry) pendingWatchRef.current.delete(key);
      });
  }, []);

  const stopWatchingDocument = useCallback((path: string): void => {
    const key = documentPathKey(path);
    watchGenerationRef.current.set(key, (watchGenerationRef.current.get(key) ?? 0) + 1);
    const pending = pendingWatchRef.current.get(key);
    if (pending) pending.generation = -1;
    const id = documentWatchersRef.current.get(key);
    documentWatchersRef.current.delete(key);
    if (id) void bridge.fs.unwatchDocument(id).catch(() => undefined);
  }, []);

  const applyDocumentState = useCallback((path: string, doc: MarkdownDocument): void => {
    setDocStates((previous) => {
      if (!previous.has(path)) return previous;
      const next = new Map(previous);
      next.set(path, documentStateFrom(doc, previous.get(path)?.savedOnce ?? false));
      return next;
    });
    setReloadTokens((previous) => new Map(previous).set(path, (previous.get(path) ?? 0) + 1));
    setUnavailableKeys((previous) => {
      if (!previous.has(documentPathKey(path))) return previous;
      const next = new Set(previous);
      next.delete(documentPathKey(path));
      return next;
    });
    void bridge.fs.stat(path).then(setFileStat).catch(() => setFileStat(null));
  }, []);

  const reloadFromDisk = useCallback(
    async (path: string): Promise<void> => {
      try {
        const doc = await bridge.fs.readDocument(path);
        setDocStates((previous) => {
          const next = new Map(previous);
          next.set(path, documentStateFrom(doc, previous.get(path)?.savedOnce ?? false));
          return next;
        });
        setReloadTokens((previous) => new Map(previous).set(path, (previous.get(path) ?? 0) + 1));
        setUnavailableKeys((previous) => {
          const key = documentPathKey(path);
          if (!previous.has(key)) return previous;
          const next = new Set(previous);
          next.delete(key);
          return next;
        });
        if (documentPathKey(activePath) === documentPathKey(path)) {
          void bridge.fs.stat(path).then(setFileStat).catch(() => setFileStat(null));
        }
      } catch (err) {
        noticeStore.showNotice("error", err instanceof Error ? err.message : String(err));
      }
    },
    [activePath],
  );

  /** Migrate an untitled tab to a real path after its file has been created. */
  const commitUntitledSave = useCallback(
    async (path: string, targetPath: string, name: string, result: WriteResult, eol: string): Promise<void> => {
      const oldKey = documentPathKey(path);
      const targetKey = documentPathKey(targetPath);
      sourcePaneRef.current?.forget(path);
      stopWatchingDocument(path);
      documentPathsRef.current.delete(oldKey);
      documentPathsRef.current.set(targetKey, targetPath);
      reloadSequenceRef.current.delete(oldKey);
      conflictPromptRef.current.delete(oldKey);
      setModeByPath((previous) => {
        const next = new Map(previous);
        const mode = next.get(oldKey);
        next.delete(oldKey);
        if (mode) next.set(targetKey, mode);
        return next;
      });
      setReloadTokens((previous) => {
        const next = new Map(previous);
        next.delete(path);
        return next;
      });
      setUnavailableKeys((previous) => {
        if (!previous.has(oldKey)) return previous;
        const next = new Set(previous);
        next.delete(oldKey);
        return next;
      });
      setDocuments((previous) =>
        previous.map((document) =>
          document.path === path ? { ...document, path: targetPath, name } : document,
        ),
      );
      setDocStates((previous) => {
        const next = new Map(previous);
        const saved = next.get(path);
        next.delete(path);
        if (saved) {
          next.set(targetPath, {
            ...saved,
            savedContent: saved.content,
            savedOnce: true,
            hash: result.hash,
            eol,
            readOnly: false,
            missing: false,
            conflict: false,
            size: result.size,
            modifiedAt: result.modifiedAt,
          });
        }
        return next;
      });
      if (activePath === path) setActivePath(targetPath);
      startWatchingDocument(targetPath);
      setTreeRefreshToken((previous) => previous + 1);
    },
    [activePath, startWatchingDocument, stopWatchingDocument],
  );

  /** First save of an untitled tab: open the naming dialog and await its choice. */
  const saveUntitledDocument = useCallback(
    async (path: string): Promise<string | null> => {
      const state = docStatesRef.current.get(path);
      if (!state || (state.readOnly && !state.missing)) return null;
      if (documents.find((document) => document.path === path)?.locked) return null;
      // A second save while the naming dialog is open cancels the first.
      pendingUntitledSaveRef.current?.resolve(null);
      const choice = await new Promise<{ name: string; directory: string } | null>((resolve) => {
        pendingUntitledSaveRef.current = { sourcePath: path, resolve };
        setNewDocRequest({
          directory: state.missing ? path.replace(/[\\/][^\\/]*$/, "") : (rootPaths[0] ?? ""),
          rootPaths,
          initialName: state.missing ? baseName(path) : untitledName(path) || DEFAULT_UNTITLED_NAME,
          title: state.missing ? t("另存为") : "保存文档",
          submitLabel: "保存",
          keepNameAsTyped: true,
        });
      });
      if (!choice) return null;
      const name = choice.name.trim();
      if (!name || /[\\/:*?"<>|]/.test(name) || name === "." || name === ".." || name.endsWith(".")) {
        noticeStore.showNotice("error", t("名称无效"));
        return null;
      }
      const eolSetting = settingsRef.current.editor.eol;
      const eol = eolSetting === "preserve" ? state.eol : eolSetting;
      const current = docStatesRef.current.get(path) ?? state;
      for (let ordinal = 1; ordinal <= 10000; ordinal += 1) {
        const fileName = withNameOrdinal(name, ordinal);
        const targetPath = joinDocumentPath(choice.directory, fileName);
        try {
          const created = await bridge.fs.createDocument(targetPath);
          const result = await bridge.fs.writeText({
            path: targetPath,
            content: current.content,
            baseHash: created.hash,
            eol,
          });
          await commitUntitledSave(path, targetPath, fileName, result, eol);
          return targetPath;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (message.startsWith(fileExistsPrefix)) continue;
          noticeStore.showNotice("error", message);
          return null;
        }
      }
      noticeStore.showNotice("error", t("未找到可用的文件名"));
      return null;
    },
    [documents, rootPaths, bridge, commitUntitledSave],
  );

  const saveDocument = useCallback(
    async (path: string, options: { force?: boolean } = {}): Promise<boolean> => {
      if (isUntitledPath(path)) {
        const saved = await saveUntitledDocument(path);
        return saved !== null;
      }
      const state = docStatesRef.current.get(path);
      if (state?.missing) {
        const saved = await saveUntitledDocument(path);
        return saved !== null;
      }
      if (!state || state.readOnly || state.content === state.savedContent) return true;
      const eolSetting = settingsRef.current.editor.eol;
      const eol = eolSetting === "preserve" ? state.eol : eolSetting;
      try {
        const result = await bridge.fs.writeText({
          path,
          content: state.content,
          baseHash: options.force ? "" : state.hash,
          eol,
        });
        setDocStates((previous) => {
          const current = previous.get(path);
          if (!current) return previous;
          const next = new Map(previous);
          next.set(path, {
            ...current,
            savedContent: current.content,
            savedOnce: true,
            hash: result.hash,
            eol,
            readOnly: false,
            missing: false,
            conflict: false,
            size: result.size,
            modifiedAt: result.modifiedAt,
          });
          return next;
        });
        setUnavailableKeys((previous) => {
          const key = documentPathKey(path);
          if (!previous.has(key)) return previous;
          const next = new Set(previous);
          next.delete(key);
          return next;
        });
        if (documentPathKey(activePath) === documentPathKey(path)) setFileStat({
          size: result.size,
          modifiedAt: result.modifiedAt,
        });
        setGitRefreshToken((previous) => previous + 1);
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.startsWith(fileChangedPrefix) && !options.force) {
          const overwrite = t("覆盖");
          const reload = t("重新载入");
          const choice = await bridge.ui.confirmChoice(
            t("文件已被外部修改"),
            t("「{0}」要覆盖还是重新载入？", baseName(path)),
            { buttons: [overwrite, reload], defaultButton: reload, tone: "warning" },
          );
          if (choice === overwrite) return saveDocument(path, { force: true });
          if (choice === reload) {
            await reloadFromDisk(path);
            return false;
          }
          return false;
        }
        if (message.startsWith(encodingUnsupportedPrefix)) {
          setDocStates((previous) => {
            const current = previous.get(path);
            if (!current) return previous;
            const next = new Map(previous);
            next.set(path, { ...current, readOnly: true });
            return next;
          });
        }
        noticeStore.showNotice("error", message);
        return false;
      }
    },
    [activePath, reloadFromDisk, saveUntitledDocument],
  );

  const handleExternalConflict = useCallback(
    (path: string): void => {
      const key = documentPathKey(path);
      if (conflictPromptRef.current.has(key)) return;
      conflictPromptRef.current.add(key);
      const overwrite = t("覆盖");
      const reload = t("重新载入");
      void bridge.ui
        .confirmChoice(
          t("文件已被外部修改"),
          t("「{0}」要覆盖还是重新载入？", baseName(path)),
          { buttons: [overwrite, reload], defaultButton: reload, tone: "warning" },
        )
        .then((choice) => {
          conflictPromptRef.current.delete(key);
          if (choice === overwrite) void saveDocument(path, { force: true });
          else if (choice === reload) void reloadFromDisk(path);
        });
    },
    [reloadFromDisk, saveDocument],
  );

  const saveTab = useCallback(
    async (path: string): Promise<string | null> => {
      if (isUntitledPath(path) || docStatesRef.current.get(path)?.missing) {
        return saveUntitledDocument(path);
      }
      return (await saveDocument(path)) ? path : null;
    },
    [saveDocument, saveUntitledDocument],
  );

  /** Keep a deleted file's tab visible and mark it as needing Save As. */
  const markDocumentMissing = useCallback(
    (path: string): void => {
      const key = documentPathKey(path);
      setDocStates((previous) => {
        const current = previous.get(path);
        if (!current || current.missing) return previous;
        const next = new Map(previous);
        next.set(path, { ...current, readOnly: true, missing: true });
        return next;
      });
      setUnavailableKeys((previous) => {
        if (previous.has(key)) return previous;
        return new Set(previous).add(key);
      });
      if (documentPathKey(activePath) === key) setFileStat(null);
    },
    [activePath],
  );

  /** Re-read one open document after an external change, preserving local edits. */
  const syncDocumentFromDisk = useCallback(
    (path: string): void => {
      const key = documentPathKey(path);
      if (!docStatesRef.current.has(path)) return;
      const sequence = (reloadSequenceRef.current.get(key) ?? 0) + 1;
      reloadSequenceRef.current.set(key, sequence);
      void bridge.fs
        .readDocument(path)
        .then((doc) => {
          if (reloadSequenceRef.current.get(key) !== sequence) return;
          const current = docStatesRef.current.get(path);
          if (!current || (doc.hash === current.hash && !current.missing)) return;
          if (current.missing) {
            if (current.content !== current.savedContent) handleExternalConflict(path);
            else applyDocumentState(path, doc);
            return;
          }
          if (isDirty(current)) {
            handleExternalConflict(path);
            return;
          }
          applyDocumentState(path, doc);
        })
        .catch(() => {
          if (reloadSequenceRef.current.get(key) !== sequence) return;
          markDocumentMissing(path);
        });
    },
    [applyDocumentState, handleExternalConflict, markDocumentMissing],
  );

  /** Ctrl+N creates an in-memory Markdown tab, matching panda-live's untitled documents. */
  const createUntitledDocument = useCallback((): void => {
    const name = nextUntitledName(
      documents.map((document) => untitledName(document.path)).filter(Boolean),
    );
    const path = makeUntitledPath(name);
    setDocuments((previous) => [...previous, { path, name, locked: false }]);
    setDocStates(
      (previous) =>
        new Map(previous).set(path, {
          content: "",
          savedContent: "",
          savedOnce: false,
          hash: "",
          eol: "lf",
          encoding: "utf-8",
          readOnly: false,
          missing: false,
          conflict: false,
          size: 0,
          modifiedAt: 0,
        }),
    );
    setActivePath(path);
    setModeByPath((previous) =>
      new Map(previous).set(documentPathKey(path), initialModeForNewDocument(path)),
    );
    pendingFocusPathRef.current = path;
  }, [documents]);

  useEffect(() => {
    if (!shouldFocusNewDocument(pendingFocusPathRef.current, activePath, mode)) return;
    pendingFocusPathRef.current = null;
    sourcePaneRef.current?.focus();
  }, [activePath, mode]);

  useEffect(() => {
    let disposed = false;
    const bootstrap = async (): Promise<void> => {
      noticeStore.load();
      await settingsStore.load(bridge);
      const saved = await loadSession(bridge);
      const restoredSession = await restoreSession(bridge, saved);
      const states = await Promise.all(
        restoredSession.session.documents.map(async (document) => {
          if (isUntitledPath(document.path)) {
            return [
              document.path,
              {
                content: restoredSession.contents.get(document.path) ?? "",
                savedContent: "",
                savedOnce: false,
                hash: "",
                eol: "lf",
                encoding: "utf-8",
                readOnly: false,
                missing: false,
                conflict: false,
                size: 0,
                modifiedAt: 0,
              },
            ] as const;
          }
          if (isBinaryPreviewTarget(previewTargetForPath(document.path))) {
            return [document.path, binaryDocumentState()] as const;
          }
          try {
            return [document.path, documentStateFrom(await bridge.fs.readDocument(document.path))] as const;
          } catch {
            const content = restoredSession.contents.get(document.path) ?? "";
            return [
              document.path,
              {
                content,
                savedContent: content,
                savedOnce: false,
                hash: "",
                eol: "lf",
                encoding: "unknown",
                readOnly: true,
                missing: true,
                conflict: false,
                size: 0,
                modifiedAt: 0,
              },
            ] as const;
          }
        }),
      );
      if (disposed) return;
      setRootPaths(restoredSession.session.rootPaths);
      setRecent(restoredSession.session.recent);
      documentPathsRef.current = new Map(
        restoredSession.session.documents.map((document) => [
          documentPathKey(document.path),
          document.path,
        ]),
      );
      setDocuments(restoredSession.session.documents);
      setDocStates(new Map(states));
      setActivePath(restoredSession.session.activePath);
      lockSequenceRef.current = maxLockOrder(restoredSession.session.documents);
      for (const document of restoredSession.session.documents) {
        if (!isUntitledPath(document.path) && !isBinaryPreviewTarget(previewTargetForPath(document.path))) {
          startWatchingDocument(document.path);
        }
      }
      restoredRef.current = true;
      setRestored(true);
    };
    void bootstrap();
    return () => {
      disposed = true;
    };
  }, [startWatchingDocument]);

  useEffect(() => {
    if (!wailsWindow) return;
    void WindowIsMaximised().then(setMaximised);
    const onResize = (): void => {
      void WindowIsMaximised().then(setMaximised);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [wailsWindow]);

  const titleBarDrag = useMemo(() => ({ "--wails-draggable": "drag" }) as CSSProperties, []);
  const mathSignature = settings ? mathOptionsSignature() : "";

  useEffect(() => {
    let disposed = false;
    setFileStat(null);
    if (!activePath || isUntitledPath(activePath)) return;
    void bridge.fs.stat(activePath).then((stat) => {
      if (!disposed) setFileStat(stat);
    });
    return () => {
      disposed = true;
    };
  }, [activePath]);

  const addRoot = useCallback((path: string): void => {
    setRootPaths((previous) => (previous.includes(path) ? previous : [...previous, path]));
    setSidebarVisible(true);
    setSidebarTab("files");
  }, []);

  const openPath = useCallback(
    async (path: string, folderHint?: string): Promise<void> => {
      const canonical = normalizeDocumentPath(path);
      if (!canonical) return;
      try {
        const key = documentPathKey(canonical);
        const targetPath = documentPathsRef.current.get(key) ?? canonical;
        documentPathsRef.current.set(key, targetPath);
        if (!docStatesRef.current.has(targetPath)) {
          if (isBinaryPreviewTarget(previewTargetForPath(canonical))) {
            setDocStates((previous) => new Map(previous).set(targetPath, binaryDocumentState()));
          } else {
            const doc = await bridge.fs.readDocument(canonical);
            setDocStates((previous) => new Map(previous).set(targetPath, documentStateFrom(doc)));
          }
        }
        setDocuments((previous) =>
          previous.some((document) => documentPathKey(document.path) === key)
            ? previous
            : [...previous, { path: canonical, name: baseName(canonical), locked: false }],
        );
        if (!isUntitledPath(canonical)) {
          setRecent((previous) =>
            addRecent(previous, {
              path: canonical,
              name: baseName(canonical),
              openedAt: Date.now(),
            }),
          );
        }
        setActivePath(targetPath);
        if (!isBinaryPreviewTarget(previewTargetForPath(targetPath))) startWatchingDocument(targetPath);
        if (folderHint) addRoot(folderHint);
      } catch (err) {
        noticeStore.showNotice("error", err instanceof Error ? err.message : String(err));
      }
    },
    [addRoot, startWatchingDocument],
  );

  /** Open a workspace search hit, jumping to its line in source view. */
  const openSearchResult = useCallback(
    (path: string, line: number): void => {
      setWorkspaceSearchOpen(false);
      void openPath(path).then(() => {
        if (gitEnabled) return;
        if (mode === "wysiwyg" || mode === "preview") changeMode("source");
        if (line > 0) {
          window.setTimeout(() => sourcePaneRef.current?.revealLineAtRatio(line, 1 / 3), 0);
        }
      });
    },
    [openPath, gitEnabled, mode, changeMode],
  );

  /** Open a file reported by the Git panel and enable its diff view. */
  const openGitFile = useCallback(
    (path: string): void => {
      const canonical = normalizeDocumentPath(path);
      if (!canonical) return;
      const key = documentPathKey(canonical);
      void openPath(path).then(() => {
        setGitStates((previous) => {
          const next = new Map(previous);
          const existing = next.get(key) ?? {
            enabled: false,
            left: null,
            right: null,
            flags: settings.git.flags,
            view: initialDiffViewForPath(canonical),
          };
          next.set(key, { ...existing, enabled: true });
          return next;
        });
      });
    },
    [openPath, settings.git.flags],
  );

  useEffect(() => {
    const runtime = (window as Window & { runtime?: unknown }).runtime;
    if (typeof runtime === "undefined") return;
    OnFileDrop((_x: number, _y: number, paths: string[]) => {
      if (!Array.isArray(paths) || paths.length === 0) return;
      void bridge.fs
        .classifyDroppedPaths(paths)
        .then((items) => {
          if (items.length === 0) noticeStore.showNotice("error", t("仅支持受支持的文本文件与文件夹。"));
          for (const item of items) {
            if (item.isDir) addRoot(item.path);
            else if (item.isEditable) void openPath(item.path);
            else noticeStore.showNotice("error", t("仅支持受支持的文本文件与文件夹。"));
          }
        })
        .catch((err: unknown) =>
          noticeStore.showNotice("error", err instanceof Error ? err.message : String(err)),
        );
    }, false);
    return () => OnFileDropOff();
  }, [addRoot, openPath]);

  // An embedded HTML iframe swallows file drops before Wails can resolve the
  // local paths. Its bridge reports file dragover, so activate the drop state
  // and let CSS make the frame pointer-transparent for the rest of the drag.
  useEffect(() => {
    const onHtmlFileDrag = (): void => {
      dropDepthRef.current = Math.max(1, dropDepthRef.current);
      setDropActive(true);
      if (dropTimerRef.current !== null) window.clearTimeout(dropTimerRef.current);
      // A drag cancelled over the iframe never produces a host drop event.
      dropTimerRef.current = window.setTimeout(() => {
        dropDepthRef.current = 0;
        dropTimerRef.current = null;
        setDropActive(false);
      }, 8000);
    };
    window.addEventListener(HTML_FILE_DRAG_EVENT, onHtmlFileDrag);
    return () => {
      window.removeEventListener(HTML_FILE_DRAG_EVENT, onHtmlFileDrag);
      if (dropTimerRef.current !== null) window.clearTimeout(dropTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const runtime = (window as Window & { runtime?: unknown }).runtime;
    if (typeof runtime === "undefined") return;
    const off = EventsOn("app:open-path", (payload: { path?: unknown }) => {
      const path = payload?.path;
      if (typeof path !== "string" || path.length === 0) return;
      if (restoredRef.current) void openPath(path);
      else launchPathsRef.current.push(path);
    });
    return () => off();
  }, [openPath]);

  useEffect(() => {
    const runtime = (window as Window & { runtime?: unknown }).runtime;
    if (typeof runtime === "undefined") return;
    const off = EventsOn(DOCUMENT_CHANGED_EVENT, (payload: unknown) => {
      const change = parseDocumentChange(payload);
      if (!change) return;
      const key = documentPathKey(change.path);
      const path = documentPathsRef.current.get(key);
      const state = path ? docStatesRef.current.get(path) : undefined;
      if (!path || !state) return;

      if (change.type === "unlink") {
        markDocumentMissing(path);
        return;
      }

      syncDocumentFromDisk(path);
    });
    return () => off();
  }, [markDocumentMissing, syncDocumentFromDisk]);

  useEffect(() => {
    const runtime = (window as Window & { runtime?: unknown }).runtime;
    if (typeof runtime === "undefined") return;
    const off = EventsOn(unsavedExitEvent, (payload: { count?: unknown }) => {
      const count = typeof payload?.count === "number" ? payload.count : dirtyCount;
      const cancel = t("取消");
      if (count <= 0) {
        void bridge.ui
          .confirmChoice(t("退出应用"), t("确定要退出 Panda Live Lite 吗？"), {
            buttons: [t("确定"), cancel],
            defaultButton: cancel,
          })
          .then((choice) => {
            if (choice !== t("确定")) {
              void bridge.ui.cancelQuit();
              return;
            }
            void bridge.ui.approveQuit();
          });
        return;
      }
      const save = t("保存并关闭");
      const discard = t("放弃修改");
      void bridge.ui
        .confirmChoice(t("退出应用"), t("有 {0} 个文档未保存，是否保存？", count), {
          buttons: [save, discard, cancel],
          defaultButton: cancel,
          tone: "warning",
        })
        .then(async (choice) => {
          if (choice === save) {
            for (const path of [...docStatesRef.current.keys()]) {
              if (isDirty(docStatesRef.current.get(path)) && !(await saveTab(path))) {
                await bridge.ui.cancelQuit();
                return;
              }
            }
          } else if (choice !== discard) {
            await bridge.ui.cancelQuit();
            return;
          }
          await bridge.ui.setUnsavedCount(0);
          await bridge.ui.approveQuit();
        });
    });
    return () => off();
  }, [dirtyCount, saveTab]);

  useEffect(() => {
    void bridge.ui.setUnsavedCount(dirtyCount).catch(() => undefined);
  }, [dirtyCount, bridge]);

  useEffect(
    () => () => {
      for (const key of [...documentWatchersRef.current.keys()]) stopWatchingDocument(key);
      const workspaceId = workspaceWatcherRef.current;
      workspaceWatcherRef.current = "";
      if (workspaceId) void bridge.fs.unwatchWorkspace(workspaceId).catch(() => undefined);
    },
    [bridge, stopWatchingDocument],
  );

  useEffect(() => {
    if (!restored) return;
    const drain = (): void => {
      for (const path of launchPathsRef.current.splice(0)) void openPath(path);
    };
    void bridge.shell
      .getPendingOpenPaths()
      .then((paths) => {
        if (Array.isArray(paths)) launchPathsRef.current.push(...paths);
        drain();
      })
      .catch(drain);
  }, [restored, bridge, openPath]);

  const drafts = useMemo(
    () =>
      documents
        .filter((document) => isUntitledPath(document.path))
        .map((document) => ({
          path: document.path,
          name: document.name,
          content: docStates.get(document.path)?.content ?? "",
          locked: document.locked,
          lockOrder: document.lockOrder,
        })),
    [documents, docStates],
  );
  useEffect(() => {
    if (!restored) return;
    const timer = window.setTimeout(() => {
      void saveSession(bridge, buildSession({ rootPaths, documents, activePath, drafts, recent }));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [restored, rootPaths, documents, activePath, drafts, recent]);

  // Ctrl+F/H open the find panel on the focused pane: source in source mode,
  // source or preview in split mode (by focus), preview/wysiwyg otherwise.
  // Unsupported views (Git, image) dismiss all panels instead of opening one.
  const dismissFind = useCallback((): void => {
    sourcePaneRef.current?.closeSearch();
    setFindDismissToken((previous) => previous + 1);
  }, []);

  // Switching into a view that cannot be searched closes any open find panel.
  const unsupportedView = gitEnabled || isBinaryPreviewTarget(activePreviewTarget);
  const wasUnsupportedRef = useRef(unsupportedView);
  useEffect(() => {
    if (unsupportedView && !wasUnsupportedRef.current) dismissFind();
    wasUnsupportedRef.current = unsupportedView;
  }, [unsupportedView, dismissFind]);

  useEffect(() => {
    /** Single-line selected text (≤100 chars) carried into the find box. */
    const selectedSeed = (): string | undefined => {
      const text = window.getSelection()?.toString() ?? "";
      if (!text || text.length > 100 || /[\r\n]/.test(text)) return undefined;
      return text;
    };
    /** Record which pane owns find in split mode; used by the next Ctrl+F/H/G. */
    const trackSurface = (target: EventTarget | null): void => {
      const element = target instanceof Element ? target : null;
      if (element?.closest(".source-editor")) findSurfaceRef.current = "source";
      else if (element?.closest(".wysiwyg-host")) findSurfaceRef.current = "wysiwyg";
      else if (element?.closest(".preview-pane")) findSurfaceRef.current = "preview";
    };

    const onPointerDown = (event: PointerEvent): void => {
      trackSurface(event.target);
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      trackSurface(document.activeElement);
      if (!event.ctrlKey && !event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === "n") {
        event.preventDefault();
        createUntitledDocument();
        return;
      }
      if (key === "s") {
        event.preventDefault();
        if (activePath) void saveDocument(activePath);
        return;
      }
      if ((key === "f" || key === "h") && !event.defaultPrevented) {
        event.preventDefault();
        const unsupported = gitEnabled || isBinaryPreviewTarget(activePreviewTarget);
        if (unsupported) {
          dismissFind();
          return;
        }
        const replace = key === "h";
        // Which pane should own the panel.
        const surface = mode === "split" ? findSurfaceRef.current : mode;
        if (surface === "source" || (surface === "wysiwyg" && !wysiwygAvailable)) {
          // CodeMirror opens its own panel and reads the selection itself.
          sourcePaneRef.current?.openSearch(replace);
          return;
        }
        const seed = selectedSeed();
        setFindSeed(seed);
        // Preview find is read-only: Ctrl+H is equivalent to Ctrl+F there.
        setFindMode(replace && surface !== "preview" ? "replace" : "find");
        setFindToken((previous) => previous + 1);
      }
      if (key === "g" && !event.defaultPrevented && (mode === "source" || mode === "split")) {
        if (gitEnabled || (mode === "split" && findSurfaceRef.current !== "source")) return;
        event.preventDefault();
        void promptStore
          .ask({
            title: t("跳转到行"),
            label: t("输入行号或 行:列"),
            initial: "",
            confirmText: t("跳转"),
          })
          .then((value) => {
            if (!value) return;
            const match = /^(\d+)(?::(\d+))?$/.exec(value.trim());
            if (!match) return;
            sourcePaneRef.current?.gotoLine(Number(match[1]), match[2] ? Number(match[2]) : 1);
          });
      }
      if (key === "d" && event.shiftKey) {
        event.preventDefault();
        toggleGit();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    activePath,
    mode,
    gitEnabled,
    activePreviewTarget,
    wysiwygAvailable,
    saveDocument,
    createUntitledDocument,
    toggleGit,
    dismissFind,
  ]);

  useEffect(() => {
    if (!noticesOpen) return;
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setNoticesOpen(false);
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [noticesOpen]);

  useEffect(() => {
    const onOpen = (event: Event): void => {
      const detail = (event as CustomEvent<ViewerOpenDetail>).detail;
      if (!detail) return;
      setViewer({ ...detail, id: Date.now() });
    };
    window.addEventListener(VIEWER_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(VIEWER_OPEN_EVENT, onOpen);
  }, []);

  // Split view maps both panes onto the same 1/3 viewport marker. Programmatic
  // scroll writes are ignored once at their expected position so the two panes
  // do not ping-pong; real input clears the pending echo.
  useEffect(() => {
    if (mode !== "split") return;
    const source = sourcePaneRef.current?.scroller();
    const preview = workspaceRef.current?.querySelector<HTMLElement>(".preview-scroll");
    if (!source || !preview) return;
    const ratio = 1 / 3;
    const echoMs = 250;
    type Pane = "source" | "preview";
    const expected = new Map<Pane, { top: number; until: number }>();
    const panes: Record<Pane, HTMLElement> = { source, preview };

    const readAnchors = (): { elements: HTMLElement[]; anchors: LineAnchorGeometry[] } =>
      collectPreviewAnchors(preview);

    const writeScroll = (pane: Pane, top: number): void => {
      const host = panes[pane];
      if (Math.abs(host.scrollTop - top) < 1) return;
      host.scrollTop = top;
      expected.set(pane, { top: host.scrollTop, until: performance.now() + echoMs });
    };

    // A single programmatic scrollTop write can emit several scroll events
    // (CodeMirror virtual scrolling re-measures after layout). Treat any position
    // close to the written target as echo for the whole window; a real scroll
    // moves away from the target. This stops the two panes ping-ponging.
    const isEcho = (pane: Pane): boolean => {
      const result = isEchoScroll(expected.get(pane), panes[pane].scrollTop, performance.now());
      if (!result.keep) expected.delete(pane);
      return result.echo;
    };

    const apply = (from: Pane): void => {
      const { elements, anchors } = readAnchors();
      if (anchors.length === 0) {
        const sourceRatio = elementScrollRatio(source);
        if (from === "source" && sourceRatio !== null) {
          writeScroll("preview", scrollTopForRatio(preview, sourceRatio));
        } else {
          const previewRatio = elementScrollRatio(preview);
          if (previewRatio !== null) writeScroll("source", scrollTopForRatio(source, previewRatio));
        }
        return;
      }
      if (from === "source") {
        const line = sourcePaneRef.current?.getViewportLineAtRatio(ratio);
        if (!line) return;
        const index = nearestAnchorForLine(anchors, line);
        const target = index === null ? undefined : elements[index];
        if (!target) return;
        const rect = target.getBoundingClientRect();
        writeScroll("preview", ratioScrollTop(preview.scrollTop, rect.top - preview.getBoundingClientRect().top, preview.clientHeight, ratio));
        return;
      }
      const marker = preview.scrollTop + preview.clientHeight * ratio;
      const index = nearestAnchorForViewportTop(anchors, marker);
      const anchor = index === null ? undefined : anchors[index];
      if (!anchor?.start) return;
      if (sourcePaneRef.current?.getViewportLineAtRatio(ratio) === anchor.start) return;
      sourcePaneRef.current?.revealLineAtRatio(anchor.start, ratio);
      expected.set("source", { top: source.scrollTop, until: performance.now() + echoMs });
    };

    const onSource = (): void => {
      if (!isEcho("source")) apply("source");
    };
    const onPreview = (): void => {
      if (!isEcho("preview")) apply("preview");
    };
    const clearEcho = (): void => expected.clear();
    source.addEventListener("scroll", onSource, { passive: true });
    preview.addEventListener("scroll", onPreview, { passive: true });
    for (const element of [source, preview]) {
      element.addEventListener("wheel", clearEcho, { passive: true });
      element.addEventListener("pointerdown", clearEcho, { passive: true });
      element.addEventListener("keydown", clearEcho, { passive: true });
    }
    window.addEventListener("pointerdown", clearEcho, true);
    return () => {
      source.removeEventListener("scroll", onSource);
      preview.removeEventListener("scroll", onPreview);
      for (const element of [source, preview]) {
        element.removeEventListener("wheel", clearEcho);
        element.removeEventListener("pointerdown", clearEcho);
        element.removeEventListener("keydown", clearEcho);
      }
      window.removeEventListener("pointerdown", clearEcho, true);
    };
  }, [mode, activePath, activeContent]);

  // Restore the captured logical position after a mode switch. The incoming
  // pane is hidden until this render commits, so defer one frame to let it lay
  // out. Each target mode consumes the same source-line anchor.
  useEffect(() => {
    const pending = pendingModeRestoreRef.current;
    if (!pending || pending.path !== documentPathKey(activePath)) return;
    pendingModeRestoreRef.current = null;
    const line = pending.line;
    const frame = requestAnimationFrame(() => {
      if (mode === "source" || mode === "split") {
        const source = sourcePaneRef.current;
        if (source && !source.isLineVisible(line)) {
          source.revealLineAtRatio(line, VIEW_ANCHOR_RATIO);
        }
      } else if (mode === "preview") {
        const scroller = workspaceRef.current?.querySelector<HTMLElement>(".preview-scroll");
        if (scroller && !isLineVisibleInPreview(scroller, line)) revealLineInPreview(scroller, line);
      } else {
        // WYSIWYG has no source-line map; land on the nearest preceding heading.
        const index = headingIndexForLine(outline, line);
        const host = workspaceRef.current?.querySelector<HTMLElement>(".wysiwyg-host");
        if (!host || !isHeadingVisibleInWysiwyg(host, index)) {
          setWysiwygJump({ index, token: Date.now() });
        }
      }
    });
    return () => cancelAnimationFrame(frame);
    // outline is read at restore time; mode/activePath drive the effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, activePath]);

  const openFile = async (): Promise<void> => {
    try {
      const path = await bridge.fs.openFile();
      if (path) await openPath(path);
    } catch (err) {
      noticeStore.showNotice("error", err instanceof Error ? err.message : String(err));
    }
  };

  const pickRoot = async (): Promise<void> => {
    try {
      const path = await bridge.fs.openDirectory();
      if (path) addRoot(path);
    } catch (err) {
      noticeStore.showNotice("error", err instanceof Error ? err.message : String(err));
    }
  };

  const openNewDocument = (): void => {
    setNewDocRequest({
      directory: rootPaths[0] ?? "",
      rootPaths,
    });
  };

  const onDocumentCreated = (path: string): void => {
    setNewDocRequest(null);
    setTreeRefreshToken((previous) => previous + 1);
    void openPath(path).then(() => {
      setModeByPath((previous) =>
        new Map(previous).set(documentPathKey(path), "source"),
      );
    });
  };

  /** Unified named-dialog submit: untitled saves resolve the pending promise. */
  const onNamedDialogSubmit = (name: string, directory: string): void => {
    setNewDocRequest(null);
    const pending = pendingUntitledSaveRef.current;
    if (!pending) return;
    pendingUntitledSaveRef.current = null;
    pending.resolve({ name, directory });
  };

  /** Cancel either dialog; untitled-save cancellations resolve to null. */
  const onDocumentDialogClose = (): void => {
    setNewDocRequest(null);
    const pending = pendingUntitledSaveRef.current;
    pendingUntitledSaveRef.current = null;
    pending?.resolve(null);
  };

  const forgetDocumentRuntimeState = useCallback(
    (path: string): void => {
      const key = documentPathKey(path);
      stopWatchingDocument(path);
      sourcePaneRef.current?.forget(path);
      documentPathsRef.current.delete(key);
      reloadSequenceRef.current.delete(key);
      conflictPromptRef.current.delete(key);
      setModeByPath((previous) => {
        if (!previous.has(key)) return previous;
        const next = new Map(previous);
        next.delete(key);
        return next;
      });
      setReloadTokens((previous) => {
        const next = new Map(previous);
        next.delete(path);
        return next;
      });
      setUnavailableKeys((previous) => {
        if (!previous.has(key)) return previous;
        const next = new Set(previous);
        next.delete(key);
        return next;
      });
    },
    [stopWatchingDocument],
  );

  /**
   * Migrate every path-keyed state from an old path to its renamed path.
   * `watch` is false for untitled renames, which must not call the backend.
   */
  const migrateRenamedPaths = useCallback(
    (pairs: Array<{ from: string; to: string }>, watch = true): void => {
      if (pairs.length === 0) return;
      const remapKey = <T,>(map: Map<string, T>): Map<string, T> => {
        const next = new Map(map);
        for (const { from, to } of pairs) {
          const oldKey = documentPathKey(from);
          const newKey = documentPathKey(to);
          if (!next.has(oldKey)) continue;
          next.set(newKey, next.get(oldKey)!);
          next.delete(oldKey);
        }
        return next;
      };
      const remapPathMap = <T,>(map: Map<string, T>): Map<string, T> => {
        const next = new Map(map);
        for (const { from, to } of pairs) {
          if (!next.has(from)) continue;
          next.set(to, next.get(from)!);
          next.delete(from);
        }
        return next;
      };
      const remapSet = (set: Set<string>): Set<string> => {
        const next = new Set(set);
        for (const { from, to } of pairs) {
          const oldKey = documentPathKey(from);
          const newKey = documentPathKey(to);
          if (next.has(oldKey)) {
            next.add(newKey);
            next.delete(oldKey);
          }
        }
        return next;
      };

      for (const { from, to } of pairs) {
        if (watch) stopWatchingDocument(from);
        sourcePaneRef.current?.forget(from);
        documentPathsRef.current.delete(documentPathKey(from));
        documentPathsRef.current.set(documentPathKey(to), to);
        reloadSequenceRef.current.delete(documentPathKey(from));
        conflictPromptRef.current.delete(documentPathKey(from));
      }
      setModeByPath(remapKey);
      setGitStates(remapKey);
      setUnavailableKeys(remapSet);
      setReloadTokens(remapPathMap);
      setDocStates(remapPathMap);
      setDocuments((previous) =>
        previous.map((document) => {
          const hit = pairs.find((pair) => pair.from === document.path);
          return hit ? { ...document, path: hit.to, name: baseName(hit.to) } : document;
        }),
      );
      setRecent((previous) =>
        previous.map((entry) => {
          const hit = pairs.find((pair) => pair.from === entry.path);
          return hit ? { ...entry, path: hit.to, name: baseName(hit.to) } : entry;
        }),
      );
      const activeHit = pairs.find((pair) => pair.from === activePath);
      if (activeHit) setActivePath(activeHit.to);
      if (watch) for (const { to } of pairs) startWatchingDocument(to);
    },
    [activePath, startWatchingDocument, stopWatchingDocument],
  );

  // One backend watcher covers every workspace root and all open documents.
  useEffect(() => {
    if (!restored || rootPaths.length === 0) return;
    const generation = ++workspaceWatchGenerationRef.current;
    let disposed = false;
    void bridge.fs.watchWorkspace(rootPaths).then(
      (id) => {
        if (disposed || generation !== workspaceWatchGenerationRef.current) {
          void bridge.fs.unwatchWorkspace(id).catch(() => undefined);
          return;
        }
        workspaceWatcherRef.current = id;
      },
      () => undefined,
    );
    return () => {
      disposed = true;
      const id = workspaceWatcherRef.current;
      workspaceWatcherRef.current = "";
      if (id) void bridge.fs.unwatchWorkspace(id).catch(() => undefined);
    };
  }, [bridge, restored, rootPaths]);

  useEffect(() => {
    const runtime = (window as Window & { runtime?: unknown }).runtime;
    if (typeof runtime === "undefined") return;
    const off = EventsOn(WORKSPACE_CHANGED_EVENT, (payload: unknown) => {
      const changes = parseWorkspaceChanges(payload);
      if (changes.length === 0) return;
      setTreeRefreshToken((previous) => previous + 1);
      setGitRefreshToken((previous) => previous + 1);

      void (async () => {
        const added = changes.filter((change) => change.type === "add");
        const handled = new Set<string>();
        for (const change of changes) {
          if (change.type !== "unlink") continue;
          const key = documentPathKey(change.path);
          const from = documentPathsRef.current.get(key);
          if (!from || handled.has(key)) continue;
          const state = docStatesRef.current.get(from);
          if (!state) continue;
          let renamed = false;
          for (const candidate of added) {
            const candidateKey = documentPathKey(candidate.path);
            if (baseName(candidate.path) !== baseName(from) || candidateKey === key || handled.has(candidateKey)) {
              continue;
            }
            try {
              const doc = await bridge.fs.readDocument(candidate.path);
              if (doc.hash !== state.hash) continue;
              migrateRenamedPaths([{ from, to: candidate.path }]);
              setDocStates((previous) => {
                const current = previous.get(candidate.path);
                if (!current) return previous;
                const next = new Map(previous);
                next.set(candidate.path, { ...current, readOnly: doc.readOnly, missing: false });
                return next;
              });
              setUnavailableKeys((previous) => {
                if (!previous.has(candidateKey)) return previous;
                const next = new Set(previous);
                next.delete(candidateKey);
                return next;
              });
              handled.add(candidateKey);
              renamed = true;
              break;
            } catch {
              // A same-name file with different content is not this rename.
            }
          }
          if (!renamed) {
            markDocumentMissing(from);
            handled.add(key);
          }
        }
        for (const change of changes) {
          if (change.type === "unlink") continue;
          const path = documentPathsRef.current.get(documentPathKey(change.path));
          if (path && !handled.has(documentPathKey(path))) syncDocumentFromDisk(path);
        }
      })();
    });
    return () => off();
  }, [bridge, markDocumentMissing, migrateRenamedPaths, syncDocumentFromDisk]);

  const renameWorkspaceNode = useCallback(
    async (path: string, isDir: boolean, nextName: string): Promise<void> => {
      let newPath: string;
      try {
        newPath = await bridge.fs.rename(path, nextName);
      } catch (err) {
        noticeStore.showNotice("error", err instanceof Error ? err.message : String(err));
        return;
      }
      const pairs = [...docStatesRef.current.keys()]
        .map((openPath) => ({ from: openPath, to: rebasePath(openPath, path, newPath) }))
        .filter((pair): pair is { from: string; to: string } => pair.to !== null);
      if (isDir) {
        setRootPaths((previous) =>
          previous.map((root) => rebasePath(root, path, newPath) ?? root),
        );
      }
      setRenamedNode({ from: path, to: newPath, token: Date.now() });
      migrateRenamedPaths(pairs);
      setTreeRefreshToken((previous) => previous + 1);
    },
    [bridge, migrateRenamedPaths],
  );

  /** Rename an untitled tab purely in memory: no file is touched on disk. */
  const renameUntitledDocument = useCallback(
    (path: string, nextName: string): void => {
      const currentName = untitledName(path);
      if (!nextName || nextName === currentName) return;
      if (
        /[\\/:*?"<>|]/.test(nextName) ||
        nextName === "." ||
        nextName === ".." ||
        nextName.endsWith(".")
      ) {
        noticeStore.showNotice("error", t("名称无效"));
        return;
      }
      const to = makeUntitledPath(nextName);
      const taken = documents.some(
        (document) =>
          document.path !== path &&
          documentPathKey(document.path) === documentPathKey(to),
      );
      if (taken) {
        noticeStore.showNotice("error", t("同名文件已存在，请换一个名称"));
        return;
      }
      migrateRenamedPaths([{ from: path, to }], false);
    },
    [documents, migrateRenamedPaths],
  );

  const closeTab = async (path: string): Promise<void> => {
    const closedIndex = documents.findIndex((item) => item.path === path);
    const document = documents[closedIndex];
    if (!document || document.locked) return;
    const state = docStates.get(path);
    let pathToClose = path;
    if (isDirty(state)) {
      const save = t("保存并关闭");
      const discard = t("放弃修改");
      const cancel = t("取消");
      const choice = await bridge.ui.confirmChoice(
        t("未保存的修改"),
        t("「{0}」有未保存的修改，是否保存？", document?.name ?? baseName(path)),
        { buttons: [save, discard, cancel], defaultButton: cancel, tone: "warning" },
      );
      if (choice === save) {
        const savedPath = await saveTab(path);
        if (!savedPath) return;
        pathToClose = savedPath;
      } else if (choice !== discard) {
        return;
      }
    }
    const removedPaths = new Set([path, pathToClose]);
    const next = documents.filter((item) => !removedPaths.has(item.path));
    for (const removed of removedPaths) forgetDocumentRuntimeState(removed);
    setDocuments(next);
    if (removedPaths.has(activePath)) {
      setActivePath(closedIndex >= 0 ? activePathAfterClose(next, closedIndex) : next[0]?.path ?? "");
    }
    setDocStates((previous) => {
      const updated = new Map(previous);
      removedPaths.forEach((removed) => updated.delete(removed));
      return updated;
    });
  };

  const closeAllTabs = async (): Promise<void> => {
    const kept = documents.filter((item) => item.locked);
    if (kept.length === documents.length) return;
    const closable = documents.filter((item) => !item.locked);
    const dirtyPaths = closable.filter((item) => isDirty(docStates.get(item.path))).map((item) => item.path);
    const confirmed = await bridge.ui.confirm(
      t("关闭全部标签"),
      t("确定关闭全部 {0} 个标签吗？", closable.length),
    );
    if (!confirmed) return;
    const savedPaths = new Set<string>();
    if (dirtyPaths.length > 0) {
      const save = t("保存并关闭");
      const discard = t("放弃修改");
      const cancel = t("取消");
      const choice = await bridge.ui.confirmChoice(
        t("未保存的修改"),
        t("有 {0} 个文档未保存，是否保存？", dirtyPaths.length),
        { buttons: [save, discard, cancel], defaultButton: cancel, tone: "warning" },
      );
      if (choice === save) {
        for (const path of dirtyPaths) {
          const savedPath = await saveTab(path);
          if (!savedPath) return;
          savedPaths.add(savedPath);
        }
      } else if (choice !== discard) {
        return;
      }
    }
    const removed = new Set(closable.map((item) => item.path));
    savedPaths.forEach((path) => removed.add(path));
    for (const path of removed) forgetDocumentRuntimeState(path);
    setDocuments(kept);
    if (removed.has(activePath)) setActivePath(kept[0]?.path ?? "");
    setDocStates((previous) => {
      const updated = new Map(previous);
      removed.forEach((path) => updated.delete(path));
      return updated;
    });
  };

  const removeRoot = async (path: string): Promise<void> => {
    const confirmed = await bridge.ui.confirm(
      t("从工作区移除文件夹"),
      t("确定从工作区移除「{0}」吗？", baseName(path)),
    );
    if (!confirmed) return;
    setRootPaths((previous) => previous.filter((item) => item !== path));
  };

  const requestQuit = async (): Promise<void> => {
    await bridge.ui.setUnsavedCount(dirtyCount).catch(() => undefined);
    Quit();
  };

  const toggleLock = (path: string): void => {
    const target = documents.find((item) => item.path === path);
    if (!target) return;
    const locking = !target.locked;
    const lockOrder = locking ? ++lockSequenceRef.current : undefined;
    setDocuments((previous) =>
      orderDocuments(
        previous.map((item) =>
          item.path === path ? { ...item, locked: locking, lockOrder } : item,
        ),
      ),
    );
  };

  const reorderTabs = useCallback(
    (fromPath: string, toPath: string, position: TabDropPosition): void => {
      setDocuments((previous) => reorderDocuments(previous, fromPath, toPath, position));
    },
    [],
  );

  const onOpenLocalFile = (href: string, fromPath: string): void => {
    const clean = href.split("#")[0].split("?")[0];
    if (!clean) return;
    const absolute = /^[A-Za-z]:[\\/]/.test(clean) || clean.startsWith("\\\\");
    if (absolute) {
      void openPath(clean);
      return;
    }
    if (isUntitledPath(fromPath)) return;
    const separator = fromPath.includes("\\") ? "\\" : "/";
    const parent = fromPath.slice(0, fromPath.lastIndexOf(separator) + 1);
    void openPath(parent + clean);
  };

  const patchAppearance = (patch: Partial<Settings["appearance"]>): void => {
    void settingsStore.update({ appearance: patch }, bridge);
  };
  // Ctrl/Cmd+wheel over source or diff surfaces steps the shared font size.
  // Read the store directly so consecutive wheel ticks compound without waiting
  // for React to re-render and refresh the settings snapshot.
  const handleFontZoom = (deltaY: number): void => {
    patchAppearance({ fontSize: stepFontSize(settingsStore.getState().appearance.fontSize, deltaY) });
  };
  const patchEditor = (patch: Partial<Settings["editor"]>): void => {
    void settingsStore.update({ editor: patch }, bridge);
  };
  const patchGit = (patch: Partial<Settings["git"]>): void => {
    if (patch.flags) {
      setGitStates((previous) => {
        const next = new Map(previous);
        for (const [key, state] of previous) next.set(key, { ...state, flags: null });
        return next;
      });
    }
    void settingsStore.update({ git: patch }, bridge);
  };
  const patchMath = (patch: Partial<Settings["math"]>): void => {
    void settingsStore.update({ math: patch }, bridge);
  };
  const patchPrivacy = (patch: Partial<Settings["privacy"]>): void => {
    void settingsStore.update({ privacy: patch }, bridge);
  };
  const resetSettings = (): void => {
    void settingsStore.update(DEFAULT_SETTINGS, bridge);
  };

  const shellDropTarget = useMemo(() => ({ "--wails-drop-target": "drop" }) as CSSProperties, []);

  const beginResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    const container = workspaceRef.current?.querySelector<HTMLElement>(".workspace-panes");
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const onMove = (move: PointerEvent): void => {
      const ratio = ((move.clientX - rect.left) / rect.width) * 100;
      setSplitRatio(Math.min(75, Math.max(25, ratio)));
    };
    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setResizing(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    setResizing(true);
  };

  const beginSidebarResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidthRef.current;
    const app = appRef.current;
    const container = app?.querySelector<HTMLElement>(".app-main");
    const limit = sidebarMaxWidth(container?.clientWidth ?? 0);
    const onMove = (move: PointerEvent): void => {
      const next = clampSidebarWidth(startWidth + move.clientX - startX, limit);
      sidebarWidthRef.current = next;
      app?.style.setProperty("--sidebar-width", `${next}px`);
    };
    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.classList.remove("resizing");
      setSidebarWidth(sidebarWidthRef.current);
      try {
        localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidthRef.current));
      } catch {
        // Persistence is best-effort; in-memory width stays authoritative.
      }
    };
    document.body.classList.add("resizing");
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  if (!settings) return <div className="app-loading">{t("加载中")}…</div>;

  return (
    <div ref={appRef} className="app" style={shellDropTarget}>
      <header className="app-header" style={titleBarDrag}>
        <div className="toolbar-start">
          <button
            type="button"
            className="icon-button toolbar-icon"
            aria-label={sidebarVisible ? t("折叠边栏") : t("展开边栏")}
            title={sidebarVisible ? t("折叠边栏") : t("展开边栏")}
            onClick={() => setSidebarVisible((visible) => !visible)}
          >
            <Icon name={sidebarVisible ? "sidebar-close" : "sidebar-open"} size={17} />
          </button>
          {!sidebarVisible && (
            <>
              <span className="toolbar-divider" aria-hidden="true" />
              <button
                type="button"
                className="icon-button toolbar-icon"
                aria-label={t("工作区")}
                title={t("工作区")}
                onClick={() => {
                  setSidebarVisible(true);
                  setSidebarTab("files");
                }}
              >
                <Icon name="folder" size={17} />
              </button>
              <button
                type="button"
                className="icon-button toolbar-icon"
                aria-label={t("大纲")}
                title={t("大纲")}
                onClick={() => {
                  setSidebarVisible(true);
                  setSidebarTab("outline");
                }}
              >
                <Icon name="list-tree" size={17} />
              </button>
              <button
                type="button"
                className="icon-button toolbar-icon"
                aria-label={t("Git")}
                title={t("Git")}
                onClick={() => {
                  setSidebarVisible(true);
                  setSidebarTab("source");
                }}
              >
                <Icon name="git" size={17} />
              </button>
            </>
          )}
        </div>
        <div className="brand" title="Panda Live Lite">
          <PandaMark size={19} />
          <span className="brand-name">{t("Panda Live Lite")}</span>
        </div>
        <div className="toolbar-end">
          <button
            type="button"
            className="window-control settings-control"
            aria-label={t("设置")}
            title={t("设置")}
            onClick={() => setSettingsOpen(true)}
          >
            <span className="settings-nut" aria-hidden="true" />
          </button>
          {wailsWindow && (
            <div className="window-controls">
              <button
                type="button"
                className="window-control"
                aria-label={t("最小化")}
                title={t("最小化")}
                onClick={() => WindowMinimise()}
              >
                <Icon name="minimize" size={12} />
              </button>
              <button
                type="button"
                className="window-control"
                aria-label={maximised ? t("还原") : t("最大化")}
                title={maximised ? t("还原") : t("最大化")}
                onClick={() => WindowToggleMaximise()}
              >
                <Icon name={maximised ? "restore" : "maximize"} size={12} />
              </button>
              <button
                type="button"
                className="window-control close"
                aria-label={t("关闭")}
                title={t("关闭")}
                onClick={() => void requestQuit()}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
          )}
        </div>
      </header>
      <div
        className={dropActive ? "app-main dragging" : "app-main"}
        onDragEnter={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          dropDepthRef.current += 1;
          setDropActive(true);
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          if (dropTimerRef.current !== null) {
            window.clearTimeout(dropTimerRef.current);
            dropTimerRef.current = null;
          }
        }}
        onDragLeave={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          dropDepthRef.current = Math.max(0, dropDepthRef.current - 1);
          if (dropDepthRef.current === 0) setDropActive(false);
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          dropDepthRef.current = 0;
          if (dropTimerRef.current !== null) {
            window.clearTimeout(dropTimerRef.current);
            dropTimerRef.current = null;
          }
          setDropActive(false);
        }}
      >
        {dropActive && (
          <div className="editor-drop-hint" aria-hidden="true">
            <Icon name="folder-open" size={22} />
            <span>{t("松开以打开文件或文件夹")}</span>
          </div>
        )}
        <Sidebar
          bridge={bridge}
          tab={sidebarTab}
          hidden={!sidebarVisible}
          onTabChange={setSidebarTab}
          rootPaths={rootPaths}
          activePath={activePath}
          outline={outline}
          onOpenFile={(path) => void openPath(path)}
          onOpenFileDialog={() => void openFile()}
          onNewDocument={openNewDocument}
          onAddRoot={() => void pickRoot()}
          onRename={(path, isDir, newName) => void renameWorkspaceNode(path, isDir, newName)}
          onRemoveRoot={(path) => void removeRoot(path)}
          onReorderRoots={setRootPaths}
          onSelectHeading={jumpToOutline}
          refreshToken={treeRefreshToken}
          renamedNode={renamedNode}
          documents={documents}
          onActivateDocument={(path) => setActivePath(path)}
          onRenameUntitled={renameUntitledDocument}
          gitPath={activePath && !isUntitledPath(activePath) ? activePath : (rootPaths[0] ?? "")}
          gitWorkspacePaths={rootPaths}
          gitRefreshToken={gitRefreshToken}
          gitHistoryPageSize={settings.git.historyPageSize}
          gitBranchSource={settings.git.branchSource}
          onGitOpenFile={openGitFile}
          onGitNotice={(kind, notice) => noticeStore.showNotice(kind, notice)}
          onOpenSearch={() => setWorkspaceSearchOpen(true)}
        />
        {sidebarVisible && (
          <div
            className="resizer sidebar-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label={t("调整边栏宽度")}
            title={t("拖拽调整边栏宽度")}
            onPointerDown={beginSidebarResize}
          />
        )}
        <main ref={workspaceRef} className={`workspace mode-${mode}`} style={workspaceStyle}>
          {displayDocuments.length > 0 && (
            <div className="pane-tabstrip">
              <TabBar
                documents={displayDocuments}
                activePath={activePath}
                onSelect={setActivePath}
                onClose={(path) => void closeTab(path)}
                onCloseAll={() => void closeAllTabs()}
                onToggleLock={toggleLock}
                onReorder={reorderTabs}
                trailing={
                  <>
                    {modeBarVisible && (
                      <>
                        <span className="tabstrip-divider" aria-hidden="true" />
                        <ModeBar
                          mode={mode}
                          onModeChange={changeMode}
                          previewAvailable={previewAvailable}
                          wysiwygAvailable={wysiwygAvailable}
                        />
                      </>
                    )}
                    {(exportCapabilities.html || exportCapabilities.pdf) && (
                      <>
                        {modeBarVisible && <span className="tabstrip-divider" aria-hidden="true" />}
                        <ExportMenu
                          capabilities={exportCapabilities}
                          onExport={(format) => void handleExport(format)}
                        />
                      </>
                    )}
                  </>
                }
              />
            </div>
          )}
          <div className="workspace-panes">
            {gitEnabled && activeState && (
              <GitPane
                bridge={bridge}
                path={activePath}
                state={gitView}
                docDiff={{
                  enabled: true,
                  left: activeGitState?.left ?? null,
                  right: activeGitState?.right ?? null,
                  flags: gitFlags,
                  view: activeGitState?.view ?? initialDiffViewForPath(activePath),
                }}
                settings={settings.git}
                language={activeLanguage}
                onDiffChange={patchGitDiff}
                onClose={toggleGit}
                onFontZoom={handleFontZoom}
              />
            )}
            {activeState && wysiwygAvailable && (
              <WysiwygPane
                key={`wysiwyg:${reloadTokens.get(activePath) ?? 0}`}
                bridge={bridge}
                document={{
                  id: documentPathKey(activePath),
                  revision: 0,
                  path: activePath,
                  content: activeContent,
                  readOnly: activeState.readOnly,
                  format: "markdown",
                }}
                hidden={mode !== "wysiwyg" || gitEnabled}
                searchRequest={
                  findToken > 0
                    ? {
                        mode: findMode,
                        token: findToken,
                        editorMode: "wysiwyg",
                        seed: findSeed,
                      }
                    : null
                }
                findDismissToken={findDismissToken}
                jump={wysiwygJump}
                onChange={(content) => {
                  setDocStates((previous) => {
                    const current = previous.get(activePath);
                    if (!current || current.content === content) return previous;
                    const next = new Map(previous);
                    next.set(activePath, { ...current, content });
                    return next;
                  });
                }}
                onNotice={(message) => noticeStore.showNotice("error", message)}
                onRequestDocumentPath={async () => {
                  if (!isUntitledPath(activePath)) return activePath;
                  const saved = await saveUntitledDocument(activePath);
                  return saved ?? null;
                }}
              />
            )}
            <SourcePane
              ref={sourcePaneRef}
              activePath={activePath}
              content={activeContent}
              language={activeLanguage}
              readOnly={activeState?.readOnly ?? true}
              settings={settings}
              reloadToken={reloadTokens.get(activePath) ?? 0}
              hidden={mode === "preview" || mode === "wysiwyg" || gitEnabled}
              openPaths={documents.map((document) => document.path)}
              onChange={(content) => {
                setDocStates((previous) => {
                  const current = previous.get(activePath);
                  if (!current || current.content === content) return previous;
                  const next = new Map(previous);
                  next.set(activePath, { ...current, content });
                  return next;
                });
              }}
              onSelection={setSelection}
              onFontZoom={handleFontZoom}
            />
            <div
              className={resizing ? "resizer dragging" : "resizer"}
              hidden={mode !== "split"}
              onPointerDown={beginResize}
            />
            <PreviewPane
              documents={displayDocuments}
              activePath={activePath}
              content={activeContent}
              previewTarget={activePreviewTarget}
              mathSignature={mathSignature}
              findToken={findToken}
              findSeed={findSeed}
              findDismissToken={findDismissToken}
              pdfMtimeMs={fileStat?.modifiedAt ?? 0}
              onPdfOutline={setOutline}
              annotateSource
              hidden={mode === "source" || mode === "wysiwyg" || gitEnabled}
              onFindDismiss={() => {}}
              onOpenLocalFile={onOpenLocalFile}
              zoom={standaloneZoom}
              pageZoom={pageZoom}
              recent={recent}
              onNewDocument={createUntitledDocument}
              onOpenFile={() => void openFile()}
              onOpenFolder={() => void pickRoot()}
              onOpenRecent={(path) => void openPath(path)}
              onRemoveRecent={(path) => {
                setRecent((previous) =>
                  previous.filter((item) => documentPathKey(item.path) !== documentPathKey(path)),
                );
              }}
              onClearRecent={() => setRecent([])}
            />
          </div>
        </main>
      </div>

      <StatusBar
        document={activeDocument}
        fileStat={fileStat}
        fileUnavailable={Boolean(activeState?.missing) || unavailableKeys.has(documentPathKey(activePath))}
        dirty={activeDirty}
        savedOnce={Boolean(activeState?.savedOnce)}
        lineCount={mode === "preview" || isBinaryPreviewTarget(activePreviewTarget) ? null : countLines(activeContent)}
        cursor={mode === "preview" || isBinaryPreviewTarget(activePreviewTarget) ? null : selection}
        zoomControls={standaloneZoom.enabled ? standaloneZoom : pageZoom.enabled ? pageZoom : null}
        gitControls={activeState && !isUntitledPath(activePath) ? {
          enabled: gitEnabled,
          label: gitEnabled ? t("关闭差异") : t("显示差异"),
          tooltip: gitToggleBlocked
            ? t("{0}文件未保存", activeDocument?.name ?? baseName(activePath ?? ""))
            : gitEnabled
              ? t("关闭差异（Ctrl+Shift+D）")
              : t("显示差异（Ctrl+Shift+D）"),
          disabled: gitToggleBlocked,
          onToggle: toggleGit,
        } : null}
        noticeControls={{
          count: notices.notices.length,
          open: noticesOpen,
          onToggle: () => setNoticesOpen((open) => !open),
        }}
      />

      <ConfirmDialog />
      <PromptDialog />

      {workspaceSearchOpen && (
        <WorkspaceSearchPanel
          bridge={bridge}
          rootPaths={rootPaths}
          onClose={() => setWorkspaceSearchOpen(false)}
          onOpenResult={openSearchResult}
        />
      )}

      <NewDocumentDialog
        bridge={bridge}
        request={newDocRequest}
        onClose={onDocumentDialogClose}
        onCreated={onDocumentCreated}
        onSubmit={newDocRequest?.keepNameAsTyped ? onNamedDialogSubmit : undefined}
      />

      {settingsOpen && (
        <SettingsDialog
          bridge={bridge}
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onReset={resetSettings}
          patchAppearance={patchAppearance}
          patchEditor={patchEditor}
          patchGit={patchGit}
          patchMath={patchMath}
          patchPrivacy={patchPrivacy}
        />
      )}

      {viewer && (
        <ViewerDialog
          key={viewer.id}
          svg={viewer.kind === "svg" ? viewer.svg : undefined}
          imageSrc={viewer.kind === "image" ? viewer.src : undefined}
          imageAlt={viewer.kind === "image" ? viewer.alt : undefined}
          title={baseName(activePath)}
          onClose={() => setViewer(null)}
        />
      )}

      {notices.toasts.length > 0 && (
        <div className="toast-stack" role="region" aria-label={t("通知")}>
          {notices.toasts.map((toast) => (
            <div
              key={toast.id}
              className={`toast toast-${toast.kind}`}
              role={toast.kind === "error" ? "alert" : "status"}
            >
              <span className="toast-text">{toast.message}</span>
              <button
                type="button"
                className="toast-close"
                aria-label={t("关闭")}
                onClick={() => noticeStore.dismissToast(toast.id)}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {noticesOpen && (
        <>
          <div
            className="notice-overlay"
            aria-hidden="true"
            onClick={() => setNoticesOpen(false)}
          />
          <div className="notice-popover" role="dialog" aria-label={t("历史消息")}>
            <div className="notice-popover-head">
              <span className="notice-popover-title">{t("历史消息")}</span>
              <button
                type="button"
                className="dialog-button"
                disabled={notices.notices.length === 0}
                onClick={() => noticeStore.clearNotices()}
              >
                {t("全部清除")}
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t("关闭")}
                onClick={() => setNoticesOpen(false)}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
            {notices.notices.length === 0 ? (
              <p className="placeholder notice-empty">{t("暂无通知记录")}</p>
            ) : (
              <>
                <div className="notice-head" aria-hidden="true">
                  <span>ID</span>
                  <span>{t("类型")}</span>
                  <span>{t("内容")}</span>
                  <span>{t("时间")}</span>
                  <span>{t("重要级别")}</span>
                  <span />
                </div>
                <ul className="notice-list">
                  {notices.notices.map((entry) => (
                    <li key={entry.id} className="notice-item">
                      <span className="notice-id">#{entry.id}</span>
                      <span className={`notice-kind notice-kind-${entry.kind}`}>
                        {t(NOTICE_KIND_LABELS[entry.kind])}
                      </span>
                      <span
                        className="notice-message"
                        title={entry.message}
                        onDoubleClick={(event) => {
                          event.preventDefault();
                          selectNoticeMessage(event.currentTarget);
                        }}
                      >
                        {entry.message}
                      </span>
                      <span className="notice-time">{formatNoticeClock(entry.at)}</span>
                      <span className={`notice-level notice-level-${entry.level}`}>
                        {getLocale() === "en"
                          ? NOTICE_LEVEL_LABELS[entry.level].en
                          : NOTICE_LEVEL_LABELS[entry.level].zh}
                      </span>
                      <button
                        type="button"
                        className="icon-button notice-remove"
                        aria-label={t("删除此条通知")}
                        title={t("删除此条通知")}
                        onClick={() => noticeStore.removeNotice(entry.id)}
                      >
                        <Icon name="close" size={10} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function App() {
  return <Main />;
}

export default App;
