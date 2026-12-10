import { highlightCodeToHtml } from "../code-highlight";
import { currentDiagramTheme } from "../diagram";
import { t } from "../../i18n";
import { renderKatex, type MathRenderResult } from "../math/katex";

/**
 * Lightweight LaTeX document preview. Structure is rendered by this module;
 * math is delegated to the existing KaTeX renderer. This is a readable subset,
 * not a TeX engine: packages, TikZ, bibliography and multi-file projects are
 * intentionally out of scope.
 */

export interface TexInclude {
  path: string;
  content: string;
}

export interface TexRenderOptions {
  /** Resolve \input / \include targets relative to the current document. */
  resolveInclude?(name: string): Promise<TexInclude | null>;
  /** Resolve \includegraphics targets to a data URL or safe local URL. */
  resolveImage?(name: string): Promise<string | null>;
}

interface MacroDefinition {
  name: string;
  params: number;
  body: string;
}

interface LabelInfo {
  text: string;
  kind: "section" | "equation" | "figure" | "table" | "item" | "other";
}

interface ImageRequest {
  path: string;
  options: string;
  alt: string;
}

interface TexRenderContext {
  labels: Map<string, LabelInfo>;
  footnotes: string[];
  images: ImageRequest[];
  resolveImage?: (name: string) => Promise<string | null>;
}

interface SourceSegment {
  value: string;
  verbatim: boolean;
}

const MAX_INCLUDE_DEPTH = 4;
const MAX_EXPANDED_LENGTH = 400_000;
const VERBATIM_BLOCK = /\\begin\{(verbatim|lstlisting)\}([^\n]*)\n([\s\S]*?)\\end\{\1\}/g;

