/**
 * window.panda compatibility bridge for Panda Live Lite.
 * Maps the panda-live renderer API surface onto Wails Go bindings so that
 * ported modules (settings store, preview pipeline) keep working unchanged.
 * Document writes go through fs.writeText, which refuses to overwrite a file
 * that changed on disk since it was read.
 */
import * as goMain from "../../wailsjs/go/backend/App";
import { t } from "../i18n";
import { confirmStore, type ConfirmTone } from "../services/confirm";

export interface PandaBridge {
  settings: {
    get(): Promise<unknown>;
    update(settings: unknown): Promise<unknown>;
  };
  fs: {
    /** Native open dialog filtered to Shiki-supported text files; empty when cancelled. */
    openFile(): Promise<string>;
    /** Native folder picker for the file-tree root; empty string when cancelled. */
    openDirectory(): Promise<string>;
    /** Native picker for the Git executable; empty string when cancelled. */
    selectGitExecutable(): Promise<string>;
    readText(path: string): Promise<string>;
    /** Read an image as base64 for inline display; rejects non-image paths. */
    readImage(path: string): Promise<ImageFile>;
    /** Read any file as base64 with extension-derived MIME (WYSIWYG image nodes). */
    readBase64(path: string): Promise<ImageFile>;
    /** Store a pasted/dropped image in the document's assets/ dir; returns a relative path. */
    saveImage(request: SaveImageRequest): Promise<SaveImageResult>;
    /** Read a supported text file with the metadata needed to write it back unchanged. */
    readDocument(path: string): Promise<MarkdownDocument>;
    /** Write text back to disk; rejects with an E_FILE_CHANGED error on conflict. */
    writeText(request: WriteTextRequest): Promise<WriteResult>;
    /** Create a new empty document; rejects with E_FILE_EXISTS if the path is taken. */
    createDocument(path: string): Promise<WriteResult>;
    /** Rename a file or directory in place; returns the new path. */
    rename(path: string, newName: string): Promise<string>;
    /** File size and modification time; null when the path is unavailable. */
    stat(path: string): Promise<FileStat | null>;
    listDirectory(path: string): Promise<DirectoryEntry[]>;
    /** Resolve absolute paths delivered by the native drop callback. */
    classifyDroppedPaths(paths: string[]): Promise<DroppedPath[]>;
    /** Start polling an open document; returns a watch id used to stop it. */
    watchDocument(path: string): Promise<string>;
    /** Stop one document watcher; unknown ids are ignored. */
    unwatchDocument(watchId: string): Promise<void>;
    /** Subscribe to workspace filesystem events; returns a watch id used to stop it. */
    watchWorkspace(paths: string[]): Promise<string>;
    /** Stop one workspace watcher; unknown ids are ignored. */
    unwatchWorkspace(watchId: string): Promise<void>;
    /** Search file names and contents across selected workspace roots. */
    searchWorkspace(request: WorkspaceSearchRequest, workspacePaths: string[]): Promise<WorkspaceSearchResult>;
  };
  export: {
    /** Native Save As dialog for an exported file; empty when cancelled. */
    saveAs(defaultDir: string, defaultName: string, extension: string, filterName: string): Promise<string>;
    /** Write generated standalone HTML to the user-chosen path. */
    writeHtml(path: string, html: string): Promise<void>;
    /** Render standalone HTML to PDF with optional bookmark JSON via system Edge headless. */
    pdf(html: string, path: string, bookmarks: string): Promise<void>;
  };
  html: {
    /** Start a loopback preview session serving an HTML document. */
    openSession(path: string, content: string): Promise<HtmlPreviewSession>;
    /** Replace the in-memory document served by a session. */
    updateSession(id: string, content: string): Promise<void>;
    /** Stop one preview session; unknown ids are ignored. */
    closeSession(id: string): Promise<void>;
  };
  git: {
    /** Read one comparison side from local Git objects, index or work tree. */
    text(path: string, side: GitTextSide, ref?: string): Promise<GitTextResult>;
    /** Validate a commit reference and resolve it to a full hash. */
    resolveRef(path: string, ref: string): Promise<string>;
    /** List commits that touched a file, following renames. */
    fileLog(path: string, limit: number, skip: number): Promise<GitCommit[]>;
    /** Read the full repository state for a path inside a work tree. */
    snapshot(path: string): Promise<GitSnapshot>;
    /** Stage repo-relative paths. */
    stage(root: string, paths: string[]): Promise<GitSnapshot>;
    /** Remove repo-relative paths from the index. */
    unstage(root: string, paths: string[]): Promise<GitSnapshot>;
    /** Commit staged changes, optionally amending the last commit. */
    commit(root: string, message: string, amend: boolean): Promise<GitSnapshot>;
    /** Pull from the configured upstream; strategy "rebase" overrides config. */
    pull(root: string, strategy: string): Promise<GitSnapshot>;
    /** Push to upstream, optionally setting it on first push. */
    push(root: string, setUpstream: boolean, force: boolean): Promise<GitSnapshot>;
    /** List recent repository commits with pagination. */
    log(root: string, limit: number, skip: number): Promise<GitRepoCommit[]>;
    /** List commits matching independently enabled search criteria. */
    logFiltered(root: string, limit: number, skip: number, filter: GitLogFilter): Promise<GitRepoCommit[]>;
    /** Return the full message and files of one commit. */
    commitDetail(root: string, hash: string): Promise<GitCommitDetail>;
    /** Discover all repositories (including submodules) under workspace paths. */
    repos(paths: string[]): Promise<GitRepo[]>;
    /** Switch HEAD to a local branch or commit reference. */
    checkout(root: string, ref: string): Promise<GitSnapshot>;
    /** Create a new local branch from a local or remote start point and switch to it. */
    createBranch(root: string, name: string, startPoint: string): Promise<GitSnapshot>;
    /** Abort the in-progress merge/rebase/cherry-pick. */
    abort(root: string): Promise<GitSnapshot>;
    /** Continue the in-progress merge/rebase/cherry-pick. */
    continue(root: string): Promise<GitSnapshot>;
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
    /** Open a path in the system file manager, selecting the entry when supported. */
    revealInFileManager(path: string): Promise<void>;
    /** Whether .md and .markdown are associated with this app for the current user. */
    getFileAssociation(): Promise<boolean>;
    /** Associate or disassociate Markdown files for the current user. */
    setFileAssociation(enabled: boolean): Promise<void>;
    /** Editable paths supplied when the app was launched, consumed once. */
    getPendingOpenPaths(): Promise<string[]>;
  };
  ui: {
    /** Native confirmation with the same placement as the exit dialog. */
    confirm(title: string, message: string): Promise<boolean>;
    /** Native dialog with caller-supplied buttons; returns the selected label or "". */
    confirmChoice(title: string, message: string, options: ConfirmChoiceOptions): Promise<string>;
    /** Publish the number of dirty documents so exit can ask before quitting. */
    setUnsavedCount(count: number): Promise<void>;
    /** Resume an exit vetoed for dirty documents. */
    approveQuit(): Promise<void>;
    /** Cancel a pending dirty-document exit prompt. */
    cancelQuit(): Promise<void>;
  };
}

