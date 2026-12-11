import { useEffect, useMemo, useRef, useState } from "react";
import type { GitCommit, PandaBridge } from "../shared/bridge";
import type { AlignedRow } from "../shared/diff";
import type { GitSettings } from "../shared/settings";
import { t } from "../i18n";
import { Icon } from "./icons";
import { RenderedDiffPane } from "./RenderedDiffPane";
import { SourceDiffPane } from "./SourceDiffPane";
import type { DocDiffState, DiffSelection, GitDiffViewMode, GitDiffViewState } from "./useGitDiff";

/** Unified (+/-) diff view with aligned rows and change navigation. */
export function GitPane({
  bridge,
  path,
  state,
  docDiff,
  settings,
  language,
  onDiffChange,
  onClose,
}: {
  bridge: PandaBridge;
  path: string;
  state: GitDiffViewState;
  docDiff: DocDiffState & { flags: import("../shared/diff").DiffFlags };
  settings: GitSettings;
  language: string | null;
  onDiffChange(patch: Partial<DocDiffState>): void;
  onClose(): void;
}) {
  const [baselineOpen, setBaselineOpen] = useState(false);
  const [commitPicker, setCommitPicker] = useState(false);
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [commitPage, setCommitPage] = useState(0);
  const [commitError, setCommitError] = useState("");
  const [navIndex, setNavIndex] = useState(-1);
  const bodyRef = useRef<HTMLDivElement>(null);
  const selection = docDiff.selection;

  const changeRows = useMemo(
    () => state.rows.map((row, index) => ({ row, index })).filter((item) => item.row.kind !== "context"),
    [state.rows],
  );
  const changeIndexByRow = useMemo(() => {
    const map = new Map<number, number>();
    changeRows.forEach((item, index) => map.set(item.index, index));
    return map;
  }, [changeRows]);

  const jump = (index: number): void => {
    if (changeRows.length === 0) return;
    const bounded = Math.max(0, Math.min(index, changeRows.length - 1));
    setNavIndex(bounded);
    const host = bodyRef.current;
    if (!host) return;
    const target = host.querySelector<HTMLElement>(`[data-change-index="${bounded}"]`);
    if (!target) return;
    const top =
      host.scrollTop +
      target.getBoundingClientRect().top -
      host.getBoundingClientRect().top -
      host.clientHeight / 3;
    host.scrollTop = Math.max(0, top);
  };

  useEffect(() => {
    setNavIndex(-1);
  }, [path, docDiff.selection?.side, docDiff.selection?.ref]);

  useEffect(() => {
    if (!commitPicker || !path) return;
    let disposed = false;
    setCommitError("");
    void bridge.git
      .fileLog(path, settings.historyPageSize, commitPage * settings.historyPageSize)
      .then((items) => {
        if (!disposed) setCommits(items);
      })
      .catch((error: unknown) => {
        if (!disposed) setCommitError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      disposed = true;
    };
  }, [bridge, path, commitPicker, commitPage, settings.historyPageSize]);

  const chooseBaseline = (choice: DiffSelection): void => {
    onDiffChange({ selection: choice });
    setBaselineOpen(false);
    setCommitPicker(false);
  };

  const flags = docDiff.flags;
  const counts = state.diff?.stats ?? { added: 0, removed: 0, changed: 0 };
  const ready = state.status === "ready" && state.diff !== null;
  const renderAvailable = language === "markdown";
  const selectedView = docDiff.view ?? "unified";
  const view: GitDiffViewMode = selectedView === "rendered" && !renderAvailable ? "split" : selectedView;
  const viewButtons: Array<{ id: GitDiffViewMode; label: string; icon: "file-text" | "columns" | "eye" }> = [
    { id: "unified", label: t("单文件对比"), icon: "file-text" },
    { id: "split", label: t("分栏对比"), icon: "columns" },
    { id: "rendered", label: t("渲染对比"), icon: "eye" },
  ];
  const activeChange = navIndex >= 0 ? changeRows[navIndex] : undefined;
  const revealLine = activeChange ? (state.rows[activeChange.index]?.newLine ?? 1) : 1;
  const reveal = activeChange ? { line: revealLine, token: navIndex } : null;

  return (
    <section className="git-pane" aria-label={t("Git 差异")}>
      <div className="git-toolbar" role="toolbar" aria-label={t("Git 工具栏")}>
        <div className="git-baseline-wrap">
          <button
            type="button"
            className="git-tool-button"
            aria-expanded={baselineOpen}
            onClick={() => setBaselineOpen((open) => !open)}
          >
            <Icon name="git-compare" size={13} />
            <span>{state.label || t("对比基线")}</span>
          </button>
          {baselineOpen && (
            <div className="git-baseline-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => chooseBaseline({ side: "head", ref: "" })}>
                HEAD
              </button>
              <button type="button" role="menuitem" onClick={() => chooseBaseline({ side: "commit", ref: "HEAD~1" })}>
                HEAD~1
              </button>
              <button type="button" role="menuitem" onClick={() => chooseBaseline({ side: "index", ref: "" })}>
                {t("暂存区")}
              </button>
              <button type="button" role="menuitem" onClick={() => setCommitPicker(true)}>
                {t("选择提交…")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onDiffChange({ selection: null });
                  setBaselineOpen(false);
                }}
              >
                {t("跟随设置")}
              </button>
            </div>
          )}
          {commitPicker && (
          <div className="git-commit-picker" role="dialog" aria-label={t("选择提交")}>
            <div className="git-commit-head">
              <span>{t("提交历史")}</span>
            </div>
            {commitError && <p className="sidebar-error">{commitError}</p>}
            <ul>
              {commits.map((commit) => (
                <li key={commit.hash}>
                  <button type="button" onClick={() => chooseBaseline({ side: "commit", ref: commit.hash })}>
                    <span className="git-commit-hash">{commit.shortHash}</span>
                    <span className="git-commit-subject">{commit.subject}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="git-commit-nav">
              <button type="button" className="git-tool-button" disabled={commitPage === 0} onClick={() => setCommitPage((page) => page - 1)}>
                {t("上一页")}
              </button>
              <button type="button" className="git-tool-button" disabled={commits.length < settings.historyPageSize} onClick={() => setCommitPage((page) => page + 1)}>
                {t("下一页")}
              </button>
              <button type="button" className="git-tool-button" onClick={() => setCommitPicker(false)}>
                {t("关闭")}
              </button>
            </div>
          </div>
          )}
        </div>
        <span className="git-toolbar-separator" aria-hidden="true">|</span>
        <div className="git-view-group" role="group" aria-label={t("对比显示模式")}>
          {viewButtons.map((item) => (
            <button
              key={item.id}
              type="button"
              className={view === item.id ? "git-tool-button active" : "git-tool-button"}
              aria-pressed={view === item.id}
              aria-label={item.label}
              title={item.label}
              disabled={item.id === "rendered" && !renderAvailable}
              onClick={() => onDiffChange({ view: item.id })}
            >
              <Icon name={item.icon} size={13} />
            </button>
          ))}
        </div>
        <span className="git-toolbar-separator" aria-hidden="true">|</span>
        <div className="git-flag-group" role="group" aria-label={t("比较选项")}>
          <button
            type="button"
            className={flags.ignoreWhitespace ? "git-tool-button active" : "git-tool-button"}
            aria-pressed={flags.ignoreWhitespace}
            aria-label={t("忽略空白")}
            title={t("忽略空白")}
            onClick={() => onDiffChange({ flags: { ...flags, ignoreWhitespace: !flags.ignoreWhitespace } })}
          >
            <Icon name="whitespace" size={13} />
          </button>
          <button
            type="button"
            className={flags.ignoreBlankLines ? "git-tool-button active" : "git-tool-button"}
            aria-pressed={flags.ignoreBlankLines}
            aria-label={t("忽略空行")}
            title={t("忽略空行")}
            onClick={() => onDiffChange({ flags: { ...flags, ignoreBlankLines: !flags.ignoreBlankLines } })}
          >
            <Icon name="blank-line" size={13} />
          </button>
          <button
            type="button"
            className={flags.ignoreCrAtEol ? "git-tool-button active" : "git-tool-button"}
            aria-pressed={flags.ignoreCrAtEol}
            aria-label={t("忽略行尾 CR")}
            title={t("忽略行尾 CR")}
            onClick={() => onDiffChange({ flags: { ...flags, ignoreCrAtEol: !flags.ignoreCrAtEol } })}
          >
            <Icon name="carriage-return" size={13} />
          </button>
        </div>
        <span className="git-toolbar-separator" aria-hidden="true">|</span>
        <span className="git-count" title={t("改动统计")}>
          <span className="diff-add">+{counts.added + counts.changed}</span>
          <span className="diff-del">−{counts.removed}</span>
        </span>
        <div className="git-nav" role="group" aria-label={t("改动导航")}>
          <button type="button" className="git-tool-button" aria-label={t("第一个改动")} title={t("第一个改动")} disabled={!ready || changeRows.length === 0} onClick={() => jump(0)}>
            <Icon name="chevrons-up" size={13} />
          </button>
          <button type="button" className="git-tool-button" aria-label={t("上一个改动")} title={t("上一个改动")} disabled={!ready || changeRows.length === 0} onClick={() => jump(navIndex < 0 ? changeRows.length - 1 : navIndex - 1)}>
            <Icon name="arrow-up" size={13} />
          </button>
          <button type="button" className="git-tool-button" aria-label={t("下一个改动")} title={t("下一个改动")} disabled={!ready || changeRows.length === 0} onClick={() => jump(navIndex + 1)}>
            <Icon name="arrow-down" size={13} />
          </button>
          <button type="button" className="git-tool-button" aria-label={t("最后一个改动")} title={t("最后一个改动")} disabled={!ready || changeRows.length === 0} onClick={() => jump(changeRows.length - 1)}>
            <Icon name="chevrons-down" size={13} />
          </button>
        </div>
        <span className="git-toolbar-spacer" />
        <button type="button" className="git-tool-button" title={t("关闭差异视图")} aria-label={t("关闭差异视图")} onClick={onClose}>
          <Icon name="close" size={13} />
        </button>
      </div>
      {state.message && <p className="git-notice">{state.message}</p>}
      {selectedView === "rendered" && !renderAvailable && (
        <p className="git-notice">{t("渲染对比仅支持 Markdown，已切换为分栏对比")}</p>
      )}
      {view === "split" && ready && state.diff && (
        <SourceDiffPane
          oldText={state.oldText}
          newText={state.newText}
          diff={state.diff}
          language={language}
          oldLabel={state.label || t("对比基线")}
          newLabel={t("当前缓冲区")}
          reveal={reveal}
        />
      )}
      {view === "rendered" && ready && state.diff && (
        <RenderedDiffPane
          oldText={state.oldText}
          newText={state.newText}
          diff={state.diff}
          oldLabel={state.label || t("对比基线")}
          newLabel={t("当前缓冲区")}
          reveal={reveal}
        />
      )}
      {(view === "unified" || !ready) && (
        <div className="git-diff-body" ref={bodyRef}>
          {state.status === "loading" && <p className="git-status">{t("对比中…")}</p>}
          {state.status === "error" && <p className="git-status error">{state.message}</p>}
          {ready && changeRows.length === 0 && (
            <p className="git-status">{t("与 {0} 相比无改动", state.label || t("对比基线"))}</p>
          )}
          {ready && changeRows.length > 0 && (
            <div className="git-unified">
              {state.rows.map((row, index) => {
                const changeIndex = changeIndexByRow.get(index) ?? -1;
                return (
                  <UnifiedRow
                    key={index}
                    row={row}
                    changeIndex={changeIndex}
                    active={navIndex >= 0 && changeRows[navIndex]?.index === index}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function UnifiedRow({ row, changeIndex, active }: { row: AlignedRow; changeIndex: number; active: boolean }) {
  if (row.kind === "context") {
    return (
      <div className="git-row context">
        <span className="git-line-number">{row.oldLine}</span>
        <span className="git-line-number">{row.newLine}</span>
        <span className="git-sign"> </span>
        <span className="git-text">{row.oldText}</span>
      </div>
    );
  }
  if (row.kind === "change") {
    return (
      <div className={`git-row change${active ? " active" : ""}`} data-change-index={changeIndex}>
        <div className="git-change-line removed">
          <span className="git-line-number">{row.oldLine}</span>
          <span className="git-text git-removed"><span className="git-sign">−</span>{row.oldText}</span>
        </div>
        <div className="git-change-line added">
          <span className="git-line-number">{row.newLine}</span>
          <span className="git-text git-added"><span className="git-sign">+</span>{row.newText}</span>
        </div>
      </div>
    );
  }
  const removed = row.kind === "delete";
  return (
    <div className={`git-row ${removed ? "removed" : "added"}${active ? " active" : ""}`} data-change-index={changeIndex}>
      <span className="git-line-number">{row.oldLine ?? ""}</span>
      <span className="git-line-number">{row.newLine ?? ""}</span>
      <span className="git-text">{row.oldText || row.newText}</span>
    </div>
  );
}

