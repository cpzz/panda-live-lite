import { installBridge, type HtmlPreviewSession } from "../../shared/bridge";
import {
  HTML_FILE_DRAG_EVENT,
  MSG_HTML_FILE_DRAG,
  MSG_HTML_HEIGHT,
  MSG_HTML_NAVIGATE,
  MSG_HTML_READY,
  MSG_HTML_THEME,
} from "../../shared/html-preview-protocol";
import { t } from "../../i18n";
import { onThemeChange, type AppTheme } from "../../services/theme";

/** Minimum and maximum height applied to an embedded html block iframe. */
const MIN_HEIGHT = 80;
const MAX_HEIGHT = 4000;

/**
 * The loopback session injects its own bridge script; this reporter sends the
 * rendered content height back so the host can fit each embedded block.
 */
const HEIGHT_SCRIPT = `<script>(function(){
  // The frame is sized to the content, so any residual scrollbar is stale
  // chrome: hide it visually while keeping wheel scrolling available.
  var style = document.createElement("style");
  style.textContent = "html,body{scrollbar-width:none;-ms-overflow-style:none}" +
    "html::-webkit-scrollbar,body::-webkit-scrollbar{display:none;width:0;height:0}";
  (document.head || document.documentElement).appendChild(style);
  function report(height){
    try {
      window.parent.postMessage({ type: "${MSG_HTML_HEIGHT}", height: height }, "*");
    } catch (e) {}
  }
  // A file drop inside this frame never bubbles to the host document, where
  // Wails resolves local paths. Tell the host so it can make the frame
  // pointer-transparent for the remainder of the drag.
  window.addEventListener("dragover", function(e){
    if (!e.dataTransfer) return;
    var types = e.dataTransfer.types;
    if (!types || Array.prototype.indexOf.call(types, "Files") < 0) return;
    try { window.parent.postMessage({ type: "${MSG_HTML_FILE_DRAG}" }, "*"); } catch (e) {}
  }, true);
  // Measure the body box only. The root element's scrollHeight is floored by
  // the iframe viewport, so reusing it after we resize the frame ratchets the
  // height upward and it can never shrink when the pane widens.
  function measure(){
    var body = document.body;
    if (!body) return;
    var style = window.getComputedStyle(body);
    var marginTop = parseFloat(style.marginTop) || 0;
    var marginBottom = parseFloat(style.marginBottom) || 0;
    var h = body.getBoundingClientRect().height + marginTop + marginBottom;
    report(Math.max(0, h));
  }
  window.addEventListener("load", measure);
  window.addEventListener("resize", measure);
  // Observe the body, not documentElement: the latter resizes with the frame
  // and would feed the height back into itself. A pane width change reflows
  // the body and triggers a fresh measurement.
  if (typeof ResizeObserver !== "undefined") {
    try { new ResizeObserver(measure).observe(document.body); } catch (e) {}
  }
  setTimeout(measure, 0);
})();</script>`;

function injectHeightReporter(source: string): string {
  const index = source.toLowerCase().lastIndexOf("</body");
  return index >= 0 ? source.slice(0, index) + HEIGHT_SCRIPT + source.slice(index) : source + HEIGHT_SCRIPT;
}

/** Fence languages are matched case-insensitively: ```html, ```HTML and ```Html all preview. */
function isHtmlCodeBlock(pre: HTMLPreElement): boolean {
  const code = pre.firstElementChild;
  if (code?.tagName !== "CODE") return false;
  for (const name of code.classList) {
    if (name.toLowerCase() === "language-html") return true;
  }
  return false;
}

/**
 * Virtual entry path for one embedded block. Reusing the markdown file's
 * directory keeps relative CSS/JS references inside the snippet working.
 * Untitled documents carry the virtual "untitled:/" scheme; it is stripped so
 * the backend resolves the session root against a real directory instead of
 * failing on the scheme prefix.
 */
function virtualHtmlPath(filePath: string | null, index: number): string {
  if (!filePath) return `panda-html-block-${index}.html`;
  const base = filePath.startsWith("untitled:/") ? filePath.slice("untitled:/".length) : filePath;
  const name = base.replace(/\.[^./\\]+$/, ".html");
  return name === base ? `panda-html-block-${index}.html` : name;
}

