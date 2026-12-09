import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { t } from "../i18n";
import { buildSearchRegex, DEFAULT_SEARCH_OPTIONS, findMatches, type SearchOptions } from "../services/search";
import { Icon } from "./icons";

const ALL_HIGHLIGHT = "panda-lite-preview-search";
const ACTIVE_HIGHLIGHT = "panda-lite-preview-search-active";

interface HighlightRegistryLike {
  set(name: string, highlight: unknown): void;
  delete(name: string): void;
}

interface HighlightApi {
  registry: HighlightRegistryLike;
  create(ranges: Range[]): unknown;
}

/** CSS Custom Highlight API: no preview DOM mutation, so React/rendering stays intact. */
function highlightApi(): HighlightApi | null {
  const registry =
    typeof CSS === "undefined"
      ? undefined
      : (CSS as unknown as { highlights?: HighlightRegistryLike }).highlights;
  const HighlightCtor = (window as unknown as {
    Highlight?: new (...ranges: Range[]) => unknown;
  }).Highlight;
  if (!registry || !HighlightCtor) return null;
  return { registry, create: (ranges) => new HighlightCtor(...ranges) };
}

function clearHighlights(): void {
  const api = highlightApi();
  api?.registry.delete(ALL_HIGHLIGHT);
  api?.registry.delete(ACTIVE_HIGHLIGHT);
}

interface PreviewSearchPanelProps {
  containerRef: RefObject<HTMLDivElement | null>;
  /** Rendered preview HTML; changes trigger a fresh match pass. */
  contentKey: string;
  /** Incremented token from Ctrl+F; a new token reopens and focuses the panel. */
  requestToken: number;
  onClose(): void;
}

/** Preview find toolbar: read-only, no replace. See panda-live doc/design.md §11.5. */
export function PreviewSearchPanel({
  containerRef,
  contentKey,
  requestToken,
  onClose,
}: PreviewSearchPanelProps) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [options, setOptions] = useState<SearchOptions>(DEFAULT_SEARCH_OPTIONS);
  const [ranges, setRanges] = useState<Range[]>([]);
  const [active, setActive] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingFocusRef = useRef(false);
  const handledTokenRef = useRef(0);

  useEffect(() => {
    if (requestToken === 0 || requestToken === handledTokenRef.current) return;
    handledTokenRef.current = requestToken;
    setOpen(true);
    if (inputRef.current) inputRef.current.focus();
    else pendingFocusRef.current = true;
  }, [requestToken]);

  const focusInput = (el: HTMLInputElement | null): void => {
    inputRef.current = el;
    if (el && pendingFocusRef.current) {
      pendingFocusRef.current = false;
      el.focus();
    }
  };

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const host = containerRef.current;
      const regexInvalid = Boolean(term) && options.regex && buildSearchRegex(term, options) === null;
      setInvalid(regexInvalid);
      if (!host || !term || regexInvalid) {
        setRanges([]);
        setActive(0);
        clearHighlights();
        return;
      }
      const found: Range[] = [];
      const walker = window.document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || parent.closest("script, style, .preview-copy")) continue;
        for (const match of findMatches(node.nodeValue ?? "", term, options)) {
          const range = window.document.createRange();
          range.setStart(node, match.start);
          range.setEnd(node, match.end);
          found.push(range);
        }
      }
      setRanges(found);
      setActive(0);
      const api = highlightApi();
      if (api) api.registry.set(ALL_HIGHLIGHT, api.create(found));
    }, 80);
    return () => window.clearTimeout(timer);
  }, [open, term, options, contentKey, containerRef]);

  useEffect(() => {
    if (!open || ranges.length === 0) {
      highlightApi()?.registry.delete(ACTIVE_HIGHLIGHT);
      return;
    }
    const range = ranges[Math.min(active, ranges.length - 1)];
    if (!range) return;
    const api = highlightApi();
    if (api) api.registry.set(ACTIVE_HIGHLIGHT, api.create([range]));
    (range.startContainer.parentElement ?? containerRef.current)?.scrollIntoView({ block: "center" });
  }, [open, active, ranges, containerRef]);

  useEffect(() => clearHighlights, []);

  const close = (): void => {
    setOpen(false);
    clearHighlights();
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  if (!open) return null;

  const step = (direction: 1 | -1): void => {
    if (ranges.length === 0) return;
    setActive((current) => (current + direction + ranges.length) % ranges.length);
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    }
  };

  return (
    <div className="search-panel preview-search-panel" role="search" onKeyDown={onKeyDown}>
      <div className="search-row">
        <div className="search-field">
          <input
            ref={focusInput}
            className="search-input"
            placeholder={t("查找")}
            value={term}
            aria-label={t("查找内容")}
            onChange={(event) => setTerm(event.target.value)}
          />
          <button
            type="button"
            className="find-clear"
            aria-label={t("清除")}
            title={t("清除")}
            disabled={term.length === 0}
            onClick={() => {
              setTerm("");
              inputRef.current?.focus();
            }}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
        <button
          type="button"
          className={options.caseSensitive ? "find-toggle active" : "find-toggle"}
          aria-label={t("区分大小写")}
          aria-pressed={options.caseSensitive}
          title={t("区分大小写")}
          onClick={() => setOptions({ ...options, caseSensitive: !options.caseSensitive })}
        >
          <Icon name="case-sensitive" size={14} />
        </button>
        <button
          type="button"
          className={options.regex ? "find-toggle active" : "find-toggle"}
          aria-label={t("正则")}
          aria-pressed={options.regex}
          title={t("使用正则表达式")}
          onClick={() => setOptions({ ...options, regex: !options.regex })}
        >
          <Icon name="regex" size={14} />
        </button>
        <button
          type="button"
          className={options.wholeWord ? "find-toggle active" : "find-toggle"}
          aria-label={t("全词")}
          aria-pressed={options.wholeWord}
          title={t("全词匹配")}
          onClick={() => setOptions({ ...options, wholeWord: !options.wholeWord })}
        >
          <Icon name="whole-word" size={14} />
        </button>
        <span className="search-count" aria-live="polite">
          {invalid ? t("正则无效") : `${ranges.length === 0 ? 0 : active + 1} / ${ranges.length}`}
        </span>
        <button
          type="button"
          className="find-icon"
          aria-label={t("上一个")}
          title={t("上一个（Shift+Enter）")}
          disabled={ranges.length === 0}
          onClick={() => step(-1)}
        >
          <Icon name="arrow-up" size={14} />
        </button>
        <button
          type="button"
          className="find-icon"
          aria-label={t("下一个")}
          title={t("下一个（Enter）")}
          disabled={ranges.length === 0}
          onClick={() => step(1)}
        >
          <Icon name="arrow-down" size={14} />
        </button>
        <button type="button" className="find-icon" aria-label={t("关闭")} title={t("关闭")} onClick={close}>
          <Icon name="close" size={14} />
        </button>
      </div>
    </div>
  );
}
