/**
 * window.panda compatibility bridge for Panda Live Lite.
 * Maps the panda-live renderer API surface onto Wails Go bindings so that
 * ported modules (settings store, preview pipeline) keep working unchanged.
 * Only read-only capabilities are exposed; there is no write/save channel.
 */
import * as goMain from "../../wailsjs/go/backend/App";

export interface PandaBridge {
  settings: {
    get(): Promise<unknown>;
    update(settings: unknown): Promise<unknown>;
  };
  fs: {
    /** Native open dialog filtered to Markdown; empty string when cancelled. */
    openFile(): Promise<string>;
    /** Native folder picker for the file-tree root; empty string when cancelled. */
    openDirectory(): Promise<string>;
    readText(path: string): Promise<string>;
    /** Read an image as base64 for inline display; rejects non-image paths. */
    readImage(path: string): Promise<ImageFile>;
    /** File size and modification time; null when the path is unavailable. */
    stat(path: string): Promise<FileStat | null>;
    listDirectory(path: string): Promise<DirectoryEntry[]>;
    /** Resolve absolute paths delivered by the native drop callback. */
    classifyDroppedPaths(paths: string[]): Promise<DroppedPath[]>;
    /** Start polling an open document; returns a watch id used to stop it. */
    watchDocument(path: string): Promise<string>;
    /** Stop one document watcher; unknown ids are ignored. */
    unwatchDocument(watchId: string): Promise<void>;
  };
  session: {
    /** Read the persisted workspace/tab session; null when absent. */
    get(): Promise<unknown>;
    /** Persist the workspace/tab session snapshot. */
    save(session: unknown): Promise<unknown>;
  };
  shell: {
    /** Open a URL with the system default handler (http/https/mailto/tel only). */
    openExternal(url: string): Promise<void>;
    /** Whether .md and .markdown are associated with this app for the current user. */
    getFileAssociation(): Promise<boolean>;
    /** Associate or disassociate Markdown files for the current user. */
    setFileAssociation(enabled: boolean): Promise<void>;
    /** Markdown paths supplied when the app was launched, consumed once. */
    getPendingOpenPaths(): Promise<string[]>;
  };
  ui: {
    /** Native confirmation with the same placement as the exit dialog. */
    confirm(title: string, message: string): Promise<boolean>;
  };
}

/** Metadata for an open Markdown document or image, supplied by the Go backend. */
export interface FileStat {
  size: number;
  /** Unix timestamp in milliseconds. */
  modifiedAt: number;
}

/** Base64 image payload for inline <img src="data:..."> use. */
export interface ImageFile {
  mime: string;
  data: string;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isDir: boolean;
  isMarkdown: boolean;
}

export interface DroppedPath {
  path: string;
  isDir: boolean;
  isMarkdown: boolean;
}

/**
 * Older builds wrote a JSON string into the Go json.RawMessage payload, so the
 * bindings returned a double-encoded string. Unwrap it once to keep those files
 * readable; new writes pass plain objects straight to the bindings.
 */
function decodeRaw(raw: unknown): unknown {
  if (raw === null || raw === undefined || typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function createBridge(): PandaBridge {
  return {
    settings: {
      async get() {
        const raw = await goMain.GetSettings();
        return decodeRaw(raw) ?? null;
      },
      async update(settings) {
        const payload = settings ?? {};
        await goMain.SaveSettings(payload);
        return settings;
      },
    },
    fs: {
      openFile() {
        return goMain.OpenFileDialog();
      },
      openDirectory() {
        return goMain.OpenDirectoryDialog();
      },
      readText(path) {
        return goMain.ReadTextFile(path);
      },
      readImage(path) {
        return goMain.ReadImageFile(path);
      },
      async stat(path) {
        try {
          return (await goMain.StatFile(path)) ?? null;
        } catch {
          return null;
        }
      },
      listDirectory(path) {
        return goMain.ListMarkdownDirectory(path);
      },
      classifyDroppedPaths(paths) {
        return goMain.ClassifyDroppedPaths(paths);
      },
      watchDocument(path) {
        return goMain.WatchDocument(path);
      },
      unwatchDocument(watchId) {
        return goMain.UnwatchDocument(watchId);
      },
    },
    session: {
      async get() {
        const raw = await goMain.GetSession();
        return decodeRaw(raw) ?? null;
      },
      async save(session) {
        await goMain.SaveSession(session ?? {});
        return session;
      },
    },
    shell: {
      async openExternal(url) {
        await goMain.OpenExternal(url);
      },
      async getFileAssociation() {
        return goMain.GetFileAssociation();
      },
      async setFileAssociation(enabled) {
        await goMain.SetFileAssociation(enabled);
      },
      async getPendingOpenPaths() {
        return goMain.GetPendingOpenPaths();
      },
    },
    ui: {
      async confirm(title, message) {
        try {
          return await goMain.ConfirmAction(title, message);
        } catch {
          return false; // a dialog failure must never trigger a destructive action
        }
      },
    },
  };
}

/** Install the bridge on window once; returns the installed bridge. */
export function installBridge(): PandaBridge {
  const target = globalThis as typeof globalThis & { panda?: PandaBridge };
  if (!target.panda) target.panda = createBridge();
  return target.panda;
}