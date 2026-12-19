import { installBridge, type HtmlPreviewSession } from "../../shared/bridge";
import {
  MSG_HTML_HEIGHT,
  MSG_HTML_NAVIGATE,
  MSG_HTML_READY,
  MSG_HTML_THEME,
} from "../../shared/html-preview-protocol";
import { t } from "../../i18n";
import { onThemeChange, type AppTheme } from "../../services/theme";

/** Minimum and maximum height applied to an embedded html block iframe. */
const MIN_HEIGHT = 80;
const MAX_HEIGHT = 1200;

/**
 * The loopback session injects its own bridge script; this reporter sends the
 * rendered content height back so the host can fit each embedded block.
 */
const HEIGHT_SCRIPT = `<script>(function(){
  function send(){
    try {
      var h = Math.max(document.body ? document.body.scrollHeight : 0, document.documentElement.scrollHeight);
      window.parent.postMessage({ type: "${MSG_HTML_HEIGHT}", height: h }, "*");
    } catch (e) {}
  }
  window.addEventListener("load", send);
  window.addEventListener("resize", send);
  if (typeof ResizeObserver !== "undefined") {
    try { new ResizeObserver(send).observe(document.documentElement); } catch (e) {}
  }
  setTimeout(send, 0);
})();</script>`;

function injectHeightReporter(source: string): string {
  const index = source.toLowerCase().lastIndexOf("</body");
  return index >= 0 ? source.slice(0, index) + HEIGHT_SCRIPT + source.slice(index) : source + HEIGHT_SCRIPT;
}

function isHtmlCodeBlock(pre: HTMLPreElement): boolean {
  const code = pre.firstElementChild;
  return code?.tagName === "CODE" && code.classList.contains("language-html");
}

/**
 * Virtual entry path for one embedded block. Reusing the markdown file's
 * directory keeps relative CSS/JS references inside the snippet working.
 */
function virtualHtmlPath(filePath: string | null, index: number): string {
  if (!filePath) return `panda-html-block-${index}.html`;
  const name = filePath.replace(/\.[^./\\]+$/, ".html");
  return name === filePath ? `panda-html-block-${index}.html` : name;
}

/**
 * Render every ```html fence in a rendered Markdown host as a sandboxed
 * iframe backed by a loopback HTML session, so inline CSS and JavaScript run
 * exactly as in the standalone HTML preview. The caller owns the returned
 * dispose function and must call it when the host is replaced or unmounted.
 *
 * Placeholders are installed synchronously so later preview enhancements
 * (Shiki highlighting, copy buttons) never see the original code blocks.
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
      const height = Math.round(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, data.height)));
      frame.style.height = `${height}px`;
    } else if (data.type === MSG_HTML_READY) {
      postTheme(getTheme());
    } else if (data.type === MSG_HTML_NAVIGATE && typeof data.href === "string") {
      void bridge.shell.openExternal(data.href).catch(() => undefined);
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
    const placeholder = document.createElement("div");
    placeholder.className = "html-block";
    pre.replaceWith(placeholder);
    return {
      placeholder,
      original: pre.outerHTML,
      source: (code.textContent ?? "").replace(/\n$/, ""),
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
