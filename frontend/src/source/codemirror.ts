import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  HighlightStyle,
  bracketMatching,
  codeFolding,
  foldable,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
  syntaxTree,
} from "@codemirror/language";
import {
  closeSearchPanel,
  highlightSelectionMatches,
  search,
  searchKeymap,
} from "@codemirror/search";
import { defaultKeymap, history, historyKeymap, indentMore } from "@codemirror/commands";
import {
  Compartment,
  EditorState,
  RangeSet,
  StateEffect,
  StateField,
  type Extension,
  type Line,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  GutterMarker,
  WidgetType,
  crosshairCursor,
  drawSelection,
  dropCursor,
  gutterLineClass,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
  type DecorationSet,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { SyntaxNode } from "@lezer/common";
import { t } from "../i18n";
import { isBoxVisible, ratioMargin } from "../shared/scroll";
import {
  createSearchPanel,
  openRequestField,
  openSearch,
  replaceVisibleField,
  setReplaceVisible,
} from "./search-panel";
import { codeFoldService, codeIndentOnInput, codeIndentService } from "./structure";
import { shikiDecorationsField, setShikiDecorations, shikiHighlight } from "./shiki-highlight";

export interface SelectionInfo {
  line: number;
  column: number;
}

export interface SourceEditorOptions {
  parent: HTMLElement;
  doc: string;
  /** Shiki language id; Markdown keeps its CodeMirror parser and folding. */
  language: string | null;
  readOnly: boolean;
  /** Tab width in spaces; defaults to 2. */
  tabSize?: number;
  /** Tab inserts spaces instead of a hard tab; defaults to true. */
  insertSpaces?: boolean;
  showLineNumbers?: boolean;
  lineWrapping?: boolean;
  /** Diff panes inject decorations once instead of running their own plugin. */
  externalHighlight?: boolean;
  onChange(content: string): void;
  onSelection(info: SelectionInfo): void;
}

/** Every colour is a CSS variable so all ten themes work without rebuilding the editor. */
const pandaHighlight = HighlightStyle.define([
  { tag: [tags.heading1, tags.heading2, tags.heading3, tags.heading4, tags.heading5, tags.heading6], color: "var(--cm-heading)", fontWeight: "600" },
  { tag: tags.strong, color: "var(--cm-strong)", fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: [tags.link, tags.url], color: "var(--cm-link)" },
  { tag: tags.monospace, color: "var(--cm-code)" },
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword, tags.self], color: "var(--cm-keyword)" },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.character], color: "var(--cm-string)" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--cm-number)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--cm-type)" },
  { tag: tags.tagName, color: "var(--cm-tag)" },
  { tag: [tags.attributeName, tags.propertyName], color: "var(--cm-attr)" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "var(--cm-link)" },
  { tag: tags.variableName, color: "var(--cm-strong)" },
  { tag: [tags.operator, tags.bracket], color: "var(--cm-punct)" },
  { tag: tags.meta, color: "var(--cm-muted)" },
  { tag: tags.comment, color: "var(--cm-muted)", fontStyle: "italic" },
  { tag: tags.punctuation, color: "var(--cm-punct)" },
  { tag: tags.invalid, color: "var(--danger)" },
]);

function buildPhrases(): Record<string, string> {
  return {
    Find: t("查找"),
    Replace: t("替换"),
    next: t("下一个"),
    previous: t("上一个"),
    all: t("全部"),
    "match case": t("区分大小写"),
    regexp: t("正则"),
    "by word": t("全词"),
    replace: t("替换"),
    "replace all": t("全部替换"),
    close: t("关闭"),
  };
}

const pandaTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--editor-fg)",
    backgroundColor: "var(--editor-bg)",
  },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    fontSize: "var(--editor-font-size)",
    lineHeight: "1.7",
  },
  ".cm-content": {
    padding: "16px 0",
    caretColor: "var(--accent)",
    tabSize: "var(--cm-tab-size)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--editor-gutter-bg)",
    color: "var(--editor-gutter-fg)",
    border: "none",
  },
  ".cm-activeLine": { backgroundColor: "var(--editor-active-line)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--editor-active-line)" },
  ".cm-selectionBackground, .cm-focused .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--editor-selection)",
  },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--accent)" },
  ".cm-searchMatch": { backgroundColor: "var(--search-match)" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "var(--search-match-active)" },
  ".cm-foldPlaceholder": {
    backgroundColor: "transparent",
    color: "var(--muted)",
    border: "none",
    padding: "0 6px",
    borderRadius: "3px",
    cursor: "pointer",
  },
  ".cm-foldGutter .cm-fold-marker": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "14px",
    height: "100%",
    color: "var(--editor-gutter-fg)",
    opacity: "0.6",
    cursor: "pointer",
  },
  ".cm-foldGutter .cm-gutterElement:hover .cm-fold-marker": {
    opacity: "1",
    color: "var(--accent)",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--tooltip-bg)",
    color: "var(--tooltip-fg)",
    border: "1px solid var(--border)",
  },
});

