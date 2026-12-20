/** postMessage protocol shared by the HTML preview iframe bridge and its host. */

export const MSG_HTML_READY = "panda-lite:html-preview:ready";
export const MSG_HTML_GESTURE = "panda-lite:html-preview:gesture";
export const MSG_HTML_APPLY = "panda-lite:html-preview:apply";
export const MSG_HTML_FIT_REQUEST = "panda-lite:html-preview:fit-width-request";
export const MSG_HTML_FIT_RESULT = "panda-lite:html-preview:fit-width-result";
export const MSG_HTML_NAVIGATE = "panda-lite:html-preview:navigate";
/** Parent to iframe: app theme so documents with data-theme styles can follow. */
export const MSG_HTML_THEME = "panda-lite:html-preview:theme";
/** Embedded html fence: iframe reports its content height so the host can fit it. */
export const MSG_HTML_HEIGHT = "panda-lite:html-preview:height";
/** Embedded html fence: a file is being dragged over the iframe. */
export const MSG_HTML_FILE_DRAG = "panda-lite:html-preview:file-drag";
/** DOM event on the host window after an embedded iframe reports a file drag. */
export const HTML_FILE_DRAG_EVENT = "panda-lite:html-file-drag";

/** Gesture actions emitted by the injected iframe script. */
export type HtmlZoomGesture = "in" | "out" | "reset";
/** App content theme forwarded to the preview document. */
export type HtmlPreviewTheme = "light" | "dark";
