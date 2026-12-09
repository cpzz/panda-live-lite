import { EditorState, type Line } from "@codemirror/state";
import {
  foldService,
  getIndentation,
  type IndentContext,
  indentService,
  indentString,
} from "@codemirror/language";

/**
 * Language-agnostic structural editing for source files highlighted by Shiki.
 * Shiki supplies colours but no CodeMirror syntax tree, so folding and
 * indentation are derived from whitespace and delimiter pairs.
 */

const OPEN_AT_END = /([{[()])\s*$/;
const CLOSES_AT_START = /^\s*[}\])]/;
const PAIRS: Record<string, string> = { "{": "}", "[": "]", "(": ")" };
const LINE_COMMENT = /^(?:\/\/|#|--|;)/;

function indentWidth(state: EditorState, text: string): number {
  let width = 0;
  for (const char of text) {
    if (char === " ") width += 1;
    else if (char === "\t") width += state.tabSize;
    else break;
  }
  return width;
}

/**
 * Indent a new line one level past the previous line when it ends with an
 * opening delimiter, and outdent lines starting with a closing delimiter.
 */
export function codeIndent(context: IndentContext, pos: number): number | null {
  if (pos <= 0) return null;
  // With a simulated line break, `pos - 1` still resolves to the text before
  // the break; without one, it resolves to the preceding line.
  const previous = context.lineAt(pos - 1, -1);
  const text = previous.text;
  if (!text.trim()) return null;
  let indent = context.lineIndent(previous.from);
  if (CLOSES_AT_START.test(text)) indent -= context.unit;
  if (OPEN_AT_END.test(text.trimEnd())) indent += context.unit;
  return Math.max(0, indent);
}

export const codeIndentService = indentService.of(codeIndent);

/**
 * Re-indent when a closing delimiter is typed at the start of a line, the
 * same way CodeMirror's `indentOnInput` works for languages with a parser.
 */
export const codeIndentOnInput = EditorState.transactionFilter.of((transaction) => {
  if (
    !transaction.docChanged ||
    (!transaction.isUserEvent("input.type") && !transaction.isUserEvent("input.complete"))
  ) {
    return transaction;
  }
  const head = transaction.newSelection.main.head;
  const line = transaction.newDoc.lineAt(head);
  if (head > line.from + 200 || !/^\s*[}\])]/.test(line.text)) return transaction;
  const indent = getIndentation(transaction.state, line.from);
  if (indent === null) return transaction;
  const current = /^\s*/.exec(line.text)?.[0] ?? "";
  const expected = indentString(transaction.state, indent);
  if (current === expected) return transaction;
  return [
    transaction,
    {
      changes: { from: line.from, to: line.from + current.length, insert: expected },
      selection: { anchor: head - current.length + expected.length },
      sequential: true,
    },
  ];
});

/** Skip quoted spans and comments so delimiters inside them are ignored. */
function delimiterAt(text: string, start: number): { char: string; next: number } | null {
  let quote: string | null = null;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    const rest = text.slice(i);
    if (LINE_COMMENT.test(rest)) return null;
    if (rest.startsWith("/*")) {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if ("{}[]()".includes(char)) return { char, next: i + 1 };
  }
  return null;
}

/** Match a block opened on `line` and return its foldable range. */
function bracketFold(state: EditorState, line: Line) {
  const open = line.text.trimEnd().match(OPEN_AT_END);
  if (!open) return null;
  const opening = open[1];
  const closing = PAIRS[opening];
  let depth = 1;
  for (let number = line.number + 1; number <= state.doc.lines; number += 1) {
    const current = state.doc.line(number);
    let from = 0;
    while (from < current.text.length) {
      const delimiter = delimiterAt(current.text, from);
      if (!delimiter) break;
      from = delimiter.next;
      if (delimiter.char === opening) depth += 1;
      else if (delimiter.char === closing) {
        depth -= 1;
        if (depth === 0) {
          return current.from > line.to ? { from: line.to, to: current.from } : null;
        }
      }
    }
  }
  return null;
}

/** Fold an indented block, stopping at the next line at the same indentation. */
function indentFold(state: EditorState, line: Line) {
  if (!line.text.trim()) return null;
  const base = indentWidth(state, line.text);
  let first: { from: number; text: string } | null = null;
  for (let number = line.number + 1; number <= state.doc.lines; number += 1) {
    const current = state.doc.line(number);
    if (!current.text.trim()) continue;
    const width = indentWidth(state, current.text);
    if (width <= base) break;
    if (!first) first = { from: current.from, text: current.text };
  }
  if (!first || first.from <= line.to) return null;
  let end = state.doc.length;
  for (let number = line.number + 2; number <= state.doc.lines; number += 1) {
    const current = state.doc.line(number);
    if (!current.text.trim()) continue;
    if (indentWidth(state, current.text) <= base) {
      end = current.from;
      break;
    }
  }
  return end > line.to ? { from: line.to, to: end } : null;
}

/** Fold ranges for bracketed blocks and indentation-based languages. */
export function codeFoldRange(state: EditorState, from: number) {
  const line = state.doc.lineAt(from);
  if (line.from !== from) return null;
  return bracketFold(state, line) ?? indentFold(state, line);
}

export const codeFoldService = foldService.of(codeFoldRange);
