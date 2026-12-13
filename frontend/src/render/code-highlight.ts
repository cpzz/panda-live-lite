import type { LanguageRegistration, ThemedTokenWithVariants } from "@shikijs/types";
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import githubLight from "shiki/themes/github-light.mjs";
import githubDark from "shiki/themes/github-dark.mjs";
import { resolveShikiLanguage } from "../shared/languages";
import { yangGrammar } from "./yang-grammar";

const THEMES = { light: "github-light", dark: "github-dark" } as const;

/** All bundled Shiki languages, loaded on demand (JS regex engine, no WASM). */
const languageLoaders = import.meta.glob("/node_modules/shiki/dist/langs/*.mjs");

/** Languages provided by local grammars instead of Shiki's bundled set. */
const customGrammars: Record<string, LanguageRegistration> = { yang: yangGrammar };

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLanguages = new Set<string>();

// Reuse identical tokenization across diff panes and the DOM diff view. Bounded
// so typing in the main editor cannot retain every intermediate document.
const TOKEN_CACHE_LIMIT = 8;
const TOKEN_CACHE_MAX_CHARS = 200_000;
const tokenCache = new Map<string, Promise<ThemedTokenWithVariants[][] | null>>();

/** From `language-xxx` class read the fence language. */
export function codeLanguage(element: HTMLElement): string | null {
  for (const name of element.classList) {
    if (name.startsWith("language-")) return name.slice("language-".length).toLowerCase();
  }
  return null;
}

async function ensureHighlighter(): Promise<HighlighterCore> {
  highlighterPromise ??= createHighlighterCore({
    engine: createJavaScriptRegexEngine(),
    langs: [],
    themes: [githubLight, githubDark],
  });
  return highlighterPromise;
}

async function loadLanguage(highlighter: HighlighterCore, language: string): Promise<boolean> {
  // Shiki handles plaintext as a special language without a grammar module.
  if (language === "text") return true;
  const custom = customGrammars[language];
  if (custom) {
    try {
      await highlighter.loadLanguage(custom);
      return true;
    } catch {
      return false;
    }
  }
  const loader =
    languageLoaders[`/node_modules/shiki/dist/langs/${language}.mjs`] ??
    languageLoaders[`/node_modules/shiki/langs/${language}.mjs`];
  if (!loader) return false;
  try {
    const module = (await loader()) as { default?: unknown };
    await highlighter.loadLanguage(module.default as never);
    return true;
  } catch {
    return false;
  }
}

async function prepareLanguage(language: string): Promise<string | null> {
  const resolved = resolveShikiLanguage(language);
  if (!resolved) return null;
  const highlighter = await ensureHighlighter();
  if (!loadedLanguages.has(resolved)) {
    if (!(await loadLanguage(highlighter, resolved))) return null;
    loadedLanguages.add(resolved);
  }
  return resolved;
}

/**
 * Single-block source highlight: returns Shiki-generated `<pre>` HTML; returns
 * null when the language is unavailable or highlighting fails (keeps plain
 * text). Preview shares the same on-demand highlighter cache.
 */
export async function highlightCodeToHtml(
  code: string,
  language: string,
  theme: "light" | "dark",
): Promise<string | null> {
  try {
    const resolved = await prepareLanguage(language);
    if (!resolved) return null;
    const highlighter = await ensureHighlighter();
    return highlighter.codeToHtml(code, { lang: resolved, theme: THEMES[theme] });
  } catch {
    return null;
  }
}

/** Tokenize a whole document for CodeMirror decorations with both themes. */
export async function tokenizeCode(
  code: string,
  language: string,
): Promise<ThemedTokenWithVariants[][] | null> {
  try {
    const resolved = await prepareLanguage(language);
    if (!resolved) return null;
    const key = `${resolved}\u0000${code}`;
    const cached = tokenCache.get(key);
    if (cached) return cached;
    const highlighter = await ensureHighlighter();
    const pending = Promise.resolve(
      highlighter.codeToTokensWithThemes(code, { lang: resolved, themes: THEMES }),
    ).catch(() => null);
    if (code.length <= TOKEN_CACHE_MAX_CHARS) {
      tokenCache.set(key, pending);
      if (tokenCache.size > TOKEN_CACHE_LIMIT) {
        const oldest = tokenCache.keys().next().value;
        if (oldest !== undefined) tokenCache.delete(oldest);
      }
    }
    return pending;
  } catch {
    return null;
  }
}

/**
 * Preview code-block highlighting: Shiki loads languages on demand, theme
 * follows light/dark. Unknown languages keep the original block untouched.
 */
export async function highlightCodeBlocks(root: HTMLElement, theme: "light" | "dark"): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>("pre")];
  if (blocks.length === 0) return;

  for (const pre of blocks) {
    const code = pre.firstElementChild;
    if (code?.tagName !== "CODE") continue;
    const language = codeLanguage(code as HTMLElement) ?? (pre.dataset.language || null);
    if (!language) continue;
    const html = await highlightCodeToHtml(code.textContent ?? "", language, theme);
    if (!html) continue;
    const template = document.createElement("template");
    template.innerHTML = html;
    const next = template.content.firstElementChild;
    if (!(next instanceof HTMLElement)) continue;
    next.dataset.highlighted = "true";
    // Keep language and source line numbers for theme re-highlight and diff positioning.
    next.dataset.language = language.toLowerCase();
    for (const attribute of ["data-src-line", "data-src-end-line"]) {
      const value = pre.getAttribute(attribute);
      if (value !== null) next.setAttribute(attribute, value);
    }
    pre.replaceWith(next);
  }
}
