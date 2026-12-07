/** Wails event channel used by the Go watcher for open document changes. */
export const DOCUMENT_CHANGED_EVENT = "app:document-changed";

/** A single watched-file change pushed by the backend. */
export interface DocumentChange {
  path: string;
  type: "add" | "change" | "unlink";
}

/**
 * Validate an untrusted event payload before it reaches application state.
 * The backend sends a JSON object, but Wails events can originate from any
 * script running in the webview, so shape checks stay in the renderer.
 */
export function parseDocumentChange(payload: unknown): DocumentChange | null {
  if (!payload || typeof payload !== "object") return null;
  const candidate = payload as { path?: unknown; type?: unknown };
  if (typeof candidate.path !== "string" || candidate.path.length === 0) return null;
  if (candidate.type !== "add" && candidate.type !== "change" && candidate.type !== "unlink") {
    return null;
  }
  return { path: candidate.path, type: candidate.type };
}