function foldChevron(open: boolean): string {
  const path = open ? "m6 9 6 6 6-6" : "m9 18 6-6-6-6";
  return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"></path></svg>`;
}

export function foldMarkerDOM(open: boolean): HTMLElement {
  const marker = document.createElement("span");
  marker.className = open ? "cm-fold-marker open" : "cm-fold-marker closed";
  marker.innerHTML = foldChevron(open);
  marker.title = open ? t("折叠") : t("展开");
  marker.setAttribute("aria-hidden", "true");
  return marker;
}

const MARKDOWN_HEADING = /^(?:ATXHeading|SetextHeading)([1-6])$/;

/** Heading level (1-6) when the line starts a heading, otherwise null. */
function markdownHeadingLevel(state: EditorState, line: Line): number | null {
  const node = syntaxTree(state).resolveInner(line.from, 1);
  for (let current: SyntaxNode | null = node; current; current = current.parent) {
    const match = MARKDOWN_HEADING.exec(current.name);
    if (match && current.from === line.from) return Number(match[1]);
  }
  return null;
}

/**
 * lang-markdown only folds tables, so headings and fenced blocks need their own
 * service: a heading folds up to the next heading of the same or higher level.
 */
const markdownFolding: Extension = markdownLanguage.data.of({
  foldService: (state: EditorState, from: number): { from: number; to: number } | null => {
    const line = state.doc.lineAt(from);
    const level = markdownHeadingLevel(state, line);
    if (level !== null) {
      for (let number = line.number + 1; number <= state.doc.lines; number += 1) {
        const next = state.doc.line(number);
        const nextLevel = markdownHeadingLevel(state, next);
        if (nextLevel !== null && nextLevel <= level) {
          return next.from > line.to ? { from: line.to, to: next.from } : null;
        }
      }
      return state.doc.length > line.to ? { from: line.to, to: state.doc.length } : null;
    }
    const node = syntaxTree(state).resolveInner(from, -1);
    for (let current: SyntaxNode | null = node; current; current = current.parent) {
      if (current.name === "FencedCode" && current.from === from) {
        const first = state.doc.lineAt(current.from);
        const last = state.doc.lineAt(current.to);
        if (first.number >= last.number) return null;
        return { from: first.to, to: last.from };
      }
    }
    return null;
  },
});

export interface TextFoldRange {
  /** First and last source lines hidden while the block is folded. */
  start: number;
  end: number;
}

const FOLD_SCAN_CHAR_LIMIT = 200_000;

/** Fold ranges for a plain text document, shared by the editor and DOM diff view. */
export function foldRangesForText(text: string, language: string): Map<number, TextFoldRange> {
  const ranges = new Map<number, TextFoldRange>();
  if (text.length > FOLD_SCAN_CHAR_LIMIT) return ranges;
  const state = EditorState.create({
    doc: text,
    extensions: language === "markdown" ? [markdown(), markdownFolding] : [codeFoldService],
  });
  for (let number = 1; number <= state.doc.lines; number += 1) {
    const line = state.doc.line(number);
    const range = foldable(state, line.from, line.to);
    if (!range || range.to <= range.from) continue;
    const startLine = state.doc.lineAt(range.from).number;
    const endLine = state.doc.lineAt(Math.max(range.from, range.to - 1)).number;
    const hiddenStart = startLine > line.number ? startLine : line.number + 1;
    if (endLine >= hiddenStart) ranges.set(number, { start: hiddenStart, end: endLine });
  }
  return ranges;
}

const setInsertSpacesEffect = StateEffect.define<boolean>();

/** Held in a field so the Tab command reads the current setting without a rebuild. */
const insertSpacesField = StateField.define<boolean>({
  create: () => true,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setInsertSpacesEffect)) return effect.value;
    }
    return value;
  },
});

