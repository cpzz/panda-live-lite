import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { GitCommit, PandaBridge } from "../shared/bridge";
import { wordMarksForLine, type AlignedRow, type LineDiff, type WordMark } from "../shared/diff";
import type { GitSettings } from "../shared/settings";
import { t } from "../i18n";
import { onThemeChange, resolveTheme } from "../services/theme";
import { foldRangesForText, type TextFoldRange } from "../source/codemirror";
import { tokenizeLineStyles, type LineTokenStyle } from "../source/shiki-highlight";
import { Icon } from "./icons";
import { RenderedDiffPane } from "./RenderedDiffPane";
import { SourceDiffPane } from "./SourceDiffPane";
import { useFontZoomWheel } from "./useFontZoomWheel";

const FONT_ZOOM_SELECTORS = [".git-diff-body", ".git-view-pane"];
import {
  baselineKey,
  resolveFilePrevious,
  type DiffSelection,
  type DocDiffState,
  type GitDiffViewMode,
  type GitDiffViewState,
} from "./useGitDiff";

type DiffSide = "old" | "new";
type BaselineSide = "left" | "right";
type SideFoldRanges = { old: Map<number, TextFoldRange>; next: Map<number, TextFoldRange> };
type UnifiedHighlight = { old: Map<number, LineTokenStyle[]>; next: Map<number, LineTokenStyle[]> };

function foldKey(line: number, range: TextFoldRange): string {
  return `${line}:${range.start}-${range.end}`;
}

/** Target line to reveal in rendered diff; deleted rows map to the insertion point. */
export function renderedRevealLine(row: AlignedRow | undefined, diff: LineDiff | null): number | null {
  if (!row) return null;
  if (row.newLine !== null) return row.newLine;
  const oldLine = row.oldLine;
  if (oldLine === null) return 1;
  const hunk = diff?.hunks.find(
    (item) =>
      (item.kind === "delete" || item.kind === "change") &&
      oldLine >= item.oldStart &&
      oldLine < item.oldStart + item.oldCount,
  );
  return hunk?.newStart ?? 1;
}

