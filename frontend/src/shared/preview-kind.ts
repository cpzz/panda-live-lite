import type { DiagramKind } from "../render/diagram/types";
import { isMarkdownPath } from "./languages";

/** Rendered preview target for a file; null means text-only. */
export type PreviewTarget =
  | { kind: "markdown" }
  | { kind: "html" }
  | { kind: "image" }
  | { kind: "pdf" }
  | { kind: "svg" }
  | { kind: "diagram"; diagram: DiagramKind }
  | { kind: "tex" }
  | { kind: "mathml" }
  | { kind: "table"; delimiter: "\t" | "," };

/** Binary image extensions opened as image documents (SVG stays editable text). */
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico"]);

/** HTML extensions rendered as a full page in a sandboxed iframe. */
const HTML_EXTENSIONS = new Set(["html", "htm", "xhtml"]);

/** Binary PDF extensions opened as read-only preview documents. */
const PDF_EXTENSIONS = new Set(["pdf"]);

/** Kinds that use the standalone HTML-string preview pipeline. */
export type StandalonePreviewKind = Extract<
  PreviewTarget["kind"],
  "svg" | "diagram" | "tex" | "mathml" | "table"
>;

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
  if (IMAGE_EXTENSIONS.has(extension)) return { kind: "image" };
  if (PDF_EXTENSIONS.has(extension)) return { kind: "pdf" };
  if (HTML_EXTENSIONS.has(extension)) return { kind: "html" };
  if (extension === "svg") return { kind: "svg" };
  const diagram = diagramKindForPath(path);
  if (diagram) return { kind: "diagram", diagram };
  if (extension === "tex" || extension === "latex") return { kind: "tex" };
  if (extension === "mathml" || extension === "mml") return { kind: "mathml" };
  if (extension === "csv") return { kind: "table", delimiter: "," };
  if (extension === "tsv") return { kind: "table", delimiter: "\t" };
  return null;
}
