import type { Node as PMNode } from "prosemirror-model";
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import {
  buildSearchRegex,
  findMatches,
  type MatchRange,
  type SearchOptions,
} from "../services/search";
import { centerRectInContainer } from "../shared/scroll";

export interface SearchQuery {
  term: string;
  options: SearchOptions;
}

export interface SearchPluginState {
  query: SearchQuery;
  ranges: MatchRange[];
  active: number;
}

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  caseSensitive: false,
  regex: false,
  wholeWord: false,
};

const EMPTY_QUERY: SearchQuery = { term: "", options: DEFAULT_SEARCH_OPTIONS };

type SearchAction =
  | { type: "set"; query: SearchQuery; active?: number }
  | { type: "select"; active: number }
  | { type: "clear" };

export const SEARCH_PLUGIN_KEY = new PluginKey<SearchPluginState>("panda-search");

interface TextRun {
  text: string;
  /** positions[i] 是 text[i] 对应的文档绝对位置。 */
  positions: number[];
}

/**
 * 把一个 textblock 内的 inline 子节点拼成单个字符串，并记录每个字符的文档位置。
 * strong/em/link 等内联容器递归展开，因此 `**foo**bar` 可跨节点匹配；
 * image/hard_break 等原子节点用换行占位，阻止匹配跨越内容边界。
 */
function appendInline(node: PMNode, contentStart: number, out: TextRun): void {
  node.forEach((child, offset) => {
    const childStart = contentStart + offset;
    if (child.isText && child.text) {
      for (let i = 0; i < child.text.length; i += 1) {
        out.text += child.text[i];
        out.positions.push(childStart + i);
      }
    } else if (child.isInline && child.childCount > 0) {
      appendInline(child, childStart + 1, out);
    } else {
      out.text += "\n";
      out.positions.push(childStart);
    }
  });
}

/** 统计文档内所有匹配；按 textblock 聚合文本，支持跨相邻文本节点匹配。 */
export function collectMatches(doc: PMNode, query: SearchQuery): MatchRange[] {
  const ranges: MatchRange[] = [];
  if (!query.term) return ranges;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    const run: TextRun = { text: "", positions: [] };
    appendInline(node, pos + 1, run);
    for (const match of findMatches(run.text, query.term, query.options)) {
      const start = run.positions[match.start];
      const endPos = run.positions[match.end - 1];
      if (start !== undefined && endPos !== undefined) {
        ranges.push({ start, end: endPos + 1 });
      }
    }
  });
  return ranges;
}

function activeForOffset(ranges: readonly MatchRange[], offset: number): number {
  const index = ranges.findIndex((range) => range.start >= offset);
  return index === -1 ? Math.max(0, ranges.length - 1) : index;
}

/** 查找高亮插件：装饰由插件状态派生，替换全部仍是一个事务。见 doc/design.md §11.5。 */
export function searchPlugin(): Plugin<SearchPluginState> {
  return new Plugin<SearchPluginState>({
    key: SEARCH_PLUGIN_KEY,
    state: {
      init: () => ({ query: EMPTY_QUERY, ranges: [], active: 0 }),
      apply(transaction, previous) {
        const action = transaction.getMeta(SEARCH_PLUGIN_KEY) as SearchAction | undefined;
        if (action?.type === "clear") {
          return { query: EMPTY_QUERY, ranges: [], active: 0 };
        }
        if (action?.type === "select") {
          return { ...previous, active: action.active };
        }
        if (action?.type === "set") {
          const ranges = collectMatches(transaction.doc, action.query);
          return {
            query: action.query,
            ranges,
            active: ranges.length > 0 ? Math.min(action.active ?? 0, ranges.length - 1) : 0,
          };
        }
        if (transaction.docChanged && previous.query.term) {
          const ranges = collectMatches(transaction.doc, previous.query);
          if (ranges.length === 0) return { ...previous, ranges, active: 0 };
          return {
            ...previous,
            ranges,
            active: activeForOffset(ranges, transaction.selection.head),
          };
        }
        return previous;
      },
    },
    props: {
      decorations(state) {
        const current = SEARCH_PLUGIN_KEY.getState(state);
        if (!current || current.ranges.length === 0) return null;
        const decorations = current.ranges.map((range, index) =>
          Decoration.inline(range.start, range.end, {
            class: index === current.active ? "search-match search-match-active" : "search-match",
          }),
        );
        return DecorationSet.create(state.doc, decorations);
      },
    },
  });
}

export function getSearchState(view: EditorView): SearchPluginState | undefined {
  return SEARCH_PLUGIN_KEY.getState(view.state);
}

