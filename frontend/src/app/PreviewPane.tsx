import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { renderMarkdownToHtml } from "../formats/markdown/preview";
import { t } from "../i18n";
import { extractOutline, type OutlineItem } from "../services/outline";
import { PreviewSearchPanel } from "./PreviewSearchPanel";
import { RenderedMarkdown } from "./RenderedMarkdown";
import { TabBar, type TabDropPosition } from "./TabBar";

interface PreviewPaneProps {
  documents: Array<{ path: string; name: string; locked: boolean }>;
  activePath: string;
  content: string;
  mathSignature: string;
  findToken: number;
  onSelectTab(path: string): void;
  onCloseTab(path: string): void;
  onCloseAllTabs(): void;
  onToggleLock(path: string): void;
  onReorderTab(fromPath: string, toPath: string, position: TabDropPosition): void;
  onFindDismiss(): void;
  onOpenLocalFile(href: string, fromPath: string): void;
  onOutlineChange(items: OutlineItem[]): void;
}

/** Single read-only preview area with document tabs and a Ctrl+F find toolbar. */
export function PreviewPane({
  documents,
  activePath,
  content,
  mathSignature,
  findToken,
  onSelectTab,
  onCloseTab,
  onCloseAllTabs,
  onToggleLock,
  onReorderTab,
  onFindDismiss,
  onOpenLocalFile,
  onOutlineChange,
}: PreviewPaneProps) {
  const [html, setHtml] = useState("");
  const [renderError, setRenderError] = useState("");
  const [findOpen, setFindOpen] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const handledFindRef = useRef(0);
  const scrollPositionsRef = useRef(new Map<string, number>());
  const lastPathRef = useRef(activePath);
  const lastHtmlRef = useRef(html);
  const htmlPathRef = useRef("");

  useEffect(() => {
    if (!content) {
      htmlPathRef.current = activePath;
      setHtml("");
      setRenderError("");
      onOutlineChange([]);
      return;
    }
    let cancelled = false;
    void renderMarkdownToHtml(content)
      .then((output) => {
        if (cancelled) return;
        htmlPathRef.current = activePath;
        setHtml(output);
        setRenderError("");
        onOutlineChange(extractOutline(output));
      })
      .catch((err: unknown) => {
        if (!cancelled) setRenderError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [activePath, content, mathSignature, onOutlineChange]);

  useEffect(() => {
    if (findToken === 0 || findToken === handledFindRef.current) return;
    handledFindRef.current = findToken;
    setFindOpen(true);
  }, [findToken]);

  // Preview panes share one scroller. Remember each tab's offset so switching
  // back restores it; a file with no stored offset (first open) starts at 0.
  useLayoutEffect(() => {
    const scroller = previewRef.current;
    if (!scroller) return;
    const pathChanged = lastPathRef.current !== activePath;
    const htmlChanged = lastHtmlRef.current !== html;
    if (!pathChanged && !htmlChanged) return;
    // While the async render is pending, html still belongs to the previous
    // tab. Do not overwrite positions with a transient scroll offset.
    const staleHtml = htmlPathRef.current !== lastPathRef.current;
    if (pathChanged && lastPathRef.current && !staleHtml) {
      scrollPositionsRef.current.set(lastPathRef.current, scroller.scrollTop);
    }
    lastPathRef.current = activePath;
    lastHtmlRef.current = html;
    const stored = scrollPositionsRef.current.get(activePath);
    if (htmlPathRef.current === activePath || stored === undefined) {
      scroller.scrollTop = stored ?? 0;
    }
  }, [activePath, html]);

  // A closed tab loses its saved offset, so reopening it starts from the top.
  useEffect(() => {
    const open = new Set(documents.map((document) => document.path));
    for (const path of scrollPositionsRef.current.keys()) {
      if (!open.has(path)) scrollPositionsRef.current.delete(path);
    }
  }, [documents]);

  const jumpToHeading = (id: string): void => {
    const host = previewRef.current;
    if (!host) return;
    const target = [...host.querySelectorAll<HTMLElement>("[id]")].find((element) => element.id === id);
    if (!target) return;
    target.scrollIntoView({ block: "start", behavior: "smooth" });
    target.classList.add("anchor-target");
    window.setTimeout(() => target.classList.remove("anchor-target"), 900);
  };

  // Expose heading navigation to the outline tab through a small custom event.
  useEffect(() => {
    const listener = (event: Event): void => {
      const id = (event as CustomEvent<string>).detail;
      if (id) jumpToHeading(id);
    };
    window.addEventListener("panda:jump-heading", listener);
    return () => window.removeEventListener("panda:jump-heading", listener);
  }, []);

  const closeFind = (): void => {
    setFindOpen(false);
    onFindDismiss();
  };

  return (
    <section className="preview-pane active">
      <div className="pane-tabstrip">
        <TabBar
          documents={documents}
          activePath={activePath}
          onSelect={onSelectTab}
          onClose={onCloseTab}
          onCloseAll={onCloseAllTabs}
          onToggleLock={onToggleLock}
          onReorder={onReorderTab}
        />
      </div>
      {renderError && <div className="app-error">{renderError}</div>}
      {findOpen && (
        <PreviewSearchPanel
          containerRef={previewRef}
          contentKey={html}
          requestToken={findToken}
          onClose={closeFind}
        />
      )}
      <div
        className="preview-scroll"
        ref={previewRef}
        onScroll={(event) => {
          if (activePath) scrollPositionsRef.current.set(activePath, event.currentTarget.scrollTop);
        }}
      >
        {activePath ? (
          <RenderedMarkdown
            html={html}
            filePath={activePath}
            onOpenLocalFile={(href) => onOpenLocalFile(href, activePath)}
          />
        ) : (
          <div className="app-empty">
            <h2>{t("欢迎使用 Panda Live Lite")}</h2>
            <p>{t("打开 Markdown 文件或添加文件夹开始只读预览。")}</p>
          </div>
        )}
      </div>
    </section>
  );
}

/** Helper used by the sidebar outline to jump in the preview pane. */
export function jumpToActiveHeading(id: string): void {
  window.dispatchEvent(new CustomEvent("panda:jump-heading", { detail: id }));
}
