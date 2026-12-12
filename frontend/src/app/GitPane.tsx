import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { GitCommit, PandaBridge } from "../shared/bridge";
import type { AlignedRow } from "../shared/diff";
import type { GitSettings } from "../shared/settings";
import { t } from "../i18n";
import { onThemeChange, resolveTheme } from "../services/theme";
import { foldRangesForText, type TextFoldRange } from "../source/codemirror";
import { tokenizeLineStyles, type LineTokenStyle } from "../source/shiki-highlight";
import { Icon } from "./icons";
import { RenderedDiffPane } from "./RenderedDiffPane";
import { SourceDiffPane } from "./SourceDiffPane";
import type { DocDiffState, DiffSelection, GitDiffViewMode, GitDiffViewState } from "./useGitDiff";

type DiffSide = "old" | "new";
type SideFoldRanges = { old: Map<number, TextFoldRange>; next: Map<number, TextFoldRange> };
type UnifiedHighlight = { old: Map<number, LineTokenStyle[]>; next: Map<number, LineTokenStyle[]> };

function foldKey(line: number, range: TextFoldRange): string {
  return `${line}:${range.start}-${range.end}`;
}

function foldMap(ranges: SideFoldRanges, side: DiffSide): Map<number, TextFoldRange> {
  return side === "old" ? ranges.old : ranges.next;
}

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
  const [theme, setTheme] = useState<"light" | "dark">(() => resolveTheme());
  const [highlight, setHighlight] = useState<UnifiedHighlight>({ old: new Map(), next: new Map() });
  const [foldRanges, setFoldRanges] = useState<SideFoldRanges>({ old: new Map(), next: new Map() });
  const [foldKeys, setFoldKeys] = useState<Set<string>>(() => new Set());
  const highlightRef = useRef(highlight);
  const bodyRef = useRef<HTMLDivElement>(null);
  const initialJumpRef = useRef("");
  const wasReadyRef = useRef(false);
  const selection = docDiff.selection;
  const navigationKey = `${path}\u0000${selection?.side ?? ""}\u0000${selection?.ref ?? ""}`;
  const diffLanguage = language ?? "text";
  const renderAvailable = language === "markdown";
  const selectedView = docDiff.view ?? "split";
  const view: GitDiffViewMode = selectedView === "rendered" && !renderAvailable ? "split" : selectedView;
  // Keep every visited pane mounted so switching back does not rebuild an
  // editor or re-render Markdown. Mutating the ref during render lets the
  // newly selected pane mount in the same commit.
  const mountedViewsRef = useRef<Set<GitDiffViewMode>>(new Set([view]));
  mountedViewsRef.current.add(view);

  useEffect(() => onThemeChange(setTheme), []);

  // Tokenization and fold scanning are only used by the unified DOM view.
  // Split editors apply their own decorations; rendered Markdown needs neither.
  useEffect(() => {
    if (view !== "unified") return;
    let disposed = false;
    void Promise.all([
      tokenizeLineStyles(state.oldText, diffLanguage, theme),
      tokenizeLineStyles(state.newText, diffLanguage, theme),
    ])
      .then(([oldLines, newLines]) => {
        if (disposed) return;
        const next = { old: oldLines ?? new Map(), next: newLines ?? new Map() };
        if (
          next.old.size === 0 &&
          next.next.size === 0 &&
          highlightRef.current.old.size === 0 &&
          highlightRef.current.next.size === 0
        ) {
          return;
        }
        highlightRef.current = next;
        setHighlight(next);
      })
      .catch(() => {
        if (disposed) return;
        if (highlightRef.current.old.size === 0 && highlightRef.current.next.size === 0) return;
        highlightRef.current = { old: new Map(), next: new Map() };
        setHighlight(highlightRef.current);
      });
    return () => {
      disposed = true;
    };
  }, [view, diffLanguage, state.newText, state.oldText, theme]);

  useEffect(() => {
    if (view !== "unified") return;
    setFoldRanges({
      old: foldRangesForText(state.oldText, diffLanguage),
      next: foldRangesForText(state.newText, diffLanguage),
    });
  }, [view, diffLanguage, state.newText, state.oldText]);

  const rangeFor = (side: DiffSide, line: number | null): TextFoldRange | undefined =>
    line === null ? undefined : foldMap(foldRanges, side).get(line);
  const isFolded = (side: DiffSide, line: number | null): boolean => {
    const range = rangeFor(side, line);
    return range !== undefined && line !== null && foldKeys.has(foldKey(line, range));
  };
  const toggleFold = (side: DiffSide, line: number | null): void => {
    const range = rangeFor(side, line);
    if (range === undefined || line === null) return;
    const key = foldKey(line, range);
    setFoldKeys((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const activeFoldRanges = useMemo(() => {
    const active: Array<{ side: DiffSide; range: TextFoldRange }> = [];
    for (const side of ["old", "new"] as const) {
      for (const [line, range] of foldMap(foldRanges, side)) {
        if (foldKeys.has(foldKey(line, range))) active.push({ side, range });
      }
    }
    return active;
  }, [foldKeys, foldRanges]);
  const isHidden = (side: DiffSide, line: number | null): boolean =>
    line !== null &&
    activeFoldRanges.some(({ side: foldedSide, range }) =>
      foldedSide === side && line >= range.start && line <= range.end,
    );
  // A folded range hides lines below its trigger line, so the placeholder on a
  // hidden row cannot use isFolded (which keys off the trigger line). Expand
  // every active fold that currently hides the given line instead.
  const unfoldLine = (side: DiffSide, line: number | null): void => {
    if (line === null) return;
    const keys: string[] = [];
    for (const [foldLine, range] of foldMap(foldRanges, side)) {
      if (line >= range.start && line <= range.end && foldKeys.has(foldKey(foldLine, range))) {
        keys.push(foldKey(foldLine, range));
      }
    }
    if (keys.length === 0) return;
    setFoldKeys((previous) => {
      const next = new Set(previous);
      keys.forEach((key) => next.delete(key));
      return next;
    });
  };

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
    setFoldKeys(new Set());
    initialJumpRef.current = "";
  }, [navigationKey]);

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
  const viewButtons: Array<{ id: GitDiffViewMode; label: string; icon: "file-text" | "columns" | "eye" }> = [
    { id: "unified", label: t("单页对比"), icon: "file-text" },
    { id: "split", label: t("分栏对比"), icon: "columns" },
    { id: "rendered", label: t("渲染对比"), icon: "eye" },
  ];
  const activeChange = navIndex >= 0 ? changeRows[navIndex] : undefined;
  const activeRow = activeChange ? state.rows[activeChange.index] : undefined;
  const reveal = activeChange
    ? {
        oldLine: activeRow?.oldLine ?? null,
        newLine: activeRow?.newLine ?? null,
        token: navIndex,
      }
    : null;
  const activeLines = activeRow
    ? { old: activeRow.oldLine ?? null, new: activeRow.newLine ?? null }
    : null;
  const currentChange = navIndex >= 0 && navIndex < changeRows.length ? navIndex + 1 : 0;
  const atFirstChange = navIndex <= 0;
  const atLastChange = navIndex >= changeRows.length - 1;

  // Entering a document or baseline starts at the first change. Waiting for a
  // ready transition avoids jumping with the previous document's stale rows.
  useEffect(() => {
    const justReady = ready && !wasReadyRef.current;
    wasReadyRef.current = ready;
    if (!justReady || changeRows.length === 0 || initialJumpRef.current === navigationKey) return;
    initialJumpRef.current = navigationKey;
    jump(0);
  }, [ready, changeRows.length, navigationKey]);

  // Split and rendered panes reveal on mount; unified needs an explicit scroll
  // when it becomes visible so the same change stays in view.
  useEffect(() => {
    if (view !== "unified" || !ready || navIndex < 0) return;
    jump(navIndex);
    // Navigation buttons already scroll while unified stays mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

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
          <button type="button" className="git-tool-button" aria-label={t("第一个改动")} title={t("第一个改动")} disabled={!ready || atFirstChange} onClick={() => jump(0)}>
            <Icon name="chevrons-up" size={13} />
          </button>
          <button type="button" className="git-tool-button" aria-label={t("上一个改动")} title={t("上一个改动")} disabled={!ready || atFirstChange} onClick={() => jump(navIndex < 0 ? changeRows.length - 1 : navIndex - 1)}>
            <Icon name="arrow-up" size={13} />
          </button>
          <button type="button" className="git-tool-button" aria-label={t("下一个改动")} title={t("下一个改动")} disabled={!ready || atLastChange} onClick={() => jump(navIndex + 1)}>
            <Icon name="arrow-down" size={13} />
          </button>
          <button type="button" className="git-tool-button" aria-label={t("最后一个改动")} title={t("最后一个改动")} disabled={!ready || atLastChange} onClick={() => jump(changeRows.length - 1)}>
            <Icon name="chevrons-down" size={13} />
          </button>
          <span
            className="git-nav-count"
            role="status"
            title={t("当前改动 / 总改动")}
            aria-label={t("当前改动 / 总改动")}
          >
            {currentChange}/{changeRows.length}
          </span>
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
      {ready && state.diff && mountedViewsRef.current.has("split") && (
        <div className="git-view-pane" hidden={view !== "split"}>
          <SourceDiffPane
            oldText={state.oldText}
            newText={state.newText}
            diff={state.diff}
            language={language}
            oldLabel={`${state.label || t("对比基线")}${state.oldHash ? ` · ${state.oldHash}` : ""}`}
            newLabel={`${t("当前缓冲区")}${state.newHash ? ` · HEAD ${state.newHash}` : ""}`}
            reveal={reveal}
            activeLines={activeLines}
            active={view === "split"}
          />
        </div>
      )}
      {ready && state.diff && mountedViewsRef.current.has("rendered") && (
        <div className="git-view-pane" hidden={view !== "rendered"}>
          <RenderedDiffPane
            oldText={state.oldText}
            newText={state.newText}
            diff={state.diff}
            oldLabel={state.label || t("对比基线")}
            newLabel={t("当前缓冲区")}
            reveal={reveal ? { line: reveal.newLine ?? 1, token: reveal.token } : null}
            active={view === "rendered"}
          />
        </div>
      )}
      {(!ready || mountedViewsRef.current.has("unified")) && (
        <div
          className="git-diff-body git-view-pane"
          ref={bodyRef}
          hidden={ready && view !== "unified"}
        >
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
                    highlight={highlight}
                    foldRanges={foldRanges}
                    isFolded={isFolded}
                    isHidden={isHidden}
                    onToggleFold={toggleFold}
                    onUnfoldLine={unfoldLine}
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

function parseInlineStyle(css: string): CSSProperties {
  const result: Record<string, string> = {};
  for (const declaration of css.split(";")) {
    const separator = declaration.indexOf(":");
    if (separator < 0) continue;
    const property = declaration.slice(0, separator).trim().replace(/-([a-z])/g, (_, char: string) => char.toUpperCase());
    const value = declaration.slice(separator + 1).trim();
    if (property && value) result[property] = value;
  }
  return result as CSSProperties;
}

function TokenText({ text, tokens }: { text: string; tokens?: LineTokenStyle[] }) {
  if (!tokens || tokens.length === 0) return <>{text}</>;
  if (tokens.map((token) => token.text).join("") !== text) return <>{text}</>;
  return (
    <>
      {tokens.map((token, index) => (
        <span key={index} style={parseInlineStyle(token.style)}>{token.text}</span>
      ))}
    </>
  );
}

function LineNumberCell({
  line,
  side,
  foldRanges,
  showFold = true,
  isFolded,
  onToggleFold,
}: {
  line: number | null;
  side: DiffSide;
  foldRanges: SideFoldRanges;
  showFold?: boolean;
  isFolded(side: DiffSide, line: number | null): boolean;
  onToggleFold(side: DiffSide, line: number | null): void;
}) {
  const range = showFold && line !== null ? foldMap(foldRanges, side).get(line) : undefined;
  const folded = range !== undefined && isFolded(side, line);
  return (
    <span className="git-line-number">
      {range ? (
        <button
          type="button"
          className="git-fold-toggle"
          title={folded ? t("展开") : t("折叠")}
          aria-label={folded ? t("展开") : t("折叠")}
          aria-expanded={!folded}
          onClick={() => onToggleFold(side, line)}
        >
          <Icon name={folded ? "chevron-right" : "chevron-down"} size={11} />
        </button>
      ) : null}
      {line ?? ""}
    </span>
  );
}

function FoldPlaceholder({
  folded,
  onToggle,
}: {
  folded: boolean;
  onToggle(): void;
}) {
  if (!folded) return null;
  return (
    <button
      type="button"
      className="git-fold-placeholder"
      title={t("展开")}
      aria-label={t("展开")}
      onClick={onToggle}
    >
      …
    </button>
  );
}

function UnifiedRow({
  row,
  changeIndex,
  active,
  highlight,
  foldRanges,
  isFolded,
  isHidden,
  onToggleFold,
  onUnfoldLine,
}: {
  row: AlignedRow;
  changeIndex: number;
  active: boolean;
  highlight: UnifiedHighlight | null;
  foldRanges: SideFoldRanges;
  isFolded(side: DiffSide, line: number | null): boolean;
  isHidden(side: DiffSide, line: number | null): boolean;
  onToggleFold(side: DiffSide, line: number | null): void;
  onUnfoldLine(side: DiffSide, line: number | null): void;
}) {
  const numberCell = (line: number | null, side: DiffSide, showFold = true) => (
    <LineNumberCell
      line={line}
      side={side}
      foldRanges={foldRanges}
      showFold={showFold}
      isFolded={isFolded}
      onToggleFold={onToggleFold}
    />
  );
  const placeholder = (side: DiffSide, line: number | null) => (
    <FoldPlaceholder folded={isFolded(side, line)} onToggle={() => onToggleFold(side, line)} />
  );

  if (row.kind === "context") {
    if (isHidden("old", row.oldLine) || isHidden("new", row.newLine)) return null;
    return (
      <div className="git-row context">
        {numberCell(row.oldLine, "old", false)}
        {numberCell(row.newLine, "new")}
        <span className="git-sign"> </span>
        <span className="git-text">
          <TokenText text={row.oldText} tokens={highlight?.next.get(row.newLine ?? 0)} />
        </span>
        {placeholder("new", row.newLine)}
      </div>
    );
  }

  if (row.kind === "change") {
    const oldHidden = isHidden("old", row.oldLine);
    const newHidden = isHidden("new", row.newLine);
    if (oldHidden && newHidden) {
      return (
        <div className={`git-row change${active ? " active" : ""}`} data-change-index={changeIndex}>
          {numberCell(row.oldLine, "old", false)}
          {numberCell(row.newLine, "new", false)}
          <span className="git-sign"> </span>
          <FoldPlaceholder
            folded
            onToggle={() => {
              onUnfoldLine("old", row.oldLine);
              onUnfoldLine("new", row.newLine);
            }}
          />
        </div>
      );
    }
    return (
      <div className={`git-row change${active ? " active" : ""}`} data-change-index={changeIndex}>
        {!oldHidden && (
          <div className="git-change-line removed">
            {numberCell(row.oldLine, "old")}
            {numberCell(null, "new", false)}
            <span className="git-sign"> </span>
            <span className="git-text git-removed">
              <TokenText text={row.oldText} tokens={highlight?.old.get(row.oldLine ?? 0)} />
            </span>
            {placeholder("old", row.oldLine)}
          </div>
        )}
        {!newHidden && (
          <div className="git-change-line added">
            {numberCell(null, "old", false)}
            {numberCell(row.newLine, "new")}
            <span className="git-sign"> </span>
            <span className="git-text git-added">
              <TokenText text={row.newText} tokens={highlight?.next.get(row.newLine ?? 0)} />
            </span>
            {placeholder("new", row.newLine)}
          </div>
        )}
      </div>
    );
  }

  const removed = row.kind === "delete";
  const side: DiffSide = removed ? "old" : "new";
  const line = removed ? row.oldLine : row.newLine;
  if (isHidden(side, line)) return null;
  return (
    <div className={`git-row ${removed ? "removed" : "added"}${active ? " active" : ""}`} data-change-index={changeIndex}>
      {numberCell(row.oldLine, "old", removed)}
      {numberCell(row.newLine, "new", !removed)}
      <span className="git-sign"> </span>
      <span className={`git-text ${removed ? "git-removed" : "git-added"}`}>
        <TokenText
          text={row.oldText || row.newText}
          tokens={removed ? highlight?.old.get(row.oldLine ?? 0) : highlight?.next.get(row.newLine ?? 0)}
        />
      </span>
      {placeholder(side, line)}
    </div>
  );
}

