import { t } from "../../i18n";
import type { DiagramKind } from "./types";
import { MAX_DIAGRAM_SOURCE_LENGTH } from "./types";

export type NormalizeResult = { ok: true; source: string } | { ok: false; error: string; code: string };

/** Forbidden PlantUML commands: external file references read local/remote content. */
const PLANTUML_FORBIDDEN = /^\s*!(?:include|import|inc)\b/iu;
const REMOTE_URL = /\b(?:https?|ftp|file):\/\//iu;
/** Forbid Mermaid `click` external links (external navigation / script execution). */
const MERMAID_CLICK_LINK = /^\s*click\s+[^\n]*\b(?:href\s+)?["']?(?:https?|javascript|data):/iu;

/**
 * Normalize and safety-check diagram source. PlantUML auto-wraps with
 * @startuml/@enduml and rejects include/remote URLs; Mermaid trims blank lines
 * and rejects click external links.
 */
export function normalizeDiagramSource(kind: DiagramKind, source: string): NormalizeResult {
  if (source.length > MAX_DIAGRAM_SOURCE_LENGTH) {
    return {
      ok: false,
      error: t("图表源码超过 {0} KB，已拒绝渲染", MAX_DIAGRAM_SOURCE_LENGTH / 1024),
      code: "E_PAYLOAD_INVALID",
    };
  }

  const lines = source.replace(/\r\n?/g, "\n").split("\n");

  if (kind === "plantuml") {
    for (const [index, line] of lines.entries()) {
      if (PLANTUML_FORBIDDEN.test(line)) {
        return {
          ok: false,
          error: t("第 {0} 行：不允许 !include / !import，请将依赖内容内联", index + 1),
          code: "E_DIAGRAM_UNTRUSTED",
        };
      }
      if (REMOTE_URL.test(line)) {
        return {
          ok: false,
          error: t("第 {0} 行：不允许远程 URL 引用", index + 1),
          code: "E_DIAGRAM_UNTRUSTED",
        };
      }
    }
    const trimmed = lines.join("\n").trim();
    if (!trimmed) {
      return { ok: false, error: t("图表源码为空"), code: "E_DIAGRAM_EMPTY" };
    }
    if (/^\s*@start/imu.test(trimmed)) return { ok: true, source: `${trimmed}\n` };
    return { ok: true, source: `@startuml\n${trimmed}\n@enduml\n` };
  }

  // Mermaid
  for (const [index, line] of lines.entries()) {
    if (MERMAID_CLICK_LINK.test(line)) {
      return {
        ok: false,
        error: t("第 {0} 行：不允许 click 外链", index + 1),
        code: "E_DIAGRAM_UNTRUSTED",
      };
    }
  }
  const trimmed = lines.join("\n").trim();
  if (!trimmed) {
    return { ok: false, error: t("图表源码为空"), code: "E_DIAGRAM_EMPTY" };
  }
  return { ok: true, source: `${trimmed}\n` };
}
