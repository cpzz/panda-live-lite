/**
 * Session state for Panda Live Lite: workspace roots, open tabs and the active
 * document. Persisted as JSON under the user config dir by the Go backend.
 * Untrusted payloads are sanitized so a damaged session.json cannot break startup.
 */
import { isUntitledPath } from "./untitled";
import { documentPathKey, normalizeDocumentPath } from "../utils/paths";

export interface SessionDocument {
  path: string;
  name: string;
  locked: boolean;
  lockOrder?: number;
}

/** In-memory content of an untitled document, restored at startup like a draft. */
export interface SessionDraft {
  path: string;
  name: string;
  content: string;
  locked: boolean;
  lockOrder?: number;
}

/** A file opened explicitly by the user, kept independently of open tabs. */
export interface RecentEntry {
  path: string;
  name: string;
  openedAt: number;
}

export interface SessionState {
  schemaVersion: number;
  rootPaths: string[];
  documents: SessionDocument[];
  activePath: string;
  drafts: SessionDraft[];
  recent: RecentEntry[];
}

export const SESSION_SCHEMA_VERSION = 1;

/** Matches panda-live's recent-file limit. */
export const MAX_RECENT = 12;

export const EMPTY_SESSION: SessionState = {
  schemaVersion: SESSION_SCHEMA_VERSION,
  rootPaths: [],
  documents: [],
  activePath: "",
  drafts: [],
  recent: [],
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
  const drafts: SessionDraft[] = [];
  if (Array.isArray(raw.drafts)) {
    for (const item of raw.drafts) {
      if (!isRecord(item)) continue;
      const path = normalizeDocumentPath(cleanPath(item.path));
      const name = cleanPath(item.name);
      if (!isUntitledPath(path) || !name) continue;
      const lockOrder = typeof item.lockOrder === "number" && Number.isFinite(item.lockOrder)
        ? Math.max(1, Math.floor(item.lockOrder))
        : undefined;
      if (drafts.some((draft) => documentPathKey(draft.path) === documentPathKey(path))) continue;
      drafts.push({
        path,
        name,
        content: typeof item.content === "string" ? item.content : "",
        locked: item.locked === true,
        lockOrder,
      });
    }
  }
  const recent: RecentEntry[] = [];
  if (Array.isArray(raw.recent)) {
    for (const item of raw.recent) {
      if (!isRecord(item)) continue;
      const path = normalizeDocumentPath(cleanPath(item.path));
      if (!path || isUntitledPath(path)) continue;
      if (recent.some((entry) => documentPathKey(entry.path) === documentPathKey(path))) continue;
      recent.push({
        path,
        name: cleanPath(item.name) || path.split(/[\\/]/).pop() || path,
        openedAt: typeof item.openedAt === "number" && Number.isFinite(item.openedAt)
          ? Math.max(0, Math.floor(item.openedAt))
          : 0,
      });
      if (recent.length >= MAX_RECENT) break;
    }
  }
  const documentKeys = new Set(documents.map((document) => documentPathKey(document.path)));
  const validDrafts = drafts.filter((draft) => documentKeys.has(documentPathKey(draft.path)));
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
    drafts: validDrafts,
    recent,
  };
}

/** Build a snapshot from current UI state, dropping entries that no longer exist. */
export function buildSession(args: {
  rootPaths: string[];
  documents: Array<{ path: string; name: string; locked: boolean; lockOrder?: number }>;
  activePath: string;
  drafts?: SessionDraft[];
  recent?: RecentEntry[];
}): SessionState {
  return parseSession({
    schemaVersion: SESSION_SCHEMA_VERSION,
    rootPaths: args.rootPaths,
    documents: args.documents,
    activePath: args.activePath,
    drafts: args.drafts ?? [],
    recent: args.recent ?? [],
  });
}

/** Insert a file at the front of the recent list, de-duplicated and capped. */
export function addRecent(recent: RecentEntry[], entry: RecentEntry): RecentEntry[] {
  return [entry, ...recent.filter((item) => documentPathKey(item.path) !== documentPathKey(entry.path))]
    .slice(0, MAX_RECENT);
}

/** Highest lock sequence in a session, used to keep new locks ordered after restored ones. */
export function maxLockOrder(documents: SessionDocument[]): number {
  return documents.reduce((max, document) => Math.max(max, document.lockOrder ?? 0), 0);
}
