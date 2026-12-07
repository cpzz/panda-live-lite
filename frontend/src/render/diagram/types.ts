/** Diagram render protocol and result types. */

export type DiagramKind = "plantuml" | "mermaid";

export type DiagramTheme = "light" | "dark";

export interface RenderRequest {
  id: string;
  kind: DiagramKind;
  source: string;
  theme: DiagramTheme;
  engineVersion: string;
}

export type RenderResponse =
  | { id: string; ok: true; svg: string }
  | { id: string; ok: false; error: string; line?: number };

export type DiagramResult =
  | { ok: true; svg: string }
  | { ok: false; error: string; line?: number; code: string };

/** Source length cap 1 MB. */
export const MAX_DIAGRAM_SOURCE_LENGTH = 1024 * 1024;

/** Render hard timeout 15 s. */
export const DIAGRAM_RENDER_TIMEOUT_MS = 15000;

/** Engine version participates in the cache key; bump when upgrading engines. */
export const DIAGRAM_ENGINE_VERSION = "mermaid@11+plantuml@1.2026.9+theme1";
