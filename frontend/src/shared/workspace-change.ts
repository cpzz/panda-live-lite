/** Wails event channel used by the Go watcher for workspace changes. */
export const WORKSPACE_CHANGED_EVENT = "app:workspace-changed";

/** A single workspace entry change pushed by the backend. */
export interface WorkspaceChange {
  path: string;
  type: "add" | "change" | "unlink";
}

/** Validate an untrusted workspace event payload before applying it. */
export function parseWorkspaceChanges(payload: unknown): WorkspaceChange[] {
  if (!payload || typeof payload !== "object") return [];
  const raw = (payload as { changes?: unknown }).changes;
  if (!Array.isArray(raw)) return [];
  const changes: WorkspaceChange[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as { path?: unknown; type?: unknown };
    if (typeof candidate.path !== "string" || candidate.path.length === 0) continue;
    if (candidate.type !== "add" && candidate.type !== "change" && candidate.type !== "unlink") {
      continue;
    }
    changes.push({ path: candidate.path, type: candidate.type });
  }
  return changes;
}
