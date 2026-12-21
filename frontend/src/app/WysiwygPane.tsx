import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EditorState } from "prosemirror-state";
import "../styles/markdown.css";
import "../styles/editor.css";
import { PandaEditor } from "../editor/editor";
import type { PMJson } from "../editor/schema";
import { parseMarkdown } from "../formats/markdown/parse";
import { serializeMarkdown } from "../formats/markdown/serialize";
import {
  readDocumentScroll,
  rememberDocumentScroll,
} from "../shared/document-scroll";
import { describeError } from "../shared/errors";
import { isEchoScroll } from "../shared/scroll";
import type { PandaBridge } from "../shared/bridge";
import { isUntitledPath } from "../shared/untitled";
import { resolveRelativePath } from "../utils/paths";
import { SearchPanel } from "./SearchPanel";
import type { SearchRequest } from "../services/search";

interface SavedWysiwygState {
  state: EditorState;
  revision: number;
}

type WysiwygDocument = {
  id: string;
  revision: number;
  path: string;
  content: string;
  readOnly: boolean;
  format: string;
};

interface WysiwygPaneProps {
  bridge: PandaBridge;
  document: WysiwygDocument;
  hidden: boolean;
  searchRequest: SearchRequest | null;
  /** Increment to close the find panel (unsupported views). */
  findDismissToken?: number;
  jump: { index: number; token: number } | null;
  onChange(content: string): void;
  onNotice?(message: string): void;
  pasteAsMarkdown?: boolean;
  /** Request a save path for untitled documents before inserting an image. */
  onRequestDocumentPath?: () => Promise<string | null>;
}

/**
 * WYSIWYG editing panel. The editor instance is reused across documents;
 * switching into wysiwyg rebuilds state from Markdown and clears undo history.
 */
