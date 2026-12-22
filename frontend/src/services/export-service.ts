import type { OutlineItem } from "../formats/outline";
import { renderMarkdownToHtml } from "../formats/markdown/preview";
import { t } from "../i18n";
import { installBridge } from "../shared/bridge";
import { previewTargetForPath, type PreviewTarget } from "../shared/preview-kind";
import { getDiagramService } from "../render/diagram";
import { sanitizeDiagramSvg } from "../render/diagram/sanitize";
import { diagramKindForLanguage, isSvgFenceLanguage } from "../render/markdown/diagram-preview";
import { renderStandalonePreview } from "../render/standalone-preview";
import { createTexRenderOptions } from "../render/tex/resources";
import { isExternalResource, resolveRelativePath } from "../utils/paths";

export type ExportFormat = "html" | "pdf";
export type ExportTheme = "light" | "dark";

export interface ExportCapabilities {
  html: boolean;
  pdf: boolean;
}

export interface ExportDocument {
  path: string;
  /** Current in-memory editor content, including unsaved edits. */
  content: string;
  /** Document outline to include as a table of contents and PDF bookmarks. */
  outline?: OutlineItem[];
}

export interface ExportBookmark {
  /** Target id present in the exported HTML and Edge PDF /Dests map. */
  id: string;
  title: string;
  level: number;
}

const TOC_ANCHOR_PREFIX = "panda-toc-";
const OUTLINE_SIDEBAR_WIDTH = 260;

const EXPORT_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; img-src data:; style-src 'unsafe-inline'; font-src data:";

/** PDFs are binary documents with no HTML rendering pipeline to export. */
export function exportCapabilitiesForPath(path: string | null): ExportCapabilities {
  if (!path || previewTargetForPath(path)?.kind === "pdf") {
    return { html: false, pdf: false };
  }
  return { html: true, pdf: true };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function baseNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function directoryOf(path: string): string {
  const separator = path.includes("\\") ? "\\" : "/";
  const parts = path.split(/[\\/]/);
  parts.pop();
  return parts.join(separator);
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, "") || name;
}

/** Styles for the collapsible outline sidebar, including print isolation. */
function exportOutlineStyles(theme: ExportTheme): string {
  const dark = theme === "dark";
  const fg = dark ? "#e6edf3" : "#1f2328";
  const bg = dark ? "#0d1117" : "#ffffff";
  const border = dark ? "#30363d" : "#d0d7de";
  const codeBg = dark ? "#161b22" : "#f6f8fa";
  return `
.export-outline { position: fixed; top: 0; left: 0; bottom: 0; width: ${OUTLINE_SIDEBAR_WIDTH}px; box-sizing: border-box; padding: 14px 14px 24px; border-right: 1px solid ${border}; background: ${codeBg}; overflow-y: auto; z-index: 10; }
.export-outline-toggle { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; margin-bottom: 10px; border: 1px solid ${border}; border-radius: 6px; background: ${bg}; color: ${fg}; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
.export-outline-toggle:hover { background: ${border}; }
.export-toc { margin: 0; }
.export-toc ul { list-style: none; margin: 0; padding: 0; }
.export-toc li { margin: 3px 0; line-height: 1.5; font-size: 14px; }
.export-toc a { display: block; padding: 2px 4px; border-radius: 4px; color: inherit; text-decoration: none; }
.export-toc a:hover { text-decoration: underline; background: ${border}; }
[id^="panda-toc-"] { scroll-margin-top: 24px; }
body.export-outline-open { padding-left: ${OUTLINE_SIDEBAR_WIDTH}px; }
body.export-outline-collapsed .export-outline { width: auto; padding: 0; border: 0; background: transparent; overflow: visible; }
body.export-outline-collapsed .export-outline .export-toc { display: none; }
body.export-outline-collapsed .export-outline-toggle { position: fixed; top: 12px; left: 12px; width: auto; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2); }
@media (max-width: 800px) {
  body.export-outline-open { padding-left: 0; }
}
@media print {
  html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .export-outline { display: none !important; }
  body.export-outline-open { padding-left: 0 !important; }
}
`;
}

