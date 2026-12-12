import { useEffect, useRef, useState } from "react";
import type { GitTextResult, GitTextSide, PandaBridge } from "../shared/bridge";
import {
  buildAlignedRows,
  computeLineDiff,
  textsEquivalentForDiff,
  type AlignedRow,
  type DiffFlags,
  type LineDiff,
} from "../shared/diff";
import { isMarkdownPath } from "../shared/languages";
import type { GitSettings } from "../shared/settings";

/** Git object, index, disk file, or the in-memory editor buffer. */
export type DiffSource = GitTextSide | "buffer";

/** Which source is shown on one side of the comparison. */
export interface DiffSelection {
  side: DiffSource;
  ref: string;
  /** Display name for a resolved ref, e.g. the file's previous commit. */
  label?: string;
}

export type GitDiffViewMode = "unified" | "split" | "rendered";

/** First diff view for a document: rendered preview for Markdown, split otherwise. */
export function initialDiffViewForPath(path: string): GitDiffViewMode {
  return isMarkdownPath(path) ? "rendered" : "split";
}

/** Per-document diff controls. Null selects the side-specific automatic mode. */
export interface DocDiffState {
  enabled: boolean;
  left: DiffSelection | null;
  right: DiffSelection | null;
  /** Explicit per-document override; null follows settings.git.flags. */
  flags?: DiffFlags | null;
  view?: GitDiffViewMode;
}

export type GitDiffStatus = "off" | "loading" | "ready" | "error";

export interface GitDiffViewState {
  status: GitDiffStatus;
  label: string;
  /** Resolved sources, including automatic selections. */
  leftSelection: DiffSelection;
  rightSelection: DiffSelection;
  /** Pane labels including short hashes where available. */
  oldLabel: string;
  newLabel: string;
  oldText: string;
  newText: string;
  diff: LineDiff | null;
  rows: AlignedRow[];
  oldHash: string;
  newHash: string;
  message: string | null;
}

export const DEFAULT_LEFT_SELECTION: DiffSelection = { side: "head", ref: "" };
export const DEFAULT_RIGHT_SELECTION: DiffSelection = { side: "worktree", ref: "" };
const HEAD = DEFAULT_LEFT_SELECTION;
const BUFFER: DiffSelection = { side: "buffer", ref: "" };

const OFF_STATE: GitDiffViewState = {
  status: "off",
  label: "",
  leftSelection: HEAD,
  rightSelection: DEFAULT_RIGHT_SELECTION,
  oldLabel: "",
  newLabel: "",
  oldText: "",
  newText: "",
  diff: null,
  rows: [],
  oldHash: "",
  newHash: "",
  message: null,
};

const MAX_DIFF_CHARS = 2 * 1024 * 1024;
const REFRESH_DELAY_MS = 400;

/** Resolve the starting baseline from settings; HEAD shortcuts use file history. */
export function resolveBaseline(settings: GitSettings): DiffSelection {
  switch (settings.baseline) {
    case "head":
      return { side: "head", ref: "" };
    case "previous":
      return { side: "commit", ref: "HEAD~1" };
    case "index":
      return { side: "index", ref: "" };
    case "commit":
      return { side: "commit", ref: settings.ref };
    case "auto":
    default:
      return { side: "head", ref: "" };
  }
}

export function baselineKey(selection: DiffSelection): string {
  return `${selection.side}\u0000${selection.ref}`;
}

/** The work tree includes staged and unstaged changes; buffer/index menu items map to it. */
export function normalizeSelection(selection: DiffSelection): DiffSelection {
  return selection.side === "index" || selection.side === "buffer"
    ? DEFAULT_RIGHT_SELECTION
    : selection;
}

/** Resolve a file-history shortcut to the commit at that position. */
export async function resolveFileCommit(
  bridge: PandaBridge,
  path: string,
  index: number,
  label: string,
): Promise<DiffSelection | null> {
  const commits = await bridge.git.fileLog(path, index + 1, 0);
  const commit = commits[index];
  return commit ? { side: "commit", ref: commit.hash, label } : null;
}

/** HEAD/HEAD~1 label the latest and previous commits that changed this file. */
export function resolveFileLatest(bridge: PandaBridge, path: string): Promise<DiffSelection | null> {
  return resolveFileCommit(bridge, path, 0, "HEAD");
}

export function resolveFilePrevious(bridge: PandaBridge, path: string): Promise<DiffSelection | null> {
  return resolveFileCommit(bridge, path, 1, "HEAD~1");
}

