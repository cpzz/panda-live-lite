import { useEffect, useRef, useState, type FormEvent } from "react";
import { t } from "../i18n";
import type { GitBranchSource } from "../shared/settings";
import { Icon } from "./icons";

/** Strip the remote prefix from `origin/feature` to suggest `feature`. */
export function remoteBranchShortName(ref: string): string {
  const parts = ref.split("/");
  return parts.length > 1 ? parts.slice(1).join("/") : ref;
}

function isRemoteRef(ref: string, remoteBranches: string[]): boolean {
  return remoteBranches.includes(ref);
}

function useEscape(onCancel: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);
}

export interface SwitchBranchDialogProps {
  branches: string[];
  currentBranch: string;
  busy: boolean;
  onCancel(): void;
  onConfirm(branch: string): void;
}

/** Modal for switching HEAD to one of the repository's local branches. */
export function SwitchBranchDialog({
  branches,
  currentBranch,
  busy,
  onCancel,
  onConfirm,
}: SwitchBranchDialogProps) {
  const [selected, setSelected] = useState(currentBranch || branches[0] || "");
  useEscape(onCancel);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (selected && !busy) onConfirm(selected);
  };

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onCancel}>
      <form
        className="dialog git-branch-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="git-switch-branch-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}
      >
        <div className="git-branch-dialog-head">
          <Icon name="git-branch" size={16} />
          <h2 id="git-switch-branch-title">{t("切换分支")}</h2>
        </div>
        <div className="git-branch-dialog-body">
          <label className="git-branch-field">
            <span>{t("选择本地分支")}</span>
            <select
              autoFocus
              value={selected}
              disabled={busy || branches.length === 0}
              onChange={(event) => setSelected(event.target.value)}
            >
              {branches.map((branch) => (
                <option key={branch} value={branch}>{branch}</option>
              ))}
              {branches.length === 0 && <option value="">{t("无可用分支")}</option>}
            </select>
          </label>
          {branches.length === 0 && <p className="git-branch-hint">{t("无可用分支")}</p>}
        </div>
        <div className="git-branch-dialog-actions">
          <button type="button" className="dialog-button" onClick={onCancel} disabled={busy}>
            {t("取消")}
          </button>
          <button
            type="submit"
            className="dialog-button primary"
            disabled={busy || !selected}
          >
            {t("确定")}
          </button>
        </div>
      </form>
    </div>
  );
}

export interface SwitchBranchWaitDialogProps {
  branch: string;
}

/** Blocking modal shown while `git checkout` runs; closes when the command ends. */
export function SwitchBranchWaitDialog({ branch }: SwitchBranchWaitDialogProps) {
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog git-branch-dialog git-branch-wait-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-busy="true"
        aria-labelledby="git-switch-branch-wait-title"
      >
        <div className="git-branch-dialog-head">
          <Icon name="git-branch" size={16} />
          <h2 id="git-switch-branch-wait-title">{t("正在切换分支")}</h2>
        </div>
        <div className="git-branch-dialog-body">
          <div className="git-branch-wait">
            <span className="git-branch-spinner" aria-hidden="true" />
            <span>{t("正在切换到 {0}…", branch)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface CreateBranchDialogProps {
  branches: string[];
  remoteBranches: string[];
  /** Same upstream/default branch shown in the Git sidebar. */
  baseRef: string;
  currentBranch: string;
  initialSource: GitBranchSource;
  busy: boolean;
  onCancel(): void;
  onCreate(name: string, startPoint: string): void;
}

function initialStartPoint(
  source: GitBranchSource,
  branches: string[],
  remoteBranches: string[],
  baseRef: string,
  currentBranch: string,
): string {
  if (source === "remote") {
    if (isRemoteRef(baseRef, remoteBranches)) return baseRef;
    return remoteBranches[0] ?? "";
  }
  if (branches.includes(baseRef)) return baseRef;
  if (branches.includes(currentBranch)) return currentBranch;
  return branches[0] ?? "";
}

/** Modal for creating a local branch from a local or remote start point. */
export function CreateBranchDialog({
  branches,
  remoteBranches,
  baseRef,
  currentBranch,
  initialSource,
  busy,
  onCancel,
  onCreate,
}: CreateBranchDialogProps) {
  const [source, setSource] = useState<GitBranchSource>(initialSource);
  const [startPoint, setStartPoint] = useState(() =>
    initialStartPoint(initialSource, branches, remoteBranches, baseRef, currentBranch),
  );
  const [name, setName] = useState(() =>
    initialSource === "remote" ? remoteBranchShortName(startPoint) : "",
  );
  /** Whether the name input still holds an auto-filled remote short name. */
  const autoNameRef = useRef(initialSource === "remote");
  useEscape(onCancel);

  const choices = source === "remote" ? remoteBranches : branches;

  const switchSource = (next: GitBranchSource): void => {
    if (next === source) return;
    const nextStart = initialStartPoint(next, branches, remoteBranches, baseRef, currentBranch);
    setSource(next);
    setStartPoint(nextStart);
    if (next === "remote") {
      if (autoNameRef.current || name.trim() === "") {
        setName(remoteBranchShortName(nextStart));
        autoNameRef.current = true;
      }
    } else if (autoNameRef.current) {
      setName("");
      autoNameRef.current = false;
    }
  };

  const selectStartPoint = (nextStart: string): void => {
    if (source === "remote" && autoNameRef.current) {
      setName(remoteBranchShortName(nextStart));
    }
    setStartPoint(nextStart);
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !startPoint || busy) return;
    onCreate(trimmed, startPoint);
  };

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onCancel}>
      <form
        className="dialog git-branch-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="git-create-branch-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}
      >
        <div className="git-branch-dialog-head">
          <Icon name="git-branch-plus" size={16} />
          <h2 id="git-create-branch-title">{t("新建分支")}</h2>
        </div>
        <div className="git-branch-dialog-body">
          <label className="git-branch-field">
            <span>{t("新分支名")}</span>
            <input
              type="text"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder={t("输入新分支名")}
              value={name}
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value);
                autoNameRef.current = false;
              }}
            />
          </label>
          <label className="git-branch-field">
            <span>{t("起点分支")}</span>
            <select
              value={startPoint}
              disabled={busy || choices.length === 0}
              onChange={(event) => selectStartPoint(event.target.value)}
            >
              {choices.map((branch) => (
                <option key={branch} value={branch}>{branch}</option>
              ))}
              {choices.length === 0 && <option value="">{t("无可用分支")}</option>}
            </select>
          </label>
          <label className="git-branch-check">
            <input
              type="checkbox"
              checked={source === "remote"}
              disabled={busy}
              onChange={(event) => switchSource(event.target.checked ? "remote" : "local")}
            />
            <span>{t("远端分支")}</span>
          </label>
          <p className="git-branch-hint">
            {source === "remote" && startPoint
              ? t("将基于 {0} 创建并切换到新分支。", startPoint)
              : t("创建后会自动切换到新分支。")}
          </p>
        </div>
        <div className="git-branch-dialog-actions">
          <button type="button" className="dialog-button" onClick={onCancel} disabled={busy}>
            {t("取消")}
          </button>
          <button type="submit" className="dialog-button primary" disabled={busy || !name.trim() || !startPoint || choices.length === 0}>
            {t("确定")}
          </button>
        </div>
      </form>
    </div>
  );
}
