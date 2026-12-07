import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";
import {
  EventsOn,
  OnFileDrop,
  OnFileDropOff,
  Quit,
  WindowIsMaximised,
  WindowMinimise,
  WindowToggleMaximise,
} from "../wailsjs/runtime/runtime";
import { Icon, PandaMark } from "./app/icons";
import { ViewerDialog } from "./app/ViewerDialog";
import { PreviewPane, jumpToActiveHeading } from "./app/PreviewPane";
import { SettingsDialog } from "./app/SettingsDialog";
import { Sidebar, type SidebarTab } from "./app/Sidebar";
import { StatusBar } from "./app/StatusBar";
import {
  orderDocuments,
  reorderDocuments,
  type OpenDocument,
  type TabDropPosition,
} from "./app/TabBar";
import { t } from "./i18n";
import { mathOptionsSignature } from "./services/math-settings";
import type { OutlineItem } from "./services/outline";
import { loadSession, restoreSession, saveSession } from "./services/session-store";
import { settingsStore } from "./services/settings-store";
import { installBridge, type FileStat, type PandaBridge } from "./shared/bridge";
import { DOCUMENT_CHANGED_EVENT, parseDocumentChange } from "./shared/document-change";
import { VIEWER_OPEN_EVENT, type ViewerOpenDetail } from "./shared/viewer-events";
import { buildSession, maxLockOrder } from "./shared/session";
import { documentPathKey, normalizeDocumentPath } from "./utils/paths";
import { DEFAULT_SETTINGS, type Settings } from "./shared/settings";
import "./styles/theme.css";
import "./App.css";

const bridge: PandaBridge = installBridge();

function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split(/\r\n|\n|\r/).length;
}

