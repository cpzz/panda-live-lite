import { diffWordsWithSpace } from "diff";
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { renderMarkdownToHtml } from "../formats/markdown/preview";
import type { DiffHunk, LineDiff } from "../shared/diff";

const SIMPLE_INLINE_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "LI"]);
const UNSAFE_INLINE_SELECTOR = "pre, table, img, svg, math, .katex, .diagram-svg, code";

const HTML_CACHE_LIMIT = 16;
const HTML_CACHE_MAX_CHARS = 200_000;
const htmlCache = new Map<string, string>();

/** Markdown highlighting is expensive; reuse HTML when switching tabs. */
function renderCached(markdown: string): Promise<string> {
  const cached = htmlCache.get(markdown);
  if (cached !== undefined) return Promise.resolve(cached);
  return renderMarkdownToHtml(markdown, { annotateSource: true }).then((html) => {
    if (markdown.length <= HTML_CACHE_MAX_CHARS) {
      if (htmlCache.size >= HTML_CACHE_LIMIT) {
        const oldest = htmlCache.keys().next().value;
        if (oldest !== undefined) htmlCache.delete(oldest);
      }
      htmlCache.set(markdown, html);
    }
    return html;
  });
}

interface UnitRange {
  start: number;
  end: number;
}

function unitElements(root: HTMLElement): HTMLElement[] {
  const units: HTMLElement[] = [];
  const pushList = (list: HTMLElement): void => {
    for (const item of Array.from(list.children)) {
      if (!(item instanceof HTMLElement) || item.tagName !== "LI") continue;
      units.push(item);
      for (const nested of Array.from(item.children)) {
        if (nested instanceof HTMLElement && (nested.tagName === "UL" || nested.tagName === "OL")) {
          pushList(nested);
        }
      }
    }
  };
  for (const child of Array.from(root.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.tagName === "UL" || child.tagName === "OL") {
      pushList(child);
    } else if (child.tagName === "TABLE") {
      const rows = Array.from(child.querySelectorAll("tr")).filter(
        (row) => row instanceof HTMLElement,
      ) as HTMLElement[];
      if (rows.length > 0) units.push(...rows);
      else units.push(child);
    } else if (child.tagName === "BLOCKQUOTE") {
      const paragraphs = Array.from(child.children).filter(
        (node): node is HTMLElement => node instanceof HTMLElement && node.tagName === "P",
      );
      if (paragraphs.length > 0) units.push(...paragraphs);
      else units.push(child);
    } else {
      units.push(child);
    }
  }
  return units;
}

function rangeOf(element: HTMLElement): UnitRange | null {
  const start = Number(element.dataset["srcLine"]);
  const end = Number(element.dataset["srcEndLine"] ?? element.dataset["srcLine"]);
  if (!Number.isFinite(start) || start <= 0) return null;
  return { start, end: Number.isFinite(end) && end >= start ? end : start };
}

function intersects(range: UnitRange, start: number, count: number): boolean {
  return count > 0 && range.start <= start + count - 1 && range.end >= start;
}

function hunkKindAt(hunks: readonly DiffHunk[], side: "old" | "new", range: UnitRange) {
  let kind: "add" | "change" | "delete" | null = null;
  for (const hunk of hunks) {
    if (side === "old") {
      if (hunk.kind === "delete" && intersects(range, hunk.oldStart, hunk.oldCount)) kind = "delete";
      if (hunk.kind === "change" && intersects(range, hunk.oldStart, hunk.oldCount)) kind = "change";
    } else {
      if (hunk.kind === "add" && intersects(range, hunk.newStart, hunk.newCount)) kind = "add";
      if (hunk.kind === "change" && intersects(range, hunk.newStart, hunk.newCount)) kind = "change";
    }
  }
  return kind;
}

function findUnit(host: HTMLElement, units: HTMLElement[], line: number): HTMLElement | null {
  return (
    units.find((unit) => {
      const range = rangeOf(unit);
      return range !== null && range.start <= line && range.end >= line;
    }) ?? null
  );
}

function applyInlineMarks(
  element: HTMLElement,
  oldLine: string,
  newLine: string,
  side: "old" | "new",
  originals: WeakMap<HTMLElement, string>,
): void {
  if (!SIMPLE_INLINE_TAGS.has(element.tagName)) return;
  if (element.querySelector(UNSAFE_INLINE_SELECTOR)) return;
  const parts = diffWordsWithSpace(oldLine, newLine);
  const fragment = document.createDocumentFragment();
  for (const part of parts) {
    if (side === "old" && part.removed) {
      const node = document.createElement("del");
      node.textContent = part.value;
      fragment.appendChild(node);
    } else if (side === "new" && part.added) {
      const node = document.createElement("ins");
      node.textContent = part.value;
      fragment.appendChild(node);
    } else if ((side === "old" && !part.added) || (side === "new" && !part.removed)) {
      fragment.appendChild(document.createTextNode(part.value));
    }
  }
  if (!originals.has(element)) originals.set(element, element.innerHTML);
  element.replaceChildren(fragment);
}

