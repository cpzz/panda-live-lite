/**
 * Lucide icons for the find/replace controls, copied from lucide.dev.
 *
 * The React preview toolbar and the CodeMirror DOM panel render from this
 * single source so both find bars stay visually identical. All outlines use
 * the Lucide 24x24 stroke convention (no filled paths, no even-odd rules).
 */
export interface FindIconShape {
  /** SVG child markup, e.g. a `<path>` or `<circle>` element. */
  markup: string;
}

export const FIND_ICON_MARKUP = {
  caseSensitive:
    '<path d="m2 16 4.039-9.69a.5.5 0 0 1 .923 0L11 16"/>' +
    '<path d="M22 9v7"/>' +
    '<path d="M3.304 13h6.392"/>' +
    '<circle cx="18.5" cy="12.5" r="3.5"/>',
  wholeWord:
    '<circle cx="7" cy="12" r="3"/>' +
    '<path d="M10 9v6"/>' +
    '<circle cx="17" cy="12" r="3"/>' +
    '<path d="M14 7v8"/>' +
    '<path d="M22 17v1c0 .5-.5 1-1 1H3c-.5 0-1-.5-1-1v-1"/>',
  regex:
    '<path d="M17 3v10"/>' +
    '<path d="m12.67 5.5 8.66 5"/>' +
    '<path d="m12.67 10.5 8.66-5"/>' +
    '<path d="M9 17a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2z"/>',
  previous: '<path d="m18 15-6-6-6 6"/>',
  next: '<path d="m6 9 6 6 6-6"/>',
  replace:
    '<path d="M14 4a1 1 0 0 1 1-1"/>' +
    '<path d="M15 10a1 1 0 0 1-1-1"/>' +
    '<path d="M21 4a1 1 0 0 0-1-1"/>' +
    '<path d="M21 9a1 1 0 0 1-1 1"/>' +
    '<path d="m3 7 3 3 3-3"/>' +
    '<path d="M6 10V5a2 2 0 0 1 2-2h2"/>' +
    '<rect x="3" y="14" width="7" height="7" rx="1"/>',
  replaceAll:
    '<path d="M14 14a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1"/>' +
    '<path d="M14 4a1 1 0 0 1 1-1"/>' +
    '<path d="M15 10a1 1 0 0 1-1-1"/>' +
    '<path d="M19 14a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1"/>' +
    '<path d="M21 4a1 1 0 0 0-1-1"/>' +
    '<path d="M21 9a1 1 0 0 1-1 1"/>' +
    '<path d="m3 7 3 3 3-3"/>' +
    '<path d="M6 10V5a2 2 0 0 1 2-2h2"/>' +
    '<rect x="3" y="14" width="7" height="7" rx="1"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
} as const;

export type FindIconName = keyof typeof FIND_ICON_MARKUP;

/** SVG markup for the CodeMirror DOM panel (no React runtime there). */
export function findIconSvg(name: FindIconName, size = 16): string {
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
    `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">` +
    `${FIND_ICON_MARKUP[name]}</svg>`
  );
}