/** Side of a Git comparison: baseline object, index, disk, or a commit ref. */
export type GitTextSide = "head" | "index" | "worktree" | "commit";

/** Baseline text returned by the backend; null text means file absent there. */
export interface GitTextResult {
  inRepo: boolean;
  repoRoot: string;
  text: string | null;
  label: string;
  reason: string;
}

/** A commit in the file history used by the comparison picker. */
export interface GitCommit {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
  body: string;
}

/** One working-tree entry in the repository status. */
export interface GitChange {
  path: string;
  origPath?: string;
  kind: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
  submodule: boolean;
  indexStatus: string;
  worktreeStatus: string;
}

/** A repository discovered in the workspace; submodules carry a parent path. */
export interface GitRepo {
  path: string;
  name: string;
  submodule: boolean;
  parent?: string;
}

/** A configured remote; url is the fetch address. */
export interface GitRemote {
  name: string;
  url: string;
}

/** Full repository state shown in the source control panel. */
export interface GitSnapshot {
  inRepo: boolean;
  root: string;
  branch: string;
  detached: boolean;
  upstream: string;
  ahead: number;
  behind: number;
  remotes: GitRemote[];
  branches: string[];
  remoteBranches: string[];
  defaultBranch: string;
  operation: string;
  changes: GitChange[];
}