/** True when the source looks like a document rather than a standalone formula. */
export function isTexDocument(source: string): boolean {
  return (
    /\\documentclass\b/.test(source) ||
    /\\begin\{document\}/.test(source) ||
    /\\(section|subsection|subsubsection|paragraph)\*?\{/.test(source) ||
    /\\begin\{(itemize|enumerate|description|equation|align|gather|displaymath|tabular|lstlisting|verbatim|center|quote|flushleft|flushright)\*?\}/.test(source) ||
    /\\(maketitle|newcommand|renewcommand|includegraphics|footnote|label|href|centering|raggedright|raggedleft|flushleft|flushright)\b/.test(source)
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resourceError(message: string): string {
  return `<div class="tex-resource-error" role="alert">${escapeHtml(message)}</div>`;
}

/** Split verbatim-like environments out so preprocessing never rewrites them. */
function splitSourceSegments(source: string): SourceSegment[] {
  const segments: SourceSegment[] = [];
  const pattern = new RegExp(VERBATIM_BLOCK.source, "g");
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    if (match.index > cursor) segments.push({ value: source.slice(cursor, match.index), verbatim: false });
    segments.push({ value: match[0], verbatim: true });
    cursor = match.index + match[0].length;
  }
  if (cursor < source.length) segments.push({ value: source.slice(cursor), verbatim: false });
  return segments;
}

async function mapNonVerbatim(
  source: string,
  transform: (segment: string) => Promise<string> | string,
): Promise<string> {
  const segments = splitSourceSegments(source);
  const values = await Promise.all(
    segments.map((segment) => (segment.verbatim ? segment.value : transform(segment.value))),
  );
  return values.join("");
}

/** Remove unescaped percent comments while keeping `\%` in the text. */
function stripComments(source: string): string {
  const clean = source.replace(/\r\n?/g, "\n");
  return splitSourceSegments(clean)
    .map((segment) => {
      if (segment.verbatim) return segment.value;
      return segment.value
        .split("\n")
        .map((line) => {
          for (let index = 0; index < line.length; index++) {
            if (line[index] === "%" && line[index - 1] !== "\\") return line.slice(0, index);
          }
          return line;
        })
        .join("\n");
    })
    .join("");
}

/** Read a balanced `{...}` group starting at `start` (which must be `{`). */
function readBraced(text: string, start: number): { value: string; end: number } | null {
  if (text[start] !== "{") return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    const char = text[index]!;
    if (char === "\\") {
      index++;
      continue;
    }
    if (char === "{") depth++;
    if (char === "}") {
      depth--;
      if (depth === 0) return { value: text.slice(start + 1, index), end: index + 1 };
    }
  }
  return null;
}

/** Extract a preamble field such as `\title{...}`; nested braces are preserved. */
function preambleField(preamble: string, command: string): string {
  const pattern = new RegExp(`\\\\${command}\\s*\\{`, "g");
  const match = pattern.exec(preamble);
  if (!match) return "";
  const group = readBraced(preamble, match.index + match[0].length - 1);
  return group?.value.trim() ?? "";
}

interface DocumentParts {
  title: string;
  author: string;
  date: string;
  body: string;
}

function splitDocument(source: string): DocumentParts {
  const clean = stripComments(source);
  const begin = /\\begin\{document\}/.exec(clean);
  const end = /\\end\{document\}/.exec(clean);
  const preamble = begin ? clean.slice(0, begin.index) : clean;
  const body = begin ? clean.slice(begin.index + begin[0].length, end ? end.index : clean.length) : clean;
  const rawDate = preambleField(preamble, "date");
  const date = rawDate && rawDate !== "\\today" ? rawDate : rawDate ? new Date().toLocaleDateString() : "";
  return {
    title: preambleField(preamble, "title"),
    author: preambleField(preamble, "author"),
    date,
    body,
  };
}

/** Parse `\newcommand` / `\renewcommand` definitions and remove them from source. */
function parseMacroDefinitions(source: string): { source: string; macros: Record<string, MacroDefinition> } {
  const macros: Record<string, MacroDefinition> = {};
  const pattern = /\\(?:newcommand|renewcommand|providecommand)\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*(?:\[(\d+)\])?\s*\{/g;
  let output = "";
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const bodyStart = match.index + match[0].length - 1;
    const group = readBraced(source, bodyStart);
    if (!group) continue;
    const name = match[1] ?? match[2] ?? "";
    if (name) {
      macros[name] = { name, params: Math.min(Number(match[3] ?? 0), 9), body: group.value };
    }
    output += source.slice(cursor, match.index);
    output += "\n".repeat(source.slice(match.index, group.end).split("\n").length - 1);
    cursor = group.end;
    pattern.lastIndex = group.end;
  }
  output += source.slice(cursor);
  return { source: output, macros };
}

function readMacroArgument(text: string, start: number): { value: string; end: number } {
  let cursor = start;
  while (/\s/.test(text[cursor] ?? "")) cursor++;
  if (text[cursor] === "{") {
    const group = readBraced(text, cursor);
    if (group) return { value: group.value, end: group.end };
  }
  if (text[cursor] === "\\") {
    const command = /^\\(?:[A-Za-z@]+|.)/.exec(text.slice(cursor));
    if (command) return { value: command[0], end: cursor + command[0].length };
  }
  if (cursor < text.length) return { value: text[cursor]!, end: cursor + 1 };
  return { value: "", end: cursor };
}

/** Expand simple macros with braced or single-token arguments. */
function expandMacros(
  source: string,
  macros: Record<string, MacroDefinition>,
  depth = 0,
  active: ReadonlySet<string> = new Set(),
): string {
  if (depth > 8) return source;
  let output = "";
  let index = 0;
  while (index < source.length) {
    if (source[index] !== "\\") {
      output += source[index]!;
      index++;
      continue;
    }
    const command = /^\\([A-Za-z@]+)/.exec(source.slice(index));
    if (!command) {
      output += "\\";
      index++;
      continue;
    }
    const name = command[1]!;
    const macro = macros[name];
    if (!macro || active.has(name)) {
      output += command[0];
      index += command[0].length;
      continue;
    }
    let cursor = index + command[0].length;
    const args: string[] = [];
    for (let argument = 0; argument < macro.params; argument++) {
      const parsed = readMacroArgument(source, cursor);
      args.push(parsed.value);
      cursor = parsed.end;
    }
    const body = macro.body.replace(/##|#([1-9])/g, (_full, digit: string | undefined) =>
      digit ? (args[Number(digit) - 1] ?? "") : "#",
    );
    output += expandMacros(body, macros, depth + 1, new Set(active).add(name));
    index = cursor;
  }
  return output;
}

/** Recursively expand \input / \include with cycle and size guards. */
async function expandIncludes(
  source: string,
  resolver: TexRenderOptions["resolveInclude"],
  errors: string[],
  depth = 0,
  seen: ReadonlySet<string> = new Set(),
): Promise<string> {
  if (!resolver) return source;
  if (depth > MAX_INCLUDE_DEPTH) {
    errors.push(t("TeX 文件包含层数过深"));
    return "";
  }
  const pattern = /\\(?:input|include)\b\s*(?:\{([^{}]*)\}|([^\s\\%]+))/g;
  let output = "";
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const raw = (match[1] ?? match[2] ?? "").trim();
    output += source.slice(cursor, match.index);
    if (!raw || /^[a-z]+:/iu.test(raw) || raw.startsWith("/") || raw.startsWith("\\")) {
      errors.push(t("TeX 引用路径不受支持：{0}", raw));
      cursor = pattern.lastIndex;
      continue;
    }
    const name = /\.[A-Za-z0-9]+$/.test(raw) ? raw : `${raw}.tex`;
    const resolved = await resolver(name);
    if (!resolved) {
      errors.push(t("TeX 引用文件不存在：{0}", name));
      cursor = pattern.lastIndex;
      continue;
    }
    const key = resolved.path.toLowerCase();
    if (seen.has(key)) {
      errors.push(t("TeX 文件包含循环：{0}", resolved.path));
      cursor = pattern.lastIndex;
      continue;
    }
    if (output.length + resolved.content.length > MAX_EXPANDED_LENGTH) {
      errors.push(t("TeX 引用内容过长：{0}", resolved.path));
      cursor = pattern.lastIndex;
      continue;
    }
    output += await expandIncludes(
      resolved.content,
      resolver,
      errors,
      depth + 1,
      new Set(seen).add(key),
    );
    cursor = pattern.lastIndex;
  }
  output += source.slice(cursor);
  return output;
}

