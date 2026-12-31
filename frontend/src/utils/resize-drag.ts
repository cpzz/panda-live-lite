export interface ResizeDragHandlers {
  onMove: (event: PointerEvent) => void;
  onEnd: () => void;
}

/**
 * Start a splitter drag that stays responsive over embedded iframes.
 *
 * Chromium/WebView2 routes pointer events to the <iframe> under the cursor
 * rather than the parent window, so a plain `window` pointermove listener
 * stalls as soon as the pointer crosses an HTML preview frame. Capturing the
 * pointer on the splitter keeps events targeted at the parent document, and
 * `body.resizing` disables iframe pointer-events as a belt-and-braces guard.
 */
export function startResizeDrag(
  element: HTMLElement,
  pointerId: number,
  handlers: ResizeDragHandlers,
): void {
  let finished = false;
  const finish = (): void => {
    if (finished) return;
    finished = true;
    window.removeEventListener("pointermove", handlers.onMove);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    element.removeEventListener("lostpointercapture", finish);
    document.body.classList.remove("resizing");
    handlers.onEnd();
  };

  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Pointer capture is best-effort; disabling iframe pointer-events still
    // prevents frames from swallowing the drag.
  }

  document.body.classList.add("resizing");
  window.addEventListener("pointermove", handlers.onMove);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
  element.addEventListener("lostpointercapture", finish);
}
