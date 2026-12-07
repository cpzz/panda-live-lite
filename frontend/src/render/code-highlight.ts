import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import githubLight from "shiki/themes/github-light.mjs";
import githubDark from "shiki/themes/github-dark.mjs";

const THEMES = { light: "github-light", dark: "github-dark" } as const;

/** Common fence aliases → Shiki language id. */
const LANGUAGE_ALIASES: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  py: "python",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  yml: "yaml",
  md: "markdown",
};

/** All bundled Shiki languages, loaded on demand (JS regex engine, no WASM). */
const languageLoaders = import.meta.glob("/node_modules/shiki/dist/langs/*.mjs");

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLanguages = new Set<string>();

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
    const resolved = LANGUAGE_ALIASES[language.toLowerCase()] ?? language.toLowerCase();
    const highlighter = await ensureHighlighter();
    if (!loadedLanguages.has(resolved)) {
      const ok = await loadLanguage(highlighter, resolved);
      if (!ok) return null;
      loadedLanguages.add(resolved);
    }
    return highlighter.codeToHtml(code, { lang: resolved, theme: THEMES[theme] });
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