function Main() {
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.getState);
  const [documents, setDocuments] = useState<OpenDocument[]>([]);
  const [activePath, setActivePath] = useState("");
  const [contents, setContents] = useState<Map<string, string>>(new Map());
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [findToken, setFindToken] = useState(0);
  const [rootPaths, setRootPaths] = useState<string[]>([]);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("files");
  const [error, setError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [maximised, setMaximised] = useState(false);
  const [restored, setRestored] = useState(false);
  const [fileStat, setFileStat] = useState<FileStat | null>(null);
  const [unavailableKeys, setUnavailableKeys] = useState<Set<string>>(new Set());
  const [viewer, setViewer] = useState<(ViewerOpenDetail & { id: number }) | null>(null);
  const dropDepthRef = useRef(0);
  const documentPathsRef = useRef(new Map<string, string>());
  const documentWatchersRef = useRef(new Map<string, string>());
  const pendingWatchRef = useRef(
    new Map<string, { generation: number; promise: Promise<string> }>(),
  );
  const watchGenerationRef = useRef(new Map<string, number>());
  const reloadSequenceRef = useRef(new Map<string, number>());
  const lockSequenceRef = useRef(0);
  const launchPathsRef = useRef<string[]>([]);
  const restoredRef = useRef(false);

  // Window controls only exist inside the Wails runtime; hidden in browser dev.
  const wailsWindow = typeof (window as Window & { runtime?: unknown }).runtime !== "undefined";

  const startWatchingDocument = useCallback((path: string): void => {
    const key = documentPathKey(path);
    if (documentWatchersRef.current.has(key)) return;
    // A tab may be closed and reopened while the binding call is in flight.
    // Share that call and let the newest requester own the resulting watcher.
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

  useEffect(() => {
    let disposed = false;
    const bootstrap = async (): Promise<void> => {
      await settingsStore.load(bridge);
      const saved = await loadSession(bridge);
      const restoredSession = await restoreSession(bridge, saved);
      if (disposed) return;
      setRootPaths(restoredSession.session.rootPaths);
      documentPathsRef.current = new Map(
        restoredSession.session.documents.map((document) => [
          documentPathKey(document.path),
          document.path,
        ]),
      );
      setDocuments(restoredSession.session.documents);
      setContents(restoredSession.contents);
      setActivePath(restoredSession.session.activePath);
      lockSequenceRef.current = maxLockOrder(restoredSession.session.documents);
      for (const document of restoredSession.session.documents) {
        startWatchingDocument(document.path);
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

  // Frameless Wails window: the web title bar is the application title bar.
  const titleBarDrag = useMemo(
    () => ({ "--wails-draggable": "drag" }) as CSSProperties,
    [],
  );
  const noDrag = useMemo(() => ({ "--wails-draggable": "no-drag" }) as CSSProperties, []);

  const mathSignature = settings ? mathOptionsSignature() : "";
  const activeDocument = documents.find((document) => document.path === activePath);
  const activeContent = activePath ? contents.get(activePath) ?? "" : "";

  // File metadata is read from disk on every tab switch; the viewer is read-only,
  // so a failed stat simply leaves the status field blank.
  useEffect(() => {
    let disposed = false;
    setFileStat(null);
    if (!activePath) return;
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
      setError("");
      // Links can carry "./" or "../" segments and a different letter case
      // than the file tree. Canonicalize once so every opening route shares
      // the same tab identity.
      const canonical = normalizeDocumentPath(path);
      if (!canonical) return;
      try {
        const text = await bridge.fs.readText(canonical);
        // Keep the existing tab's stored spelling so the active path still
        // matches its document when only case or separators differ.
        const key = documentPathKey(canonical);
        const targetPath = documentPathsRef.current.get(key) ?? canonical;
        documentPathsRef.current.set(key, targetPath);
        setContents((previous) => new Map(previous).set(targetPath, text));
        setDocuments((previous) =>
          previous.some((document) => documentPathKey(document.path) === key)
            ? previous
            : [...previous, { path: canonical, name: baseName(canonical), locked: false }],
        );
        setActivePath(targetPath);
        startWatchingDocument(targetPath);
        if (folderHint) addRoot(folderHint);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [addRoot, startWatchingDocument],
  );

  // Wails delivers absolute paths for native file drops to the JS callback.
  // Go classifies them through a binding because the renderer cannot stat paths.
  useEffect(() => {
    const runtime = (window as Window & { runtime?: unknown }).runtime;
    if (typeof runtime === "undefined") return;
    OnFileDrop((_x: number, _y: number, paths: string[]) => {
      if (!Array.isArray(paths) || paths.length === 0) return;
      void bridge.fs
        .classifyDroppedPaths(paths)
        .then((items) => {
          if (items.length === 0) setError(t("仅支持 Markdown 文件与文件夹。"));
          for (const item of items) {
            if (item.isDir) addRoot(item.path);
            else if (item.isMarkdown) void openPath(item.path);
            else setError(t("仅支持 Markdown 文件与文件夹。"));
          }
        })
        .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    }, false);
    return () => OnFileDropOff();
  }, [addRoot, openPath]);

  // Another launch forwards its Markdown arguments to this instance through
  // the event. Paths arriving before session restore are queued so they are
  // not overwritten by the restored document list.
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

  // Backend watchers push file changes here. The renderer re-reads text so
  // external editors are reflected without reopening the tab. Deleted files
  // keep their last rendered content and are only marked unavailable.
  useEffect(() => {
    const runtime = (window as Window & { runtime?: unknown }).runtime;
    if (typeof runtime === "undefined") return;
    const off = EventsOn(DOCUMENT_CHANGED_EVENT, (payload: unknown) => {
      const change = parseDocumentChange(payload);
      if (!change) return;
      const key = documentPathKey(change.path);
      const path = documentPathsRef.current.get(key);
      if (!path) return;

      if (change.type === "unlink") {
        setUnavailableKeys((previous) => {
          if (previous.has(key)) return previous;
          return new Set(previous).add(key);
        });
        if (documentPathKey(activePath) === key) setFileStat(null);
        return;
      }

      const sequence = (reloadSequenceRef.current.get(key) ?? 0) + 1;
      reloadSequenceRef.current.set(key, sequence);
      void bridge.fs
        .readText(path)
        .then((text) => {
          if (reloadSequenceRef.current.get(key) !== sequence) return;
          setContents((previous) => {
            if (previous.get(path) === text) return previous;
            const next = new Map(previous);
            next.set(path, text);
            return next;
          });
          setUnavailableKeys((previous) => {
            if (!previous.has(key)) return previous;
            const next = new Set(previous);
            next.delete(key);
            return next;
          });
          if (documentPathKey(activePath) === key) {
            void bridge.fs.stat(path).then(setFileStat).catch(() => setFileStat(null));
          }
        })
        .catch(() => {
          if (reloadSequenceRef.current.get(key) !== sequence) return;
          setUnavailableKeys((previous) => {
            if (previous.has(key)) return previous;
            return new Set(previous).add(key);
          });
        });
    });
    return () => off();
  }, [activePath]);

  // Stop backend pollers when the renderer unmounts (dev reload or app exit).
  useEffect(
    () => () => {
      for (const key of [...documentWatchersRef.current.keys()]) stopWatchingDocument(key);
    },
    [stopWatchingDocument],
  );

  // Launch arguments from the first run are consumed after the session is
  // restored, so command-line files take precedence over the saved tabs.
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

  // Persist workspace/tab state after the session has been restored, so the
  // initial empty render cannot overwrite the saved session.
  useEffect(() => {
    if (!restored) return;
    void saveSession(bridge, buildSession({ rootPaths, documents, activePath }));
  }, [restored, rootPaths, documents, activePath]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFindToken((previous) => previous + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Inline images and diagram SVGs share one enlarged viewer.
  useEffect(() => {
    const onOpen = (event: Event): void => {
      const detail = (event as CustomEvent<ViewerOpenDetail>).detail;
      if (!detail) return;
      setViewer({ ...detail, id: Date.now() });
    };
    window.addEventListener(VIEWER_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(VIEWER_OPEN_EVENT, onOpen);
  }, []);

  const openFile = async (): Promise<void> => {
    try {
      const path = await bridge.fs.openFile();
      if (path) await openPath(path);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const pickRoot = async (): Promise<void> => {
    try {
      const path = await bridge.fs.openDirectory();
      if (path) addRoot(path);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const forgetDocumentRuntimeState = useCallback(
    (path: string): void => {
      const key = documentPathKey(path);
      stopWatchingDocument(path);
      documentPathsRef.current.delete(key);
      reloadSequenceRef.current.delete(key);
      setUnavailableKeys((previous) => {
        if (!previous.has(key)) return previous;
        const next = new Set(previous);
        next.delete(key);
        return next;
      });
    },
    [stopWatchingDocument],
  );

  const closeTab = (path: string): void => {
    const document = documents.find((item) => item.path === path);
    if (document?.locked) return;
    const next = documents.filter((item) => item.path !== path);
    forgetDocumentRuntimeState(path);
    setDocuments(next);
    if (activePath === path) setActivePath(next[0]?.path ?? "");
    setContents((previous) => {
      const updated = new Map(previous);
      updated.delete(path);
      return updated;
    });
  };

  const closeAllTabs = async (): Promise<void> => {
    const kept = documents.filter((item) => item.locked);
    if (kept.length === documents.length) return;
    const closableCount = documents.length - kept.length;
    const confirmed = await bridge.ui.confirm(
      t("关闭全部标签"),
      t("确定关闭全部 {0} 个标签吗？", closableCount),
    );
    if (!confirmed) return;
    const removed = new Set(documents.filter((item) => !item.locked).map((item) => item.path));
    for (const path of removed) forgetDocumentRuntimeState(path);
    setDocuments(kept);
    if (removed.has(activePath)) setActivePath(kept[0]?.path ?? "");
    setContents((previous) => {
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
    const separator = fromPath.includes("\\") ? "\\" : "/";
    const parent = fromPath.slice(0, fromPath.lastIndexOf(separator) + 1);
    void openPath(parent + clean);
  };

  const patchAppearance = (patch: Partial<Settings["appearance"]>): void => {
    void settingsStore.update({ appearance: patch }, bridge);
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

  // Native Wails drag-over is signalled by a CSS custom property on the drop target.
  const shellDropTarget = useMemo(() => ({ "--wails-drop-target": "drop" }) as CSSProperties, []);

  if (!settings) return <div className="app-loading">{t("加载中")}…</div>;

  return (
    <div className="app" style={shellDropTarget}>
      <header className="app-header" style={titleBarDrag}>
        <div className="toolbar-start" style={noDrag}>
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
            </>
          )}
        </div>
        <div className="brand" title="Panda Live Lite">
          <PandaMark size={19} />
          <span className="brand-name">{t("Panda Live Lite")}</span>
        </div>
        <div className="toolbar-end" style={noDrag}>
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
                onClick={() => Quit()}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
          )}
        </div>
      </header>
      {error && <div className="app-error">{error}</div>}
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
          setDropActive(false);
        }}
      >
        {dropActive && (
          <div className="editor-drop-hint" aria-hidden="true">
            <Icon name="folder-open" size={22} />
            <span>{t("松开以打开文件或文件夹")}</span>
          </div>
        )}
        {sidebarVisible && (
          <Sidebar
            bridge={bridge}
            tab={sidebarTab}
            onTabChange={setSidebarTab}
            rootPaths={rootPaths}
            activePath={activePath}
            outline={outline}
            onOpenFile={(path) => void openPath(path)}
            onOpenFileDialog={() => void openFile()}
            onAddRoot={() => void pickRoot()}
            onRemoveRoot={(path) => void removeRoot(path)}
            onSelectHeading={jumpToActiveHeading}
          />
        )}
        <main className="preview-area">
          <PreviewPane
            documents={documents}
            activePath={activePath}
            content={activeContent}
            mathSignature={mathSignature}
            findToken={findToken}
            onSelectTab={setActivePath}
            onCloseTab={closeTab}
            onCloseAllTabs={closeAllTabs}
            onToggleLock={toggleLock}
            onReorderTab={reorderTabs}
            onFindDismiss={() => {}}
            onOpenLocalFile={onOpenLocalFile}
            onOutlineChange={setOutline}
          />
        </main>
      </div>

      <StatusBar
        document={activeDocument}
        fileStat={fileStat}
        fileUnavailable={unavailableKeys.has(documentPathKey(activePath))}
        lineCount={countLines(activeContent)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {settingsOpen && (
        <SettingsDialog
          bridge={bridge}
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onReset={resetSettings}
          patchAppearance={patchAppearance}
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
    </div>
  );
}

function App() {
  return <Main />;
}

export default App;
