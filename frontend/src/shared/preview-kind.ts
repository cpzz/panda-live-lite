import type { DiagramKind } from "../render/diagram/types";
import { isMarkdownPath } from "./languages";

/** Rendered preview target for a file; null means text-only. */
export type PreviewTarget =
  | { kind: "markdown" }
  | { kind: "svg" }
  | { kind: "diagram"; diagram: DiagramKind }
  | { kind: "tex" }
  | { kind: "mathml" }
  | { kind: "table"; delimiter: "\t" | "," };

/** Kinds that use the specialized preview pipeline instead of Markdown. */
export type StandalonePreviewKind = Exclude<PreviewTarget["kind"], "markdown">;

function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot < 1 ? "" : name.slice(dot + 1).toLowerCase();
}

/** Diagram engine selected by file extension for standalone diagram files. */
export function diagramKindForPath(path: string): DiagramKind | null {
  switch (extensionOf(path)) {
    case "mmd":
    case "mermaid":
      return "mermaid";
    case "puml":
    case "uml":
    case "plantuml":
      return "plantuml";
    default:
      return null;
  }
}

/** Resolve the rendered preview target for a path. */
export function previewTargetForPath(path: string): PreviewTarget | null {
  if (isMarkdownPath(path)) return { kind: "markdown" };
  const extension = extensionOf(path);
  if (extension === "svg") return { kind: "svg" };
  const diagram = diagramKindForPath(path);
  if (diagram) return { kind: "diagram", diagram };
  if (extension === "tex" || extension === "latex") return { kind: "tex" };
  if (extension === "mathml" || extension === "mml") return { kind: "mathml" };
  if (extension === "csv") return { kind: "table", delimiter: "," };
  if (extension === "tsv") return { kind: "table", delimiter: "\t" };
  return null;
}