export function WysiwygPane({
  bridge,
  document,
  hidden,
  searchRequest,
  findDismissToken = 0,
  jump,
  onChange,
  onNotice,
  pasteAsMarkdown,
  onRequestDocumentPath,
}: WysiwygPaneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const editorRef = useRef<PandaEditor | null>(null);
  const savedRef = useRef(new Map<string, SavedWysiwygState>());
  const lastRef = useRef<{
    id: string;
    path: string;
    revision: number;
    readOnly: boolean;
    hidden: boolean;
  } | null>(null);
  const restorePendingRef = useRef(false);
  const restoreEchoRef = useRef<{ top: number; until: number } | undefined>(undefined);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;
  const pasteMdRef = useRef(Boolean(pasteAsMarkdown));
  pasteMdRef.current = Boolean(pasteAsMarkdown);
  const documentRef = useRef(document);
  documentRef.current = document;
  const requestPathRef = useRef(onRequestDocumentPath);
  requestPathRef.current = onRequestDocumentPath;

  useEffect(() => {
    return () => {
      editorRef.current?.destroy();
      editorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onScroll = (): void => {
      const top = host.scrollTop;
      const echo = isEchoScroll(restoreEchoRef.current, top, Date.now());
      if (echo.echo) {
        restoreEchoRef.current = echo.keep ? restoreEchoRef.current : undefined;
        return;
      }
      restoreEchoRef.current = undefined;
      if (restorePendingRef.current) return;
      const path = documentRef.current.path;
      if (path) rememberDocumentScroll("wysiwyg", path, top);
    };
    host.addEventListener("scroll", onScroll, { passive: true });
    return () => host.removeEventListener("scroll", onScroll);
  }, []);

  // In-page anchors: clicking a #link scrolls to the matching heading id.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onClick = (event: MouseEvent): void => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const href = link.getAttribute("href") ?? "";
      if (!href.startsWith("#")) return;
      event.preventDefault();
      const raw = href.slice(1);
      let id = raw;
      try {
        id = decodeURIComponent(raw);
      } catch {
        // Keep the raw value for malformed percent escapes.
      }
      if (id) {
        editorRef.current?.scrollToAnchorId(id);
      } else {
        host.scrollTo({ top: 0, behavior: "auto" });
      }
    };
    host.addEventListener("click", onClick);
    return () => host.removeEventListener("click", onClick);
  }, []);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (document.format !== "markdown") {
      if (restorePendingRef.current) {
        host.style.visibility = "";
        restorePendingRef.current = false;
      }
      return;
    }

    let editor = editorRef.current;
    const previous = lastRef.current;
    const pathChanged = Boolean(previous && previous.id !== document.id);
    const becameVisible = Boolean(previous && previous.hidden && !hidden);
    if (!hidden && (!editor || pathChanged || becameVisible)) {
      host.style.visibility = "hidden";
      restorePendingRef.current = true;
    }
    if (previous && !previous.hidden && previous.path) {
      rememberDocumentScroll("wysiwyg", previous.path, host.scrollTop);
    }
    if (!editor) {
      if (hidden) return;
      editor = new PandaEditor({
        parent: host,
        docJson: parseMarkdown(document.content).doc,
        readOnly: document.readOnly,
        documentId: document.id,
        onChange: (docJson: PMJson) => onChangeRef.current(serializeMarkdown(docJson)),
        onNotice: (message) => noticeRef.current?.(message),
        pasteAsMarkdown: () => pasteMdRef.current,
        onImportImage: async ({ data, mime }) => {
          let candidate = documentRef.current.path;
          // Untitled documents have a virtual path with no backing directory.
          if (!candidate || isUntitledPath(candidate)) {
            candidate = (await requestPathRef.current?.()) ?? "";
          }
          const documentPath = candidate;
          if (!documentPath) return null;
          try {
            const result = await bridge.fs.saveImage({ documentPath, data, mime });
            return result.path;
          } catch (error) {
            noticeRef.current?.(describeError(error));
            return null;
          }
        },
        resolveImage: async (src) => {
          const documentPath = documentRef.current.path;
          if (!documentPath) return null;
          const absolute = resolveRelativePath(documentPath, src);
          if (!absolute) return null;
          try {
            const stats = await bridge.fs.stat(absolute);
            if (!stats) return null;
            if (stats.size > 1024 * 1024) {
              return {
                kind: "large" as const,
                size: stats.size,
                load: async () => {
                  const file = await bridge.fs.readBase64(absolute);
                  return `data:${file.mime};base64,${file.data}`;
                },
              };
            }
            const file = await bridge.fs.readBase64(absolute);
            return { kind: "url" as const, url: `data:${file.mime};base64,${file.data}` };
          } catch {
            return null;
          }
        },
        toolbarHost,
      });
      editorRef.current = editor;
      lastRef.current = {
        id: document.id,
        path: document.path,
        revision: document.revision,
        readOnly: document.readOnly,
        hidden,
      };
    } else if (previous && previous.id !== document.id) {
      savedRef.current.set(previous.id, { state: editor.state, revision: previous.revision });
      const saved = savedRef.current.get(document.id);
      if (saved && saved.revision === document.revision && !hidden) {
        editor.setState(saved.state);
      } else {
        editor.reset(parseMarkdown(document.content).doc, document.readOnly);
      }
      savedRef.current.delete(document.id);
    } else if (
      previous &&
      (previous.revision !== document.revision ||
        previous.readOnly !== document.readOnly ||
        previous.id !== document.id ||
        // Reload from the latest source content when returning from another mode.
        (previous.hidden && !hidden))
    ) {
      editor.reset(parseMarkdown(document.content).doc, document.readOnly);
    }

    lastRef.current = {
      id: document.id,
      path: document.path,
      revision: document.revision,
      readOnly: document.readOnly,
      hidden,
    };

    if (!hidden && restorePendingRef.current) {
      const top = readDocumentScroll("wysiwyg", document.path) ?? 0;
      host.scrollTop = top;
      restoreEchoRef.current = { top, until: Date.now() + 150 };
      host.style.visibility = "";
      restorePendingRef.current = false;
    }
  }, [bridge, document.id, document.revision, document.readOnly, document.content, document.format, hidden]);

  // Toolbar host is supplied by a callback ref; move the block toolbar once mounted.
  useEffect(() => {
    editorRef.current?.setToolbarHost(toolbarHost);
  }, [toolbarHost]);

  useEffect(() => {
    editorRef.current?.refreshImages();
  }, [document.id, document.path]);

  useEffect(() => {
    if (!jump) return;
    editorRef.current?.scrollToHeading(jump.index, 1 / 3);
  }, [jump]);

  return (
    <div className="wysiwyg-wrap" hidden={hidden}>
      <div className="wysiwyg-toolbar-slot">
        <div className="wysiwyg-toolbar" ref={setToolbarHost} />
      </div>
      <SearchPanel
        editor={editorRef.current}
        request={searchRequest}
        readOnly={document.readOnly}
        documentKey={`${document.id}:${document.revision}`}
        dismissToken={findDismissToken}
        onClose={() => undefined}
      />
      <div className="wysiwyg-host" ref={hostRef} />
    </div>
  );
}
