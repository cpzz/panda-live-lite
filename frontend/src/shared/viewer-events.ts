import { t } from "../i18n";

/** Event used to request the enlarged viewer for images and diagram SVGs. */
export const VIEWER_OPEN_EVENT = "panda-live-lite:viewer-open";

/** Event used to jump a PDF preview to a 1-based page (e.g. from the outline). */
export const PDF_PAGE_JUMP_EVENT = "panda-live-lite:pdf-jump-page";

/** Payload for the enlarged viewer: image src/alt or sanitized SVG string. */
export type ViewerOpenDetail =
  | { kind: "image"; src: string; alt?: string }
  | { kind: "svg"; svg: string };

export function openViewer(detail: ViewerOpenDetail): void {
  window.dispatchEvent(new CustomEvent(VIEWER_OPEN_EVENT, { detail }));
}

export function jumpPdfPage(page: number): void {
  window.dispatchEvent(new CustomEvent(PDF_PAGE_JUMP_EVENT, { detail: page }));
}

const EXPAND_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>';

/**
 * Attach a hover button that opens the enlarged viewer. The payload is
 * resolved on click because image src can change asynchronously (relative
 * path hydration, large-image placeholder replacement).
 */
export function attachViewerExpandButton(
  host: HTMLElement,
  resolveDetail: () => ViewerOpenDetail | null,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "diagram-expand";
  button.setAttribute("aria-label", t("放大查看"));
  button.title = t("放大查看");
  button.innerHTML = EXPAND_ICON;
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const detail = resolveDetail();
    if (detail) openViewer(detail);
  });
  host.append(button);
  return button;
}
