import { t } from "../../i18n";
import { currentDiagramTheme, getDiagramService } from "../diagram";
import { sanitizeDiagramSvg } from "../diagram/sanitize";
import type { DiagramKind } from "../diagram/types";

const DIAGRAM_LANGUAGES: Record<string, DiagramKind> = {
  plantuml: "plantuml",
  puml: "plantuml",
  uml: "plantuml",
  mermaid: "mermaid",
  mmd: "mermaid",
};
const SVG_LANGUAGES = new Set(["svg"]);

/** Whether a fence language maps to a diagram kind. */
export function diagramKindForLanguage(language: string | null): DiagramKind | null {
  if (!language) return null;
  return DIAGRAM_LANGUAGES[language.toLowerCase()] ?? null;
}

/** Whether a fence contains raw SVG to be sanitized and rendered inline. */
export function isSvgFenceLanguage(language: string | null): boolean {
  if (!language) return false;
  return SVG_LANGUAGES.has(language.toLowerCase());
}

function codeLanguageOf(code: HTMLElement): string | null {
  for (const name of code.classList) {
    if (name.startsWith("language-")) return name.slice("language-".length);
  }
  return null;
}

/**
 * Replace PlantUML/Mermaid fences with sandbox-rendered SVGs, and raw `svg`
 * fences with sanitized inline SVGs. On failure an error card is shown;
 * diagram source is preserved for re-render on theme changes.
 */
export async function renderPreviewDiagrams(
  root: HTMLElement,
  idPrefix: string,
  isCancelled: () => boolean,
): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>("pre > code")];
  for (const code of blocks) {
    const language = codeLanguageOf(code);
    const pre = code.parentElement;
    if (!pre) continue;

    if (isSvgFenceLanguage(language)) {
      const host = document.createElement("div");
      host.className = "preview-diagram diagram-svg-preview";
      host.dataset.kind = "svg";
      const raw = code.textContent ?? "";
      host.dataset.copySource = raw.replace(/\n$/, "");
      const clean = sanitizeDiagramSvg(raw);
      if (clean) {
        host.innerHTML = clean;
      } else {
        host.textContent = t("SVG 渲染失败：源码无效或不安全");
        host.classList.add("preview-diagram-error");
      }
      pre.replaceWith(host);
      continue;
    }

    const kind = diagramKindForLanguage(language);
    if (!kind) continue;
    const host = document.createElement("div");
    host.className = "preview-diagram";
    host.dataset.kind = kind;
    // Preserve source so theme changes can re-render.
    host.dataset.source = code.textContent ?? "";
    host.dataset.copySource = (code.textContent ?? "").replace(/\n$/, "");
    host.textContent = t("正在渲染图表…");
    pre.replaceWith(host);
  }

  const hosts = [...root.querySelectorAll<HTMLElement>(".preview-diagram[data-kind][data-source]")];
  for (const [index, host] of hosts.entries()) {
    if (isCancelled()) return;
    const kind = host.dataset.kind as DiagramKind;
    const result = await getDiagramService().render({
      id: `${idPrefix}:${index}`,
      kind,
      source: host.dataset.source ?? "",
      theme: currentDiagramTheme(),
    });
    if (isCancelled()) return;
    if (result.ok) {
      host.classList.add("diagram-svg-preview");
      host.innerHTML = result.svg;
    } else if (result.code !== "E_CANCELLED") {
      host.textContent = t("图表渲染失败：{0}", result.error);
      host.classList.add("preview-diagram-error");
    }
  }
}