function tabCommand(view: EditorView): boolean {
  const state = view.state;
  if (state.selection.ranges.length > 1 || !state.selection.main.empty) return indentMore(view);
  const insertSpaces = state.field(insertSpacesField, false) ?? true;
  view.dispatch(state.replaceSelection(insertSpaces ? " ".repeat(state.tabSize) : "\t"));
  return true;
}

function buildIndentExtension(tabSize: number, insertSpaces: boolean): Extension {
  return [EditorState.tabSize.of(tabSize), indentUnit.of(insertSpaces ? " ".repeat(tabSize) : "\t")];
}

const editorSetup: Extension[] = [
  insertSpacesField,
  replaceVisibleField,
  openRequestField,
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  history(),
  foldGutter({ markerDOM: foldMarkerDOM }),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  bracketMatching(),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  highlightSelectionMatches(),
  // Ahead of defaultKeymap, whose Tab would otherwise always indent the block.
  keymap.of([{ key: "Tab", run: tabCommand }]),
  keymap.of([
    { key: "Mod-f", run: (view) => { openSearch(view, false); return true; }, scope: "editor search-panel" },
    { key: "Mod-h", run: (view) => { openSearch(view, true); return true; }, scope: "editor search-panel" },
    ...defaultKeymap,
    ...searchKeymap,
    ...historyKeymap,
    ...foldKeymap,
  ]),
  codeIndentOnInput,
];

/** Line, character and spacer markers used by the read-only split diff editors. */
export interface DiffLineMarker {
  line: number;
  kind: "add" | "change" | "delete";
}

export interface DiffInlineMark {
  line: number;
  from: number;
  to: number;
  kind: "add" | "del";
}

export interface DiffSpacer {
  line: number;
  count: number;
  kind: "add" | "delete";
  height: number;
}

const setDiffMarkersEffect = StateEffect.define<readonly DiffLineMarker[]>();
const setDiffInlineMarksEffect = StateEffect.define<readonly DiffInlineMark[]>();
const setDiffSpacersEffect = StateEffect.define<readonly DiffSpacer[]>();
const setActiveDiffLineEffect = StateEffect.define<number | null>();

function clampDiffLine(doc: Text, line: number): number {
  return Math.min(Math.max(1, line), doc.lines);
}

function buildDiffLineDecorations(markers: readonly DiffLineMarker[], doc: Text): DecorationSet {
  const seen = new Set<number>();
  const ranges = [];
  for (const marker of markers) {
    const line = clampDiffLine(doc, marker.line);
    if (seen.has(line)) continue;
    seen.add(line);
    ranges.push(
      Decoration.line({ class: `cm-diff-line-${marker.kind}` }).range(doc.line(line).from),
    );
  }
  return Decoration.set(ranges, true);
}

function buildInlineDecorations(marks: readonly DiffInlineMark[], doc: Text): DecorationSet {
  const ranges: Array<{ from: number; to: number; value: Decoration }> = [];
  for (const mark of marks) {
    const line = doc.line(clampDiffLine(doc, mark.line));
    const from = line.from + Math.max(0, Math.min(mark.from, line.length));
    const to = line.from + Math.max(0, Math.min(mark.to, line.length));
    if (to <= from) continue;
    ranges.push({
      from,
      to,
      value: Decoration.mark({
        class: mark.kind === "add" ? "cm-diff-inline-add" : "cm-diff-inline-del",
      }),
    });
  }
  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  return Decoration.set(ranges.map((range) => range.value.range(range.from, range.to)), true);
}

class DiffSpacerWidget extends WidgetType {
  constructor(private readonly mark: DiffSpacer) {
    super();
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof DiffSpacerWidget &&
      other.mark.line === this.mark.line &&
      other.mark.count === this.mark.count &&
      other.mark.kind === this.mark.kind &&
      other.mark.height === this.mark.height
    );
  }

  override get estimatedHeight(): number {
    return this.mark.height;
  }

  override toDOM(): HTMLElement {
    const element = document.createElement("div");
    element.className = `cm-diff-spacer ${this.mark.kind}`;
    element.style.height = `${this.mark.height}px`;
    element.title = t(
      this.mark.kind === "add" ? "此处新增了 {0} 行" : "此处删除了 {0} 行",
      this.mark.count,
    );
    const label = document.createElement("span");
    label.textContent = `${this.mark.kind === "add" ? "+" : "−"}${this.mark.count}`;
    element.appendChild(label);
    element.setAttribute("aria-hidden", "true");
    return element;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

const diffMarkerField = StateField.define<readonly DiffLineMarker[]>({
  create: () => [],
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setDiffMarkersEffect)) return effect.value;
    }
    return transaction.docChanged ? [] : value;
  },
  provide: (field) =>
    EditorView.decorations.compute([field, "doc"], (state) =>
      buildDiffLineDecorations(state.field(field), state.doc),
    ),
});

