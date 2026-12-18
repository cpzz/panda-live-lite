import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import type {
  PandaBridge,
  WorkspaceSearchHit,
  WorkspaceSearchRequest,
  WorkspaceSearchResult,
} from "../shared/bridge";
import { Icon } from "./icons";

interface WorkspaceSearchPanelProps {
  bridge: PandaBridge;
  /** All workspace roots; used when no specific folder is selected. */
  rootPaths: string[];
  onClose(): void;
  /** Open a result file at a 1-based line, or at the top when line is 0. */
  onOpenResult(path: string, line: number): void;
}

function baseName(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] || path;
}

function relativeToRoots(path: string, roots: string[]): string {
  const normalized = path.replace(/\\/g, "/");
  for (const root of roots) {
    const prefix = root.replace(/\\/g, "/").replace(/\/$/, "") + "/";
    if (normalized.startsWith(prefix)) return normalized.slice(prefix.length);
  }
  return baseName(path);
}

/** Highlight a match inside its line using rune offsets from the backend. */
function HighlightedLine({ text, column, length }: { text: string; column: number; length: number }) {
  const chars = [...text];
  const before = chars.slice(0, column).join("");
  const hit = chars.slice(column, column + length).join("");
  const after = chars.slice(column + length).join("");
  return (
    <>
      {before}
      <mark className="workspace-search-mark">{hit}</mark>
      {after}
    </>
  );
}

/** Standalone workspace file/content search dialog. */
export function WorkspaceSearchPanel({
  bridge,
  rootPaths,
  onClose,
  onOpenResult,
}: WorkspaceSearchPanelProps) {
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const [namesOnly, setNamesOnly] = useState(false);
  const [contentOnly, setContentOnly] = useState(false);
  const [selectedRoots, setSelectedRoots] = useState<string[]>([]);
  const [result, setResult] = useState<WorkspaceSearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);
  const requestToken = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const runSearch = useCallback(async (): Promise<void> => {
    if (!query.trim()) return;
    const token = ++requestToken.current;
    setBusy(true);
    setError("");
    setSearched(true);
    const request: WorkspaceSearchRequest = {
      roots: selectedRoots,
      query,
      caseSensitive,
      wholeWord,
      regex,
      namesOnly,
      contentOnly,
    };
    try {
      const response = await bridge.fs.searchWorkspace(request, rootPaths);
      if (token !== requestToken.current) return;
      setResult(response);
    } catch (err) {
      if (token !== requestToken.current) return;
      setError(err instanceof Error ? err.message : String(err));
      setResult(null);
    } finally {
      if (token === requestToken.current) setBusy(false);
    }
  }, [bridge, query, caseSensitive, wholeWord, regex, namesOnly, contentOnly, selectedRoots, rootPaths]);

  const toggleRoot = useCallback((path: string): void => {
    setSelectedRoots((previous) =>
      previous.includes(path) ? previous.filter((value) => value !== path) : [...previous, path],
    );
  }, []);

  const matchCount = result?.hits.reduce(
    (total, hit) => total + (hit.nameHit ? 1 : 0) + hit.matches.length,
    0,
  ) ?? 0;

  const renderHit = (hit: WorkspaceSearchHit) => (
    <li className="workspace-search-file" key={hit.path}>
      <button
        type="button"
        className="workspace-search-file-name"
        title={hit.path}
        onClick={() => onOpenResult(hit.path, 0)}
      >
        <Icon name="file" size={13} />
        <span>{baseName(hit.path)}</span>
        <span className="workspace-search-file-path">
          {relativeToRoots(hit.path, selectedRoots.length ? selectedRoots : rootPaths)}
        </span>
      </button>
      {hit.matches.map((match, index) => (
        <button
          type="button"
          className="workspace-search-match"
          key={`${match.line}:${match.column}:${index}`}
          onClick={() => onOpenResult(hit.path, match.line)}
        >
          <span className="workspace-search-line">{match.line}</span>
          <code className="workspace-search-text">
            <HighlightedLine text={match.text} column={match.column} length={match.length} />
          </code>
        </button>
      ))}
    </li>
  );

  return (
    <>
      <div className="workspace-search-overlay" aria-hidden="true" onClick={onClose} />
      <div className="workspace-search-panel" role="dialog" aria-label={t("工作区搜索")}>
        <div className="workspace-search-head">
          <span className="workspace-search-title">
            <Icon name="search" size={15} />
            {t("工作区搜索")}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label={t("关闭")}
            title={t("关闭")}
            onClick={onClose}
          >
            <Icon name="close" size={13} />
          </button>
        </div>

        <div className="workspace-search-query">
          <input
            ref={inputRef}
            className="workspace-search-input"
            aria-label={t("搜索关键字")}
            placeholder={t("搜索文件名或内容")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void runSearch();
            }}
          />
          <button
            type="button"
            className="dialog-button primary"
            disabled={!query.trim() || busy}
            onClick={() => void runSearch()}
          >
            {busy ? t("搜索中…") : t("搜索")}
          </button>
        </div>

        <div className="workspace-search-options">
          <label><input type="checkbox" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} /><span>{t("区分大小写")}</span></label>
          <label><input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} /><span>{t("全字匹配")}</span></label>
          <label><input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} /><span>{t("正则表达式")}</span></label>
          <label><input type="checkbox" checked={namesOnly} onChange={(e) => { setNamesOnly(e.target.checked); if (e.target.checked) setContentOnly(false); }} /><span>{t("仅文件名")}</span></label>
          <label><input type="checkbox" checked={contentOnly} onChange={(e) => { setContentOnly(e.target.checked); if (e.target.checked) setNamesOnly(false); }} /><span>{t("仅内容")}</span></label>
        </div>

        <fieldset className="workspace-search-scope">
          <legend>{t("搜索范围")}</legend>
          <label className="workspace-search-scope-all">
            <input
              type="radio"
              name="workspace-search-root"
              checked={selectedRoots.length === 0}
              onChange={() => setSelectedRoots([])}
            />
            <span>{t("全部工作区文件夹")}</span>
          </label>
          {rootPaths.map((root) => (
            <label className="workspace-search-scope-root" key={root}>
              <input
                type="checkbox"
                checked={selectedRoots.includes(root)}
                onChange={() => toggleRoot(root)}
              />
              <span title={root}>{baseName(root)}</span>
            </label>
          ))}
        </fieldset>

        <div className="workspace-search-results">
          {error && <p className="sidebar-error">{error}</p>}
          {!error && searched && result && (
            <p className="workspace-search-summary">
              {t("找到 {0} 个结果", String(matchCount))}
              {result.truncated ? " · " + t("结果已截断") : ""}
            </p>
          )}
          {!error && searched && result && result.hits.length === 0 && (
            <p className="placeholder">{t("没有找到匹配")}</p>
          )}
          {!error && result && result.hits.length > 0 && (
            <ul className="workspace-search-hits">{result.hits.map(renderHit)}</ul>
          )}
          {!searched && <p className="placeholder">{t("输入关键字开始搜索")}</p>}
        </div>
      </div>
    </>
  );
}