function exportStyles(theme: ExportTheme, withOutline = false): string {
  const dark = theme === "dark";
  const fg = dark ? "#e6edf3" : "#1f2328";
  const bg = dark ? "#0d1117" : "#ffffff";
  const muted = dark ? "#8b949e" : "#57606a";
  const border = dark ? "#30363d" : "#d0d7de";
  const codeBg = dark ? "#161b22" : "#f6f8fa";
  return `
body { margin: 0; background: ${bg}; color: ${fg}; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
.markdown-body { max-width: 860px; margin: 0 auto; padding: 40px 32px 80px; font-size: 15px; line-height: 1.75; word-wrap: break-word; }
.markdown-body > *:first-child { margin-top: 0; }
.markdown-body h1, .markdown-body h2 { border-bottom: 1px solid ${border}; padding-bottom: .3em; }
.markdown-body h1 { font-size: 2em; }
.markdown-body h2 { font-size: 1.5em; }
.markdown-body h3 { font-size: 1.25em; }
.markdown-body h4, .markdown-body h5, .markdown-body h6 { font-size: 1em; }
.markdown-body a { color: ${dark ? "#58a6ff" : "#0969da"}; text-decoration: none; }
.markdown-body blockquote { margin: 0 0 16px; padding: 0 1em; color: ${muted}; border-left: .25em solid ${border}; }
.markdown-body pre { background: ${codeBg}; padding: 14px 16px; border-radius: 6px; overflow-x: auto; line-height: 1.5; }
.markdown-body code { background: ${codeBg}; padding: .15em .35em; border-radius: 4px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .9em; }
.markdown-body pre code { background: transparent; padding: 0; }
.markdown-body table { border-collapse: collapse; display: block; overflow-x: auto; margin-bottom: 16px; }
.markdown-body th, .markdown-body td { border: 1px solid ${border}; padding: 6px 12px; }
.markdown-body img { max-width: 100%; height: auto; }
.markdown-body hr { border: 0; border-top: 1px solid ${border}; margin: 24px 0; }
.markdown-body .katex-display { overflow-x: auto; overflow-y: hidden; padding: 4px 0; }
.export-html-page { margin: 16px 0; }
.export-html-page > *:first-child { margin-top: 0; }
.export-html-page > *:last-child { margin-bottom: 0; }
.diagram-export, .standalone-diagram { text-align: center; margin: 16px 0; }
.diagram-export svg, .standalone-diagram svg { max-width: 100%; height: auto; }
.standalone-table { overflow-x: auto; }
.export-image { display: block; max-width: 100%; height: auto; margin: 0 auto; }
.export-source { white-space: pre-wrap; word-break: break-word; }
.export-error { color: #cf222e; background: ${codeBg}; padding: 8px 12px; border-radius: 6px; }
${withOutline ? exportOutlineStyles(theme) : ""}`;
}

