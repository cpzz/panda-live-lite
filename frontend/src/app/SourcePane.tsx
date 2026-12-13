import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { EditorState } from "@codemirror/state";
import type { Settings } from "../shared/settings";
import {
  SourceEditor,
  type SelectionInfo,
} from "../source/codemirror";
import { useFontZoomWheel } from "./useFontZoomWheel";

const FONT_ZOOM_SELECTORS = [".source-editor"];

/** Imperative source-editor access for split scrolling, find and focus. */
export interface SourcePaneHandle {
  focus(): void;
  openSearch(replace?: boolean): void;
  closeSearch(): void;
  scroller(): HTMLElement | null;
  getViewportLineAtRatio(ratio?: number): number;
  revealLineAtRatio(line: number, ratio?: number): void;
  /** Drop the saved editor state for a closed tab. */
  forget(path: string): void;
}

interface SourcePaneProps {
  activePath: string;
  content: string;
  /** Shiki language id for the active document, or null for plain text. */
  language: string | null;
  readOnly: boolean;
  settings: Settings;
  /** Bumped when the file is reloaded from disk; resets history and state. */
  reloadToken: number;
  hidden: boolean;
  /** Paths still open; prevents a closed tab's state from being saved again. */
  openPaths: string[];
  onChange(content: string): void;
  onSelection(info: SelectionInfo): void;
  /** Ctrl/Cmd+wheel over the editor steps the appearance font size. */
  onFontZoom(deltaY: number): void;
}

/**
 * CodeMirror host with one EditorState per tab. States keep undo history and
 * scroll state while a tab is inactive; only external reloads replace them.
 */
export const SourcePane = forwardRef<SourcePaneHandle, SourcePaneProps>(function SourcePane(
  {
    activePath,
    content,
    language,
    readOnly,
    settings,
    reloadToken,
    hidden,
    openPaths,
    onChange,
    onSelection,
    onFontZoom,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<SourceEditor | null>(null);
  const statesRef = useRef(new Map<string, EditorState>());
  const previousPathRef = useRef(activePath);
  const reloadRef = useRef(reloadToken);
  const onChangeRef = useRef(onChange);
  const onSelectionRef = useRef(onSelection);
  const currentRef = useRef({ content, language, readOnly, settings });

  onChangeRef.current = onChange;
  onSelectionRef.current = onSelection;
  currentRef.current = { content, language, readOnly, settings };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const initial = currentRef.current;
    const editor = new SourceEditor({
      parent: host,
      doc: initial.content,
      language: initial.language,
      readOnly: initial.readOnly,
      tabSize: initial.settings.editor.tabSize,
      insertSpaces: initial.settings.editor.insertSpaces,
      showLineNumbers: initial.settings.editor.showLineNumbers,
      onChange: (text) => onChangeRef.current(text),
      onSelection: (info) => onSelectionRef.current(info),
    });
    editorRef.current = editor;
    statesRef.current.set(activePath, editor.state);
    return () => {
      editor.destroy();
      editorRef.current = null;
      statesRef.current.clear();
    };
    // The editor instance lives for the whole component lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const previous = previousPathRef.current;
    if (previous && previous !== activePath && openPaths.includes(previous)) {
      statesRef.current.set(previous, editor.state);
    }
    const stored = statesRef.current.get(activePath);
    if (stored) editor.setState(stored);
    else {
      editor.reset(
        currentRef.current.content,
        currentRef.current.readOnly,
        currentRef.current.language,
      );
    }
    const { tabSize, insertSpaces, showLineNumbers } = currentRef.current.settings.editor;
    editor.applySettings(tabSize, insertSpaces, showLineNumbers);
    statesRef.current.set(activePath, editor.state);
    previousPathRef.current = activePath;
  }, [activePath]);

  useEffect(() => {
    if (reloadToken === reloadRef.current) return;
    reloadRef.current = reloadToken;
    const editor = editorRef.current;
    if (!editor) return;
    editor.reset(
      currentRef.current.content,
      currentRef.current.readOnly,
      currentRef.current.language,
    );
    statesRef.current.set(activePath, editor.state);
  }, [reloadToken, activePath]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const { tabSize, insertSpaces, showLineNumbers } = settings.editor;
    editor.applySettings(tabSize, insertSpaces, showLineNumbers);
    statesRef.current.set(activePath, editor.state);
  }, [settings.editor.tabSize, settings.editor.insertSpaces, settings.editor.showLineNumbers, activePath]);

  useFontZoomWheel(hostRef, !hidden, FONT_ZOOM_SELECTORS, onFontZoom);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => editorRef.current?.focus(),
      openSearch: (replace) => editorRef.current?.openSearch(replace),
      closeSearch: () => editorRef.current?.closeSearch(),
      scroller: () => editorRef.current?.scroller ?? null,
      getViewportLineAtRatio: (ratio) => editorRef.current?.getViewportLineAtRatio(ratio) ?? 1,
      revealLineAtRatio: (line, ratio) => editorRef.current?.revealLineAtRatio(line, ratio),
      forget: (path) => statesRef.current.delete(path),
    }),
    [],
  );

  return (
    <section className="source-pane" hidden={hidden} aria-label="Source pane">
      <div className="source-editor" ref={hostRef} />
    </section>
  );
});