function decorate(
  host: HTMLElement,
  diff: LineDiff,
  side: "old" | "new",
  originals: WeakMap<HTMLElement, string>,
): HTMLElement[] {
  for (const node of Array.from(host.querySelectorAll(".diff-render-ghost"))) node.remove();
  const units = unitElements(host);
  for (const unit of units) {
    const original = originals.get(unit);
    if (original !== undefined) unit.innerHTML = original;
    unit.classList.remove("diff-render-add", "diff-render-change", "diff-render-delete");
  }
  for (const unit of units) {
    const range = rangeOf(unit);
    if (!range) continue;
    const kind = hunkKindAt(diff.hunks, side, range);
    if (kind) unit.classList.add(`diff-render-${kind}`);
  }

  for (const hunk of diff.hunks) {
    if (hunk.kind !== "change") continue;
    const oldLines = hunk.oldText.split("\n");
    const newLines = hunk.newText.split("\n");
    const pairs = Math.min(hunk.oldCount, hunk.newCount);
    for (let index = 0; index < pairs; index += 1) {
      const line = side === "old" ? hunk.oldStart + index : hunk.newStart + index;
      const unit = findUnit(host, units, line);
      if (unit) applyInlineMarks(unit, oldLines[index] ?? "", newLines[index] ?? "", side, originals);
    }
  }

  if (side !== "new") return units;
  for (const hunk of diff.hunks) {
    if (hunk.kind !== "delete") continue;
    const ghost = document.createElement("div");
    ghost.className = "diff-render-ghost diff-render-delete";
    ghost.textContent = hunk.oldText.replace(/\n$/, "");
    const anchor = findUnit(host, units, hunk.newStart);
    if (anchor) anchor.before(ghost);
    else host.appendChild(ghost);
  }
  return units;
}

/** Markdown rendered diff: block colours, inline ins/del and deletion ghosts. */
export function RenderedDiffPane({
  oldText,
  newText,
  diff,
  oldLabel,
  newLabel,
  reveal = null,
  active,
}: {
  oldText: string;
  newText: string;
  diff: LineDiff;
  oldLabel: string;
  newLabel: string;
  reveal?: { line: number; token: number } | null;
  active: boolean;
}) {
  const [html, setHtml] = useState<{ old: string; next: string } | null>(null);
  const [error, setError] = useState("");
  const oldHostRef = useRef<HTMLDivElement>(null);
  const newHostRef = useRef<HTMLDivElement>(null);
  const originalsRef = useRef(new WeakMap<HTMLElement, string>());

  useEffect(() => {
    let disposed = false;
    setError("");
    void Promise.all([renderCached(oldText), renderCached(newText)])
      .then(([old, next]) => {
        if (!disposed) setHtml({ old, next });
      })
      .catch((cause: unknown) => {
        if (!disposed) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => {
      disposed = true;
    };
  }, [newText, oldText]);

  useEffect(() => {
    if (!html) return;
    const oldHost = oldHostRef.current;
    const newHost = newHostRef.current;
    if (!oldHost || !newHost) return;
    decorate(oldHost, diff, "old", originalsRef.current);
    decorate(newHost, diff, "new", originalsRef.current);
  }, [diff, html]);

  useEffect(() => {
    if (!active || !reveal || !html) return;
    const host = newHostRef.current;
    if (!host) return;
    const units = unitElements(host);
    const target = findUnit(host, units, reveal.line);
    if (target) target.scrollIntoView({ block: "center", behavior: "auto" });
  }, [active, html, reveal]);

  if (error) return <p className="git-status error">{error}</p>;
  if (!html) return <p className="git-status">{t("对比中…")}</p>;

  return (
    <div className="git-rendered">
      <section className="git-rendered-side" aria-label={t("改动前")}>
        <div className="git-split-label">{oldLabel}</div>
        <div className="git-rendered-body">
          <div
            className="markdown-body git-rendered-content"
            ref={oldHostRef}
            dangerouslySetInnerHTML={{ __html: html.old }}
          />
        </div>
      </section>
      <section className="git-rendered-side" aria-label={t("改动后")}>
        <div className="git-split-label">{newLabel}</div>
        <div className="git-rendered-body">
          <div
            className="markdown-body git-rendered-content"
            ref={newHostRef}
            dangerouslySetInnerHTML={{ __html: html.next }}
          />
        </div>
      </section>
    </div>
  );
}
