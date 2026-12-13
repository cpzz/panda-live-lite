import { describe, expect, it } from "vitest";
import {
  clampSidebarWidth,
  parseStoredSidebarWidth,
  sidebarMaxWidth,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX_FLOOR,
  SIDEBAR_WIDTH_MIN,
} from "../../src/utils/sidebar-width";

describe("sidebarMaxWidth", () => {
  it("takes 60% of the container once it exceeds the floor", () => {
    expect(sidebarMaxWidth(1000)).toBe(600);
    expect(sidebarMaxWidth(2000)).toBe(1200);
  });

  it("never drops below the 480px floor", () => {
    expect(sidebarMaxWidth(600)).toBe(SIDEBAR_WIDTH_MAX_FLOOR);
    expect(sidebarMaxWidth(0)).toBe(SIDEBAR_WIDTH_MAX_FLOOR);
  });
});

describe("clampSidebarWidth", () => {
  it("keeps widths inside the allowed range", () => {
    expect(clampSidebarWidth(300)).toBe(300);
    expect(clampSidebarWidth(SIDEBAR_WIDTH_MIN - 200)).toBe(SIDEBAR_WIDTH_MIN);
    expect(clampSidebarWidth(SIDEBAR_WIDTH_MAX_FLOOR + 200)).toBe(SIDEBAR_WIDTH_MAX_FLOOR);
  });

  it("honors a dynamic upper bound from the container", () => {
    expect(clampSidebarWidth(900, sidebarMaxWidth(1000))).toBe(600);
    expect(clampSidebarWidth(900, sidebarMaxWidth(2000))).toBe(900);
  });

  it("rounds fractional drag distances and rejects invalid numbers", () => {
    expect(clampSidebarWidth(250.6)).toBe(251);
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_WIDTH_DEFAULT);
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY)).toBe(SIDEBAR_WIDTH_DEFAULT);
  });
});

describe("parseStoredSidebarWidth", () => {
  it("reads a persisted width", () => {
    expect(parseStoredSidebarWidth("320")).toBe(320);
  });

  it("falls back to default for missing or malformed values", () => {
    expect(parseStoredSidebarWidth(null)).toBe(SIDEBAR_WIDTH_DEFAULT);
    expect(parseStoredSidebarWidth("abc")).toBe(SIDEBAR_WIDTH_DEFAULT);
    expect(parseStoredSidebarWidth("")).toBe(SIDEBAR_WIDTH_DEFAULT);
  });

  it("clamps out-of-range persisted values", () => {
    expect(parseStoredSidebarWidth("20")).toBe(SIDEBAR_WIDTH_MIN);
    expect(parseStoredSidebarWidth("9999")).toBe(SIDEBAR_WIDTH_MAX_FLOOR);
  });

  it("clamps persisted values against a dynamic upper bound", () => {
    expect(parseStoredSidebarWidth("900", sidebarMaxWidth(1000))).toBe(600);
  });
});
