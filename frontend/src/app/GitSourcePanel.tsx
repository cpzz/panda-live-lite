import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import type {
  GitCommitDetail,
  GitRepoCommit,
  GitSnapshot,
  PandaBridge,
} from "../shared/bridge";
import { joinDocumentPath } from "../utils/paths";
import { Icon } from "./icons";

const COMMIT_PAGE_SIZE = 50;

interface GitSourcePanelProps {
  bridge: PandaBridge;
  /** Path used to discover the repository (the active document or workspace root). */
  path: string;
  /** Bumped by the host after a save so the panel reloads its snapshot. */
  refreshToken: number;
  onOpenFile(path: string): void;
  onNotice(kind: "info" | "error", message: string): void;
}

interface PanelState {
  snapshot: GitSnapshot | null;
  commits: GitRepoCommit[];
  detail: GitCommitDetail | null;
  loading: boolean;
  busy: string;
  error: string;
}

const INITIAL_STATE: PanelState = {
  snapshot: null,
  commits: [],
  detail: null,
  loading: false,
  busy: "",
  error: "",
};

/** Describe a Git error code with a localized, actionable message. */
function describeGitError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.startsWith("E_GIT_MISSING:")) return t("未找到 Git 命令，请在设置中指定 Git 路径");
  if (message.startsWith("E_GIT_TIMEOUT:")) return t("Git 命令超时，请稍后重试");
  if (message.startsWith("E_GIT_NOT_REPO:")) return t("当前工作区不是 Git 仓库");
  if (message.startsWith("E_GIT_TOO_LARGE:")) return t("Git 输出超过大小上限");
  return message.replace(/^E_GIT_[A-Z_]+:\s*/u, "");
}

/**
 * Source control panel: repository status, staging, commit/amend, pull/push
 * and commit history. Lite keeps a single flat panel with two views instead
 * of panda-live's compare/branches sub-tabs.
 */