function labelsIn(text: string): string[] {
  const result: string[] = [];
  const pattern = /\\label\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const group = readBraced(text, match.index + match[0].length - 1);
    if (!group) continue;
    const key = group.value.trim();
    if (key) result.push(key);
    pattern.lastIndex = group.end;
  }
  return result;
}

/** Pre-scan labels so \ref / \eqref can resolve forward references. */
function collectLabels(source: string): Map<string, LabelInfo> {
  const labels = new Map<string, LabelInfo>();
  const counters = [0, 0, 0, 0, 0];
  const levels: Record<string, number> = {
    section: 0,
    subsection: 1,
    subsubsection: 2,
    paragraph: 3,
    subparagraph: 4,
  };
  const lines = source.split("\n");
  let equationCount = 0;
  let figureCount = 0;
  let tableCount = 0;
  let otherCount = 0;
  const itemStack: number[] = [];

  const assign = (text: string, info: LabelInfo): void => {
    for (const key of labelsIn(text)) {
      if (!labels.has(key)) labels.set(key, info);
    }
  };
  const currentSection = (): string => {
    let last = counters.length - 1;
    while (last >= 0 && counters[last] === 0) last--;
    return last < 0 ? "" : counters.slice(0, last + 1).join(".");
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const trimmed = line.trim();
    const heading = /^\\(section|subsection|subsubsection|paragraph|subparagraph)(\*?)\s*\{/.exec(trimmed);
    if (heading) {
      const level = levels[heading[1]!] ?? 0;
      if (!heading[2]) {
        counters[level]++;
        for (let deeper = level + 1; deeper < counters.length; deeper++) counters[deeper] = 0;
      }
      assign(line, {
        text: counters.slice(0, level + 1).join(".") || currentSection(),
        kind: "section",
      });
      continue;
    }

    const begin = /^\\begin\{([^}]+)\}/.exec(trimmed);
    if (begin) {
      const name = begin[1]!.replace(/\*$/, "");
      if (["equation", "align", "gather", "displaymath", "eqnarray"].includes(name)) {
        equationCount++;
        let end = index + 1;
        while (end < lines.length && !lines[end]!.trim().startsWith(`\\end{${begin[1]!}}`)) end++;
        assign(lines.slice(index, end + 1).join("\n"), {
          text: String(equationCount),
          kind: "equation",
        });
        index = end;
        continue;
      }
      if (name === "figure" || name === "table") {
        if (name === "figure") figureCount++;
        else tableCount++;
        let end = index + 1;
        while (end < lines.length && !lines[end]!.trim().startsWith(`\\end{${begin[1]!}}`)) end++;
        assign(lines.slice(index, end + 1).join("\n"), {
          text: String(name === "figure" ? figureCount : tableCount),
          kind: name,
        });
        index = end;
        continue;
      }
      if (name === "itemize" || name === "enumerate" || name === "description") itemStack.push(0);
    }
    if (/^\\end\{(?:itemize|enumerate|description)\}/.test(trimmed)) itemStack.pop();

    if (/^\\item\b/.test(trimmed) && itemStack.length > 0) {
      itemStack[itemStack.length - 1] = (itemStack[itemStack.length - 1] ?? 0) + 1;
      assign(line, { text: String(itemStack[itemStack.length - 1]), kind: "item" });
    }

    if (labelsIn(line).length > 0) {
      otherCount++;
      assign(line, { text: currentSection() || String(otherCount), kind: "other" });
    }
  }
  return labels;
}