/** Request for a workspace file/content search. */
export interface WorkspaceSearchRequest {
  /** Folders to search; empty means all workspace roots. */
  roots: string[];
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
  namesOnly: boolean;
  contentOnly: boolean;
}

/** One line-level content match; column and length are rune offsets. */
export interface WorkspaceSearchMatch {
  line: number;
  column: number;
  length: number;
  text: string;
}

/** One file in a workspace search result. */
export interface WorkspaceSearchHit {
  path: string;
  nameHit: boolean;
  matches: WorkspaceSearchMatch[];
}

/** Batched workspace search response. */
export interface WorkspaceSearchResult {
  hits: WorkspaceSearchHit[];
  truncated: boolean;
}

/** Commit search criteria; each enabled field is combined with AND by git log. */
export interface GitLogFilter {
  author: string;
  authorOn: boolean;
  message: string;
  messageOn: boolean;
  since: string;
  sinceOn: boolean;
  until: string;
  untilOn: boolean;
  commitId: string;
  commitIdOn: boolean;
  caseSensitive: boolean;
}

/** A commit in the repository history. */
export interface GitRepoCommit {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
  committerDate?: string;
  committerName?: string;
  body?: string;
}

/** One changed file in a commit with its change type (A/M/D/R/C/T). */
export interface GitCommitFile {
  path: string;
  status: string;
}

/** A single commit with its full message and changed files. */
export interface GitCommitDetail {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
  body: string;
  rawMessage: string;
  files: string[];
  fileChanges: GitCommitFile[];
}

