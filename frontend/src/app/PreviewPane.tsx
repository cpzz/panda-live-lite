import { useEffect, useRef, useState } from "react";
import { renderMarkdownToHtml } from "../formats/markdown/preview";
import { t } from "../i18n";
import { extractOutline, type OutlineItem } from "../services/outline";
import { PreviewSearchPanel } from "./PreviewSearchPanel";
import { RenderedMarkdown } from "./RenderedMarkdown";
import { TabBar } from "./TabBar";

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
  onFindDismiss,
  onOpenLocalFile,
  onOutlineChange,
}: PreviewPaneProps) {
  const [html, setHtml] = useState("");
  const [renderError, setRenderError] = useState("");
  const [findOpen, setFindOpen] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const handledFindRef = useRef(0);

  useEffect(() => {
    if (!content) {
      setHtml("");
      setRenderError("");
      onOutlineChange([]);
      return;
    }
    let cancelled = false;
    void renderMarkdownToHtml(content)
      .then((output) => {
        if (cancelled) return;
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
  }, [content, mathSignature, onOutlineChange]);

  useEffect(() => {
    if (findToken === 0 || findToken === handledFindRef.current) return;
    handledFindRef.current = findToken;
    setFindOpen(true);
  }, [findToken]);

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
      <div className="preview-scroll" ref={previewRef}>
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