function labelId(key: string): string {
  const suffix = [...key]
    .map((char) => (/[A-Za-z0-9_-]/.test(char) ? char : char.charCodeAt(0).toString(36)))
    .join("");
  return `tex-label-${suffix}`;
}

function mathAnchors(source: string): string {
  return labelsIn(source)
    .map((key) => `<span id="${escapeHtml(labelId(key))}" class="tex-label"></span>`)
    .join("");
}

function safeHref(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /^(?:javascript|vbscript|file):/iu.test(trimmed)) return null;
  if (/^(?:https?:|mailto:|tel:|#|\.\/|\.\.\/)/iu.test(trimmed)) return trimmed;
  if (/^[A-Za-z0-9_./-]+$/.test(trimmed)) return trimmed;
  return null;
}

function imageWidth(options: string): string {
  const match = /width\s*=\s*([^,\]\}]+)/i.exec(options)?.[1]?.trim();
  if (!match) return "";
  if (/^(?:0?\.\d+|0|1)(?:\\textwidth)?$/.test(match)) {
    return `${Math.round(Number.parseFloat(match) * 100)}%`;
  }
  if (/^\d+(?:\.\d+)?(?:px|%|em|rem|vw)$/i.test(match)) return match;
  return "";
}

function mathError(result: Extract<MathRenderResult, { ok: false }>, source: string, display: boolean): string {
  const message = escapeHtml(result.error);
  const raw = escapeHtml(source.trim());
  if (!display) {
    return `<span class="tex-math-error" title="${message}">${t("公式渲染失败")}: ${raw}</span>`;
  }
  return `<div class="tex-math-error" role="alert">${t("公式渲染失败")}: ${message}<br><code>${raw}</code></div>`;
}

function stripMathMetadata(source: string): string {
  return source.replace(/\\label\s*\{[^{}]*\}/g, "");
}

function inlineMath(source: string): string {
  const anchors = mathAnchors(source);
  const result = renderKatex(stripMathMetadata(source.trim()), false);
  return anchors + (result.ok ? result.html : mathError(result, source, false));
}

function displayMath(source: string, environment?: string): string {
  const anchors = mathAnchors(source);
  let math = stripMathMetadata(source.trim());
  if (environment === "align" || environment === "align*" || environment === "eqnarray") {
    math = `\\begin{aligned}${math}\\end{aligned}`;
  }
  const result = renderKatex(math, true);
  return anchors + (result.ok ? result.html : mathError(result, source, true));
}

/** Render inline text: escape markup, then apply the supported text commands. */
function renderInline(text: string, context: TexRenderContext): string {
  let output = "";
  let plain = "";
  let index = 0;

  const flushPlain = (): void => {
    if (!plain) return;
    output += formatText(plain, context);
    plain = "";
  };

  while (index < text.length) {
    if (text[index] === "\\" && text[index + 1] === "(") {
      const close = text.indexOf("\\)", index + 2);
      if (close >= 0) {
        flushPlain();
        output += inlineMath(text.slice(index + 2, close));
        index = close + 2;
        continue;
      }
    }
    if (text[index] === "\\" && text[index + 1] === "[") {
      const close = text.indexOf("\\]", index + 2);
      if (close >= 0) {
        flushPlain();
        output += displayMath(text.slice(index + 2, close));
        index = close + 2;
        continue;
      }
    }
    if (text[index] !== "$" || text[index - 1] === "\\") {
      plain += text[index];
      index++;
      continue;
    }
    const close = text.indexOf("$", index + 1);
    if (close < 0 || text[close - 1] === "\\") {
      plain += text[index];
      index++;
      continue;
    }
    flushPlain();
    output += inlineMath(text.slice(index + 1, close));
    index = close + 1;
  }
  flushPlain();
  return output;
}