async function resolveSelection(
  bridge: PandaBridge,
  path: string,
  selection: DiffSelection,
): Promise<DiffSelection> {
  const normalized = normalizeSelection(selection);
  if (normalized.side === "head") {
    try {
      return (await resolveFileLatest(bridge, path)) ?? HEAD;
    } catch {
      return HEAD;
    }
  }
  if (normalized.side === "commit" && normalized.ref === "HEAD~1") {
    try {
      return (await resolveFilePrevious(bridge, path)) ?? HEAD;
    } catch {
      return HEAD;
    }
  }
  return normalized;
}

function cacheKey(path: string, selection: DiffSelection): string {
  return `${path}\u0000${baselineKey(selection)}`;
}

function baselineLabel(selection: DiffSelection): string {
  if (selection.label) return selection.label;
  if (selection.side === "commit") return selection.ref || "HEAD";
  if (selection.side === "worktree" || selection.side === "index") return "工作区";
  if (selection.side === "buffer") return "当前缓冲区";
  return "HEAD";
}

function hashRef(selection: DiffSelection): string | null {
  if (selection.side === "head") return "HEAD";
  if (selection.side === "commit") return selection.ref || "HEAD";
  return null;
}

function paneLabel(label: string, hash: string): string {
  return hash ? `${label} · ${hash}` : label;
}

function missingBaselineReason(result: GitTextResult): boolean {
  return result.reason === "no-head" || result.reason === "blob-missing";
}

/**
 * Compare two independently selected sources. Automatic left follows settings;
 * automatic right uses the editor buffer when it differs from HEAD, otherwise HEAD.
 */