/** Options for an in-app dialog with custom button labels. */
export interface ConfirmChoiceOptions {
  buttons: string[];
  /** Defaults to the last (cancel) button. */
  defaultButton?: string;
  /** Semantic icon; defaults to question. */
  tone?: ConfirmTone;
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

/** Image import request; data is encoded as base64 for the Wails binding. */
export interface SaveImageRequest {
  documentPath: string;
  data: Uint8Array;
  mime: string;
  fileName?: string;
}

/** Document-relative path of a stored image, with POSIX separators. */
export interface SaveImageResult {
  path: string;
}

/** Encode bytes to base64 without relying on Node buffers. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Loopback HTTP session for an HTML preview iframe. */
export interface HtmlPreviewSession {
  id: string;
  url: string;
}

/** Markdown text plus the metadata needed to write it back unchanged. */
export interface MarkdownDocument {
  content: string;
  hash: string;
  eol: string;
  bom: boolean;
  encoding: string;
  readOnly: boolean;
  size: number;
  modifiedAt: number;
}

/** Request payload for a base-hash checked Markdown write. */
export interface WriteTextRequest {
  path: string;
  content: string;
  baseHash: string;
  /** "lf" or "crlf"; empty keeps the file's existing ending. */
  eol: string;
}

/** On-disk state after a successful write. */
export interface WriteResult {
  hash: string;
  size: number;
  modifiedAt: number;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isDir: boolean;
  isEditable: boolean;
}

export interface DroppedPath {
  path: string;
  isDir: boolean;
  isEditable: boolean;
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
      selectGitExecutable() {
        return goMain.SelectGitExecutable();
      },
      readText(path) {
        return goMain.ReadTextFile(path);
      },
      readDocument(path) {
        return goMain.ReadMarkdownDocument(path);
      },
      writeText(request) {
        return goMain.WriteMarkdownDocument(
          request.path,
          request.content,
          request.baseHash,
          request.eol,
        );
      },
      createDocument(path) {
        return goMain.CreateDocument(path);
      },
      rename(path, newName) {
        return goMain.RenamePath(path, newName);
      },
      readImage(path) {
        return goMain.ReadImageFile(path);
      },
      readBase64(path) {
        return goMain.ReadBase64(path);
      },
      saveImage(request) {
        return goMain.SaveImage(
          request.documentPath,
          request.mime,
          bytesToBase64(request.data),
        );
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
      watchWorkspace(paths) {
        return goMain.WatchWorkspace(paths);
      },
      unwatchWorkspace(watchId) {
        return goMain.UnwatchWorkspace(watchId);
      },
      searchWorkspace(request, workspacePaths) {
        return goMain.SearchWorkspace(request, workspacePaths);
      },
    },
    export: {
      saveAs(defaultDir, defaultName, extension, filterName) {
        return goMain.SaveExportFileDialog(defaultDir, defaultName, extension, filterName);
      },
      async writeHtml(path, html) {
        await goMain.WriteExportFile(path, html);
      },
      async pdf(html, path, bookmarks) {
        await goMain.ExportPdf(html, path, bookmarks);
      },
    },
    html: {
      openSession(path, content) {
        return goMain.OpenHtmlPreview(path, content);
      },
      updateSession(id, content) {
        return goMain.UpdateHtmlPreview(id, content);
      },
      closeSession(id) {
        return goMain.CloseHtmlPreview(id);
      },
    },
    git: {
      async text(path, side, ref) {
        const result = await goMain.GitText(path, side, ref ?? "");
        return {
          inRepo: result.inRepo,
          repoRoot: result.repoRoot,
          text: result.text ?? null,
          label: result.label,
          reason: result.reason,
        };
      },
      resolveRef(path, ref) {
        return goMain.GitResolveRef(path, ref);
      },
      fileLog(path, limit, skip) {
        return goMain.GitFileLog(path, limit, skip);
      },
      snapshot(path) {
        return goMain.GitSnapshot(path);
      },
      stage(root, paths) {
        return goMain.GitStage(root, paths);
      },
      unstage(root, paths) {
        return goMain.GitUnstage(root, paths);
      },
      commit(root, message, amend) {
        return goMain.GitCommit(root, message, amend);
      },
      pull(root, strategy) {
        return goMain.GitPull(root, strategy);
      },
      push(root, setUpstream, force) {
        return goMain.GitPush(root, setUpstream, force);
      },
      log(root, limit, skip) {
        return goMain.GitLog(root, limit, skip);
      },
      logFiltered(root, limit, skip, filter) {
        return goMain.GitLogFiltered(root, limit, skip, filter);
      },
      commitDetail(root, hash) {
        return goMain.GitCommitDetail(root, hash);
      },
      repos(paths) {
        return goMain.GitRepos(paths);
      },
      checkout(root, ref) {
        return goMain.GitCheckout(root, ref);
      },
      createBranch(root, name, startPoint) {
        return goMain.GitCreateBranch(root, name, startPoint);
      },
      abort(root) {
        return goMain.GitAbort(root);
      },
      continue(root) {
        return goMain.GitContinue(root);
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
      async revealInFileManager(path) {
        await goMain.RevealInFileManager(path);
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
        const confirmLabel = t("确定");
        const choice = await confirmStore.ask({
          title,
          message,
          buttons: [confirmLabel, t("取消")],
          defaultButton: t("取消"),
          tone: "question",
        });
        return choice === confirmLabel;
      },
      async confirmChoice(title, message, options) {
        const fallback = options.buttons[options.buttons.length - 1] ?? "";
        return confirmStore.ask({
          title,
          message,
          buttons: options.buttons,
          defaultButton: options.defaultButton ?? fallback,
          tone: options.tone ?? "question",
        });
      },
      async setUnsavedCount(count) {
        await goMain.SetUnsavedCount(count);
      },
      async approveQuit() {
        await goMain.ApproveQuit();
      },
      async cancelQuit() {
        await goMain.CancelQuit();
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