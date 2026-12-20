import { describe, expect, it } from "vitest";
import type { OutlineItem } from "../../src/formats/outline";
import {
  headingIndexForLine,
  isHeadingVisibleInWysiwyg,
  isLineVisibleInPreview,
  lineForHeadingIndex,
  VIEW_ANCHOR_RATIO,
} from "../../src/app/view-position";

/** Minimal element stub: querySelector + viewport/scroll geometry. */
function stubElement(overrides: {
  rect?: { top: number; bottom: number };
  html?: string;
  headings?: Array<{ top: number; bottom: number }>;
  anchors?: Array<{ top: number; bottom: number; line: number }>;
  clientHeight?: number;
  scrollTop?: number;
}): HTMLElement {
  const scrollTop = overrides.scrollTop ?? 0;
  const el = {
    scrollTop,
    clientHeight: overrides.clientHeight ?? 400,
    getBoundingClientRect: () => overrides.rect ?? { top: 0, bottom: 400 },
    querySelectorAll: (selector: string) => {
      if (selector.includes("h1")) {
        return (overrides.headings ?? []).map((h) => ({
          getBoundingClientRect: () => ({ top: h.top, bottom: h.bottom, height: h.bottom - h.top }),
        }));
      }
      return (overrides.anchors ?? []).map((a) => ({
        dataset: { srcLine: String(a.line), srcEndLine: String(a.line) },
        getBoundingClientRect: () => ({ top: a.top, bottom: a.bottom, width: 100, height: a.bottom - a.top }),
        parentElement: { closest: () => null },
      }));
    },
  };
  return el as unknown as HTMLElement;
}

const outline: OutlineItem[] = [
  { index: 0, level: 1, text: "A", line: 1, kind: "heading", symbol: "标题" },
  { index: 1, level: 2, text: "B", line: 20, kind: "heading", symbol: "标题" },
  { index: 2, level: 1, text: "C", line: 50, kind: "heading", symbol: "标题" },
];

describe("cross-mode view position", () => {
  it("uses a 1/3 viewport marker for every mode", () => {
    expect(VIEW_ANCHOR_RATIO).toBeCloseTo(1 / 3);
  });

  it("maps a source line to the nearest preceding heading ordinal", () => {
    expect(headingIndexForLine(outline, 1)).toBe(0);
    expect(headingIndexForLine(outline, 19)).toBe(0);
    expect(headingIndexForLine(outline, 20)).toBe(1);
    expect(headingIndexForLine(outline, 49)).toBe(1);
    expect(headingIndexForLine(outline, 60)).toBe(2);
  });

  it("returns the first heading for lines before the first outline item", () => {
    expect(headingIndexForLine(outline, 0)).toBe(0);
    expect(headingIndexForLine([], 12)).toBe(0);
  });

  it("maps a heading ordinal back to its source line", () => {
    expect(lineForHeadingIndex(outline, 0)).toBe(1);
    expect(lineForHeadingIndex(outline, 2)).toBe(50);
    expect(lineForHeadingIndex(outline, 5)).toBeNull();
    expect(lineForHeadingIndex([], 0)).toBeNull();
  });

  it("round-trips a heading through line and back", () => {
    for (const item of outline) {
      const line = lineForHeadingIndex(outline, item.index);
      expect(headingIndexForLine(outline, line!)).toBe(item.index);
    }
  });
});

describe("already-visible target detection", () => {
  it("skips reposition when the preview anchor is in view", () => {
    const scroller = stubElement({
      rect: { top: 0, bottom: 400 },
      clientHeight: 400,
      anchors: [{ top: 120, bottom: 160, line: 10 }],
    });
    expect(isLineVisibleInPreview(scroller, 10)).toBe(true);
  });

  it("repositions when the preview anchor is off screen", () => {
    const scroller = stubElement({
      rect: { top: 0, bottom: 400 },
      clientHeight: 400,
      anchors: [{ top: 500, bottom: 540, line: 10 }],
    });
    expect(isLineVisibleInPreview(scroller, 10)).toBe(false);
  });

  it("repositions when the preview has no source anchors", () => {
    const scroller = stubElement({
      rect: { top: 0, bottom: 400 },
      anchors: [],
    });
    expect(isLineVisibleInPreview(scroller, 10)).toBe(false);
  });

  it("skips reposition when the WYSIWYG heading is in view", () => {
    const host = stubElement({
      rect: { top: 0, bottom: 400 },
      clientHeight: 400,
      headings: [{ top: 150, bottom: 180 }],
    });
    expect(isHeadingVisibleInWysiwyg(host, 0)).toBe(true);
  });

  it("repositions when the WYSIWYG heading is scrolled past", () => {
    const host = stubElement({
      rect: { top: 0, bottom: 400 },
      clientHeight: 400,
      scrollTop: 300,
      headings: [{ top: -150, bottom: -120 }],
    });
    expect(isHeadingVisibleInWysiwyg(host, 0)).toBe(false);
  });

  it("repositions when the WYSIWYG heading is missing", () => {
    const host = stubElement({ rect: { top: 0, bottom: 400 } });
    expect(isHeadingVisibleInWysiwyg(host, 0)).toBe(false);
  });
});
