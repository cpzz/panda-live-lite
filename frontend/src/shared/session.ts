/**
 * Session state for Panda Live Lite: workspace roots, open tabs and the active
 * document. Persisted as JSON under the user config dir by the Go backend.
 * Untrusted payloads are sanitized so a damaged session.json cannot break startup.
 */
import { documentPathKey, normalizeDocumentPath } from "../utils/paths";

export interface SessionDocument {
  path: string;
  name: string;
  locked: boolean;
  lockOrder?: number;
}

export interface SessionState {
  schemaVersion: number;
  rootPaths: string[];
  documents: SessionDocument[];
  activePath: string;
}

export const SESSION_SCHEMA_VERSION = 1;

export const EMPTY_SESSION: SessionState = {
  schemaVersion: SESSION_SCHEMA_VERSION,
  rootPaths: [],
  documents: [],
  activePath: "",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanPath(value: unknown): string {
  return typeof value === "string" && value.length > 0 && value.length <= 4096 ? value : "";
}

function uniquePaths(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

/** Sanitize a persisted session payload into a safe SessionState. */
export function parseSession(raw: unknown): SessionState {
  if (!isRecord(raw)) return { ...EMPTY_SESSION };

  const rootPaths = Array.isArray(raw.rootPaths)
    ? uniquePaths(raw.rootPaths.map(cleanPath).filter((path) => path !== ""))
    : [];
  const documents: SessionDocument[] = [];
  if (Array.isArray(raw.documents)) {
    for (const item of raw.documents) {
      if (!isRecord(item)) continue;
      const path = normalizeDocumentPath(cleanPath(item.path));
      const name = cleanPath(item.name);
      if (!path || !name) continue;
      const lockOrder = typeof item.lockOrder === "number" && Number.isFinite(item.lockOrder)
        ? Math.max(1, Math.floor(item.lockOrder))
        : undefined;
      if (documents.some((document) => documentPathKey(document.path) === documentPathKey(path))) {
        continue;
      }
      documents.push({ path, name, locked: item.locked === true, lockOrder });
    }
  }
  const documentsByPath = new Map(
    documents.map((document) => [documentPathKey(document.path), document]),
  );
  const activePath = documentsByPath.get(documentPathKey(cleanPath(raw.activePath)))?.path
    ?? documents[0]?.path
    ?? "";
  return {
    schemaVersion: SESSION_SCHEMA_VERSION,
    rootPaths,
    documents,
    activePath,
  };
}

/** Build a snapshot from current UI state, dropping entries that no longer exist. */
export function buildSession(args: {
  rootPaths: string[];
  documents: Array<{ path: string; name: string; locked: boolean; lockOrder?: number }>;
  activePath: string;
}): SessionState {
  return parseSession({
    schemaVersion: SESSION_SCHEMA_VERSION,
    rootPaths: args.rootPaths,
    documents: args.documents,
    activePath: args.activePath,
  });
}

/** Highest lock sequence in a session, used to keep new locks ordered after restored ones. */
export function maxLockOrder(documents: SessionDocument[]): number {
  return documents.reduce((max, document) => Math.max(max, document.lockOrder ?? 0), 0);
}
