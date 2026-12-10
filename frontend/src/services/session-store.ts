/**
 * Renderer session store: loads and validates the persisted session at startup,
 * and writes snapshots on every state change. Workspace/tab changes are discrete
 * and infrequent, so immediate writes avoid losing state on a quick app close.
 * Persistence failures never interrupt editing; the next change overwrites the file.
 */
import type { PandaBridge } from "../shared/bridge";
import { EMPTY_SESSION, parseSession, type SessionState } from "../shared/session";
import { isUntitledPath } from "../shared/untitled";
import { documentPathKey } from "../utils/paths";

export interface RestoredSession {
  session: SessionState;
  contents: Map<string, string>;
}

/** Read and sanitize the persisted session; an absent or broken file yields an empty session. */
export async function loadSession(bridge: PandaBridge): Promise<SessionState> {
  try {
    const raw = await bridge.session.get();
    return raw ? parseSession(raw) : { ...EMPTY_SESSION };
  } catch {
    return { ...EMPTY_SESSION };
  }
}

/**
 * Drop roots that are no longer directories and documents that can no longer be
 * read as Markdown. Validation runs in parallel so a large session stays fast.
 */
export async function restoreSession(
  bridge: PandaBridge,
  session: SessionState,
): Promise<RestoredSession> {
  const rootChecks = await Promise.all(
    session.rootPaths.map(async (path) => {
      try {
        await bridge.fs.listDirectory(path);
        return path;
      } catch {
        return "";
      }
    }),
  );
  const rootPaths = rootChecks.filter((path) => path !== "");

  const draftsByPath = new Map<string, (typeof session.drafts)[number]>(
    session.drafts.map((draft) => [documentPathKey(draft.path), draft]),
  );
  const documentChecks = await Promise.all(
    session.documents.map(async (document) => {
      if (isUntitledPath(document.path)) {
        const draft = draftsByPath.get(documentPathKey(document.path));
        return {
          document: draft
            ? { ...document, name: draft.name, locked: draft.locked, lockOrder: draft.lockOrder }
            : document,
          text: draft?.content ?? "",
        };
      }
      try {
        const text = await bridge.fs.readText(document.path);
        return { document, text };
      } catch {
        return null;
      }
    }),
  );
  const documents = documentChecks.flatMap((item) => (item ? [item.document] : []));
  const contents = new Map(
    documentChecks.flatMap((item) => (item ? [[item.document.path, item.text] as const] : [])),
  );
  const activePath = documents.some((document) => document.path === session.activePath)
    ? session.activePath
    : documents[0]?.path ?? "";

  return {
    session: { ...session, rootPaths, documents, activePath },
    contents,
  };
}

/** Persist the current session snapshot; failures are swallowed by design. */
export async function saveSession(bridge: PandaBridge, state: SessionState): Promise<void> {
  try {
    await bridge.session.save(state);
  } catch {
    // Persistence is best-effort; in-memory state stays authoritative.
  }
}