/**
 * Render every ```html fence in a rendered Markdown host as a sandboxed
 * iframe backed by a loopback HTML session, so inline CSS and JavaScript run
 * exactly as in the standalone HTML preview. The caller owns the returned
 * dispose function and must call it when the host is replaced or unmounted.
 *
 * Placeholders are installed synchronously so later preview enhancements
 * (Shiki highlighting) never see the original code blocks. The raw fence
 * source is kept on the placeholder for the copy button.
 */
export function mountHtmlBlocks(
  host: HTMLElement,
  filePath: string | null,
  getTheme: () => AppTheme,
  isCancelled: () => boolean,
): () => void {
  const bridge = installBridge();
  let disposed = false;
  const sessions: string[] = [];
  const frames = new Set<HTMLIFrameElement>();

  const frameFor = (source: MessageEventSource | null): HTMLIFrameElement | undefined => {
    for (const candidate of frames) {
      if (candidate.contentWindow === source) return candidate;
    }
    return undefined;
  };

  const onMessage = (event: MessageEvent): void => {
    if (disposed) return;
    const frame = frameFor(event.source);
    if (!frame) return;
    const data = event.data as { type?: string; height?: number; href?: string } | null;
    if (!data || typeof data !== "object") return;
    if (data.type === MSG_HTML_HEIGHT && typeof data.height === "number" && Number.isFinite(data.height)) {
      // Round up: a fractional content height rounded down leaves the frame
      // shorter than the content and triggers a non-scrollable scrollbar.
      const height = Math.ceil(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, data.height)));
      frame.style.height = `${height}px`;
    } else if (data.type === MSG_HTML_READY) {
      postTheme(getTheme());
    } else if (data.type === MSG_HTML_NAVIGATE && typeof data.href === "string") {
      void bridge.shell.openExternal(data.href).catch(() => undefined);
    } else if (data.type === MSG_HTML_FILE_DRAG) {
      window.dispatchEvent(new Event(HTML_FILE_DRAG_EVENT));
    }
  };
  window.addEventListener("message", onMessage);

  const postTheme = (theme: AppTheme): void => {
    for (const frame of frames) {
      try {
        frame.contentWindow?.postMessage({ type: MSG_HTML_THEME, theme }, "*");
      } catch {
        // A detached frame simply drops the message.
      }
    }
  };
  const stopTheme = onThemeChange(postTheme);

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("message", onMessage);
    stopTheme();
    for (const id of sessions.splice(0)) void bridge.html.closeSession(id).catch(() => undefined);
    frames.clear();
  };

  const blocks = [...host.querySelectorAll<HTMLPreElement>("pre")].filter(isHtmlCodeBlock);
  const placeholders = blocks.map((pre, index) => {
    const code = pre.firstElementChild as HTMLElement;
    const source = (code.textContent ?? "").replace(/\n$/, "");
    const placeholder = document.createElement("div");
    placeholder.className = "html-block";
    placeholder.dataset.copySource = source;
    pre.replaceWith(placeholder);
    return {
      placeholder,
      original: pre.outerHTML,
      source,
      path: virtualHtmlPath(filePath, index),
    };
  });

  void (async () => {
    for (const entry of placeholders) {
      if (disposed || isCancelled()) return;
      let session: HtmlPreviewSession;
      try {
        session = await bridge.html.openSession(entry.path, injectHeightReporter(entry.source));
      } catch {
        // A failed session keeps the original code block visible.
        const template = document.createElement("template");
        template.innerHTML = entry.original;
        entry.placeholder.replaceWith(template.content.firstElementChild ?? entry.placeholder);
        continue;
      }
      if (disposed || isCancelled()) {
        void bridge.html.closeSession(session.id).catch(() => undefined);
        return;
      }
      sessions.push(session.id);
      const frame = document.createElement("iframe");
      frame.className = "html-block-frame";
      frame.title = t("HTML 预览");
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
      frame.src = session.url;
      frames.add(frame);
      entry.placeholder.append(frame);
    }
  })();

  return dispose;
}
