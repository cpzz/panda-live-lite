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
import type { GitSettings } from "../shared/settings";

/** Which Git object is compared with the editor buffer. */
export interface DiffSelection {
  side: GitTextSide;
  ref: string;
}

export type GitDiffViewMode = "unified" | "split" | "rendered";

/** Per-document diff controls. `selection` null follows the settings baseline. */
export interface DocDiffState {
  enabled: boolean;
  selection: DiffSelection | null;
  /** Explicit per-document override; null follows settings.git.flags. */
  flags?: DiffFlags | null;
  view?: GitDiffViewMode;
}

export type GitDiffStatus = "off" | "loading" | "ready" | "error";

export interface GitDiffViewState {
  status: GitDiffStatus;
  label: string;
  oldText: string;
  newText: string;
  diff: LineDiff | null;
  rows: AlignedRow[];
  /** Short commit hashes for the split view labels; empty when unresolved. */
  oldHash: string;
  newHash: string;
  message: string | null;
}

const OFF_STATE: GitDiffViewState = {
  status: "off",
  label: "",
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

/**
 * Resolve the starting baseline from settings. Auto always starts at HEAD;
 * the effect falls back to HEAD~1 only when the buffer has no change vs HEAD.
 */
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

function baselineCacheKey(path: string, selection: DiffSelection): string {
  return `${path}\u0000${selection.side}\u0000${selection.ref}`;
}

function baselineLabel(selection: DiffSelection): string {
  if (selection.side === "commit") return selection.ref || "HEAD";
  if (selection.side === "index") return "暂存区";
  if (selection.side === "worktree") return "工作区";
  return "HEAD";
}

function missingBaselineReason(reason: string): boolean {
  return reason === "no-head" || reason === "untracked" || reason === "blob-missing";
}

/**
 * Fetch the baseline via the bridge and compute the diff in the renderer.
 * The new side is always the editor buffer, so unsaved edits are compared.
 */
export function useGitDiff({
  bridge,
  path,
  content,
  enabled,
  selection,
  flags,
  settings,
}: {
  bridge: PandaBridge;
  path: string;
  content: string;
  enabled: boolean;
  selection: DiffSelection | null;
  flags: DiffFlags;
  settings: GitSettings;
}): GitDiffViewState {
  const [state, setState] = useState<GitDiffViewState>(OFF_STATE);
  const generationRef = useRef(0);
  const baselineCacheRef = useRef(new Map<string, GitTextResult>());
  const hashCacheRef = useRef(new Map<string, string>());
  const lastInputRef = useRef("");
  const effective = selection ?? resolveBaseline(settings);
  const side = effective.side;
  const ref = effective.ref;
  const label = baselineLabel(effective);
  const auto = !selection && settings.baseline === "auto";

  useEffect(() => {
    if (!enabled || !path) {
      generationRef.current += 1;
      setState(OFF_STATE);
      return;
    }
    const generation = ++generationRef.current;
    setState((current) => ({ ...current, status: "loading" }));
    if (content.length > MAX_DIFF_CHARS) {
      setState({
        ...OFF_STATE,
        status: "error",
        message: "文件超过 2 MB，已跳过差异计算",
      });
      return;
    }

    // A tab or baseline switch must render immediately; debounce typing only.
    const inputKey = [
      path,
      side,
      ref,
      enabled ? "1" : "0",
      flags.ignoreWhitespace ? "1" : "0",
      flags.ignoreBlankLines ? "1" : "0",
      flags.ignoreCrAtEol ? "1" : "0",
    ].join("\u0000");
    const delay = inputKey === lastInputRef.current ? REFRESH_DELAY_MS : 0;
    const timer = window.setTimeout(() => {
      lastInputRef.current = inputKey;
      void (async () => {
        const readBaseline = async (target: DiffSelection): Promise<GitTextResult> => {
          const key = baselineCacheKey(path, target);
          const cached = baselineCacheRef.current.get(key);
          if (cached) return cached;
          const result = await bridge.git.text(path, target.side, target.ref || undefined);
          baselineCacheRef.current.set(key, result);
          return result;
        };
        const readCommitHash = async (targetPath: string, commitRef: string): Promise<string> => {
          const key = `${targetPath}\u0000${commitRef}`;
          const cached = hashCacheRef.current.get(key);
          if (cached) return cached;
          const hash = (await bridge.git.resolveRef(targetPath, commitRef)).trim();
          const shortHash = hash.length > 7 ? hash.slice(0, 7) : hash;
          hashCacheRef.current.set(key, shortHash);
          return shortHash;
        };
        const stale = (): boolean => generation !== generationRef.current;

        try {
          let target: DiffSelection = { side, ref };
          let result = await readBaseline(target);
          if (stale()) return;
          if (!result.inRepo) {
            setState({ ...OFF_STATE, status: "error", message: "当前文件不在 Git 仓库中" });
            return;
          }
          if (result.reason === "invalid-ref" && target.ref === "HEAD~1") {
            target = { side: "head", ref: "" };
            result = await readBaseline(target);
            if (stale()) return;
          }
          if (result.reason === "invalid-ref") {
            setState({ ...OFF_STATE, status: "error", message: `无法解析提交：${target.ref}` });
            return;
          }
          if (result.reason === "lfs") {
            setState({ ...OFF_STATE, status: "error", message: "LFS 指针文件不支持差异对比" });
            return;
          }

          const build = (oldText: string): { diff: LineDiff; rows: AlignedRow[] } => {
            const diff = computeLineDiff(oldText, content, flags);
            return { diff, rows: buildAlignedRows(oldText, content, diff) };
          };

          let oldText = result.text ?? "";
          let displayLabel = baselineLabel(target);
          const notices: string[] = [];

          // Auto only falls back to HEAD~1 when the buffer matches HEAD. The
          // equivalence check is O(n); a full diff would run twice on clean files.
          if (
            auto &&
            target.side === "head" &&
            textsEquivalentForDiff(oldText, content, flags)
          ) {
            const previous: DiffSelection = { side: "commit", ref: "HEAD~1" };
            const previousResult = await readBaseline(previous);
            if (stale()) return;
            if (previousResult.reason === "invalid-ref" || previousResult.reason === "no-head") {
              notices.push("当前提交没有父提交，已与 HEAD 比较");
            } else {
              target = previous;
              result = previousResult;
              oldText = previousResult.text ?? "";
              displayLabel = baselineLabel(target);
            }
          }
          const built = build(oldText);

          if (missingBaselineReason(result.reason)) notices.push("基线中不存在该文件：按全文新增展示");
          if (built.diff.wordDiffSkipped) notices.push("文件较大：仅显示块级差异");
          setState({
            status: "ready",
            label: displayLabel,
            oldText,
            newText: content,
            diff: built.diff,
            rows: built.rows,
            oldHash: "",
            newHash: "",
            message: notices.length > 0 ? notices.join("；") : null,
          });
          const oldHashPromise =
            target.side === "index" ? Promise.resolve("") : readCommitHash(path, target.ref || "HEAD");
          void Promise.all([oldHashPromise, readCommitHash(path, "HEAD")])
            .then(([oldHash, newHash]) => {
              if (stale()) return;
              setState((current) =>
                current.status === "ready" ? { ...current, oldHash, newHash } : current,
              );
            })
            .catch(() => {});
        } catch (error) {
          if (stale()) return;
          const raw = error instanceof Error ? error.message : String(error);
          const message = raw.startsWith("E_GIT_") ? raw.slice(raw.indexOf(":") + 1).trim() : raw;
          setState({ ...OFF_STATE, status: "error", message });
        }
      })();
    }, delay);

    return () => {
      generationRef.current += 1;
      window.clearTimeout(timer);
    };
  }, [bridge, path, content, enabled, side, ref, auto, flags.ignoreWhitespace, flags.ignoreBlankLines, flags.ignoreCrAtEol]);

  return enabled ? state : OFF_STATE;
}