const diffInlineField = StateField.define<readonly DiffInlineMark[]>({
  create: () => [],
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setDiffInlineMarksEffect)) return effect.value;
    }
    return transaction.docChanged ? [] : value;
  },
  provide: (field) =>
    EditorView.decorations.compute([field, "doc"], (state) =>
      buildInlineDecorations(state.field(field), state.doc),
    ),
});

const diffSpacerField = StateField.define<readonly DiffSpacer[]>({
  create: () => [],
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setDiffSpacersEffect)) return effect.value;
    }
    return transaction.docChanged ? [] : value;
  },
  provide: (field) =>
    EditorView.decorations.compute([field, "doc"], (state) => {
      const doc = state.doc;
      const ranges = [];
      for (const mark of state.field(field)) {
        const from = mark.line <= 1 ? 0 : doc.line(Math.min(mark.line - 1, doc.lines)).to;
        ranges.push(
          Decoration.widget({
            widget: new DiffSpacerWidget(mark),
            block: true,
            side: 1,
          }).range(from),
        );
      }
      ranges.sort((a, b) => a.from - b.from);
      return Decoration.set(ranges, true);
    }),
});

const activeDiffLineGutterMarker = new (class extends GutterMarker {
  elementClass = "cm-diff-active-gutter";
})();

/** Marks the change selected by diff navigation; independent of diff colors. */
const activeDiffLineField = StateField.define<number | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setActiveDiffLineEffect)) return effect.value;
    }
    return transaction.docChanged ? null : value;
  },
  provide: (field) => [
    EditorView.decorations.compute([field, "doc"], (state) => {
      const line = state.field(field);
      if (line === null) return Decoration.none;
      const doc = state.doc;
      const target = doc.line(clampDiffLine(doc, line));
      return Decoration.set([Decoration.line({ class: "cm-diff-active-line" }).range(target.from)]);
    }),
    gutterLineClass.compute([field, "doc"], (state) => {
      const line = state.field(field);
      if (line === null) return RangeSet.of<GutterMarker>([]);
      const doc = state.doc;
      const target = doc.line(clampDiffLine(doc, line));
      return RangeSet.of([activeDiffLineGutterMarker.range(target.from)]);
    }),
  ],
});

const gitDiffExtension: Extension = [
  diffMarkerField,
  diffInlineField,
  diffSpacerField,
  activeDiffLineField,
];

function createState(
  doc: string,
  language: string | null,
  readOnly: boolean,
  updateListener: ReturnType<typeof EditorView.updateListener.of>,
  tabSizeCompartment: Compartment,
  tabSize: number,
  insertSpaces: boolean,
  lineWrapping: boolean,
  externalHighlight: boolean,
): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      editorSetup,
      gitDiffExtension,
      shikiDecorationsField,
      EditorState.phrases.of(buildPhrases()),
      ...(language === "markdown"
        ? [markdown(), markdownFolding]
        : [
            codeIndentService,
            codeFoldService,
            ...(language && !externalHighlight ? [shikiHighlight(language)] : []),
          ]),
      search({ top: true, createPanel: createSearchPanel }),
      ...(lineWrapping ? [EditorView.lineWrapping] : []),
      tabSizeCompartment.of(buildIndentExtension(tabSize, insertSpaces)),
      syntaxHighlighting(pandaHighlight),
      pandaTheme,
      codeFolding(),
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      updateListener,
    ],
  });
}

/** CodeMirror 6 wrapper for the Markdown source pane. */
export class SourceEditor {
  private readonly view: EditorView;
  private readonly updateListener: ReturnType<typeof EditorView.updateListener.of>;
  private readonly tabSizeCompartment = new Compartment();
  private tabSize: number;
  private insertSpaces: boolean;
  private showLineNumbers: boolean;
  private readonly lineWrapping: boolean;
  private readonly externalHighlight: boolean;
  private suppressChange = false;

