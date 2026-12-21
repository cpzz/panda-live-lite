import { describe, expect, it } from "vitest";
import {
  centeredScrollTop,
  elementScrollRatio,
  isBoxVisible,
  isEchoScroll,
  monotonicAnchorIndices,
  nearestAnchorForLine,
  nearestAnchorForViewportTop,
  ratioMargin,
  ratioScrollTop,
  scrollTopForRatio,
  type LineAnchorGeometry,
} from "../../src/shared/scroll";

const anchors: LineAnchorGeometry[] = [
  { start: 1, end: 4, top: 0, bottom: 90 },
  { start: 5, end: 9, top: 100, bottom: 220 },
  { start: 12, end: 15, top: 230, bottom: 340 },
];

describe("split-view scroll helpers", () => {
  it("maps a viewport ratio to scrollTop and clamps at the top", () => {
    expect(ratioScrollTop(200, 40, 300, 1 / 3)).toBe(140);
    expect(ratioScrollTop(10, -50, 300, 1 / 3)).toBe(0);
    expect(ratioMargin(300, 1 / 3)).toBe(100);
    expect(ratioMargin(10, 1 / 3)).toBeCloseTo(10 / 3);
  });

  it("centers a measured rect inside its scroll container", () => {
    expect(centeredScrollTop(200, 500, 400, 20)).toBe(510);
    expect(centeredScrollTop(0, 10, 400, 20)).toBe(0);
  });

  it("reads and writes scroll ratios within the valid range", () => {
    const element = { scrollHeight: 1000, clientHeight: 400, scrollTop: 150 } as HTMLElement;
    expect(elementScrollRatio(element)).toBeCloseTo(0.25);
    expect(scrollTopForRatio(element, 0.5)).toBe(300);
    expect(scrollTopForRatio(element, 2)).toBe(600);
    expect(scrollTopForRatio(element, Number.NaN)).toBe(0);

    const short = { scrollHeight: 200, clientHeight: 200, scrollTop: 0 } as HTMLElement;
    expect(elementScrollRatio(short)).toBeNull();
  });

  it("finds the closest source line anchor", () => {
    expect(nearestAnchorForLine(anchors, 6)).toBe(1);
    expect(nearestAnchorForLine(anchors, 11)).toBe(2);
    expect(nearestAnchorForLine([], 3)).toBeNull();
  });

  it("uses anchor tops when matching the viewport marker", () => {
    expect(nearestAnchorForViewportTop(anchors, 105)).toBe(1);
    expect(nearestAnchorForViewportTop(anchors, 228)).toBe(2);
    expect(nearestAnchorForViewportTop([], 100)).toBeNull();
  });

  it("drops nested or backwards anchors before syncing", () => {
    const noisy = [
      ...anchors,
      { start: 3, end: 3, top: 20, bottom: 40 },
      { start: 2, end: 2, top: 10, bottom: 30 },
    ];
    expect(monotonicAnchorIndices(noisy)).toEqual([0, 1, 2]);
  });
});

describe("target box visibility", () => {
  // 400px viewport, 10% edge margin => visible band (40, 360).
  const viewport = 400;

  it("treats a box fully inside the viewport as visible", () => {
    expect(isBoxVisible(120, 30, 0, viewport)).toBe(true);
  });

  it("treats a box below or above the viewport as not visible", () => {
    expect(isBoxVisible(420, 30, 0, viewport)).toBe(false);
    expect(isBoxVisible(100, 30, 200, viewport)).toBe(false);
  });

  it("counts a tall box covering the viewport as visible", () => {
    expect(isBoxVisible(0, 1000, 0, viewport)).toBe(true);
  });

  it("ignores a box touching only the edge margin", () => {
    expect(isBoxVisible(10, 20, 0, viewport)).toBe(false);
    expect(isBoxVisible(370, 20, 0, viewport)).toBe(false);
  });

  it("returns false for a zero-height viewport", () => {
    expect(isBoxVisible(0, 30, 0, 0)).toBe(false);
  });
});

describe("split-view echo suppression", () => {
  const pending = { top: 300, until: 1000 };

  it("keeps echoing every event near the written target within the window", () => {
    expect(isEchoScroll(pending, 300, 900)).toEqual({ echo: true, keep: true });
    expect(isEchoScroll(pending, 301, 950)).toEqual({ echo: true, keep: true });
    expect(isEchoScroll(pending, 299, 999)).toEqual({ echo: true, keep: true });
  });

  it("drops the echo when a real scroll moves away from the target", () => {
    expect(isEchoScroll(pending, 320, 900)).toEqual({ echo: false, keep: false });
  });

  it("drops the echo when the window expires", () => {
    expect(isEchoScroll(pending, 300, 1001)).toEqual({ echo: false, keep: false });
  });

  it("has no echo when nothing is pending", () => {
    expect(isEchoScroll(undefined, 300, 900)).toEqual({ echo: false, keep: false });
  });
});
