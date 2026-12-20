import type { OutlineItem } from "../formats/outline";
import {
  type LineAnchorGeometry,
  isBoxVisible,
  nearestAnchorForLine,
  nearestAnchorForViewportTop,
  monotonicAnchorIndices,
  ratioScrollTop,
} from "../shared/scroll";

/** Viewport marker used by every mode so a position maps to the same place. */
export const VIEW_ANCHOR_RATIO = 1 / 3;

/**
 * Heading ordinal whose source line is the last one not after `line`.
 * WYSIWYG cannot map to a source line directly, so it uses heading ordinals.
 */
export function headingIndexForLine(outline: readonly OutlineItem[], line: number): number {
  let index = 0;
  for (const item of outline) {
    if (item.line <= line) index = item.index;
    else break;
  }
  return index;
}

/** Source line for a heading ordinal, or null when the outline has no heading. */
export function lineForHeadingIndex(outline: readonly OutlineItem[], index: number): number | null {
  const item = outline[index];
  return item ? item.line : null;
}

/** Collect visible, strictly increasing source-line anchors from a preview scroller. */
export function collectPreviewAnchors(scroller: HTMLElement): {
  elements: HTMLElement[];
  anchors: LineAnchorGeometry[];
} {
  const elements = [...scroller.querySelectorAll<HTMLElement>("[data-src-line]")].filter((element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && !element.parentElement?.closest("[data-src-line]");
  });
  const hostRect = scroller.getBoundingClientRect();
  const scrollTop = scroller.scrollTop;
  const candidates: LineAnchorGeometry[] = elements.map((element) => {
    const rect = element.getBoundingClientRect();
    const start = Number(element.dataset.srcLine);
    const end = Number(element.dataset.srcEndLine ?? element.dataset.srcLine);
    return {
      start: Number.isFinite(start) ? start : 1,
      end: Number.isFinite(end) ? end : start,
      top: rect.top - hostRect.top + scrollTop,
      bottom: rect.bottom - hostRect.top + scrollTop,
    };
  });
  const indices = monotonicAnchorIndices(candidates);
  return {
    elements: indices.map((index) => elements[index]!),
    anchors: indices.map((index) => candidates[index]!),
  };
}

/** Read the source line sitting at the viewport ratio in a preview scroller. */
export function previewLineAtRatio(scroller: HTMLElement, ratio = VIEW_ANCHOR_RATIO): number | null {
  const { anchors } = collectPreviewAnchors(scroller);
  if (anchors.length === 0) return null;
  const marker = scroller.scrollTop + scroller.clientHeight * ratio;
  const index = nearestAnchorForViewportTop(anchors, marker);
  return index === null ? null : anchors[index]!.start;
}

/** Scroll a preview scroller so the anchor for `line` sits at the viewport ratio. */
export function revealLineInPreview(
  scroller: HTMLElement,
  line: number,
  ratio = VIEW_ANCHOR_RATIO,
): void {
  const { elements, anchors } = collectPreviewAnchors(scroller);
  if (anchors.length === 0) return;
  const index = nearestAnchorForLine(anchors, line);
  if (index === null) return;
  const rect = elements[index]!.getBoundingClientRect();
  scroller.scrollTop = ratioScrollTop(
    scroller.scrollTop,
    rect.top - scroller.getBoundingClientRect().top,
    scroller.clientHeight,
    ratio,
  );
}

/**
 * True when the anchor box for `line` already intersects the preview viewport.
 * Returns false when no anchor maps to the line, so the caller falls back to
 * positioning.
 */
export function isLineVisibleInPreview(scroller: HTMLElement, line: number): boolean {
  const { elements, anchors } = collectPreviewAnchors(scroller);
  const index = nearestAnchorForLine(anchors, line);
  if (index === null) return false;
  const anchor = anchors[index]!;
  const hostRect = scroller.getBoundingClientRect();
  const rect = elements[index]!.getBoundingClientRect();
  // Anchor geometry is measured in scroll-content coordinates; the element
  // rect is in viewport coordinates, so add scrollTop to convert back.
  const offset = rect.top - hostRect.top + scroller.scrollTop;
  return isBoxVisible(offset, anchor.bottom - anchor.top, scroller.scrollTop, scroller.clientHeight);
}

/** Read the heading ordinal sitting at the viewport ratio in a WYSIWYG host. */
export function wysiwygHeadingAtRatio(
  host: HTMLElement,
  ratio = VIEW_ANCHOR_RATIO,
): number | null {
  const headings = [...host.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")];
  if (headings.length === 0) return null;
  const hostRect = host.getBoundingClientRect();
  const marker = hostRect.top + host.clientHeight * ratio;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  headings.forEach((heading, index) => {
    const distance = Math.abs(heading.getBoundingClientRect().top - marker);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

/**
 * True when the heading at `index` already intersects the WYSIWYG viewport.
 * Returns false when the heading is missing, so the caller falls back to
 * positioning.
 */
export function isHeadingVisibleInWysiwyg(host: HTMLElement, index: number): boolean {
  const headings = [...host.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")];
  const target = headings[index];
  if (!target) return false;
  const hostRect = host.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const offset = rect.top - hostRect.top + host.scrollTop;
  return isBoxVisible(offset, rect.height, host.scrollTop, host.clientHeight);
}
