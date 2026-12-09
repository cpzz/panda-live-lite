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

const setDecorations = Effect.define<DecorationSet>();
const MAX_HIGHLIGHT_CHARS = 200_000;
const HIGHLIGHT_DELAY_MS = 120;
const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;

const decorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setDecorations)) next = effect.value;
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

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
            view.dispatch({ effects: setDecorations.of(Decoration.none) });
          }
          return;
        }
        const tokens = await tokenizeCode(text, language);
        if (generation !== this.generation || !tokens) return;
        view.dispatch({
          effects: setDecorations.of(buildShikiDecorations(tokens, text.length, resolveTheme())),
        });
      }
    },
  );

  return [decorationsField, plugin];
}
