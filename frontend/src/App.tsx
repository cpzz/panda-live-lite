import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FileTree } from "./app/FileTree";
import { OutlinePanel } from "./app/OutlinePanel";
import { RenderedMarkdown } from "./app/RenderedMarkdown";
import { SettingsDialog } from "./app/SettingsDialog";
import { StatusBar } from "./app/StatusBar";
import { TabBar, type OpenDocument } from "./app/TabBar";
import { renderMarkdownToHtml } from "./formats/markdown/preview";
import { resolveLocale, setLocale, t } from "./i18n";
import { mathOptionsSignature } from "./services/math-settings";
import { extractOutline, type OutlineItem } from "./services/outline";
import { settingsStore } from "./services/settings-store";
import { installBridge, type PandaBridge } from "./shared/bridge";
import type { Settings } from "./shared/settings";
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
  const [html, setHtml] = useState("");
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [rootPath, setRootPath] = useState("");
  const [error, setError] = useState("");
  const [renderError, setRenderError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [outlineVisible, setOutlineVisible] = useState(true);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void settingsStore.load(bridge);
  }, []);

  useEffect(() => {
    if (!settings) return;
    setLocale(resolveLocale(settings.appearance.language, navigator.language));
  }, [settings]);

  // The preview pipeline caches processors by math settings signature.
  const mathSignature = settings ? mathOptionsSignature() : "";
  const activeContent = activePath ? contents.get(activePath) ?? "" : "";

  useEffect(() => {
    if (!activeContent) {
      setHtml("");
      setOutline([]);
      setRenderError("");
      return;
    }
    let cancelled = false;
    void renderMarkdownToHtml(activeContent)
      .then((output) => {
        if (cancelled) return;
        setHtml(output);
        setOutline(extractOutline(output));
        setRenderError("");
      })
      .catch((err: unknown) => {
        if (!cancelled) setRenderError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [activeContent, mathSignature]);

  const openPath = useCallback(async (path: string, folderHint?: string): Promise<void> => {
    setError("");
    try {
      const text = await bridge.fs.readText(path);
      setContents((previous) => new Map(previous).set(path, text));
      setDocuments((previous) =>
        previous.some((document) => document.path === path)
          ? previous
          : [...previous, { path, name: baseName(path) }],
      );
      setActivePath(path);
      if (!rootPath && folderHint) setRootPath(folderHint);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [rootPath]);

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
      if (path) setRootPath(path);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const closeTab = (path: string): void => {
    setDocuments((previous) => {
      const next = previous.filter((document) => document.path !== path);
      if (activePath === path) {
        setActivePath(next[0]?.path ?? "");
      }
      return next;
    });
    setContents((previous) => {
      const next = new Map(previous);
      next.delete(path);
      return next;
    });
  };

  const jumpToHeading = (id: string): void => {
    const host = previewRef.current;
    if (!host) return;
    const target = [...host.querySelectorAll<HTMLElement>("[id]")].find(
      (element) => element.id === id,
    );
    if (!target) return;
    target.scrollIntoView({ block: "start", behavior: "smooth" });
    target.classList.add("anchor-target");
    window.setTimeout(() => target.classList.remove("anchor-target"), 900);
  };

  const openLocalFile = (href: string): void => {
    if (!activePath) return;
    const clean = href.split("#")[0].split("?")[0];
    if (!clean) return;
    const absolute = /^[A-Za-z]:[\\/]/.test(clean) || clean.startsWith("\\\\");
    if (absolute) {
      void openPath(clean);
      return;
    }
    const separator = activePath.includes("\\") ? "\\" : "/";
    const parent = activePath.slice(0, activePath.lastIndexOf(separator) + 1);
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

  if (!settings) return <div className="app-loading">{t("加载中")}…</div>;

  const activeDocument = documents.find((document) => document.path === activePath);
  const lineCount = countLines(activeContent);

  return (
    <div className="app">
      <header className="app-header">
        <span className="app-title">Panda Live Lite</span>
        <span className="app-readonly">{t("只读")}</span>
      </header>
      <TabBar
        documents={documents}
        activePath={activePath}
        onSelect={setActivePath}
        onClose={closeTab}
        onOpen={() => void openFile()}
        onOpenFolder={() => void pickRoot()}
        onSettings={() => setSettingsOpen(true)}
      />
      {error && <div className="app-error">{error}</div>}
      {renderError && <div className="app-error">{t("渲染失败")}：{renderError}</div>}

      <div className="app-main">
        <FileTree
          bridge={bridge}
          rootPath={rootPath}
          activePath={activePath}
          onOpenFile={(path) => void openPath(path, rootPath)}
          onPickRoot={() => void pickRoot()}
        />
        <main className="preview-pane" ref={previewRef}>
          {activePath ? (
            <RenderedMarkdown html={html} onOpenLocalFile={openLocalFile} />
          ) : (
            <div className="app-empty">
              <h2>{t("欢迎使用 Panda Live Lite")}</h2>
              <p>{t("打开 Markdown 文件或选择文件夹开始只读预览。")}</p>
            </div>
          )}
        </main>
        <OutlinePanel
          items={outline}
          onSelect={jumpToHeading}
          visible={outlineVisible}
          onToggle={() => setOutlineVisible((visible) => !visible)}
        />
      </div>

      <StatusBar document={activeDocument} lineCount={lineCount} />

      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          patchAppearance={patchAppearance}
          patchMath={patchMath}
          patchPrivacy={patchPrivacy}
        />
      )}
    </div>
  );
}

function App() {
  return <Main />;
}

export default App;