/** Format escaped text commands inside a non-math run. */
function formatText(text: string, context: TexRenderContext): string {
  let output = "";
  let index = 0;
  const tags: Record<string, string> = {
    textbf: "strong",
    textit: "em",
    emph: "em",
    texttt: "code",
    textnormal: "span",
    mathrm: "span",
  };
  while (index < text.length) {
    if (text[index] === "~") {
      output += "&nbsp;";
      index++;
      continue;
    }
    if (text[index] === "{" && text[index + 1] === "}") {
      index += 2;
      continue;
    }
    if (text[index] === "{" || text[index] === "}") {
      // LaTeX grouping braces are structural and never displayed.
      index++;
      continue;
    }
    if (text[index] !== "\\") {
      output += escapeHtml(text[index]!);
      index++;
      continue;
    }
    const rest = text.slice(index);
    if (rest.startsWith("\\\\")) {
      output += "<br>";
      index += 2;
      continue;
    }

    const styled = /^\\(textbf|textit|emph|texttt|textnormal|mathrm)\{/.exec(rest);
    if (styled) {
      const group = readBraced(rest, styled[0].length - 1);
      if (group) {
        const tag = tags[styled[1]!]!;
        output += `<${tag}>${renderInline(group.value, context)}</${tag}>`;
        index += group.end;
        continue;
      }
    }

    const labelCommand = /^\\label\{/.exec(rest);
    if (labelCommand) {
      const group = readBraced(rest, labelCommand[0].length - 1);
      if (group) {
        output += `<span id="${escapeHtml(labelId(group.value.trim()))}" class="tex-label"></span>`;
        index += group.end;
        continue;
      }
    }

    const refCommand = /^\\(ref|eqref)\{/.exec(rest);
    if (refCommand) {
      const group = readBraced(rest, refCommand[0].length - 1);
      if (group) {
        const key = group.value.trim();
        const info = context.labels.get(key);
        const text = info?.text ?? "??";
        const shown = refCommand[1] === "eqref" && info?.kind === "equation" ? `(${text})` : text;
        output += `<a class="tex-ref" href="#${escapeHtml(labelId(key))}">${escapeHtml(shown)}</a>`;
        index += group.end;
        continue;
      }
    }

    const footnoteCommand = /^\\footnote\{/.exec(rest);
    if (footnoteCommand) {
      const group = readBraced(rest, footnoteCommand[0].length - 1);
      if (group) {
        const number = context.footnotes.length + 1;
        const child: TexRenderContext = { ...context, footnotes: [] };
        context.footnotes.push(renderInline(group.value, child));
        output += `<sup class="tex-footnote-ref" id="tex-footnote-ref-${number}"><a href="#tex-footnote-${number}">${number}</a></sup>`;
        index += group.end;
        continue;
      }
    }

    const hrefCommand = /^\\href\{/.exec(rest);
    if (hrefCommand) {
      const urlGroup = readBraced(rest, hrefCommand[0].length - 1);
      if (urlGroup) {
        const after = rest.slice(urlGroup.end);
        const textMatch = /^\s*\{/.exec(after);
        if (textMatch) {
          const textGroup = readBraced(after, textMatch[0].length - 1);
          if (textGroup) {
            const href = safeHref(urlGroup.value);
            const inner = renderInline(textGroup.value, context);
            output += href
              ? `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${inner}</a>`
              : inner;
            index += urlGroup.end + textMatch[0].length - 1 + textGroup.end;
            continue;
          }
        }
      }
    }

    const urlCommand = /^\\url\{/.exec(rest);
    if (urlCommand) {
      const group = readBraced(rest, urlCommand[0].length - 1);
      if (group) {
        const href = safeHref(group.value);
        const shown = escapeHtml(group.value);
        output += href
          ? `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${shown}</a>`
          : shown;
        index += group.end;
        continue;
      }
    }

    const graphicsCommand = /^\\includegraphics(?:\[([^\]]*)\])?\s*\{/.exec(rest);
    if (graphicsCommand) {
      const group = readBraced(rest, graphicsCommand[0].length - 1);
      if (group) {
        const path = group.value.trim();
        const number = context.images.length + 1;
        context.images.push({ path, options: graphicsCommand[1] ?? "", alt: path });
        output += `<span data-tex-image="${number}"></span>`;
        index += group.end;
        continue;
      }
    }

    const captionCommand = /^\\caption\{/.exec(rest);
    if (captionCommand) {
      const group = readBraced(rest, captionCommand[0].length - 1);
      if (group) {
        output += `<span class="tex-caption">${renderInline(group.value, context)}</span>`;
        index += group.end;
        continue;
      }
    }

    const multicolumn = /^\\multicolumn\{\d+\}\{[^{}]*\}\{/.exec(rest);
    if (multicolumn) {
      const group = readBraced(rest, multicolumn[0].length - 1);
      if (group) {
        output += renderInline(group.value, context);
        index += group.end;
        continue;
      }
    }

    const escapes: Record<string, string> = {
      "%": "%",
      "{": "{",
      "}": "}",
      $: "$",
      _: "_",
      "&": "&amp;",
      "#": "#",
    };
    const escaped = escapes[rest[1] ?? ""];
    if (escaped !== undefined) {
      output += escaped;
      index += 2;
      continue;
    }
    if (rest.startsWith("\\LaTeX")) {
      output += "LaTeX";
      index += 6;
      continue;
    }
    if (rest.startsWith("\\TeX")) {
      output += "TeX";
      index += 4;
      continue;
    }
    const unknown = /^\\([A-Za-z]+)/.exec(rest);
    if (unknown) {
      output += escapeHtml(unknown[0]);
      index += unknown[0].length;
      continue;
    }
    output += escapeHtml("\\");
    index++;
  }
  return output;
}

interface Environment {
  name: string;
  options: string;
  content: string[];
}

function parseBeginEnvironment(line: string): { name: string; options: string; length: number } | null {
  const match = /^\\begin\{([^}]+)\}/.exec(line);
  if (!match) return null;
  let options = "";
  let cursor = match[0].length;
  if (line[cursor] === "[") {
    const end = line.indexOf("]", cursor + 1);
    if (end >= 0) {
      options = line.slice(cursor + 1, end);
      cursor = end + 1;
    }
  } else if (line[cursor] === "{") {
    const group = readBraced(line, cursor);
    if (group) {
      options = group.value;
      cursor = group.end;
    }
  }
  return { name: match[1]!, options, length: cursor };
}

/** Collect an environment body up to its matching `\end{name}`. */
function readEnvironment(lines: string[], start: number, header: { name: string; options: string }): Environment {
  const content: string[] = [];
  let depth = 1;
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index]!;
    if (new RegExp(`\\\\begin\\{${header.name}\\}`).test(line)) depth++;
    if (new RegExp(`\\\\end\\{${header.name}\\}`).test(line)) {
      depth--;
      if (depth === 0) return { name: header.name, options: header.options, content };
    }
    content.push(line);
  }
  return { name: header.name, options: header.options, content };
}

function renderItemList(environment: Environment, context: TexRenderContext): string {
  const ordered = environment.name === "enumerate";
  const tag = ordered ? "ol" : "ul";
  const items: string[] = [];
  let current: string[] | null = null;
  for (const line of environment.content) {
    const match = /^\s*\\item\s*(.*)$/.exec(line);
    if (match) {
      if (current) items.push(renderInline(current.join(" "), context));
      current = [match[1]!];
    } else if (current) {
      current.push(line.trim());
    }
  }
  if (current) items.push(renderInline(current.join(" "), context));
  return `<${tag}>${items.map((item) => `<li>${item}</li>`).join("")}</${tag}>`;
}

function parseTabularRows(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let depth = 0;
  const ignorable = (value: string): boolean =>
    !value || /^\\(?:hline|cline\{[^}]*\}|toprule|midrule|bottomrule)$/.test(value);

  const pushCell = (): void => {
    const value = cell.trim();
    cell = "";
    if (!ignorable(value)) row.push(value);
  };
  const pushRow = (): void => {
    pushCell();
    if (row.length > 0) {
      rows.push(row);
      row = [];
    }
  };

  for (let index = 0; index < content.length; index++) {
    const char = content[index]!;
    if (char === "\\" && content[index + 1] === "\\" && depth === 0) {
      pushRow();
      index++;
      continue;
    }
    if (char === "&" && depth === 0) {
      pushCell();
      continue;
    }
    if (char === "{") depth++;
    if (char === "}") depth = Math.max(0, depth - 1);
    if (char === "\n" && depth === 0) {
      if (ignorable(cell.trim())) cell = "";
      else pushRow();
      continue;
    }
    cell += char;
  }
  pushRow();
  return rows;
}

function renderTabular(environment: Environment, context: TexRenderContext): string {
  const rows = parseTabularRows(environment.content.join("\n"));
  if (rows.length === 0) return "";
  const spec = [...environment.options].filter((char) => "lcr".includes(char));
  const alignment = (index: number): string => {
    const column = spec[index] ?? "l";
    return `tex-align-${column === "c" ? "center" : column === "r" ? "right" : "left"}`;
  };
  const head = rows[0]!
    .map((cell, index) => `<th class="${alignment(index)}">${renderInline(cell, context)}</th>`)
    .join("");
  const body = rows
    .slice(1)
    .map(
      (cells) =>
        `<tr>${cells
          .map((cell, index) => `<td class="${alignment(index)}">${renderInline(cell, context)}</td>`)
          .join("")}</tr>`,
    )
    .join("");
  return `<div class="tex-table"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

async function renderCode(environment: Environment): Promise<string> {
  const language = /language\s*=\s*([A-Za-z0-9_+-]+)/i.exec(environment.options)?.[1] ?? "text";
  const code = environment.content.join("\n").trimEnd();
  const highlighted = await highlightCodeToHtml(code, language, currentDiagramTheme());
  if (highlighted) return highlighted;
  return `<pre><code class="language-${escapeHtml(language)}">${escapeHtml(code)}</code></pre>`;
}

type TexAlignment = "justify" | "left" | "center" | "right";

async function renderBody(
  body: string,
  context: TexRenderContext,
  initialAlignment: TexAlignment = "justify",
): Promise<string> {
  const lines = body.split("\n");
  const blocks: string[] = [];
  let paragraph: string[] = [];
  let alignment = initialAlignment;

  const flush = (): void => {
    if (paragraph.length === 0) return;
    blocks.push(
      `<p class="tex-align-${alignment}">${renderInline(paragraph.join("\n"), context)}</p>`,
    );
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    const heading = /^\\(section|subsection|subsubsection|paragraph|subparagraph)(\*?)\s*\{/.exec(trimmed);
    if (heading) {
      flush();
      const group = readBraced(trimmed, trimmed.indexOf("{"));
      const level = {
        section: 2,
        subsection: 3,
        subsubsection: 4,
        paragraph: 5,
        subparagraph: 6,
      }[heading[1]!]!;
      const headingHtml = group
        ? renderInline(group.value, context) + renderInline(trimmed.slice(group.end), context)
        : escapeHtml(trimmed);
      blocks.push(`<h${level}>${headingHtml}</h${level}>`);
      continue;
    }
    if (/^\\maketitle\b/.test(trimmed)) {
      flush();
      blocks.push("<!--maketitle-->");
      continue;
    }
    const display = /^\\\[(.*)\\\]$/.exec(trimmed);
    if (display) {
      flush();
      blocks.push(displayMath(display[1]!));
      continue;
    }
    const declaration = /^\\(centering|raggedright|raggedleft|flushleft|flushright)\b/.exec(trimmed);
    if (declaration) {
      flush();
      const declared = declaration[1]!;
      alignment =
        declared === "centering"
          ? "center"
          : declared === "raggedright" || declared === "flushleft"
            ? "left"
            : "right";
      const rest = trimmed.slice(declaration[0].length).trim();
      if (rest) paragraph.push(rest);
      continue;
    }
    const begin = parseBeginEnvironment(trimmed);
    if (begin) {
      flush();
      const environment = readEnvironment(lines, index, begin);
      index += environment.content.length + 1;
      const name = environment.name.replace(/\*$/, "");
      if (name === "itemize" || name === "enumerate" || name === "description") {
        blocks.push(renderItemList(environment, context));
      } else if (name === "tabular" || name === "tabularx") {
        blocks.push(renderTabular(environment, context));
      } else if (name === "lstlisting" || name === "verbatim") {
        blocks.push(await renderCode(environment));
      } else if (["equation", "align", "gather", "displaymath", "eqnarray"].includes(name)) {
        blocks.push(displayMath(environment.content.join("\n"), name));
      } else if (name === "center" || name === "flushleft" || name === "flushright") {
        const inner: TexAlignment =
          name === "center" ? "center" : name === "flushleft" ? "left" : "right";
        blocks.push(
          `<div class="tex-${name}">${await renderBody(environment.content.join("\n"), context, inner)}</div>`,
        );
      } else if (name === "quote") {
        blocks.push(`<div class="tex-quote">${await renderBody(environment.content.join("\n"), context)}</div>`);
      } else {
        blocks.push(await renderBody(environment.content.join("\n"), context));
      }
      continue;
    }
    if (/^\\(end|begin)\{document\}/.test(trimmed)) continue;
    paragraph.push(trimmed);
  }
  flush();
  return blocks.join("\n");
}

async function resolveImagePlaceholders(html: string, context: TexRenderContext): Promise<string> {
  let output = html;
  for (let index = 0; index < context.images.length; index++) {
    const request = context.images[index]!;
    const marker = `<span data-tex-image="${index + 1}"></span>`;
    let replacement = resourceError(t("TeX 图片加载失败：{0}", request.path));
    try {
      const src = (await context.resolveImage?.(request.path)) ?? "";
      if (src) {
        const width = imageWidth(request.options);
        const style = width ? ` style="max-width:${escapeHtml(width)}"` : "";
        replacement = `<img class="tex-image" src="${escapeHtml(src)}" alt="${escapeHtml(request.alt)}"${style}>`;
      }
    } catch {
      // Keep the error placeholder; resource failures never break the document.
    }
    output = output.replace(marker, replacement);
  }
  return output;
}

function renderFootnotes(context: TexRenderContext): string {
  if (context.footnotes.length === 0) return "";
  const items = context.footnotes
    .map(
      (note, index) =>
        `<li id="tex-footnote-${index + 1}">${note}<a class="tex-footnote-back" href="#tex-footnote-ref-${index + 1}">↩</a></li>`,
    )
    .join("");
  return `<footer class="tex-footnotes"><ol>${items}</ol></footer>`;
}

/** Render a TeX document subset into HTML; math uses the shared KaTeX renderer. */
export async function renderTexDocument(source: string, options: TexRenderOptions = {}): Promise<string> {
  const prepared = stripComments(source);
  const macros: Record<string, MacroDefinition> = {};
  const withMacrosRemoved = await mapNonVerbatim(prepared, (segment) => {
    const parsed = parseMacroDefinitions(segment);
    Object.assign(macros, parsed.macros);
    return parsed.source;
  });
  const includeErrors: string[] = [];
  const withIncludes = await mapNonVerbatim(withMacrosRemoved, (segment) =>
    expandIncludes(segment, options.resolveInclude, includeErrors),
  );
  const expanded = await mapNonVerbatim(withIncludes, (segment) => expandMacros(segment, macros));
  const context: TexRenderContext = {
    labels: collectLabels(expanded),
    footnotes: [],
    images: [],
    resolveImage: options.resolveImage,
  };
  const parts = splitDocument(expanded);
  const titleHtml = parts.title ? renderInline(parts.title, context) : "";
  const authorHtml = parts.author ? renderInline(parts.author, context) : "";
  const dateHtml = parts.date ? renderInline(parts.date, context) : "";
  const content = await renderBody(parts.body, context);
  const hasTitle = titleHtml || authorHtml || dateHtml;
  const header = hasTitle
    ? `<header class="tex-document-header">${titleHtml ? `<h1>${titleHtml}</h1>` : ""}${
        authorHtml || dateHtml
          ? `<p class="tex-document-meta">${authorHtml}${
              authorHtml && dateHtml ? " · " : ""
            }${dateHtml}</p>`
          : ""
      }</header>`
    : "";
  const withHeader = content.replace("<!--maketitle-->", header);
  const resolved = await resolveImagePlaceholders(withHeader, context);
  const errors = includeErrors.map(resourceError).join("\n");
  return `<article class="standalone-tex tex-document">${errors}${resolved}${renderFootnotes(context)}</article>`;
}