export function useGitDiff({
  bridge,
  path,
  content,
  enabled,
  leftSelection,
  rightSelection,
  flags,
  settings,
}: {
  bridge: PandaBridge;
  path: string;
  content: string;
  enabled: boolean;
  leftSelection: DiffSelection | null;
  rightSelection: DiffSelection | null;
  flags: DiffFlags;
  settings: GitSettings;
}): GitDiffViewState {
  const [state, setState] = useState<GitDiffViewState>(OFF_STATE);
  const cacheRef = useRef(new Map<string, GitTextResult>());
  const hashCacheRef = useRef(new Map<string, string>());
  const lastInputRef = useRef("");
  const leftAuto = leftSelection === null;
  const rightAuto = rightSelection === null;
  const left = normalizeSelection(leftSelection ?? HEAD);
  const right = normalizeSelection(rightSelection ?? DEFAULT_RIGHT_SELECTION);

  useEffect(() => {
    if (!enabled || !path) {
      setState(OFF_STATE);
      return;
    }
    let disposed = false;
    const cache = cacheRef.current;
    const inputKey = [
      path,
      baselineKey(left),
      baselineKey(right),
      content.length > MAX_DIFF_CHARS ? "too-large" : "ok",
      flags.ignoreWhitespace ? "1" : "0",
      flags.ignoreBlankLines ? "1" : "0",
      flags.ignoreCrAtEol ? "1" : "0",
    ].join("\u0000");
    const delay = inputKey === lastInputRef.current ? REFRESH_DELAY_MS : 0;
    lastInputRef.current = inputKey;
    setState((current) => ({ ...current, status: "loading" }));

    const timer = window.setTimeout(() => {
      void (async () => {
        const stale = (): boolean => disposed;
        const readGit = async (target: DiffSelection): Promise<GitTextResult> => {
          if (target.side === "buffer") {
            return { inRepo: true, repoRoot: "", text: content, label: "当前缓冲区", reason: "" };
          }
          const key = cacheKey(path, target);
          const cached = cache.get(key);
          if (cached) return cached;
          const result = await bridge.git.text(path, target.side, target.ref || undefined);
          cache.set(key, result);
          return result;
        };
        const readCommitHash = async (ref: string): Promise<string> => {
          const key = `${path}\u0000${ref}`;
          const cached = hashCacheRef.current.get(key);
          if (cached !== undefined) return cached;
          const hash = (await bridge.git.resolveRef(path, ref).catch(() => "")).trim();
          const shortHash = hash.length > 7 ? hash.slice(0, 7) : hash;
          hashCacheRef.current.set(key, shortHash);
          return shortHash;
        };
        const resolveSide = async (
          target: DiffSelection,
          source: "left" | "right",
        ): Promise<{ selection: DiffSelection; result: GitTextResult }> => {
          let resolved = target;
          let result = await readGit(resolved);
          if (stale()) return { selection: resolved, result };
          if (result.reason === "invalid-ref" && resolved.ref === "HEAD~1") {
            resolved = HEAD;
            result = await readGit(resolved);
            if (stale()) return { selection: resolved, result };
          }
          if (result.reason === "invalid-ref") {
            throw new Error(`无法解析提交：${resolved.ref}（${source === "left" ? "左" : "右"}侧）`);
          }
          if (result.reason === "lfs") {
            throw new Error("LFS 指针文件不支持差异对比");
          }
          return { selection: resolved, result };
        };

        try {
          if (content.length > MAX_DIFF_CHARS) {
            setState({
              ...OFF_STATE,
              status: "error",
              message: "文件超过 2 MB，已跳过差异计算",
            });
            return;
          }
          const latest = await resolveSelection(bridge, path, HEAD);
          const latestResult = await readGit(latest);
          if (stale()) return;
          if (!latestResult.inRepo) {
            setState({ ...OFF_STATE, status: "error", message: "当前文件不在 Git 仓库中" });
            return;
          }

          let autoLeft = latest;
          let autoRight = DEFAULT_RIGHT_SELECTION;
          if (leftAuto || rightAuto) {
            const worktreeResult = await readGit(DEFAULT_RIGHT_SELECTION);
            if (stale()) return;
            const clean = textsEquivalentForDiff(
              latestResult.text ?? "",
              worktreeResult.text ?? "",
              flags,
            );
            if (clean) {
              autoLeft = await resolveSelection(bridge, path, { side: "commit", ref: "HEAD~1" });
              autoRight = latest;
            }
          }
          if (stale()) return;

          const [leftTargetRequest, rightTargetRequest] = await Promise.all([
            resolveSelection(bridge, path, leftAuto ? autoLeft : left),
            resolveSelection(bridge, path, rightAuto ? autoRight : right),
          ]);
          if (stale()) return;
          const leftResolved = await resolveSide(leftTargetRequest, "left");
          if (stale()) return;
          const leftTarget = leftResolved.selection;
          const leftResult = leftResolved.result;
          const rightResolved = await resolveSide(rightTargetRequest, "right");
          if (stale()) return;

          const notices = new Set<string>();
          if (missingBaselineReason(leftResult)) notices.add("基线中不存在该文件：按全文新增展示");
          if (missingBaselineReason(rightResolved.result)) notices.add("基线中不存在该文件：按全文新增展示");

          const oldText = leftResult.text ?? "";
          const newText = rightResolved.result.text ?? "";
          const diff = computeLineDiff(oldText, newText, flags);
          if (diff.wordDiffSkipped) notices.add("文件较大：仅显示块级差异");
          const rows = buildAlignedRows(oldText, newText, diff);
          const leftRef = hashRef(leftTarget);
          const rightRef = hashRef(rightResolved.selection);
          const [leftHash, rightHash] = await Promise.all([
            leftRef ? readCommitHash(leftRef) : Promise.resolve(""),
            rightRef ? readCommitHash(rightRef) : Promise.resolve(""),
          ]);
          if (stale()) return;
          const leftBaseLabel = baselineLabel(leftTarget);
          const rightBaseLabel = baselineLabel(rightResolved.selection);
          setState({
            status: "ready",
            label: leftBaseLabel,
            leftSelection: leftTarget,
            rightSelection: rightResolved.selection,
            oldLabel: paneLabel(leftBaseLabel, leftHash),
            newLabel: paneLabel(rightBaseLabel, rightHash),
            oldText,
            newText,
            diff,
            rows,
            oldHash: leftHash,
            newHash: rightHash,
            message: notices.size > 0 ? [...notices].join("；") : null,
          });
        } catch (error) {
          if (stale()) return;
          const raw = error instanceof Error ? error.message : String(error);
          const message = raw.startsWith("E_GIT_") ? raw.slice(raw.indexOf(":") + 1).trim() : raw;
          setState({ ...OFF_STATE, status: "error", message });
        }
      })();
    }, delay);

    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [
    bridge,
    path,
    content,
    enabled,
    leftAuto,
    left.side,
    left.ref,
    rightAuto,
    right.side,
    right.ref,
    flags.ignoreWhitespace,
    flags.ignoreBlankLines,
    flags.ignoreCrAtEol,
  ]);

  return enabled ? state : OFF_STATE;
}