export function setSearch(view: EditorView, term: string, options: SearchOptions): SearchPluginState {
  const transaction = view.state.tr.setMeta(SEARCH_PLUGIN_KEY, {
    type: "set",
    query: { term, options },
    active: 0,
  } satisfies SearchAction);
  view.dispatch(transaction);
  return getSearchState(view) ?? { query: EMPTY_QUERY, ranges: [], active: 0 };
}

export function clearSearch(view: EditorView): void {
  view.dispatch(view.state.tr.setMeta(SEARCH_PLUGIN_KEY, { type: "clear" } satisfies SearchAction));
}

/** Scroll the active decoration inside the editor host, not the outer page. */
function scrollActiveMatchIntoView(view: EditorView): void {
  const current = getSearchState(view);
  const host = view.dom.parentElement;
  if (!current || current.ranges.length === 0 || !host) return;
  const nodes = view.dom.querySelectorAll<HTMLElement>(".search-match");
  const node = nodes[current.active];
  if (!node) return;
  centerRectInContainer(host, node.getBoundingClientRect());
}

function goToMatch(view: EditorView, index: number): void {
  const current = getSearchState(view);
  const range = current?.ranges[index];
  if (!current || !range) return;
  const transaction = view.state.tr
    .setSelection(TextSelection.create(view.state.doc, range.start, range.end))
    .setMeta(SEARCH_PLUGIN_KEY, { type: "select", active: index } satisfies SearchAction);
  view.dispatch(transaction);
  scrollActiveMatchIntoView(view);
}

/** 从当前选中位置按方向查找下一个匹配；返回目标索引，-1 表示无匹配。 */
export function findNextMatch(view: EditorView, direction: 1 | -1): number {
  const current = getSearchState(view);
  if (!current || current.ranges.length === 0) return -1;
  const head = view.state.selection.head;
  const ranges = current.ranges;
  let index = -1;
  if (direction === 1) {
    index = ranges.findIndex((range) => range.start >= head);
    if (index === -1) index = current.active;
    if (index >= ranges.length) index = 0;
  } else {
    for (let cursor = ranges.length - 1; cursor >= 0; cursor -= 1) {
      const range = ranges[cursor];
      if (range && range.end <= head) {
        index = cursor;
        break;
      }
    }
    if (index === -1) index = ranges.length - 1;
  }
  goToMatch(view, index);
  return index;
}

/**
 * 展开替换文本：正则模式下用匹配到的原文执行一次 `String.replace`，
 * 让 `$1` 等捕获组引用生效；普通模式按字面量替换。
 */
function expandReplacement(matchText: string, query: SearchQuery, replacement: string): string {
  if (!query.options.regex) return replacement;
  const regex = buildSearchRegex(query.term, query.options);
  if (!regex) return replacement;
  // 去掉 g 标志，只替换当前匹配的原文一次。
  const single = new RegExp(regex.source, regex.flags.replace("g", ""));
  return matchText.replace(single, replacement);
}

function matchText(view: EditorView, range: MatchRange): string {
  return view.state.doc.textBetween(range.start, range.end, "\n", "\n");
}

/**
 * 替换当前匹配。返回替换后的新 active 索引；替换文本长度变化导致旧范围失效时，
 * 重新计算匹配并定位到替换后紧跟的下一个，避免跳回第一个。
 */
export function replaceCurrentMatch(view: EditorView, replacement: string): number {
  if (!view.editable) return getSearchState(view)?.active ?? 0;
  const current = getSearchState(view);
  const range = current?.ranges[current.active];
  if (!current || !range) return current?.active ?? 0;
  const text = matchText(view, range);
  const value = expandReplacement(text, current.query, replacement);
  const transaction = view.state.tr;
  if (value) {
    transaction.insertText(value, range.start, range.end);
  } else {
    transaction.delete(range.start, range.end);
  }
  view.dispatch(transaction);
  // 替换后文档变化会触发插件重算匹配；选区落在替换文本之后，
  // 用 findNextMatch 从该位置前进，而不是让调用方 re-search 重置到 0。
  const nextIndex = findNextMatch(view, 1);
  return nextIndex >= 0 ? nextIndex : 0;
}

/** 替换全部：自后向前在同一事务内完成，保证一次撤销；正则模式支持捕获组。 */
export function replaceAllMatches(view: EditorView, replacement: string): number {
  if (!view.editable) return 0;
  const current = getSearchState(view);
  if (!current || current.ranges.length === 0) return 0;
  const transaction = view.state.tr;
  for (let index = current.ranges.length - 1; index >= 0; index -= 1) {
    const range = current.ranges[index];
    if (!range) continue;
    const value = expandReplacement(matchText(view, range), current.query, replacement);
    if (value) {
      transaction.insertText(value, range.start, range.end);
    } else {
      transaction.delete(range.start, range.end);
    }
  }
  view.dispatch(transaction);
  return current.ranges.length;
}