  constructor(private readonly options: SourceEditorOptions) {
    this.tabSize = options.tabSize ?? 2;
    this.insertSpaces = options.insertSpaces ?? true;
    this.showLineNumbers = options.showLineNumbers ?? true;
    this.lineWrapping = options.lineWrapping ?? true;
    this.externalHighlight = options.externalHighlight ?? false;
    this.updateListener = EditorView.updateListener.of((update) => {
      if (update.docChanged && !this.suppressChange) {
        options.onChange(update.state.doc.toString());
      }
      if (update.selectionSet || update.docChanged) {
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        options.onSelection({ line: line.number, column: head - line.from + 1 });
      }
    });

    this.view = new EditorView({
      state: createState(
        options.doc,
        options.language,
        options.readOnly,
        this.updateListener,
        this.tabSizeCompartment,
        this.tabSize,
        this.insertSpaces,
        this.lineWrapping,
        this.externalHighlight,
      ),
      parent: options.parent,
    });
    this.applyShowLineNumbers();
    if (!this.insertSpaces) {
      this.view.dispatch({ effects: setInsertSpacesEffect.of(false) });
    }
  }

  setTabSize(size: number): void {
    if (size === this.tabSize) return;
    this.tabSize = size;
    this.view.dispatch({
      effects: this.tabSizeCompartment.reconfigure(buildIndentExtension(size, this.insertSpaces)),
    });
  }

  setInsertSpaces(enabled: boolean): void {
    if (enabled === this.insertSpaces) return;
    this.insertSpaces = enabled;
    this.view.dispatch({
      effects: [
        setInsertSpacesEffect.of(enabled),
        this.tabSizeCompartment.reconfigure(buildIndentExtension(this.tabSize, enabled)),
      ],
    });
  }

  /** Reapply all editor settings, including to a state restored from another tab. */
  applySettings(tabSize: number, insertSpaces: boolean, showLineNumbers: boolean): void {
    const currentSpaces = this.view.state.field(insertSpacesField, false) ?? true;
    this.tabSize = tabSize;
    this.insertSpaces = insertSpaces;
    if (this.view.state.tabSize !== tabSize || currentSpaces !== insertSpaces) {
      this.view.dispatch({
        effects: [
          setInsertSpacesEffect.of(insertSpaces),
          this.tabSizeCompartment.reconfigure(buildIndentExtension(tabSize, insertSpaces)),
        ],
      });
    }
    this.setShowLineNumbers(showLineNumbers);
  }

  /** Line numbers are hidden through CSS so undo history survives the toggle. */
  setShowLineNumbers(enabled: boolean): void {
    if (enabled === this.showLineNumbers) return;
    this.showLineNumbers = enabled;
    this.applyShowLineNumbers();
  }

  /** Apply precomputed Shiki decorations; pass null to clear them. */
  setShikiDecorations(decorations: DecorationSet | null): void {
    this.view.dispatch({ effects: setShikiDecorations.of(decorations ?? Decoration.none) });
  }

  /** Highlight the change selected by diff navigation; null clears it. */
  setActiveDiffLine(line: number | null): void {
    this.view.dispatch({ effects: setActiveDiffLineEffect.of(line) });
  }

  /** Update line-level diff highlights; pass an empty list to clear. */
  setDiffMarkers(markers: readonly DiffLineMarker[]): void {
    this.view.dom.classList.toggle("diff-active", markers.length > 0);
    this.view.dispatch({ effects: setDiffMarkersEffect.of(markers) });
  }

  /** Update character-level diff highlights inside changed lines. */
  setDiffInlineMarks(marks: readonly DiffInlineMark[]): void {
    this.view.dispatch({ effects: setDiffInlineMarksEffect.of(marks) });
  }

  /** Insert blank spacers so both sides stay at the same visual line. */
  setDiffSpacers(spacers: readonly Omit<DiffSpacer, "height">[]): void {
    const computed = Number.parseFloat(getComputedStyle(this.view.contentDOM).lineHeight);
    const lineHeight =
      Number.isFinite(computed) && computed > 0 ? computed : this.view.defaultLineHeight;
    this.view.dispatch({
      effects: setDiffSpacersEffect.of(
        spacers.map((spacer) => ({ ...spacer, height: spacer.count * lineHeight })),
      ),
    });
  }

  get scroller(): HTMLElement {
    return this.view.scrollDOM;
  }

  private applyShowLineNumbers(): void {
    this.view.dom.classList.toggle("hide-line-numbers", !this.showLineNumbers);
  }

  get state(): EditorState {
    return this.view.state;
  }

  get content(): string {
    return this.view.state.doc.toString();
  }

  /** Swap in a saved state (tab switch) without reporting the change back. */
  setState(state: EditorState): void {
    this.suppressChange = true;
    this.view.setState(state);
    this.suppressChange = false;
    this.applyShowLineNumbers();
  }

