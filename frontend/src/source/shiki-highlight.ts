import type { Extension } from "@codemirror/state";
import { StateEffect as Effect, StateField } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import type { ThemedTokenWithVariants, TokenStyles } from "@shikijs/types";
import { tokenizeCode } from "../render/code-highlight";
import { onThemeChange, resolveTheme } from "../services/theme";

/** Shared decoration field: plugins and external callers both write through it. */
export const setShikiDecorations = Effect.define<DecorationSet>();
export const shikiDecorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setShikiDecorations)) next = effect.value;
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});
const MAX_HIGHLIGHT_CHARS = 200_000;
const HIGHLIGHT_DELAY_MS = 120;
const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;

function styleFor(token: ThemedTokenWithVariants, theme: "light" | "dark"): string {
  const variant: TokenStyles = token.variants[theme] ?? {};
  const parts: string[] = [];
  if (variant.color && HEX_COLOR.test(variant.color)) parts.push(`color:${variant.color}`);
  if (variant.bgColor && HEX_COLOR.test(variant.bgColor)) {
    parts.push(`background-color:${variant.bgColor}`);
  }
  const fontStyle = variant.fontStyle ?? 0;
  if (fontStyle & 1) parts.push("font-style:italic");
  if (fontStyle & 2) parts.push("font-weight:bold");
  if (fontStyle & 4) parts.push("text-decoration:underline");
  return parts.join(";");
}

export interface LineTokenStyle {
  text: string;
  style: string;
}

/** Convert Shiki token variants into per-line inline styles for plain DOM views. */
export function buildLineTokenStyles(
  tokens: ThemedTokenWithVariants[][],
  theme: "light" | "dark",
): Map<number, LineTokenStyle[]> {
  const lines = new Map<number, LineTokenStyle[]>();
  tokens.forEach((line, index) => {
    const styled: LineTokenStyle[] = [];
    for (const token of line) {
      const style = styleFor(token, theme);
      if (token.content.length > 0 && style) styled.push({ text: token.content, style });
    }
    if (styled.length > 0) lines.set(index + 1, styled);
  });
  return lines;
}

const LINE_STYLE_CACHE_LIMIT = 8;
const lineStyleCache = new Map<string, Map<number, LineTokenStyle[]>>();

/** Tokenize a document once and cache the styled lines for diff DOM rendering. */
export async function tokenizeLineStyles(
  code: string,
  language: string,
  theme: "light" | "dark",
): Promise<Map<number, LineTokenStyle[]> | null> {
  const key = `${language}\u0000${theme}\u0000${code}`;
  const cached = lineStyleCache.get(key);
  if (cached) return cached;
  if (code.length > MAX_HIGHLIGHT_CHARS) return null;
  const tokens = await tokenizeCode(code, language);
  if (!tokens) return null;
  const lines = buildLineTokenStyles(tokens, theme);
  lineStyleCache.set(key, lines);
  if (lineStyleCache.size > LINE_STYLE_CACHE_LIMIT) {
    const oldest = lineStyleCache.keys().next().value;
    if (oldest !== undefined) lineStyleCache.delete(oldest);
  }
  return lines;
}

/** Build CodeMirror marks from Shiki token offsets and theme variants. */
export function buildShikiDecorations(
  tokens: ThemedTokenWithVariants[][],
  docLength: number,
  theme: "light" | "dark",
): DecorationSet {
  const ranges = [];
  for (const line of tokens) {
    for (const token of line) {
      const from = token.offset;
      const to = Math.min(docLength, from + token.content.length);
      if (to <= from) continue;
      const style = styleFor(token, theme);
      if (!style) continue;
      ranges.push(
        Decoration.mark({ class: "shiki-token", attributes: { style } }).range(from, to),
      );
    }
  }
  return Decoration.set(ranges, true);
}

/** Shiki-backed syntax highlighting for any language in its bundled set. */
export function shikiHighlight(language: string): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      private timer: number | null = null;
      private generation = 0;
      private readonly stopThemeWatch: () => void;

      constructor(private readonly view: EditorView) {
        this.stopThemeWatch = onThemeChange(() => this.schedule(view));
        // Highlight immediately on open; only typing is debounced so a freshly
        // opened document never shows uncolored text for the delay window.
        void this.apply(view, this.generation);
      }

      update(update: ViewUpdate): void {
        if (update.docChanged) this.schedule(update.view);
      }

      destroy(): void {
        this.generation += 1;
        if (this.timer !== null) window.clearTimeout(this.timer);
        this.stopThemeWatch();
      }

      private schedule(view: EditorView): void {
        if (this.timer !== null) window.clearTimeout(this.timer);
        const generation = ++this.generation;
        this.timer = window.setTimeout(() => {
          this.timer = null;
          void this.apply(view, generation);
        }, HIGHLIGHT_DELAY_MS);
      }

      private async apply(view: EditorView, generation: number): Promise<void> {
        const text = view.state.doc.toString();
        if (text.length > MAX_HIGHLIGHT_CHARS) {
          if (generation === this.generation) {
            view.dispatch({ effects: setShikiDecorations.of(Decoration.none) });
          }
          return;
        }
        const tokens = await tokenizeCode(text, language);
        if (generation !== this.generation || !tokens) return;
        view.dispatch({
          effects: setShikiDecorations.of(buildShikiDecorations(tokens, text.length, resolveTheme())),
        });
      }
    },
  );

  return plugin;
}
