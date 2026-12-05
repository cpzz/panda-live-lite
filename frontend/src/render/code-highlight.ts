import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

// Whitelisted languages only: keeps the bundle small (panda-live ships all ~700).
// Languages outside this list degrade to plain text instead of erroring.
import javascript from "shiki/langs/javascript.mjs";
import typescript from "shiki/langs/typescript.mjs";
import tsx from "shiki/langs/tsx.mjs";
import jsx from "shiki/langs/jsx.mjs";
import python from "shiki/langs/python.mjs";
import java from "shiki/langs/java.mjs";
import c from "shiki/langs/c.mjs";
import cpp from "shiki/langs/cpp.mjs";
import csharp from "shiki/langs/csharp.mjs";
import go from "shiki/langs/go.mjs";
import rust from "shiki/langs/rust.mjs";
import json from "shiki/langs/json.mjs";
import jsonc from "shiki/langs/jsonc.mjs";
import yaml from "shiki/langs/yaml.mjs";
import toml from "shiki/langs/toml.mjs";
import xml from "shiki/langs/xml.mjs";
import html from "shiki/langs/html.mjs";
import css from "shiki/langs/css.mjs";
import scss from "shiki/langs/scss.mjs";
import sql from "shiki/langs/sql.mjs";
import bash from "shiki/langs/bash.mjs";
import shellscript from "shiki/langs/shellscript.mjs";
import markdown from "shiki/langs/markdown.mjs";
import latex from "shiki/langs/latex.mjs";
import php from "shiki/langs/php.mjs";
import ruby from "shiki/langs/ruby.mjs";
import swift from "shiki/langs/swift.mjs";
import kotlin from "shiki/langs/kotlin.mjs";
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

/** Languages shipped in the whitelist bundle (after alias resolution). */
const WHITELISTED = new Set([
  "javascript",
  "typescript",
  "tsx",
  "jsx",
  "python",
  "java",
  "c",
  "cpp",
  "csharp",
  "go",
  "rust",
  "json",
  "jsonc",
  "yaml",
  "toml",
  "xml",
  "html",
  "css",
  "scss",
  "sql",
  "bash",
  "shellscript",
  "markdown",
  "latex",
  "php",
  "ruby",
  "swift",
  "kotlin",
]);

type Highlighter = Awaited<ReturnType<typeof createHighlighterCore>>;

let highlighterPromise: Promise<Highlighter> | null = null;

/** From `language-xxx` class read the fence language. */
export function codeLanguage(element: HTMLElement): string | null {
  for (const name of element.classList) {
    if (name.startsWith("language-")) return name.slice("language-".length).toLowerCase();
  }
  return null;
}

async function ensureHighlighter(): Promise<Highlighter> {
  highlighterPromise ??= createHighlighterCore({
    engine: createJavaScriptRegexEngine(),
    langs: [
      javascript,
      typescript,
      tsx,
      jsx,
      python,
      java,
      c,
      cpp,
      csharp,
      go,
      rust,
      json,
      jsonc,
      yaml,
      toml,
      xml,
      html,
      css,
      scss,
      sql,
      bash,
      shellscript,
      markdown,
      latex,
      php,
      ruby,
      swift,
      kotlin,
    ],
    themes: [githubLight, githubDark],
  });
  return highlighterPromise;
}

/**
 * Single-block source highlight: returns the `<pre>` HTML produced by Shiki.
 * Returns null when the language is not whitelisted or highlighting fails,
 * letting the caller keep the plain-text block. Preview and WYSIWYG share the
 * same highlighter cache.
 */
export async function highlightCodeToHtml(
  code: string,
  language: string,
  theme: "light" | "dark",
): Promise<string | null> {
  try {
    const resolved = LANGUAGE_ALIASES[language.toLowerCase()] ?? language.toLowerCase();
    if (!WHITELISTED.has(resolved)) return null;
    const highlighter = await ensureHighlighter();
    return highlighter.codeToHtml(code, { lang: resolved, theme: THEMES[theme] });
  } catch {
    return null;
  }
}

/**
 * Preview code-block highlighting: whitelisted languages only, theme follows
 * light/dark. Non-whitelisted languages keep the original block untouched.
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