  /**
   * Capture the current vertical scroll as a CodeMirror scroll effect. EditorState
   * does not carry scroll position, so tab switches must snapshot it separately.
   */
  captureScroll(): StateEffect<unknown> {
    return this.view.scrollSnapshot();
  }

  /**
   * Restore a scroll effect captured from this document. Runs after setState so
   * the effect is measured against the state it was created for.
   */
  restoreScroll(snapshot: StateEffect<unknown> | undefined): void {
    if (!snapshot) return;
    this.view.dispatch({ effects: snapshot });
  }

  /** Rebuild from new content; used for external reloads that invalidate history. */
  reset(content: string, readOnly: boolean, language: string | null): void {
    this.setState(
      createState(
        content,
        language,
        readOnly,
        this.updateListener,
        this.tabSizeCompartment,
        this.tabSize,
        this.insertSpaces,
        this.lineWrapping,
        this.externalHighlight,
      ),
    );
  }

  focus(): void {
    this.view.focus();
  }

  openSearch(replace = false): void {
    openSearch(this.view, replace);
  }

  closeSearch(): void {
    closeSearchPanel(this.view);
    this.view.dispatch({ effects: setReplaceVisible.of(false) });
  }

  /**
   * Source line at a viewport height ratio, used to map the source position onto
   * preview anchors in split mode. lineBlockAtHeight stays valid for the whole
   * document, while posAtCoords returns null outside the rendered viewport.
   */
  getViewportLineAtRatio(ratio = 1 / 3): number {
    const scroller = this.view.scrollDOM;
    if (scroller.clientHeight <= 0) return 1;
    const rect = scroller.getBoundingClientRect();
    const y = rect.top + rect.height * Math.min(1, Math.max(0, ratio));
    const block = this.view.lineBlockAtHeight(Math.max(0, y - this.view.documentTop));
    return this.view.state.doc.lineAt(block.from).number;
  }

  /**
   * Jump the cursor to `line` (1-based) and optional `column`, scrolling the
   * position into view. Out-of-range values are clamped to the document.
   */
  gotoLine(line: number, column = 1): void {
    const state = this.view.state;
    const target = state.doc.line(Math.min(Math.max(1, Math.floor(line)), state.doc.lines));
    const columnClamped = Math.min(Math.max(1, Math.floor(column)), target.length + 1);
    const pos = target.from + columnClamped - 1;
    this.view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: "center" }),
    });
    this.view.focus();
  }

  /**
   * Scroll the source to a line at the given viewport ratio without touching the
   * selection. Writing scrollTop synchronously lets the split-view echo check
   * match the exact target instead of a timing window.
   */
  revealLineAtRatio(line: number, ratio = 1 / 3): void {
    const state = this.view.state;
    const lineInfo = state.doc.line(Math.min(Math.max(1, line), state.doc.lines));
    const scroller = this.view.scrollDOM;
    const viewportHeight = scroller.clientHeight;
    if (viewportHeight <= 0) return;
    const yMargin = ratioMargin(viewportHeight, ratio);
    const block = this.view.lineBlockAt(lineInfo.from);
    const offset = block.top + this.view.documentTop - scroller.getBoundingClientRect().top;
    const max = Math.max(0, scroller.scrollHeight - viewportHeight);
    const target = Math.min(max, Math.max(0, scroller.scrollTop + offset - yMargin));
    if (Math.abs(scroller.scrollTop - target) >= 1) scroller.scrollTop = target;
  }

  /** Whether a source line already intersects the visible editor viewport. */
  isLineVisible(line: number): boolean {
    const state = this.view.state;
    const lineInfo = state.doc.line(Math.min(Math.max(1, line), state.doc.lines));
    const scroller = this.view.scrollDOM;
    const viewportHeight = scroller.clientHeight;
    if (viewportHeight <= 0) return false;
    const block = this.view.lineBlockAt(lineInfo.from);
    // offset is relative to the scroller viewport top; isBoxVisible expects a
    // scroll-content coordinate, so add scrollTop before passing it in.
    const viewportOffset = block.top + this.view.documentTop - scroller.getBoundingClientRect().top;
    return isBoxVisible(
      scroller.scrollTop + viewportOffset,
      block.bottom - block.top,
      scroller.scrollTop,
      viewportHeight,
    );
  }

  destroy(): void {
    this.view.destroy();
  }
}