/** Wrap a rendered HTML fragment in a standalone offline-capable document. */
export function buildDocumentHtml(
  body: string,
  title: string,
  theme: ExportTheme,
  katexCss = "",
  outlineHtml = "",
): string {
  const withOutline = outlineHtml.length > 0;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${EXPORT_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${katexCss}${exportStyles(theme, withOutline)}</style>
</head>
<body${withOutline ? ' class="export-outline-open"' : ""}>
${outlineHtml}
<article class="markdown-body">
${body}
</article>
${withOutline ? outlineToggleScript() : ""}
</body>
</html>`;
}

/** Copy parsed nodes into the export document, recreating scripts so they run on open. */
function appendExportNodes(target: Element, owner: Document, nodes: Iterable<Node>): void {
  for (const node of nodes) {
    if (node.nodeType === 1 && (node as Element).tagName === "SCRIPT") {
      const source = node as Element;
      const script = owner.createElement("script");
      for (const attr of source.attributes) {
        if (attr.name !== "src") script.setAttribute(attr.name, attr.value);
      }
      script.textContent = source.textContent ?? "";
      target.appendChild(script);
    } else {
      target.appendChild(owner.importNode(node, true));
    }
  }
}

/** Render an ```html fence as live markup rather than escaped source. */
function htmlFenceWrapper(source: string, owner: Document): HTMLElement {
  const parsed = new DOMParser().parseFromString(source, "text/html");
  const wrapper = owner.createElement("div");
  wrapper.className = "export-html-page";
  // The HTML parser moves top-level <style> into head; keep it with the block.
  appendExportNodes(wrapper, owner, parsed.head.querySelectorAll("style"));
  appendExportNodes(wrapper, owner, parsed.body.childNodes);
  return wrapper;
}

/**
 * Replace renderable fences with their preview output:
 * svg/PlantUML/Mermaid fences become inline SVGs; ```html fences become live
 * markup. Unsupported fences stay as source code blocks.
 */
async function inlineRenderedFences(html: string, theme: ExportTheme): Promise<string> {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const codes = [...parsed.querySelectorAll<HTMLElement>("pre > code")];
  let index = 0;
  for (const code of codes) {
    const language = [...code.classList].find((name) => name.startsWith("language-"))?.slice(9) ?? null;
    const pre = code.parentElement;
    if (!pre) continue;
    const source = code.textContent ?? "";
    if (language?.toLowerCase() === "html") {
      pre.replaceWith(htmlFenceWrapper(source, parsed));
      continue;
    }
    if (isSvgFenceLanguage(language)) {
      const clean = sanitizeDiagramSvg(source);
      if (!clean) continue;
      const wrapper = parsed.createElement("div");
      wrapper.className = "diagram-export";
      wrapper.innerHTML = clean;
      pre.replaceWith(wrapper);
      continue;
    }
    const kind = diagramKindForLanguage(language);
    if (!kind || !source.trim()) continue;
    const result = await getDiagramService().render({
      id: `export:${index++}`,
      kind,
      source,
      theme,
    });
    if (!result.ok) continue;
    const wrapper = parsed.createElement("div");
    wrapper.className = "diagram-export";
    wrapper.innerHTML = result.svg;
    pre.replaceWith(wrapper);
  }
  return parsed.body.innerHTML;
}

/** Inline relative image references as data URLs so the export is self-contained. */
async function inlineImages(html: string, baseFilePath: string): Promise<string> {
  if (!baseFilePath) return html;
  const bridge = installBridge();
  const parsed = new DOMParser().parseFromString(html, "text/html");
  for (const image of [...parsed.querySelectorAll<HTMLImageElement>("img")]) {
    const src = image.getAttribute("src") ?? "";
    if (!src || isExternalResource(src)) continue;
    const resolved = resolveRelativePath(baseFilePath, src);
    if (!resolved) continue;
    try {
      const file = await bridge.fs.readBase64(resolved);
      image.setAttribute("src", `data:${file.mime};base64,${file.data}`);
    } catch {
      // Keep the original reference when the local image cannot be read.
    }
  }
  return parsed.body.innerHTML;
}

interface AnchoredContent {
  html: string;
  bookmarks: ExportBookmark[];
  anchorById: Map<number, string>;
}

/** Inject empty span anchors into the exported DOM at each outline entry. */
function injectAnchors(
  bodyHtml: string,
  outline: OutlineItem[],
  targetKind: PreviewTarget["kind"] | "text",
  parsed: Document,
): AnchoredContent {
  const bookmarks: ExportBookmark[] = [];
  const anchorById = new Map<number, string>();
  if (!outline.length) return { html: bodyHtml, bookmarks, anchorById };

  const addAnchor = (item: OutlineItem, insert: (span: HTMLSpanElement) => void): void => {
    const id = `${TOC_ANCHOR_PREFIX}${bookmarks.length}`;
    const span = parsed.createElement("span");
    span.id = id;
    insert(span);
    anchorById.set(item.index, id);
    bookmarks.push({ id, title: item.text, level: item.level });
  };

  if (targetKind === "markdown") {
    // Headings rendered inside ```html fences or diagram SVGs are not Markdown
    // headings and must not shift the outline's positional mapping.
    const headings = [...parsed.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")]
      .filter((heading) => !heading.closest(".export-html-page, .diagram-export"));
    for (const [index, item] of outline.entries()) {
      const heading = headings[index];
      if (!heading) break;
      addAnchor(item, (span) => heading.prepend(span));
    }
  } else if (targetKind === "text") {
    const code = parsed.querySelector<HTMLElement>("pre.export-source > code");
    if (code) {
      const lines = (code.textContent ?? "").split("\n");
      const byLine = new Map<number, OutlineItem[]>();
      for (const item of outline) {
        if (item.line >= 1 && item.line <= lines.length) {
          const group = byLine.get(item.line) ?? [];
          group.push(item);
          byLine.set(item.line, group);
        }
      }
      code.textContent = "";
      for (let index = 0; index < lines.length; index += 1) {
        for (const item of byLine.get(index + 1) ?? []) {
          addAnchor(item, (span) => code.appendChild(span));
        }
        if (index > 0) code.appendChild(parsed.createTextNode("\n"));
        code.appendChild(parsed.createTextNode(lines[index] ?? ""));
      }
    }
  } else {
    const used = new Set<Element>();
    for (const item of outline) {
      const wanted = item.text.trim();
      if (!wanted) continue;
      const candidates = [...parsed.body.querySelectorAll<Element>("*")].filter((el) => !used.has(el));
      const target =
        candidates.find((el) => el.getAttribute("id") === wanted) ??
        candidates.find((el) => (el.getAttribute("class") ?? "").split(/\s+/).includes(wanted)) ??
        candidates.find((el) => el.tagName.toLowerCase() === wanted.toLowerCase()) ??
        candidates.find((el) =>
          /^(?:H[1-6]|P|LI|DIV|SPAN|SECTION|ARTICLE|TD|TH|CAPTION)$/.test(el.tagName) &&
          (el.textContent ?? "").trim() === wanted,
        );
      if (!target) continue;
      used.add(target);
      addAnchor(item, (span) => target.parentElement?.insertBefore(span, target));
    }
  }
  return { html: parsed.body.innerHTML, bookmarks, anchorById };
}

/** Render the document outline as a collapsible sidebar. */
function buildOutlineSidebar(
  outline: OutlineItem[],
  anchorById: Map<number, string>,
): string {
  const label = escapeHtml(t("大纲"));
  const hideLabel = escapeHtml(t("隐藏大纲"));
  const items = outline
    .map((item) => {
      const id = anchorById.get(item.index);
      const indent = (Math.min(6, Math.max(1, item.level)) - 1) * 1.2;
      const text = escapeHtml(item.text);
      const content = id ? `<a href="#${id}">${text}</a>` : `<span>${text}</span>`;
      return `<li style="padding-left:${indent}em">${content}</li>`;
    })
    .join("\n");
  return `<aside class="export-outline">
<button type="button" class="export-outline-toggle" aria-expanded="true" aria-controls="export-outline-list" aria-label="${hideLabel}"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg><span>${label}</span></button>
<nav class="export-toc" id="export-outline-list" aria-label="${label}"><ul>
${items}
</ul></nav>
</aside>`;
}

/** Inline script toggling the exported outline sidebar and its ARIA state. */
function outlineToggleScript(): string {
  const hideLabel = JSON.stringify(t("隐藏大纲"));
  const showLabel = JSON.stringify(t("显示大纲"));
  return `<script>(function(){var b=document.body;var btn=b.querySelector('.export-outline-toggle');var nav=b.querySelector('.export-toc');if(!btn)return;function setOpen(open){b.classList.toggle('export-outline-open',open);b.classList.toggle('export-outline-collapsed',!open);btn.setAttribute('aria-expanded',open?'true':'false');btn.setAttribute('aria-label',open?${hideLabel}:${showLabel});}btn.addEventListener('click',function(){setOpen(!b.classList.contains('export-outline-open'));});if(nav)nav.addEventListener('click',function(e){if(e.target&&e.target.closest&&e.target.closest('a')&&window.innerWidth<=800)setOpen(false);});})();</script>`;
}

async function renderBody(doc: ExportDocument, target: PreviewTarget | null, theme: ExportTheme): Promise<string> {
  const bridge = installBridge();
  if (!target) {
    return `<pre class="export-source"><code>${escapeHtml(doc.content)}</code></pre>`;
  }
  switch (target.kind) {
    case "markdown": {
      const rendered = await renderMarkdownToHtml(doc.content);
      return inlineImages(await inlineRenderedFences(rendered, theme), doc.path);
    }
    case "html": {
      return `<div class="export-html-page">${doc.content}</div>`;
    }
    case "image": {
      const file = await bridge.fs.readBase64(doc.path);
      return `<img class="export-image" src="data:${file.mime};base64,${file.data}" alt="${escapeHtml(baseNameOf(doc.path))}">`;
    }
    case "svg":
    case "diagram":
    case "tex":
    case "mathml":
    case "table": {
      return renderStandalonePreview(doc.content, target, {
        id: `export:${doc.path}`,
        tex: createTexRenderOptions(doc.path),
      });
    }
    case "pdf":
      return "";
  }
}

/** Build the standalone HTML and matching PDF bookmarks for the current document. */
export async function buildExportContent(
  doc: ExportDocument,
  theme: ExportTheme,
): Promise<{ html: string; bookmarks: ExportBookmark[] }> {
  const target = previewTargetForPath(doc.path);
  const outline = doc.outline ?? [];
  if (target?.kind === "html" && (/<!doctype[\s>]/i.test(doc.content) || /<html[\s>]/i.test(doc.content))) {
    if (!outline.length) return { html: doc.content, bookmarks: [] };
    const parsed = new DOMParser().parseFromString(doc.content, "text/html");
    // injectAnchors mutates parsed in place for the HTML branch.
    const anchored = injectAnchors("", outline, "html", parsed);
    parsed.body.classList.add("export-outline-open");
    parsed.body.insertAdjacentHTML("afterbegin", buildOutlineSidebar(outline, anchored.anchorById));
    parsed.body.insertAdjacentHTML("beforeend", outlineToggleScript());
    const style = parsed.createElement("style");
    style.textContent = exportOutlineStyles(theme);
    parsed.head.appendChild(style);
    return { html: `<!doctype html>\n${parsed.documentElement.outerHTML}`, bookmarks: anchored.bookmarks };
  }
  const body = await renderBody(doc, target, theme);
  const parsed = new DOMParser().parseFromString(body, "text/html");
  const anchored = injectAnchors(body, outline, target?.kind ?? "text", parsed);
  const { katexCssInline } = await import("../render/export-fonts");
  const html = buildDocumentHtml(
    anchored.html,
    stripExtension(baseNameOf(doc.path)),
    theme,
    katexCssInline(),
    outline.length > 0 ? buildOutlineSidebar(outline, anchored.anchorById) : "",
  );
  return { html, bookmarks: anchored.bookmarks };
}

/** Build the standalone HTML for the current document, including unsaved edits. */
export async function buildExportHtml(doc: ExportDocument, theme: ExportTheme): Promise<string> {
  return (await buildExportContent(doc, theme)).html;
}

/** Ask for a save path, then write the document in the requested format. Returns "" when cancelled. */
export async function exportDocument(
  doc: ExportDocument,
  format: ExportFormat,
  theme: ExportTheme,
): Promise<string> {
  const capabilities = exportCapabilitiesForPath(doc.path);
  if (!capabilities[format]) return "";
  const bridge = installBridge();
  const defaultName = `${stripExtension(baseNameOf(doc.path))}.${format}`;
  const path = await bridge.export.saveAs(
    directoryOf(doc.path),
    defaultName,
    format,
    `${format.toUpperCase()} files`,
  );
  if (!path) return "";
  const { html, bookmarks } = await buildExportContent(doc, theme);
  if (format === "html") await bridge.export.writeHtml(path, html);
  else await bridge.export.pdf(html, path, JSON.stringify(bookmarks));
  return path;
}
