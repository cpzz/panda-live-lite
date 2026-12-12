import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { renderMarkdownToHtml } from "../formats/markdown/preview";
import {
  inlineWordSegments,
  type DiffHunk,
  type LineDiff,
} from "../shared/diff";

const SKIP_TEXT_SELECTOR = "pre, code, svg, math, .katex, .diagram-svg, script, style";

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

/** Visible text nodes in document order, excluding elements whose text must not be rewritten. */
function textNodesFor(element: HTMLElement): Text[] {
  const nodes: Text[] = [];
  const walk = (parent: Node): void => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        if ((child.textContent ?? "").length > 0) nodes.push(child as Text);
        continue;
      }
      if (!(child instanceof HTMLElement)) continue;
      if (child.matches(SKIP_TEXT_SELECTOR)) continue;
      walk(child);
    }
  };
  walk(element);
  return nodes;
}

type InlinePiece =
  | { kind: "text"; from: number; to: number; mark: boolean; text: string }
  | { kind: "delete"; at: number; text: string };

function inlinePieces(before: string, after: string): InlinePiece[] {
  const segments = inlineWordSegments(before, after);
  if (segments.length === 1 && segments[0]?.kind === "same") return [];
  const pieces: InlinePiece[] = [];
  let cursor = 0;
  for (const segment of segments) {
    if (segment.text.length === 0) continue;
    if (segment.kind === "del") {
      pieces.push({ kind: "delete", at: cursor, text: segment.text });
      continue;
    }
    const from = cursor;
    const to = cursor + segment.text.length;
    pieces.push({ kind: "text", from, to, mark: segment.kind === "ins", text: segment.text });
    cursor = to;
  }
  return pieces;
}

/** Show both removed and added text inside ordinary rendered prose. */
function applyInlineWordDiff(element: HTMLElement, before: string, after: string): void {
  if (before === after) return;
  const nodes = textNodesFor(element);
  if (nodes.length === 0) {
    const emptyFragment = document.createDocumentFragment();
    for (const segment of inlineWordSegments(before, after)) {
      if (segment.kind === "same") continue;
      const mark = document.createElement(segment.kind === "del" ? "del" : "ins");
      mark.textContent = segment.text;
      emptyFragment.appendChild(mark);
    }
    if (emptyFragment.childNodes.length > 0) element.appendChild(emptyFragment);
    return;
  }
  const pieces = inlinePieces(before, after);
  if (pieces.length === 0) return;
  let offset = 0;
  for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
    const node = nodes[nodeIndex]!;
    const value = node.nodeValue ?? "";
    const start = offset;
    const end = start + value.length;
    const fragment = document.createDocumentFragment();
    let cursor = start;
    const appendPlain = (to: number): void => {
      if (to <= cursor) return;
      fragment.appendChild(document.createTextNode(value.slice(cursor - start, to - start)));
      cursor = to;
    };
    for (const piece of pieces) {
      if (piece.kind === "delete") {
        const atLastBoundary = piece.at === end && nodeIndex === nodes.length - 1;
        if (piece.at < start || (piece.at >= end && !atLastBoundary)) continue;
        appendPlain(Math.max(piece.at, start));
        const mark = document.createElement("del");
        mark.textContent = piece.text;
        fragment.appendChild(mark);
        continue;
      }
      const from = Math.max(piece.from, start);
      const to = Math.min(piece.to, end);
      if (from >= to) continue;
      appendPlain(from);
      const text = piece.text.slice(from - piece.from, to - piece.from);
      if (piece.mark) {
        const mark = document.createElement("ins");
        mark.textContent = text;
        fragment.appendChild(mark);
      } else {
        fragment.appendChild(document.createTextNode(text));
      }
      cursor = to;
    }
    appendPlain(end);
    node.parentNode?.replaceChild(fragment, node);
    offset = end;
  }
}

function decorate(
  host: HTMLElement,
  oldHtml: string,
  diff: LineDiff,
  originals: WeakMap<HTMLElement, string>,
): HTMLElement[] {
  const units = unitElements(host);
  for (const unit of units) {
    const original = originals.get(unit);
    if (original !== undefined) unit.innerHTML = original;
    else originals.set(unit, unit.innerHTML);
    delete unit.dataset["changeHint"];
    unit.classList.remove("diff-render-add", "diff-render-change", "diff-render-delete");
  }
  for (const unit of units) {
    const range = rangeOf(unit);
    if (!range) continue;
    const kind = hunkKindAt(diff.hunks, "new", range);
    if (!kind) continue;
    unit.classList.add(`diff-render-${kind}`);
  }

  // Rendered text drops Markdown syntax (backticks, emphasis), so source-line
  // word offsets do not match. Render the old side too and diff visible text.
  const oldHost = document.createElement("div");
  oldHost.innerHTML = oldHtml;
  const oldUnits = unitElements(oldHost);
  for (const hunk of diff.hunks) {
    if (hunk.kind !== "change") continue;
    const pairs = Math.min(hunk.oldCount, hunk.newCount);
    for (let index = 0; index < pairs; index += 1) {
      const unit = findUnit(host, units, hunk.newStart + index);
      if (!unit) continue;
      const oldUnit = findUnit(oldHost, oldUnits, hunk.oldStart + index);
      const after = textNodesFor(unit)
        .map((node) => node.nodeValue ?? "")
        .join("");
      const before = oldUnit
        ? textNodesFor(oldUnit)
            .map((node) => node.nodeValue ?? "")
            .join("")
        : hunk.oldText.split("\n")[index] ?? "";
      applyInlineWordDiff(unit, before, after);
    }
  }

  return units;
}

/** Rendered target side: removed and added prose marked inline, complex structures kept intact. */
export function RenderedDiffPane({
  oldText,
  newText,
  diff,
  reveal = null,
  active,
}: {
  oldText: string;
  newText: string;
  diff: LineDiff;
  reveal?: { line: number; token: number } | null;
  active: boolean;
}) {
  const [html, setHtml] = useState<{ old: string; next: string } | null>(null);
  const [error, setError] = useState("");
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
    const newHost = newHostRef.current;
    if (!newHost) return;
    decorate(newHost, html.old, diff, originalsRef.current);
  }, [diff, html]);

  useEffect(() => {
    if (!active || !reveal || !html) return;
    const host = newHostRef.current;
    if (!host) return;
    const units = unitElements(host);
    const target = findUnit(host, units, reveal.line);
    if (target) target.scrollIntoView({ block: "center", behavior: "auto" });
  }, [active, html, reveal?.line, reveal?.token]);

  if (error) return <p className="git-status error">{error}</p>;
  if (!html) return <p className="git-status">{t("对比中…")}</p>;

  return (
    <div className="git-rendered">
      <section className="git-rendered-side" aria-label={t("目标")}>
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