/** Consecutive non-context rows form a single navigation change. */
export function groupChangeRows(rows: readonly AlignedRow[]): number[][] {
  const groups: number[][] = [];
  let current: number[] = [];
  rows.forEach((row, index) => {
    if (row.kind === "context") {
      if (current.length > 0) {
        groups.push(current);
        current = [];
      }
      return;
    }
    current.push(index);
  });
  if (current.length > 0) groups.push(current);
  return groups;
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
  onFontZoom,
}: {
  bridge: PandaBridge;
  path: string;
  state: GitDiffViewState;
  docDiff: DocDiffState & { flags: import("../shared/diff").DiffFlags };
  settings: GitSettings;
  language: string | null;
  onDiffChange(patch: Partial<DocDiffState>): void;
  onClose(): void;
  /** Ctrl/Cmd+wheel over a diff view steps the appearance font size. */
  onFontZoom(deltaY: number): void;
}) {
  const [baselineOpen, setBaselineOpen] = useState<string | null>(null);
  const [commitPicker, setCommitPicker] = useState<{ id: string; side: BaselineSide } | null>(null);
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [fileParent, setFileParent] = useState<DiffSelection | null>(null);
  const [commitPage, setCommitPage] = useState(0);
  const [commitError, setCommitError] = useState("");
  const [navIndex, setNavIndex] = useState(-1);
  const [revealToken, setRevealToken] = useState(0);
  const [theme, setTheme] = useState<"light" | "dark">(() => resolveTheme());
  const [highlight, setHighlight] = useState<UnifiedHighlight>({ old: new Map(), next: new Map() });
  const [foldRanges, setFoldRanges] = useState<SideFoldRanges>({ old: new Map(), next: new Map() });
  const [foldKeys, setFoldKeys] = useState<Set<string>>(() => new Set());
  const highlightRef = useRef(highlight);
  const bodyRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLElement>(null);
  const initialJumpRef = useRef("");
  const wasReadyRef = useRef(false);
  const navigationKey = [
    path,
    baselineKey(docDiff.left ?? state.leftSelection),
    baselineKey(docDiff.right ?? state.rightSelection),
  ].join("\u0000");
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

  const changeGroups = useMemo(() => groupChangeRows(state.rows), [state.rows]);
  const changeGroupByRow = useMemo(() => {
    const map = new Map<number, number>();
    changeGroups.forEach((group, index) => group.forEach((row) => map.set(row, index)));
    return map;
  }, [changeGroups]);

  const jump = (index: number): void => {
    if (changeGroups.length === 0) return;
    const bounded = Math.max(0, Math.min(index, changeGroups.length - 1));
    setNavIndex(bounded);
    setRevealToken((token) => token + 1);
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
    if (!path) {
      setFileParent(null);
      return;
    }
    let disposed = false;
    setFileParent(null);
    void resolveFilePrevious(bridge, path)
      .then((selection) => {
        if (!disposed) setFileParent(selection);
      })
      .catch(() => {
        if (!disposed) setFileParent(null);
      });
    return () => {
      disposed = true;
    };
  }, [bridge, path]);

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
  }, [bridge, path, commitPicker?.id, commitPage, settings.historyPageSize]);

  useEffect(() => {
    if (!baselineOpen && !commitPicker) return;
    const close = (event: MouseEvent): void => {
      if ((event.target as HTMLElement).closest(".git-baseline-select")) return;
      setBaselineOpen(null);
      setCommitPicker(null);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setBaselineOpen(null);
      setCommitPicker(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [baselineOpen, commitPicker]);

  const chooseBaseline = (side: BaselineSide, choice: DiffSelection | null): void => {
    onDiffChange(side === "left" ? { left: choice } : { right: choice });
    setBaselineOpen(null);
    setCommitPicker(null);
  };

  const flags = docDiff.flags;
  const counts = state.diff?.stats ?? { added: 0, removed: 0, changed: 0 };
  const ready = state.status === "ready" && state.diff !== null;
  const viewButtons: Array<{ id: GitDiffViewMode; label: string; icon: "file-text" | "columns" | "eye" }> = [
    { id: "unified", label: t("单页对比"), icon: "file-text" },
    { id: "split", label: t("分栏对比"), icon: "columns" },
    { id: "rendered", label: t("渲染对比"), icon: "eye" },
  ];
  const activeGroup = navIndex >= 0 ? changeGroups[navIndex] : undefined;
  const activeRow = activeGroup ? state.rows[activeGroup[0]!] : undefined;
  const reveal = activeRow
    ? {
        oldLine: activeRow.oldLine ?? null,
        newLine: activeRow.newLine ?? null,
        token: navIndex,
      }
    : null;
  const activeLines = activeRow
    ? { old: activeRow.oldLine ?? null, new: activeRow.newLine ?? null }
    : null;
  const renderedLine = renderedRevealLine(activeRow, state.diff);
  const currentChange = navIndex >= 0 && navIndex < changeGroups.length ? navIndex + 1 : 0;
  const atFirstChange = navIndex <= 0;
  const atLastChange = navIndex >= changeGroups.length - 1;

  // Entering a document or baseline starts at the first change. Waiting for a
  // ready transition avoids jumping with the previous document's stale rows.
  useEffect(() => {
    const justReady = ready && !wasReadyRef.current;
    wasReadyRef.current = ready;
    if (!justReady || changeGroups.length === 0 || initialJumpRef.current === navigationKey) return;
    initialJumpRef.current = navigationKey;
    jump(0);
  }, [ready, changeGroups.length, navigationKey]);

  // Split and rendered panes reveal on mount; unified needs an explicit scroll
  // when it becomes visible so the same change stays in view.
  useEffect(() => {
    if (view !== "unified" || !ready || navIndex < 0) return;
    jump(navIndex);
    // Navigation buttons already scroll while unified stays mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const renderBaselineSelect = (side: BaselineSide, id: string): ReactNode => {
    const isRight = side === "right";
    const label = isRight ? state.newLabel || t("工作区") : state.oldLabel || t("对比基线");
    const open = baselineOpen === id;
    const pickerOpen = commitPicker?.id === id;
    const currentSelection = isRight ? state.rightSelection : state.leftSelection;
    const isCurrent = (choice: DiffSelection): boolean =>
      choice.label === "HEAD" || choice.label === "HEAD~1"
        ? currentSelection.label === choice.label
        : baselineKey(currentSelection) === baselineKey(choice);
    const commitSelected =
      currentSelection.side === "commit" &&
      !currentSelection.label &&
      (!fileParent || baselineKey(currentSelection) !== baselineKey(fileParent));
    const choose = (choice: DiffSelection): void => chooseBaseline(side, choice);

    return (
      <span className={`git-baseline-select${isRight ? " right" : ""}`}>
        <button
          type="button"
          className="git-baseline-button"
          aria-expanded={open || pickerOpen}
          aria-label={`${isRight ? t("改动后") : t("改动前")} ${t("对比基线")}`}
          title={label}
          onClick={() => {
            setBaselineOpen(open ? null : id);
            setCommitPicker(null);
          }}
        >
          <span>{label}</span>
          <Icon name="chevron-down" size={11} />
        </button>
        {open && (
          <div className="git-baseline-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              aria-checked={isCurrent({ side: "worktree", ref: "" })}
              onClick={() => choose({ side: "worktree", ref: "" })}
            >
              {t("工作区")}
            </button>
            <button
              type="button"
              role="menuitem"
              aria-checked={isCurrent({ side: "head", ref: "", label: "HEAD" })}
              onClick={() => choose({ side: "head", ref: "", label: "HEAD" })}
            >
              HEAD
            </button>
            {fileParent && (
              <button
                type="button"
                role="menuitem"
                aria-checked={isCurrent(fileParent)}
                onClick={() => choose(fileParent)}
              >
                HEAD~1
              </button>
            )}
            <span className="git-baseline-menu-separator" aria-hidden="true" />
            <button
              type="button"
              role="menuitem"
              aria-checked={commitSelected}
              onClick={() => {
                setCommitPicker({ id, side });
                setBaselineOpen(null);
                setCommitError("");
                setCommitPage(0);
              }}
            >
              {t("选择提交…")}
            </button>
          </div>
        )}
        {pickerOpen && (
          <div className="git-commit-picker" role="dialog" aria-label={t("选择提交")}>
            <div className="git-commit-head">
              <span>{t("提交历史")}</span>
            </div>
            {commitError && <p className="sidebar-error">{commitError}</p>}
            <ul>
              {commits.map((commit) => (
                <li key={commit.hash}>
                  <button
                    type="button"
                    aria-checked={baselineKey(currentSelection) === `commit\u0000${commit.hash}`}
                    onClick={() => chooseBaseline(side, { side: "commit", ref: commit.hash })}
                  >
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
              <button type="button" className="git-tool-button" onClick={() => setCommitPicker(null)}>
                {t("关闭")}
              </button>
            </div>
          </div>
        )}
      </span>
    );
  };

  useFontZoomWheel(paneRef, true, FONT_ZOOM_SELECTORS, onFontZoom);

  return (
    <section ref={paneRef} className="git-pane" aria-label={t("Git 差异")}>
      <div className="git-toolbar" role="toolbar" aria-label={t("Git 工具栏")}>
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
          <button
            type="button"
            className="git-nav-count"
            role="status"
            title={t("返回当前改动位置")}
            aria-label={t("当前改动 / 总改动")}
            onClick={() => jump(navIndex < 0 ? 0 : navIndex)}
          >
            {currentChange}/{changeGroups.length}
          </button>
          <button type="button" className="git-tool-button" aria-label={t("第一个改动")} title={t("第一个改动")} onClick={() => jump(0)}>
            <Icon name="chevrons-up" size={13} />
          </button>
          <button type="button" className="git-tool-button" aria-label={t("上一个改动")} title={t("上一个改动")} disabled={!ready || atFirstChange} onClick={() => jump(navIndex < 0 ? changeGroups.length - 1 : navIndex - 1)}>
            <Icon name="arrow-up" size={13} />
          </button>
          <button type="button" className="git-tool-button" aria-label={t("下一个改动")} title={t("下一个改动")} disabled={!ready || atLastChange} onClick={() => jump(navIndex + 1)}>
            <Icon name="arrow-down" size={13} />
          </button>
          <button type="button" className="git-tool-button" aria-label={t("最后一个改动")} title={t("最后一个改动")} onClick={() => jump(changeGroups.length - 1)}>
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
      {(view === "unified" || view === "rendered") && (
        <div className="git-baseline-bar" role="group" aria-label={t("对比基线")}>
          <span className="git-baseline-bar-label">{t("基线")}</span>
          {renderBaselineSelect("left", "unified-left")}
          <span className="git-baseline-bar-arrow" aria-hidden="true">|</span>
          <span className="git-baseline-bar-label">{t("目标")}</span>
          {renderBaselineSelect("right", "unified-right")}
        </div>
      )}
      {ready && state.diff && mountedViewsRef.current.has("split") && (
        <div className="git-view-pane" hidden={view !== "split"}>
          <SourceDiffPane
            oldText={state.oldText}
            newText={state.newText}
            diff={state.diff}
            language={language}
            oldLabel={renderBaselineSelect("left", "split-left")}
            newLabel={renderBaselineSelect("right", "split-right")}
            reveal={reveal ? { ...reveal, token: revealToken } : null}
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
            reveal={renderedLine === null ? null : { line: renderedLine, token: revealToken }}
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
          {ready && changeGroups.length === 0 && (
            <p className="git-status">{t("与 {0} 相比无改动", state.label || t("对比基线"))}</p>
          )}
          {ready && changeGroups.length > 0 && (
            <div className="git-unified">
              {state.rows.map((row, index) => {
                const changeIndex = changeGroupByRow.get(index) ?? -1;
                return (
                  <UnifiedRow
                    key={index}
                    row={row}
                    changeIndex={changeIndex}
                    active={navIndex >= 0 && changeIndex === navIndex}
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

function TokenText({
  text,
  tokens,
  wordMarks,
}: {
  text: string;
  tokens?: LineTokenStyle[];
  wordMarks?: WordMark[];
}) {
  const hasTokens = Boolean(tokens && tokens.length > 0 && tokens.map((token) => token.text).join("") === text);
  if (!hasTokens && !wordMarks?.length) return <>{text}</>;

  // Split the line at token and word boundaries, then render each slice with
  // the matching syntax style and change highlight.
  const cuts = new Set<number>([0, text.length]);
  let offset = 0;
  if (hasTokens) {
    for (const token of tokens!) {
      offset += token.text.length;
      cuts.add(offset);
    }
  }
  for (const mark of wordMarks ?? []) {
    if (mark.from > 0 && mark.from < text.length) cuts.add(mark.from);
    if (mark.to > 0 && mark.to < text.length) cuts.add(mark.to);
  }
  const boundaries = [...cuts].sort((a, b) => a - b);

  const styleAt = (start: number): CSSProperties | undefined => {
    if (!hasTokens) return undefined;
    let cursor = 0;
    for (const token of tokens!) {
      const next = cursor + token.text.length;
      if (start >= cursor && start < next) return parseInlineStyle(token.style);
      cursor = next;
    }
    return undefined;
  };
  const markAt = (start: number): WordMark | undefined =>
    wordMarks?.find((mark) => start >= mark.from && start < mark.to);

  return (
    <>
      {boundaries.slice(0, -1).map((start, index) => {
        const end = boundaries[index + 1]!;
        const mark = markAt(start);
        return (
          <span
            key={index}
            className={mark ? `git-word-${mark.kind === "add" ? "add" : "del"}` : undefined}
            style={styleAt(start)}
          >
            {text.slice(start, end)}
          </span>
        );
      })}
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
    const words = wordMarksForLine(row.oldText, row.newText);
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
              <TokenText
                text={row.oldText}
                tokens={highlight?.old.get(row.oldLine ?? 0)}
                wordMarks={words.old}
              />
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
              <TokenText
                text={row.newText}
                tokens={highlight?.next.get(row.newLine ?? 0)}
                wordMarks={words.new}
              />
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

