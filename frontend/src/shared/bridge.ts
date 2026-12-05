/**
 * window.panda compatibility bridge for Panda Live Lite.
 * Maps the panda-live renderer API surface onto Wails Go bindings so that
 * ported modules (settings store, preview pipeline) keep working unchanged.
 * Only read-only capabilities are exposed; there is no write/save channel.
 */
import * as goMain from "../../wailsjs/go/main/App";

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
    listDirectory(path: string): Promise<DirectoryEntry[]>;
    /** Resolve absolute paths delivered by the native drop callback. */
    classifyDroppedPaths(paths: string[]): Promise<DroppedPath[]>;
  };
  shell: {
    /** Open a URL with the system default handler (http/https/mailto/tel only). */
    openExternal(url: string): Promise<void>;
  };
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

function createBridge(): PandaBridge {
  return {
    settings: {
      async get() {
        const raw = await goMain.GetSettings();
        return raw ?? null;
      },
      async update(settings) {
        const payload = JSON.stringify(settings ?? {});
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
      listDirectory(path) {
        return goMain.ListMarkdownDirectory(path);
      },
      classifyDroppedPaths(paths) {
        return goMain.ClassifyDroppedPaths(paths);
      },
    },
    shell: {
      async openExternal(url) {
        await goMain.OpenExternal(url);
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