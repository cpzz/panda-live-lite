import { useEffect, useRef, useState } from "react";
import type { GitTextResult, GitTextSide, PandaBridge } from "../shared/bridge";
import {
  buildAlignedRows,
  computeLineDiff,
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
  message: string | null;
}

const OFF_STATE: GitDiffViewState = {
  status: "off",
  label: "",
  oldText: "",
  newText: "",
  diff: null,
  rows: [],
  message: null,
};

const MAX_DIFF_CHARS = 2 * 1024 * 1024;
const REFRESH_DELAY_MS = 400;

/** Resolve the effective baseline from settings and the buffer dirty state. */
export function resolveBaseline(settings: GitSettings, dirty: boolean): DiffSelection {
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
      return dirty ? { side: "head", ref: "" } : { side: "commit", ref: "HEAD~1" };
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

/**
 * Fetch the baseline via the bridge and compute the diff in the renderer.
 * The new side is always the editor buffer, so unsaved edits are compared.
 */
export function useGitDiff({
  bridge,
  path,
  content,
  dirty,
  enabled,
  selection,
  flags,
  settings,
}: {
  bridge: PandaBridge;
  path: string;
  content: string;
  dirty: boolean;
  enabled: boolean;
  selection: DiffSelection | null;
  flags: DiffFlags;
  settings: GitSettings;
}): GitDiffViewState {
  const [state, setState] = useState<GitDiffViewState>(OFF_STATE);
  const generationRef = useRef(0);
  const baselineCacheRef = useRef(new Map<string, GitTextResult>());
  const effective = selection ?? resolveBaseline(settings, dirty);
  const side = effective.side;
  const ref = effective.ref;
  const label = baselineLabel(effective);

  useEffect(() => {
    if (!enabled || !path) {
      generationRef.current += 1;
      setState(OFF_STATE);
      return;
    }
    const generation = ++generationRef.current;
    setState((current) => ({ ...current, status: "loading", label }));
    if (content.length > MAX_DIFF_CHARS) {
      setState({
        ...OFF_STATE,
        status: "error",
        message: "文件超过 2 MB，已跳过差异对比",
      });
      return;
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        const readBaseline = async (selection: DiffSelection): Promise<GitTextResult> => {
          const key = baselineCacheKey(path, selection);
          const cached = baselineCacheRef.current.get(key);
          if (cached) return cached;
          const result = await bridge.git.text(path, selection.side, selection.ref || undefined);
          baselineCacheRef.current.set(key, result);
          return result;
        };
        let resolved: DiffSelection = { side, ref };
        try {
          let result = await readBaseline(resolved);
          if (generation !== generationRef.current) return;
          if (!result.inRepo) {
            setState({ ...OFF_STATE, status: "error", message: "当前文件不在 Git 仓库中" });
            return;
          }
          // Initial commit has no HEAD~1: fall back to HEAD.
          if (result.reason === "invalid-ref" && resolved.ref === "HEAD~1") {
            resolved = { side: "head", ref: "" };
            result = await readBaseline(resolved);
            if (generation !== generationRef.current) return;
          }
          if (result.reason === "invalid-ref") {
            setState({ ...OFF_STATE, status: "error", message: `无法解析提交：${resolved.ref}` });
            return;
          }
          if (result.reason === "lfs") {
            setState({ ...OFF_STATE, status: "error", message: "LFS 指针文件不支持差异对比" });
            return;
          }
          const oldText = result.text ?? "";
          const diff = computeLineDiff(oldText, content, flags);
          const rows = buildAlignedRows(oldText, content, diff);
          const notices: string[] = [];
          if (result.reason === "no-head" || result.reason === "untracked" || result.reason === "blob-missing") {
            notices.push("基线中不存在该文件：按全文新增展示");
          }
          if (diff.wordDiffSkipped) notices.push("文件较大：仅显示块级差异");
          setState({
            status: "ready",
            label: baselineLabel(resolved),
            oldText,
            newText: content,
            diff,
            rows,
            message: notices.length > 0 ? notices.join("；") : null,
          });
        } catch (error) {
          if (generation !== generationRef.current) return;
          const raw = error instanceof Error ? error.message : String(error);
          const message = raw.startsWith("E_GIT_") ? raw.slice(raw.indexOf(":") + 1).trim() : raw;
          setState({ ...OFF_STATE, status: "error", message });
        }
      })();
    }, REFRESH_DELAY_MS);

    return () => {
      generationRef.current += 1;
      window.clearTimeout(timer);
    };
  }, [bridge, path, content, enabled, side, ref, label, flags.ignoreWhitespace, flags.ignoreBlankLines, flags.ignoreCrAtEol]);

  return enabled ? state : OFF_STATE;
}