export function GitSourcePanel({
  bridge,
  path,
  refreshToken,
  onOpenFile,
  onNotice,
}: GitSourcePanelProps) {
  const [state, setState] = useState<PanelState>(INITIAL_STATE);
  const [tab, setTab] = useState<"changes" | "history">("changes");
  const [message, setMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const loadToken = useRef(0);

  const patch = useCallback((next: Partial<PanelState>): void => {
    setState((previous) => ({ ...previous, ...next }));
  }, []);

  const load = useCallback(async (): Promise<void> => {
    if (!path) return;
    const token = ++loadToken.current;
    patch({ loading: true, error: "" });
    try {
      const snapshot = await bridge.git.snapshot(path);
      const commits = snapshot.inRepo && snapshot.root
        ? await bridge.git.log(snapshot.root, COMMIT_PAGE_SIZE, 0)
        : [];
      if (token !== loadToken.current) return;
      patch({ snapshot, commits, loading: false });
    } catch (error) {
      if (token !== loadToken.current) return;
      patch({ loading: false, error: describeGitError(error) });
    }
  }, [bridge, path, patch]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const root = state.snapshot?.inRepo ? state.snapshot.root : "";
  const busy = Boolean(state.busy);

  const runGitAction = useCallback(
    async (label: string, action: () => Promise<void>, reload = true): Promise<void> => {
      if (busy) return;
      patch({ busy: label, error: "" });
      try {
        await action();
        if (reload) await load();
      } catch (error) {
        patch({ error: describeGitError(error) });
        onNotice("error", describeGitError(error));
      } finally {
        patch({ busy: "" });
      }
    },
    [busy, load, patch, onNotice],
  );

  const stage = useCallback(
    (paths: string[]) =>
      runGitAction(t("暂存中"), async () => {
        await bridge.git.stage(root, paths);
      }),
    [bridge, root, runGitAction],
  );

  const unstage = useCallback(
    (paths: string[]) =>
      runGitAction(t("取消暂存"), async () => {
        await bridge.git.unstage(root, paths);
      }),
    [bridge, root, runGitAction],
  );

  const commit = useCallback(() => {
    const trimmed = message.trim();
    if (!trimmed || !root) return;
    void runGitAction(t("提交中…"), async () => {
      await bridge.git.commit(root, trimmed, amend);
      setMessage("");
      setAmend(false);
    });
  }, [bridge, root, message, amend, runGitAction]);

  const pull = useCallback(() => {
    void runGitAction(t("正在拉取"), async () => {
      await bridge.git.pull(root, "merge");
      onNotice("info", t("拉取完成"));
    });
  }, [bridge, root, runGitAction, onNotice]);

  const push = useCallback(() => {
    void runGitAction(t("正在推送"), async () => {
      const snapshot = await bridge.git.snapshot(path);
      const setUpstream = Boolean(snapshot.inRepo && !snapshot.upstream);
      await bridge.git.push(root, setUpstream, false);
      onNotice("info", t("推送完成"));
    });
  }, [bridge, root, path, runGitAction, onNotice]);

  const openDetail = useCallback(
    (hash: string) => {
      if (!root) return;
      void runGitAction("", async () => {
        const detail = await bridge.git.commitDetail(root, hash);
        patch({ detail });
      }, false);
    },
    [bridge, root, runGitAction, patch],
  );

  const staged = useMemo(
    () => state.snapshot?.changes.filter((change) => change.staged) ?? [],
    [state.snapshot],
  );
  const unstaged = useMemo(
    () => state.snapshot?.changes.filter((change) => !change.staged) ?? [],
    [state.snapshot],
  );
  const canCommit = Boolean(root && staged.length > 0 && message.trim() && !busy);
  const canRemote = Boolean(root && !state.snapshot?.detached && !busy);
  const hasRemotes = Boolean(state.snapshot?.remotes.length);

  const renderChangeRow = (change: GitSnapshot["changes"][number], isStaged: boolean) => (
    <li className="git-source-row" key={`${change.path}:${isStaged}`}>
      <button
        type="button"
        className="git-source-row-name"
        title={change.origPath ? `${change.origPath} → ${change.path}` : change.path}
        onClick={() => onOpenFile(joinDocumentPath(root, change.path))}
      >
        <Icon name={change.kind === "untracked" ? "plus" : change.kind === "deleted" ? "trash" : "file"} size={13} />
        <span>{change.path}</span>
      </button>
      <button
        type="button"
        className="git-source-row-action"
        aria-label={isStaged ? t("取消暂存") : t("暂存")}
        title={isStaged ? t("取消暂存") : t("暂存")}
        disabled={busy}
        onClick={() => (isStaged ? unstage([change.path]) : stage([change.path]))}
      >
        <Icon name={isStaged ? "restore" : "plus"} size={13} />
      </button>
    </li>
  );

  if (state.loading && !state.snapshot) {
    return <div className="git-source-panel"><p className="placeholder">{t("读取 Git 状态…")}</p></div>;
  }

  if (!state.snapshot?.inRepo) {
    return (
      <div className="git-source-panel">
        <p className="placeholder">{t("当前工作区不是 Git 仓库")}</p>
        {state.error && <p className="sidebar-error">{state.error}</p>}
      </div>
    );
  }

  return (
    <div className="git-source-panel">
      <div className="git-source-head">
        <div className="git-source-repo" title={`${root} · ${state.snapshot.branch || t("无分支")}`}>
          <Icon name="code" size={14} />
          <span>{state.snapshot.branch || t("无分支")}</span>
          {state.snapshot.ahead > 0 && <span className="git-source-count">↑{state.snapshot.ahead}</span>}
          {state.snapshot.behind > 0 && <span className="git-source-count">↓{state.snapshot.behind}</span>}
        </div>
        <div className="git-source-actions">
          <button
            type="button"
            className="git-tool-button"
            aria-label={t("拉取")}
            title={t("拉取")}
            disabled={!canRemote || !hasRemotes}
            onClick={pull}
          >
            <Icon name="refresh" size={14} />
          </button>
          <button
            type="button"
            className="git-tool-button"
            aria-label={t("推送")}
            title={t("推送")}
            disabled={!canRemote || !hasRemotes}
            onClick={push}
          >
            <Icon name="shield" size={14} />
          </button>
          <button
            type="button"
            className="git-tool-button"
            aria-label={t("刷新历史")}
            title={t("刷新历史")}
            disabled={busy}
            onClick={() => void load()}
          >
            <Icon name="search" size={14} />
          </button>
        </div>
      </div>

      {state.error && <p className="sidebar-error">{state.error}</p>}

      <div className="git-source-tabs" role="tablist" aria-label={t("Git 视图")}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "changes"}
          className={tab === "changes" ? "sidebar-tab active" : "sidebar-tab"}
          onClick={() => setTab("changes")}
        >
          {t("更改")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          className={tab === "history" ? "sidebar-tab active" : "sidebar-tab"}
          onClick={() => setTab("history")}
        >
          {t("历史")}
        </button>
      </div>

      {tab === "changes" ? (
        <div className="git-source-body">
          <div className="git-source-commit">
            <textarea
              className="git-source-message"
              rows={3}
              aria-label={t("提交信息")}
              placeholder={t("提交信息（第一行为标题）")}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && canCommit) {
                  event.preventDefault();
                  commit();
                }
              }}
            />
            <div className="git-source-commit-actions">
              <label className="git-source-amend">
                <input
                  type="checkbox"
                  checked={amend}
                  disabled={state.commits.length === 0 || busy}
                  onChange={(event) => setAmend(event.target.checked)}
                />
                <span>{t("修订上次提交")}</span>
              </label>
              <button
                type="button"
                className="dialog-button primary"
                disabled={!canCommit}
                title={canCommit ? t("提交") : t("请先暂存文件并填写提交信息")}
                onClick={commit}
              >
                {state.busy === t("提交中…") ? t("提交中…") : t("提交")}
              </button>
            </div>
          </div>

          {staged.length > 0 && (
            <section className="git-source-group">
              <h3>{t("已暂存")} ({staged.length})</h3>
              <ul>{staged.map((change) => renderChangeRow(change, true))}</ul>
            </section>
          )}
          {unstaged.length > 0 && (
            <section className="git-source-group">
              <h3>{t("未暂存")} ({unstaged.length})</h3>
              <ul>{unstaged.map((change) => renderChangeRow(change, false))}</ul>
            </section>
          )}
          {staged.length === 0 && unstaged.length === 0 && (
            <p className="placeholder git-source-clean">{t("工作区没有变更")}</p>
          )}
        </div>
      ) : (
        <div className="git-source-body">
          {state.detail ? (
            <div className="git-source-detail">
              <button type="button" className="git-source-back" onClick={() => patch({ detail: null })}>
                <Icon name="close" size={13} /> {t("返回全文")}
              </button>
              <h3>{state.detail.subject}</h3>
              <p className="git-source-detail-meta">
                {state.detail.shortHash} · {state.detail.author} · {state.detail.date}
              </p>
              {state.detail.body && <pre className="git-source-detail-body">{state.detail.body}</pre>}
              {state.detail.files.length > 0 && (
                <ul className="git-source-detail-files">
                  {state.detail.files.map((file) => <li key={file}>{file}</li>)}
                </ul>
              )}
            </div>
          ) : (
            <ul className="git-source-history">
              {state.commits.map((commit) => (
                <li key={commit.hash}>
                  <button type="button" onClick={() => openDetail(commit.hash)}>
                    <span className="git-source-hash">{commit.shortHash}</span>
                    <span className="git-source-subject">{commit.subject}</span>
                  </button>
                </li>
              ))}
              {state.commits.length === 0 && <p className="placeholder">{t("无提交")}</p>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
