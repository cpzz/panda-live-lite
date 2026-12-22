import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { localeTag, t } from "../i18n";
import type {
  GitChange,
  GitCommitDetail,
  GitLogFilter,
  GitRepo,
  GitRepoCommit,
  GitSnapshot,
  PandaBridge,
} from "../shared/bridge";
import { confirmStore } from "../services/confirm";
import type { GitBranchSource } from "../shared/settings";
import { joinDocumentPath } from "../utils/paths";
import { CreateBranchDialog, SwitchBranchDialog, SwitchBranchWaitDialog } from "./GitBranchDialogs";
import { Icon, type IconName } from "./icons";

const DEFAULT_HISTORY_PAGE_SIZE = 50;

const EMPTY_FILTER: GitLogFilter = {
  author: "",
  authorOn: false,
  message: "",
  messageOn: false,
  since: "",
  sinceOn: false,
  until: "",
  untilOn: false,
  commitId: "",
  commitIdOn: false,
  caseSensitive: false,
};

/** Split a git date criterion into native date and time input values. */
function splitDateTime(value: string): { date: string; time: string } {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/u.exec(value.trim());
  if (!match) return { date: value.trim(), time: "" };
  return { date: match[1], time: match[2] ?? "" };
}

/** Compose native date/time inputs into the string passed to git --since/--until. */
function joinDateTime(date: string, time: string): string {
  if (!date) return "";
  return time ? `${date} ${time}:00` : date;
}

/** True when at least one enabled criterion carries a non-empty value. */
function hasActiveFilter(filter: GitLogFilter): boolean {
  return (
    (filter.authorOn && filter.author.trim() !== "") ||
    (filter.messageOn && filter.message.trim() !== "") ||
    (filter.sinceOn && filter.since.trim() !== "") ||
    (filter.untilOn && filter.until.trim() !== "") ||
    (filter.commitIdOn && filter.commitId.trim() !== "")
  );
}

interface GitSourcePanelProps {
  bridge: PandaBridge;
  /** Path used to discover the repository (active document or workspace root). */
  path: string;
  /** Workspace roots used to discover all Git folders and submodules. */
  workspacePaths: string[];
  /** Bumped by the host after a save so the panel reloads its snapshot. */
  refreshToken: number;
  /** Number of commits loaded per page, from Git settings. */
  historyPageSize: number;
  /** Default source for the new-branch dialog, from Git settings. */
  branchSource: GitBranchSource;
  /** Whether the Git sidebar tab is visible; loading is deferred until first activation. */
  active: boolean;
  onOpenFile(path: string): void;
  onNotice(kind: "info" | "error", message: string): void;
}

interface PanelState {
  repos: GitRepo[];
  selectedRepo: string;
  snapshot: GitSnapshot | null;
  commits: GitRepoCommit[];
  commitPage: number;
  hasNextPage: boolean;
  details: Record<string, GitCommitDetail>;
  loadingMore: boolean;
  loading: boolean;
  busy: string;
  error: string;
}

const INITIAL_STATE: PanelState = {
  repos: [],
  selectedRepo: "",
  snapshot: null,
  commits: [],
  commitPage: 0,
  hasNextPage: false,
  details: {},
  loadingMore: false,
  loading: false,
  busy: "",
  error: "",
};

type ChangeGroup = "untracked" | "staged" | "unstaged";

/** Describe a Git error code with a localized, actionable message. */
function describeGitError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.startsWith("E_GIT_MISSING:")) return t("未找到 Git 命令，请在设置中指定 Git 路径");
  if (message.startsWith("E_GIT_TIMEOUT:")) return t("Git 命令超时，请稍后重试");
  if (message.startsWith("E_GIT_NOT_REPO:")) return t("当前工作区不是 Git 仓库");
  if (message.startsWith("E_GIT_TOO_LARGE:")) return t("Git 输出超过大小上限");
  return message.replace(/^E_GIT_[A-Z_]+:\s*/u, "");
}

/** Split a multi-line Git error into a short summary and its detail lines. */
function parseGitError(text: string): { summary: string; details: string[] } {
  const lines = text.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return { summary: text, details: [] };
  const overwriteIndex = lines.findIndex(
    (line) =>
      line.includes("untracked working tree files would be overwritten") ||
      line.includes("local changes to the following files would be overwritten"),
  );
  if (overwriteIndex >= 0) {
    const details = lines
      .slice(overwriteIndex + 1)
      .filter((line) => !line.startsWith("Please commit") && line !== "Aborting.");
    const count = details.length;
    return {
      summary: t("切换失败：{0} 个文件会被覆盖", String(count)),
      details,
    };
  }
  return { summary: lines[0], details: lines.slice(1) };
}

