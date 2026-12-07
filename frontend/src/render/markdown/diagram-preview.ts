import { t } from "../../i18n";
import { currentDiagramTheme, getDiagramService } from "../diagram";
import type { DiagramKind } from "../diagram/types";

const DIAGRAM_LANGUAGES: Record<string, DiagramKind> = {
  plantuml: "plantuml",
  puml: "plantuml",
  uml: "plantuml",
  mermaid: "mermaid",
  mmd: "mermaid",
};

/** Whether a fence language maps to a diagram kind. */
export function diagramKindForLanguage(language: string | null): DiagramKind | null {
  if (!language) return null;
  return DIAGRAM_LANGUAGES[language.toLowerCase()] ?? null;
}

function codeLanguageOf(code: HTMLElement): string | null {
  for (const name of code.classList) {
    if (name.startsWith("language-")) return name.slice("language-".length);
  }
  return null;
}

/**
 * Replace PlantUML/Mermaid fences in the Markdown preview with sandbox-rendered
 * SVGs. On failure an error card is shown; source is preserved for re-render on
 * theme changes.
 */
export async function renderPreviewDiagrams(
  root: HTMLElement,
  idPrefix: string,
  isCancelled: () => boolean,
): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>("pre > code")];
  for (const code of blocks) {
    const kind = diagramKindForLanguage(codeLanguageOf(code));
    if (!kind) continue;
    const pre = code.parentElement;
    if (!pre) continue;
    const host = document.createElement("div");
    host.className = "preview-diagram";
    host.dataset.kind = kind;
    // Preserve source so theme changes can re-render.
    host.dataset.source = code.textContent ?? "";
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
