import DOMPurify, { type Config } from "dompurify";
import { t } from "../i18n";
import type { PreviewTarget, StandalonePreviewKind } from "../shared/preview-kind";
import { currentDiagramTheme, getDiagramService } from "./diagram";
import { sanitizeDiagramSvg } from "./diagram/sanitize";
import { renderKatex } from "./math/katex";
import { isTexDocument, renderTexDocument, type TexRenderOptions } from "./tex/tex-document";

/** Options shared by all standalone renderers. */
export interface StandaloneRenderOptions {
  /** Unique render slot id, used to cancel in-flight diagram renders. */
  id: string;
  /** Cancellation probe; checked before publishing output. */
  isCancelled?(): boolean;
  /** Local resource access for TeX includes and images. */
  tex?: TexRenderOptions;
}

const PURIFY_OPTIONS: Config = {
  USE_PROFILES: { html: true, mathMl: true, svg: true },
  FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "base"],
  FORBID_ATTR: ["srcdoc"],
  // TeX includegraphics is resolved by the local bridge into image data URLs.
  ADD_DATA_URI_TAGS: ["img"],
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function errorCard(message: string): string {
  return `<div class="standalone-error" role="alert">${escapeHtml(message)}</div>`;
}

function diagramCard(svg: string, kind: string): string {
  return `<div class="standalone-diagram" data-kind="${escapeHtml(kind)}">${svg}</div>`;
}

/** SVG source is untrusted: sanitize with the same whitelist as diagram output. */
function renderSvg(source: string): string {
  const clean = sanitizeDiagramSvg(source);
  if (!clean) return errorCard(t("SVG 渲染失败：源码无效或不安全"));
  return diagramCard(clean, "svg");
}

async function renderDiagram(
  source: string,
  kind: "mermaid" | "plantuml",
  options: StandaloneRenderOptions,
): Promise<string> {
  const result = await getDiagramService().render({
    id: options.id,
    kind,
    source,
    theme: currentDiagramTheme(),
  });
  if (options.isCancelled?.()) return "";
  if (!result.ok) return errorCard(t("图表渲染失败：{0}", result.error));
  return diagramCard(result.svg, kind);
}

/** A bare formula keeps the old display-math path; a document uses the subset renderer. */
async function renderTex(source: string, options: StandaloneRenderOptions): Promise<string> {
  if (isTexDocument(source)) {
    const html = await renderTexDocument(source, options.tex);
    return DOMPurify.sanitize(html, { ...PURIFY_OPTIONS, RETURN_TRUSTED_TYPE: false });
  }
  const result = renderKatex(source.trim(), true);
  if (!result.ok) return errorCard(t("公式渲染失败：{0}", result.error));
  const html = DOMPurify.sanitize(result.html, { ...PURIFY_OPTIONS, RETURN_TRUSTED_TYPE: false });
  return `<div class="standalone-tex">${html}</div>`;
}

/** MathML source is rendered natively after the same profile-based sanitizing. */
function renderMathml(source: string): string {
  if (!source.trim()) return errorCard(t("MathML 文件为空"));
  const html = DOMPurify.sanitize(source, { ...PURIFY_OPTIONS, RETURN_TRUSTED_TYPE: false });
  if (!/<math[\s>]/i.test(html)) return errorCard(t("MathML 内容无效"));
  return `<div class="standalone-mathml">${html}</div>`;
}

/**
 * Minimal RFC 4180-style parser: quoted fields with doubled quotes, embedded
 * newlines and CRLF are supported. Delimiter comes from the file extension.
 */
function parseDelimited(source: string, delimiter: "," | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  const text = source.replace(/\r\n?/g, "\n");
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (closedQuote && char === delimiter) {
      row.push(field);
      field = "";
      closedQuote = false;
    } else if (char === '"' && field === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      closedQuote = false;
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length > 0 || closedQuote) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function renderTable(source: string, delimiter: "," | "\t"): string {
  if (!source.trim()) return errorCard(t("表格文件为空"));
  const rows = parseDelimited(source, delimiter).filter((row) => row.some((cell) => cell !== ""));
  if (rows.length === 0) return errorCard(t("表格文件为空"));
  const width = Math.max(...rows.map((row) => row.length));
  const head = rows[0]!;
  const header = Array.from({ length: width }, (_, index) => `<th>${escapeHtml(head[index] ?? "")}</th>`).join("");
  const body = rows
    .slice(1)
    .map(
      (row) =>
        `<tr>${Array.from({ length: width }, (_, index) => `<td>${escapeHtml(row[index] ?? "")}</td>`).join("")}</tr>`,
    )
    .join("");
  return `<div class="standalone-table"><table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/** Render a standalone (non-Markdown) file into sanitized HTML. */
export async function renderStandalonePreview(
  source: string,
  target: Extract<PreviewTarget, { kind: StandalonePreviewKind }>,
  options: StandaloneRenderOptions,
): Promise<string> {
  let html: string;
  switch (target.kind) {
    case "svg":
      // renderSvg already sanitizes via sanitizeDiagramSvg, which keeps Mermaid
      // <style> rules that carry node fills and stroke colors.
      html = renderSvg(source);
      break;
    case "diagram":
      // The diagram service sanitizes output with the same SVG profile.
      html = await renderDiagram(source, target.diagram, options);
      break;
    case "tex":
      // renderTex sanitizes KaTeX and local image output with PURIFY_OPTIONS.
      html = await renderTex(source, options);
      break;
    case "mathml":
      // renderMathml sanitizes the source with the MathML profile.
      html = renderMathml(source);
      break;
    case "table":
      // Cells are HTML-escaped; sanitize defensively as the last line of defense.
      html = DOMPurify.sanitize(renderTable(source, target.delimiter), {
        ...PURIFY_OPTIONS,
        RETURN_TRUSTED_TYPE: false,
      });
      break;
  }
  if (options.isCancelled?.()) return "";
  return html;
}