/** Error banner with a compact summary and an expandable detail list. */
function GitError({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const { summary, details } = useMemo(() => parseGitError(text), [text]);
  if (details.length === 0) return <p className="sidebar-error">{summary}</p>;
  return (
    <div className="sidebar-error git-source-error">
      <button type="button" className="git-source-error-summary" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={12} />
        <span>{summary}</span>
      </button>
      {open && (
        <ul className="git-source-error-details">
          {details.map((line, index) => <li key={index}>{line}</li>)}
        </ul>
      )}
    </div>
  );
}

function formatTime(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(localeTag());
}

function commitTooltip(commit: GitRepoCommit): string {
  const lines = [commit.hash, commit.subject || commit.shortHash];
  if (commit.body?.trim()) lines.push("", commit.body.trim());
  if (commit.author) lines.push(t("作者") + ": " + commit.author);
  if (commit.committerName) lines.push(t("提交者") + ": " + commit.committerName);
  if (commit.committerDate) lines.push(t("提交时间") + ": " + formatTime(commit.committerDate));
  return lines.join("\n");
}

function changeIcon(change: GitChange): IconName {
  if (change.submodule) return "folder";
  if (change.kind === "untracked") return "plus";
  if (change.kind === "deleted") return "trash";
  if (change.kind === "conflicted") return "triangle-alert";
  return "file";
}

/** Icon for a file's change status inside a commit detail. */
function commitFileIcon(status: string): IconName {
  switch (status.toUpperCase()) {
    case "A":
      return "plus";
    case "D":
      return "trash";
    case "R":
    case "C":
      return "restore";
    case "T":
      return "file";
    default:
      return "pencil";
  }
}

interface RepoTreeNode {
  repo: GitRepo;
  children: RepoTreeNode[];
}

/** Normalize a path for prefix comparison across Windows and POSIX separators. */
function repoPathKey(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

/**
 * Build a repo hierarchy by attaching each repo to its nearest ancestor repo.
 * Walking path prefixes avoids relying on the backend `parent` field, which is
 * set only for submodules and may point at a non-repo directory.
 */
function buildRepoTree(repos: GitRepo[]): RepoTreeNode[] {
  const nodes = new Map<string, RepoTreeNode>();
  for (const repo of repos) nodes.set(repoPathKey(repo.path), { repo, children: [] });
  const roots: RepoTreeNode[] = [];
  for (const repo of repos) {
    const key = repoPathKey(repo.path);
    let parent: RepoTreeNode | undefined;
    for (let slash = key.lastIndexOf("/"); slash > 0; slash = key.lastIndexOf("/", slash - 1)) {
      const candidate = nodes.get(key.slice(0, slash));
      if (candidate) {
        parent = candidate;
        break;
      }
    }
    if (parent) parent.children.push(nodes.get(key)!);
    else roots.push(nodes.get(key)!);
  }
  return roots;
}

/** Tree-style repository picker: submodule rows nest under their parent repo. */
function RepoTreeSelect({
  repos,
  value,
  disabled,
  title,
  onChange,
}: {
  repos: GitRepo[];
  value: string;
  disabled?: boolean;
  title: string;
  onChange(path: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const tree = useMemo(() => buildRepoTree(repos), [repos]);
  const selected = repos.find((repo) => repo.path === value);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const toggle = (path: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const renderNode = (node: RepoTreeNode, depth: number): ReactNode => {
    const key = repoPathKey(node.repo.path);
    const hasChildren = node.children.length > 0;
    const isExpanded = expanded.has(key);
    const isSelected = node.repo.path === value;
    return (
      <div key={node.repo.path}>
        <div
          className={`git-source-repo-tree-row${isSelected ? " selected" : ""}`}
          style={{ paddingLeft: 6 + depth * 14 }}
        >
          {hasChildren ? (
            <button
              type="button"
              className="git-source-repo-tree-toggle"
              aria-label={isExpanded ? t("折叠") : t("展开")}
              title={isExpanded ? t("折叠") : t("展开")}
              onClick={() => toggle(key)}
            >
              <Icon name={isExpanded ? "chevron-down" : "chevron-right"} size={12} />
            </button>
          ) : (
            <span className="git-source-repo-tree-toggle-spacer" />
          )}
          <button
            type="button"
            className="git-source-repo-tree-name"
            title={node.repo.path}
            onClick={() => {
              setOpen(false);
              onChange(node.repo.path);
            }}
          >
            <Icon name={node.repo.submodule ? "git" : "folder"} size={12} />
            <span>{node.repo.name}</span>
          </button>
        </div>
        {hasChildren && isExpanded && (
          <div>{node.children.map((child) => renderNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <div className="git-source-repo-wrap" ref={wrapRef}>
      <button
        type="button"
        className="git-source-select git-source-repo-trigger"
        aria-label={t("选择仓库")}
        title={title}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((previous) => !previous)}
      >
        <span>{selected?.name ?? value}</span>
        <Icon name="chevron-down" size={11} />
      </button>
      {open && (
        <div className="git-source-repo-tree-menu">
          {tree.map((node) => renderNode(node, 0))}
        </div>
      )}
    </div>
  );
}

/** Collapsible group header with an optional batch action on the right. */
function GroupHeader({
  label,
  count,
  collapsed,
  onToggle,
  action,
}: {
  label: string;
  count: number;
  collapsed: boolean;
  onToggle(): void;
  action?: { label: string; onClick(): void };
}) {
  return (
    <div className="git-source-group-head">
      <button
        type="button"
        className="git-source-group-toggle"
        aria-expanded={!collapsed}
        onClick={onToggle}
        title={label}
      >
        <Icon name={collapsed ? "chevron-right" : "chevron-down"} size={12} />
        <span>{label}</span>
        <span className="git-source-group-count">{count}</span>
      </button>
      {action && (
        <button
          type="button"
          className="git-source-group-action"
          title={action.label}
          onClick={action.onClick}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

interface GitFilterBarProps {
  filter: GitLogFilter;
  onPatch(next: Partial<GitLogFilter>): void;
  onSearch(): void;
  onClose(): void;
  disabled: boolean;
}

/** One checkbox + input criterion row inside the commit search toolbar. */
function FilterRow({
  label,
  checked,
  value,
  placeholder,
  type = "text",
  onToggle,
  onValue,
  disabled,
}: {
  label: string;
  checked: boolean;
  value: string;
  placeholder?: string;
  type?: string;
  onToggle(on: boolean): void;
  onValue(value: string): void;
  disabled: boolean;
}) {
  return (
    <label className="git-filter-row">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onToggle(event.target.checked)}
      />
      <span className="git-filter-label">{label}</span>
      <span className="git-filter-input-wrap">
        <input
          type={type}
          className="git-filter-input"
          value={value}
          placeholder={placeholder}
          disabled={disabled || !checked}
          onChange={(event) => onValue(event.target.value)}
        />
        {value && !disabled && checked && (
          <button
            type="button"
            className="git-filter-clear"
            aria-label={t("清除 {0}", label)}
            title={t("清除")}
            onClick={(event) => {
              event.preventDefault();
              onValue("");
            }}
          >
            <Icon name="close" size={11} />
          </button>
        )}
      </span>
    </label>
  );
}

/** One checkbox + date and time inputs on a single row. */
function DateTimeRow({
  label,
  checked,
  date,
  time,
  onToggle,
  onDate,
  onTime,
  disabled,
}: {
  label: string;
  checked: boolean;
  date: string;
  time: string;
  onToggle(on: boolean): void;
  onDate(date: string): void;
  onTime(time: string): void;
  disabled: boolean;
}) {
  return (
    <label className="git-filter-row git-filter-datetime">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onToggle(event.target.checked)}
      />
      <span className="git-filter-label">{label}</span>
      <input
        type="date"
        className="git-filter-input git-filter-date"
        value={date}
        disabled={disabled || !checked}
        onChange={(event) => onDate(event.target.value)}
      />
      <input
        type="time"
        className="git-filter-input git-filter-time"
        value={time}
        disabled={disabled || !checked || !date}
        onChange={(event) => onTime(event.target.value)}
      />
    </label>
  );
}

/** Collapsible commit search toolbar; each criterion is toggled independently. */
function GitFilterBar({ filter, onPatch, onSearch, onClose, disabled }: GitFilterBarProps) {
  // Close the panel on Escape while it is mounted. A capture-phase listener
  // reaches the event before a focused input's own handlers can stop it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  const since = splitDateTime(filter.since);
  const until = splitDateTime(filter.until);

  return (
    <div className="git-filter-bar">
      <div className="git-filter-head">
        <span>{t("历史提交搜索")}</span>
        <div className="git-filter-head-actions">
          <button
            type="button"
            className="git-tool-button git-filter-search"
            aria-label={t("查找")}
            title={t("查找")}
            disabled={disabled}
            onClick={onSearch}
          >
            <Icon name="search" size={13} />
          </button>
          <span className="toolbar-divider" aria-hidden="true" />
          <button
            type="button"
            className="git-tool-button"
            aria-label={t("关闭历史提交搜索面板")}
            title={t("关闭历史提交搜索面板")}
            onClick={onClose}
          >
            <Icon name="close" size={13} />
          </button>
        </div>
      </div>
      <FilterRow
        label={t("提交者")}
        checked={filter.authorOn}
        value={filter.author}
        placeholder={t("按姓名或邮箱")}
        onToggle={(on) => onPatch({ authorOn: on })}
        onValue={(author) => onPatch({ author })}
        disabled={disabled}
      />
      <FilterRow
        label={t("关键字")}
        checked={filter.messageOn}
        value={filter.message}
        placeholder={t("提交信息关键字")}
        onToggle={(on) => onPatch({ messageOn: on })}
        onValue={(message) => onPatch({ message })}
        disabled={disabled}
      />
      <DateTimeRow
        label={t("起始时间")}
        checked={filter.sinceOn}
        date={since.date}
        time={since.time}
        onToggle={(on) => onPatch({ sinceOn: on })}
        onDate={(date) => onPatch({ since: joinDateTime(date, since.time) })}
        onTime={(time) => onPatch({ since: joinDateTime(since.date, time) })}
        disabled={disabled}
      />
      <DateTimeRow
        label={t("结束时间")}
        checked={filter.untilOn}
        date={until.date}
        time={until.time}
        onToggle={(on) => onPatch({ untilOn: on })}
        onDate={(date) => onPatch({ until: joinDateTime(date, until.time) })}
        onTime={(time) => onPatch({ until: joinDateTime(until.date, time) })}
        disabled={disabled}
      />
      <FilterRow
        label={t("提交 ID")}
        checked={filter.commitIdOn}
        value={filter.commitId}
        placeholder={t("完整或部分 commit id")}
        onToggle={(on) => onPatch({ commitIdOn: on })}
        onValue={(commitId) => onPatch({ commitId })}
        disabled={disabled}
      />
      <label className="git-filter-row git-filter-case">
        <input
          type="checkbox"
          checked={filter.caseSensitive}
          disabled={disabled}
          onChange={(event) => onPatch({ caseSensitive: event.target.checked })}
        />
        <span className="git-filter-label">{t("区分大小写")}</span>
      </label>
    </div>
  );
}

/**
 * Source control panel: repository status, staging, commit/amend, pull/push,
 * branch switching, and a tree-style commit history.
 */
export function GitSourcePanel({
  bridge,
  path,
  workspacePaths,
  refreshToken,
  historyPageSize,
  branchSource,
  active,
  onOpenFile,
  onNotice,
}: GitSourcePanelProps) {
  const pageSize = historyPageSize > 0 ? historyPageSize : DEFAULT_HISTORY_PAGE_SIZE;
  const [state, setState] = useState<PanelState>(INITIAL_STATE);
  const [tab, setTab] = useState<"changes" | "history">("changes");
  /** Draft criteria edited in the search panel; searching copies them into `search`. */
  const [filter, setFilter] = useState<GitLogFilter>(EMPTY_FILTER);
  /** Applied criteria; `id` forces a fresh request even when criteria are unchanged. */
  const [search, setSearch] = useState<{ filter: GitLogFilter; id: number }>({
    filter: EMPTY_FILTER,
    id: 0,
  });
  const [filterOpen, setFilterOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [switchingBranch, setSwitchingBranch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<ChangeGroup, boolean>>({
    untracked: false,
    staged: false,
    unstaged: false,
  });
  const loadToken = useRef(0);
  const amendToken = useRef(0);
  const hasLoadedRef = useRef(false);
  const loadedTokenRef = useRef(refreshToken);

  const patch = useCallback((next: Partial<PanelState>): void => {
    setState((previous) => ({ ...previous, ...next }));
  }, []);

  const reposCache = useRef<{ key: string; token: number; repos: GitRepo[] } | null>(null);
  const discoverRepos = useCallback(async (force: boolean): Promise<GitRepo[]> => {
    const probe = workspacePaths.length ? workspacePaths : [path];
    if (!bridge.git.repos) return [];
    const key = probe.join("\u0000");
    const cached = reposCache.current;
    if (!force && cached && cached.key === key && cached.token === refreshToken) return cached.repos;
    try {
      const repos = await bridge.git.repos(probe);
      reposCache.current = { key, token: refreshToken, repos };
      return repos;
    } catch {
      return cached?.key === key ? cached.repos : [];
    }
  }, [bridge, path, workspacePaths, refreshToken]);

  const fetchPage = useCallback(
    async (repoRoot: string, page: number): Promise<{ commits: GitRepoCommit[]; hasNext: boolean }> => {
      const raw = hasActiveFilter(search.filter)
        ? await bridge.git.logFiltered(repoRoot, pageSize + 1, page * pageSize, search.filter)
        : await bridge.git.log(repoRoot, pageSize + 1, page * pageSize);
      return { commits: raw.slice(0, pageSize), hasNext: raw.length > pageSize };
    },
    [bridge, pageSize, search.filter],
  );

  const load = useCallback(async (): Promise<void> => {
    if (!path) return;
    const token = ++loadToken.current;
    patch({ loading: true, error: "" });
    try {
      const repos = await discoverRepos(false);
      let selected = state.selectedRepo;
      if (repos.length > 0) {
        const normalized = path.replace(/\\/g, "/").toLowerCase();
        const match = repos.find((repo) => normalized.startsWith(repo.path.replace(/\\/g, "/").toLowerCase()));
        selected = selected && repos.some((repo) => repo.path === selected)
          ? selected
          : (match?.path ?? repos[0].path);
      }
      const probe = selected || path;
      const snapshot = await bridge.git.snapshot(probe);
      const page = snapshot.inRepo && snapshot.root
        ? await fetchPage(snapshot.root, 0)
        : { commits: [], hasNext: false };
      if (token !== loadToken.current) return;
      patch({
        repos,
        selectedRepo: selected,
        snapshot,
        commits: page.commits,
        commitPage: 0,
        hasNextPage: page.hasNext,
        loading: false,
      });
    } catch (error) {
      if (token !== loadToken.current) return;
      patch({ loading: false, error: describeGitError(error) });
    }
  }, [bridge, path, patch, discoverRepos, state.selectedRepo, fetchPage]);

  // A page-size change from settings must invalidate the loaded window even
  // while the panel stays mounted. Run before the main load effect so the
  // guard below sees the reset flag.
  const pageSizeRef = useRef(pageSize);
  useEffect(() => {
    if (pageSizeRef.current === pageSize) return;
    pageSizeRef.current = pageSize;
    hasLoadedRef.current = false;
    setExpanded(null);
    patch({
      commits: [],
      commitPage: 0,
      hasNextPage: false,
      details: {},
      loadingMore: false,
    });
  }, [pageSize, patch]);

  useEffect(() => {
    if (!active) return;
    if (hasLoadedRef.current && loadedTokenRef.current === refreshToken) return;
    hasLoadedRef.current = true;
    loadedTokenRef.current = refreshToken;
    void load();
    // selectedRepo is resolved inside load; re-run only on external triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, load, refreshToken]);

  const root = state.snapshot?.inRepo ? state.snapshot.root : "";
  const busy = Boolean(state.busy);
  const operation = state.snapshot?.operation ?? "";

  // A search runs only when the user confirms the draft criteria. The ref
  // guard skips the initial value, which load() already fetched.
  const searchRef = useRef(search);
  useEffect(() => {
    if (searchRef.current === search) return;
    searchRef.current = search;
    setExpanded(null);
    if (!root) return;
    patch({ loadingMore: true, error: "" });
    void fetchPage(root, 0)
      .then(({ commits, hasNext }) => {
        patch({ commits, commitPage: 0, hasNextPage: hasNext, details: {}, loadingMore: false });
      })
      .catch((error) => {
        patch({ loadingMore: false, error: describeGitError(error) });
      });
  }, [search, root, fetchPage, patch]);

  const patchFilter = useCallback((next: Partial<GitLogFilter>): void => {
    setFilter((previous) => ({ ...previous, ...next }));
  }, []);

  const runSearch = useCallback((): void => {
    setSearch((previous) => ({ filter, id: previous.id + 1 }));
  }, [filter]);

  const runGitAction = useCallback(
    async (label: string, action: () => Promise<void>, reload = true): Promise<void> => {
      if (busy) return;
      patch({ busy: label, error: "" });
      try {
        await action();
        if (reload) await load();
      } catch (error) {
        const text = describeGitError(error);
        patch({ error: text });
        onNotice("error", text);
      } finally {
        patch({ busy: "" });
      }
    },
    [busy, load, patch, onNotice],
  );

  const groups = useMemo(() => {
    const changes = state.snapshot?.changes ?? [];
    return {
      untracked: changes.filter((change) => change.untracked),
      staged: changes.filter((change) => change.staged),
      unstaged: changes.filter((change) => !change.staged && !change.untracked),
    };
  }, [state.snapshot]);

  // Gitlinks are directories: opening one as a document fails on Windows.
  const submodulePaths = useMemo(
    () => new Set(state.repos.filter((repo) => repo.submodule).map((repo) => repoPathKey(repo.path))),
    [state.repos],
  );
  const isSubmoduleDir = useCallback(
    (path: string): boolean => submodulePaths.has(repoPathKey(path)),
    [submodulePaths],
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

  /** Load the HEAD message when amending; clear the draft when unchecked. */
  const toggleAmend = useCallback(
    (checked: boolean) => {
      const token = ++amendToken.current;
      setAmend(checked);
      if (!checked) {
        setMessage("");
        return;
      }
      const head = state.commits[0];
      if (!root || !head) {
        setMessage("");
        return;
      }
      setMessage("");
      void bridge.git.commitDetail(root, head.hash).then(
        (detail) => {
          if (token === amendToken.current) setMessage(detail.rawMessage.trim());
        },
        () => {
          if (token === amendToken.current) setMessage("");
        },
      );
    },
    [bridge, root, state.commits],
  );

  const commit = useCallback(() => {
    const trimmed = message.trim();
    if (!trimmed || !root) return;
    void runGitAction(t("提交中…"), async () => {
      await bridge.git.commit(root, trimmed, amend);
      amendToken.current += 1;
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
      const snapshot = await bridge.git.snapshot(state.selectedRepo || path);
      const setUpstream = Boolean(snapshot.inRepo && !snapshot.upstream);
      await bridge.git.push(root, setUpstream, false);
      onNotice("info", t("推送完成"));
    });
  }, [bridge, root, path, state.selectedRepo, runGitAction, onNotice]);

  const selectRepo = useCallback(
    (nextPath: string) => {
      if (!nextPath || nextPath === state.selectedRepo) return;
      amendToken.current += 1;
      hasLoadedRef.current = false;
      setExpanded(null);
      setMessage("");
      setAmend(false);
      patch({
        selectedRepo: nextPath,
        snapshot: null,
        commits: [],
        commitPage: 0,
        hasNextPage: false,
        details: {},
        loading: true,
      });
    },
    [state.selectedRepo, patch],
  );

  const showWarning = useCallback((title: string, message: string): void => {
    void confirmStore.ask({
      title,
      message,
      buttons: [t("确定")],
      defaultButton: t("确定"),
      tone: "warning",
    });
  }, []);

  const openSwitchBranch = useCallback((): void => {
    if (!root || busy || operation) return;
    setSwitchOpen(true);
  }, [root, busy, operation]);

  const confirmSwitchBranch = useCallback((branch: string): void => {
    setSwitchOpen(false);
    if (!branch || !root) return;
    setSwitchingBranch(branch);
    void (async () => {
      patch({ busy: t("切换分支"), error: "" });
      try {
        await bridge.git.checkout(root, branch);
        await load();
        onNotice("info", t("已切换到 {0}", branch));
      } catch (error) {
        const text = describeGitError(error);
        patch({ error: text });
        setSwitchingBranch("");
        showWarning(t("无法切换分支"), text);
      } finally {
        patch({ busy: "" });
        setSwitchingBranch("");
      }
    })();
  }, [bridge, root, load, onNotice, patch, showWarning]);

  const openCreateBranch = useCallback((): void => {
    if (!root || busy || operation) return;
    setCreateOpen(true);
  }, [root, busy, operation]);

  const confirmCreateBranch = useCallback((name: string, startPoint: string): void => {
    setCreateOpen(false);
    if (!root) return;
    void (async () => {
      patch({ busy: t("新建分支"), error: "" });
      try {
        await bridge.git.createBranch(root, name, startPoint);
        await load();
        onNotice("info", t("已创建并切换到分支 {0}", name));
      } catch (error) {
        const text = describeGitError(error);
        patch({ error: text });
        showWarning(t("无法创建分支"), text);
      } finally {
        patch({ busy: "" });
      }
    })();
  }, [bridge, root, load, onNotice, patch, showWarning]);

  const finishOperation = useCallback(
    (kind: "abort" | "continue") => {
      void runGitAction(kind === "abort" ? t("中止中") : t("继续中"), async () => {
        if (kind === "abort") await bridge.git.abort(root);
        else await bridge.git.continue(root);
        onNotice("info", kind === "abort" ? t("已中止 Git 操作") : t("已继续 Git 操作"));
      });
    },
    [bridge, root, runGitAction, onNotice],
  );

  const toggleCommit = useCallback(
    (hash: string) => {
      if (expanded === hash) {
        setExpanded(null);
        return;
      }
      setExpanded(hash);
      if (!root || state.details[hash]) return;
      void runGitAction(
        "",
        async () => {
          const detail = await bridge.git.commitDetail(root, hash);
          patch({ details: { ...state.details, [hash]: detail } });
        },
        false,
      );
    },
    [bridge, root, expanded, state.details, patch, runGitAction],
  );

  const goToPage = useCallback(
    (page: number) => {
      if (!root || page < 0 || state.loadingMore || busy) return;
      patch({ loadingMore: true, error: "" });
      void fetchPage(root, page)
        .then(({ commits, hasNext }) => {
          patch({
            commits,
            commitPage: page,
            hasNextPage: hasNext,
            details: {},
            loadingMore: false,
          });
          setExpanded(null);
        })
        .catch((error) => {
          patch({ loadingMore: false, error: describeGitError(error) });
        });
    },
    [root, busy, state.loadingMore, fetchPage, patch],
  );

  const canCommit = Boolean(root && message.trim() && !busy && !operation && (amend || groups.staged.length > 0));
  const canRemote = Boolean(root && !state.snapshot?.detached && !busy && !operation);
  const hasRemotes = Boolean(state.snapshot?.remotes.length);
  const repoLabel = state.repos.find((repo) => repo.path === state.selectedRepo);
  const branchOptions = state.snapshot?.branches ?? [];
  const currentBranch = state.snapshot?.branch ?? "";
  const branchChoices = currentBranch && !branchOptions.includes(currentBranch)
    ? [currentBranch, ...branchOptions]
    : branchOptions;
  const baseRef = state.snapshot?.upstream || state.snapshot?.defaultBranch || "";
  const baseIsRemote = Boolean(baseRef && (state.snapshot?.remoteBranches ?? []).includes(baseRef));

  const renderChangeRow = (change: GitChange, group: ChangeGroup) => (
    <li className="git-source-row" key={`${group}:${change.path}`}>
      <button
        type="button"
        className="git-source-row-name"
        disabled={change.submodule}
        title={change.submodule
          ? `${change.path} · ${t("子模块目录无法作为文档打开")}`
          : change.origPath ? `${change.origPath} → ${change.path}` : change.path}
        onClick={() => {
          if (!change.submodule) onOpenFile(joinDocumentPath(root, change.path));
        }}
      >
        <Icon name={changeIcon(change)} size={13} />
        <span>{change.path}</span>
        {change.submodule && <span className="git-source-tag">{t("子模块")}</span>}
      </button>
      <button
        type="button"
        className="git-source-row-action"
        aria-label={group === "staged" ? t("取消暂存") : t("暂存")}
        title={group === "staged" ? t("取消暂存") : t("暂存")}
        disabled={busy || Boolean(operation)}
        onClick={() => (group === "staged" ? unstage([change.path]) : stage([change.path]))}
      >
        <Icon name={group === "staged" ? "restore" : "plus"} size={13} />
      </button>
    </li>
  );

  const renderGroup = (group: ChangeGroup, label: string) => {
    const items = groups[group];
    if (items.length === 0) return null;
    const action =
      group === "staged"
        ? { label: t("全部取消暂存"), onClick: () => unstage(items.map((item) => item.path)) }
        : { label: t("全部暂存"), onClick: () => stage(items.map((item) => item.path)) };
    return (
      <section className="git-source-group" key={group}>
        <GroupHeader
          label={label}
          count={items.length}
          collapsed={collapsed[group]}
          onToggle={() => setCollapsed((prev) => ({ ...prev, [group]: !prev[group] }))}
          action={action}
        />
        {!collapsed[group] && <ul>{items.map((item) => renderChangeRow(item, group))}</ul>}
      </section>
    );
  };

  // Keep the panel skeleton mounted through the initial load so reopening or
  // refreshing never repaints the sidebar structure. Only the body swaps in a
  // transient "reading" hint while the snapshot is still unavailable.
  const initialLoading = state.loading && !state.snapshot;

  if (!initialLoading && !state.snapshot?.inRepo) {
    return (
      <div className="git-source-panel" hidden={!active}>
        {state.repos.length > 0 && (
          <div className="git-source-head">
            <RepoTreeSelect
              repos={state.repos}
              value={state.selectedRepo}
              title={t("选择仓库")}
              onChange={selectRepo}
            />
          </div>
        )}
        <p className="placeholder">{t("当前工作区不是 Git 仓库")}</p>
        {state.error && <GitError text={state.error} />}
      </div>
    );
  }

  return (
    <div className="git-source-panel" hidden={!active}>
      <div className="git-source-head">
        <div className="git-source-repo" title={`${root} · ${state.snapshot?.branch || t("无分支")}`}>
          <Icon name="folder" size={14} />
          {/* Always render the picker in its final control shape so the header
              height stays fixed while the first snapshot is loading. */}
          <RepoTreeSelect
            repos={state.repos}
            value={state.selectedRepo}
            title={repoLabel?.path ?? root}
            disabled={busy || initialLoading}
            onChange={selectRepo}
          />
        </div>
      </div>

      <div className="git-source-branch-row">
        <div className="git-source-repo" aria-label={t("分支")}>
          <div className="git-branch-labels">
            <div className="git-branch-line">
              <Icon name="git-branch" size={16} />
              <span className="git-branch-label current" title={currentBranch || t("无分支")}>
                <span className="git-branch-label-text">{currentBranch || t("无分支")}</span>
              </span>
            </div>
            <div className="git-branch-line">
              <Icon name={baseIsRemote || !baseRef ? "cloud" : "git-compare"} size={16} />
              <span
                className={`git-branch-label base ${baseIsRemote ? "remote" : "local"}`}
                title={baseRef ? `${t("上游分支")}: ${baseRef}` : undefined}
              >
                <span className="git-branch-label-text">{baseRef}</span>
                {baseRef && (
                  <em className="git-branch-origin">{baseIsRemote ? t("远端") : t("本地")}</em>
                )}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="git-source-actions-row">
        <div className="git-source-counts">
          {(state.snapshot?.ahead ?? 0) > 0 && <span className="git-source-count">↑{state.snapshot!.ahead}</span>}
          {(state.snapshot?.behind ?? 0) > 0 && <span className="git-source-count">↓{state.snapshot!.behind}</span>}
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
            <Icon name="download" size={14} />
          </button>
          <button
            type="button"
            className="git-tool-button"
            aria-label={t("推送")}
            title={t("推送")}
            disabled={!canRemote || !hasRemotes}
            onClick={push}
          >
            <Icon name="upload" size={14} />
          </button>
          <span className="toolbar-divider" aria-hidden="true" />
          <button
            type="button"
            className="git-tool-button"
            aria-label={t("切换分支")}
            title={t("切换分支")}
            disabled={!root || busy || Boolean(operation)}
            onClick={openSwitchBranch}
          >
            <Icon name="git-branch" size={14} />
          </button>
          <button
            type="button"
            className="git-tool-button"
            aria-label={t("新建分支")}
            title={t("新建分支")}
            disabled={!root || busy || Boolean(operation)}
            onClick={openCreateBranch}
          >
            <Icon name="git-branch-plus" size={14} />
          </button>
          {tab === "history" && (
            <>
              <span className="toolbar-divider" aria-hidden="true" />
              <button
                type="button"
                className="git-tool-button git-filter-toggle"
                aria-expanded={filterOpen}
                aria-label={t("打开历史提交搜索面板")}
                title={t("打开历史提交搜索面板")}
                onClick={() => setFilterOpen((open) => !open)}
              >
                <Icon name="search" size={14} />
                {hasActiveFilter(search.filter) && <span className="git-filter-active-dot" aria-hidden="true" />}
              </button>
            </>
          )}
        </div>
      </div>

      {operation && (
        <div className="git-source-operation" role="status">
          <span>{t("正在进行 {0}", operation)}</span>
          <button type="button" disabled={busy} onClick={() => finishOperation("abort")}>
            {t("中止")}
          </button>
          <button type="button" disabled={busy} onClick={() => finishOperation("continue")}>
            {t("继续")}
          </button>
        </div>
      )}

      {state.error && <GitError text={state.error} />}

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
                  disabled={state.commits.length === 0 || busy || Boolean(operation)}
                  onChange={(event) => toggleAmend(event.target.checked)}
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

          {initialLoading ? (
            <p className="placeholder">{t("读取 Git 状态…")}</p>
          ) : (
            <>
              {renderGroup("untracked", t("未跟踪"))}
              {renderGroup("staged", t("已暂存"))}
              {renderGroup("unstaged", t("未暂存"))}
              {groups.untracked.length === 0 && groups.staged.length === 0 && groups.unstaged.length === 0 && (
                <p className="placeholder git-source-clean">{t("工作区没有变更")}</p>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="git-source-body">
          {initialLoading && <p className="placeholder">{t("读取 Git 状态…")}</p>}
          {!initialLoading && filterOpen && (
            <GitFilterBar
              filter={filter}
              onPatch={patchFilter}
              onSearch={runSearch}
              onClose={() => setFilterOpen(false)}
              disabled={busy}
            />
          )}
          {!initialLoading && (
            <ul className="git-source-history">
              {state.commits.map((commit) => {
                const isExpanded = expanded === commit.hash;
                const detail = isExpanded ? state.details[commit.hash] : null;
                return (
                  <li className="git-source-commit-item" key={commit.hash}>
                    <button
                      type="button"
                      className={isExpanded ? "git-source-commit-row active" : "git-source-commit-row"}
                      aria-expanded={isExpanded}
                      title={commitTooltip(commit)}
                      onClick={() => toggleCommit(commit.hash)}
                    >
                      <Icon name={isExpanded ? "chevron-down" : "chevron-right"} size={12} />
                      <span className="git-source-hash">{commit.shortHash}</span>
                      <span className="git-source-subject">{commit.subject || commit.shortHash}</span>
                    </button>
                    {isExpanded && detail && (
                      <div className="git-source-commit-expand">
                        {detail.files.length === 0 && (
                          <p className="placeholder">{t("没有变更文件")}</p>
                        )}
                        {detail && detail.files.length > 0 && (
                          <ul className="git-source-detail-files">
                            {detail.files.map((file, index) => {
                              const status = detail.fileChanges?.[index]?.status ?? "";
                              const filePath = joinDocumentPath(root, file);
                              const blocked = isSubmoduleDir(filePath);
                              return (
                                <li key={`${status}:${file}`}>
                                  <button
                                    type="button"
                                    className={`git-source-detail-file git-file-${status.toLowerCase() || "modified"}`}
                                    disabled={blocked}
                                    title={blocked
                                      ? `${file} · ${t("子模块目录无法作为文档打开")}`
                                      : `${t("文件状态")}: ${status || "M"} · ${file}`}
                                    onClick={() => onOpenFile(filePath)}
                                  >
                                      <Icon name={commitFileIcon(status)} size={12} />
                                      <span>{file}</span>
                                    </button>
                                  </li>
                                );
                              })}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
              {state.commits.length === 0 && <p className="placeholder">{t("无提交")}</p>}
            </ul>
          )}
        </div>
      )}

      {tab === "history" && !initialLoading && (
        <div className="git-source-pager">
          <button
            type="button"
            className="git-tool-button"
            aria-label={t("上一页")}
            title={t("上一页")}
            disabled={state.commitPage === 0 || state.loadingMore || busy}
            onClick={() => goToPage(state.commitPage - 1)}
          >
            <Icon name="chevron-left" size={14} />
          </button>
          <span className="git-source-page-index">{state.commitPage + 1}</span>
          <button
            type="button"
            className="git-tool-button"
            aria-label={t("下一页")}
            title={t("下一页")}
            disabled={!state.hasNextPage || state.loadingMore || busy}
            onClick={() => goToPage(state.commitPage + 1)}
          >
            <Icon name="chevron-right" size={14} />
          </button>
        </div>
      )}
      {switchOpen &&
        createPortal(
          <SwitchBranchDialog
            branches={branchChoices}
            currentBranch={currentBranch}
            busy={busy}
            onCancel={() => setSwitchOpen(false)}
            onConfirm={confirmSwitchBranch}
          />,
          document.body,
        )}
      {switchingBranch &&
        createPortal(
          <SwitchBranchWaitDialog branch={switchingBranch} />,
          document.body,
        )}
      {createOpen &&
        createPortal(
          <CreateBranchDialog
            branches={branchChoices}
            remoteBranches={state.snapshot?.remoteBranches ?? []}
            baseRef={baseRef}
            currentBranch={currentBranch}
            initialSource={branchSource}
            busy={busy}
            onCancel={() => setCreateOpen(false)}
            onCreate={confirmCreateBranch}
          />,
          document.body,
        )}
    </div>
  );
}
