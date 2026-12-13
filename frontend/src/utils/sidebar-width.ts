/** Sidebar width constraints, kept in sync with the CSS flex-basis variable. */
export const SIDEBAR_WIDTH_KEY = "panda-lite.sidebarWidth";
export const SIDEBAR_WIDTH_DEFAULT = 250;
export const SIDEBAR_WIDTH_MIN = 180;
/** Floor of the dynamic upper bound; mirrors the 480px in CSS max-width. */
export const SIDEBAR_WIDTH_MAX_FLOOR = 480;

/** Upper bound: the larger of 60% of the container width and 480px. */
export function sidebarMaxWidth(containerWidth: number): number {
  return Math.max(containerWidth * 0.6, SIDEBAR_WIDTH_MAX_FLOOR);
}

/** Clamp a dragged width to the allowed range; invalid input falls back to default. */
export function clampSidebarWidth(width: number, maxWidth: number = SIDEBAR_WIDTH_MAX_FLOOR): number {
  if (!Number.isFinite(width)) return SIDEBAR_WIDTH_DEFAULT;
  return Math.min(maxWidth, Math.max(SIDEBAR_WIDTH_MIN, Math.round(width)));
}

/** Parse a persisted width string, falling back to default on missing or malformed input. */
export function parseStoredSidebarWidth(raw: string | null, maxWidth: number = SIDEBAR_WIDTH_MAX_FLOOR): number {
  if (raw === null || raw.trim() === "") return SIDEBAR_WIDTH_DEFAULT;
  const value = Number(raw);
  return Number.isFinite(value) ? clampSidebarWidth(value, maxWidth) : SIDEBAR_WIDTH_DEFAULT;
}
