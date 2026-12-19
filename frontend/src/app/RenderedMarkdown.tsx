import { useEffect, useRef, useState } from "react";
import { highlightCodeBlocks } from "../render/code-highlight";
import { renderPreviewDiagrams } from "../render/markdown/diagram-preview";
import { mountHtmlBlocks } from "../render/markdown/html-blocks";
import { onThemeChange, resolveTheme, type AppTheme } from "../services/theme";
import { t } from "../i18n";
import { installBridge, type ImageFile } from "../shared/bridge";
import { sanitizeDiagramSvg } from "../render/diagram/sanitize";
import { attachViewerExpandButton } from "../shared/viewer-events";
import { isExternalResource, resolveRelativePath } from "../utils/paths";
import "../styles/markdown.css";

const bridge = installBridge();

/** Copy-button icon: matches the global linear icon style. */
const COPY_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>';
const CHECK_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path></svg>';

/** Stable short hash of a string, used to key diagram render slots. */
function hashText(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/** Remove existing copy buttons (cleanup before re-enhancement). */
function removeCopyButtons(host: HTMLElement): void {
  for (const existing of [...host.querySelectorAll(".preview-copy")]) existing.remove();
}

/**
 * Code-block copy button: hover-visible at the top-right outside the code box.
 * The button hangs on the outer .code-block wrapper so it does not scroll
 * together with the code.
 */
function attachCopyButtons(host: HTMLElement): void {
  for (const pre of [...host.querySelectorAll("pre")]) {
    const code = pre.querySelector("code");
    if (!code) continue;
    let wrapper = pre.parentElement;
    if (!wrapper || !wrapper.classList.contains("code-block")) {
      wrapper = globalThis.document.createElement("div");
      wrapper.className = "code-block";
      pre.replaceWith(wrapper);
      wrapper.append(pre);
    }
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "preview-copy";
    button.setAttribute("aria-label", t("复制代码"));
    button.title = t("复制代码");
    button.innerHTML = COPY_ICON;
    button.addEventListener("click", () => {
      void navigator.clipboard
        .writeText(code.innerText.replace(/\n$/, ""))
        .then(() => {
          button.innerHTML = CHECK_ICON;
          button.classList.add("copied");
          button.title = t("已复制");
          window.setTimeout(() => {
            button.innerHTML = COPY_ICON;
            button.classList.remove("copied");
            button.title = t("复制代码");
          }, 1200);
        })
        .catch(() => {
          button.title = t("复制失败");
        });
    });
    wrapper.append(button);
  }
}

/**
 * In-page anchor navigation: `[title](#id)` scrolls to the element and briefly
 * highlights it. Returns false when the target is missing, leaving the default
 * browser behavior in place.
 */
function scrollToAnchor(host: HTMLElement, hash: string): boolean {
  const raw = hash.replace(/^#/, "");
  if (!raw) {
    host.scrollIntoView({ block: "start", behavior: "smooth" });
    return true;
  }
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    // Invalid percent-encoding: match the raw value.
  }
  const target =
    [...host.querySelectorAll<HTMLElement>("[id]")].find((element) => element.id === id) ??
    globalThis.document.getElementById(id);
  if (!target) return false;
  target.scrollIntoView({ block: "start", behavior: "smooth" });
  target.classList.add("anchor-target");
  window.setTimeout(() => target.classList.remove("anchor-target"), 900);
  return true;
}

/** Protocol classification for preview links. */
type LinkKind = "anchor" | "local" | "external" | "system" | "denied";

interface ClassifiedLink {
  kind: LinkKind;
  /** href after one decodeURIComponent pass; used as the local file path. */
  decoded: string;
}

/**
 * Classify a preview link and decode it once. Markdown renderers percent-encode
 * non-ASCII hrefs (e.g. Chinese file names), so the decoded value — not the raw
 * href — is the real file path the local-file handler must receive.
 */
export function classifyHref(href: string): ClassifiedLink {
  if (href.startsWith("#")) return { kind: "anchor", decoded: href };
  let decoded = href;
  try {
    decoded = decodeURIComponent(href);
  } catch {
    // Invalid URI (e.g. stray %): keep the raw value so classification rejects it.
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded)) {
    try {
      const protocol = new URL(decoded).protocol.toLowerCase();
      if (protocol === "http:" || protocol === "https:") return { kind: "external", decoded };
      if (protocol === "mailto:" || protocol === "tel:" || protocol === "file:") {
        return { kind: "system", decoded };
      }
      return { kind: "denied", decoded };
    } catch {
      return { kind: "denied", decoded };
    }
  }
  // Root-absolute paths are not supported in the read-only preview; deny for safety.
  if (decoded.startsWith("/") || decoded.startsWith("\\")) return { kind: "denied", decoded };
  return { kind: "local", decoded };
}

/** Ask the user before opening an external http(s) link; remember the choice. */
const EXTERNAL_TRUST_KEY = "panda.preview.trustExternalLinks";

async function confirmOpenExternal(url: string): Promise<boolean> {
  if (localStorage.getItem(EXTERNAL_TRUST_KEY) === "1") return true;
  const proceed = globalThis.confirm(
    t("是否在默认浏览器中打开？\n{0}", url),
  );
  if (proceed) localStorage.setItem(EXTERNAL_TRUST_KEY, "1");
  return proceed;
}

/** Intercept preview <a> clicks: anchor scroll / local file open / external URL. */
async function handleLinkClick(
  event: MouseEvent,
  host: HTMLElement,
  onOpenLocalFile?: (path: string) => void,
): Promise<void> {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  const link = target.closest("a[href]");
  if (!(link instanceof HTMLAnchorElement)) return;
  const href = link.getAttribute("href") ?? "";
  if (!href) return;
  const { kind, decoded } = classifyHref(href);
  switch (kind) {
    case "anchor":
      if (scrollToAnchor(host, href)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    case "local": {
      if (!onOpenLocalFile) return;
      event.preventDefault();
      event.stopPropagation();
      // Pass the decoded path: markdown renderers percent-encode non-ASCII
      // hrefs, and the file handler needs the real on-disk name.
      onOpenLocalFile(decoded);
      return;
    }
    case "external": {
      event.preventDefault();
      event.stopPropagation();
      if (await confirmOpenExternal(href)) {
        void bridge.shell.openExternal(href);
      }
      return;
    }
    case "system": {
      event.preventDefault();
      event.stopPropagation();
      void bridge.shell.openExternal(href);
      return;
    }
    case "denied":
    default:
      event.preventDefault();
      event.stopPropagation();
  }
}

/** Images larger than this are not auto-loaded; a manual load button is shown. */
const MAX_AUTO_IMAGE_BYTES = 1024 * 1024;

/**
 * Build an inline data URL for an image payload. Local SVG is sanitized first:
 * unlike raster formats, SVG is active content and may carry scripts or
 * external references. Returns null when sanitization discards the document.
 */
function imageDataUrl(file: ImageFile): string | null {
  if (file.mime === "image/svg+xml") {
    const svg = new TextDecoder().decode(Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)));
    const clean = sanitizeDiagramSvg(svg);
    if (!clean) return null;
    const bytes = new TextEncoder().encode(clean);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return `data:image/svg+xml;base64,${btoa(binary)}`;
  }
  return `data:${file.mime};base64,${file.data}`;
}

/**
 * Hydrate relative image src values into data URLs read from the local file
 * system. Remote URLs and data URLs are left untouched. Oversized images get
 * a manual-load placeholder so a huge file cannot block the preview.
 */
async function hydrateImages(host: HTMLElement, filePath: string | null, isCancelled: () => boolean): Promise<void> {
  if (!filePath) return;
  for (const image of [...host.querySelectorAll("img")]) {
    const src = image.getAttribute("src") ?? "";
    if (!src || isExternalResource(src)) continue;
    const resolved = resolveRelativePath(filePath, src);
    if (!resolved) continue;
    try {
      const stat = await bridge.fs.stat(resolved);
      if (isCancelled() || !image.isConnected) return;
      if (!stat) continue;
      if (stat.size > MAX_AUTO_IMAGE_BYTES) {
        const wrapper = document.createElement("span");
        wrapper.className = "big-image-placeholder";
        const label = document.createElement("span");
        label.textContent = t("图片较大（{0} MB），未自动加载", (stat.size / (1024 * 1024)).toFixed(1));
        const button = document.createElement("button");
        button.type = "button";
        button.className = "button";
        button.textContent = t("加载图片");
        button.addEventListener("click", () => {
          void bridge.fs.readImage(resolved).then((file) => {
            const url = imageDataUrl(file);
            if (!url) return;
            const loaded = document.createElement("img");
            loaded.src = url;
            attachImageExpandButton(loaded);
            wrapper.replaceWith(loaded);
          });
        });
        wrapper.append(label, button);
        image.replaceWith(wrapper);
        continue;
      }
      const file = await bridge.fs.readImage(resolved);
      if (isCancelled() || !image.isConnected) return;
      const url = imageDataUrl(file);
      if (url) image.src = url;
    } catch {
      // A missing or unreadable image keeps its original (broken) src.
    }
  }
}

/** Wrap an image and attach the hover enlarge button. Idempotent. */
function attachImageExpandButton(image: HTMLImageElement): void {
  if (image.parentElement?.classList.contains("image-viewer-host")) return;
  const wrapper = document.createElement("span");
  wrapper.className = "image-viewer-host";
  image.replaceWith(wrapper);
  wrapper.append(image);
  attachViewerExpandButton(wrapper, () => {
    const current = wrapper.querySelector("img");
    const src = current?.currentSrc || current?.src;
    return src ? { kind: "image", src, alt: current?.alt } : null;
  });
}

/** Attach enlarge buttons to all images and rendered diagram SVGs. Idempotent. */
function attachViewerButtons(host: HTMLElement): void {
  for (const image of [...host.querySelectorAll("img")]) attachImageExpandButton(image);
  for (const diagram of [...host.querySelectorAll<HTMLElement>(".preview-diagram")]) {
    if (diagram.querySelector(".diagram-expand")) continue;
    if (!host.contains(diagram)) continue;
    attachViewerExpandButton(diagram, () => {
      const svg = diagram.querySelector("svg");
      return svg ? { kind: "svg", svg: new XMLSerializer().serializeToString(svg) } : null;
    });
  }
}

export interface RenderedMarkdownProps {
  html: string;
  /** Directory context for relative image paths; null disables local loading. */
  filePath?: string | null;
  className?: string;
  /**
   * Markdown link click: the raw href is passed back for the caller to resolve
   * and open. When omitted, local links are blocked (no navigation).
   */
  onOpenLocalFile?: (href: string) => void;
}

/**
 * Rendered Markdown container for Panda Live Lite: diagram rendering, local
 * image hydration, code highlighting, enlarged viewer, copy buttons, anchor
 * navigation, MyST tabs and link classification. No diff decorations (read-only scope).
 */
export function RenderedMarkdown({ html, filePath, className, onOpenLocalFile }: RenderedMarkdownProps) {
  const hostRef = useRef<HTMLElement>(null);
  const [theme, setTheme] = useState<AppTheme>(resolveTheme);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => onThemeChange(setTheme), []);

  // Replace ```html fences with sandboxed live previews before highlighting.
  // Keyed on html/filePath only: a theme change keeps the same DOM (React does
  // not rewrite innerHTML), so sessions and iframes must survive it. The iframe
  // bridge reads the latest theme through the ref.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    const dispose = mountHtmlBlocks(host, filePath ?? null, () => themeRef.current, () => cancelled);
    return () => {
      cancelled = true;
      dispose();
    };
  }, [html, filePath]);

  // Preview enhancement: render diagrams, highlight code blocks, then attach
  // copy buttons. Diagram ids derive from the HTML so theme changes re-render
  // the same slots (cancelling any in-flight render).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    removeCopyButtons(host);
    let cancelled = false;
    const sourceKey = `preview:${html.length}:${hashText(html)}`;
    void (async () => {
      // Image hydration reads local files; run it alongside the other preview
      // enhancements so a slow image cannot block diagrams and highlighting.
      const imagesReady = hydrateImages(host, filePath ?? null, () => cancelled);
      await renderPreviewDiagrams(host, sourceKey, () => cancelled);
      if (cancelled) return;
      await highlightCodeBlocks(host, theme);
      if (cancelled) return;
      attachCopyButtons(host);
      await imagesReady;
      if (cancelled) return;
      attachViewerButtons(host);
    })();
    return () => {
      cancelled = true;
    };
  }, [html, theme, filePath]);

  // Link interception: anchors / local files / external URLs.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onClick = (event: MouseEvent): void => {
      void handleLinkClick(event, host, onOpenLocalFile);
    };
    host.addEventListener("click", onClick);
    return () => host.removeEventListener("click", onClick);
  }, [html, onOpenLocalFile]);

  // MyST preview tabs: clicking a tab button activates the matching item.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onClick = (event: MouseEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest<HTMLElement>(".myst-tab-button");
      const bar = button?.parentElement;
      if (!button || !bar || !bar.classList.contains("myst-tab-bar")) return;
      const set = bar.closest<HTMLElement>(".myst-tab-set");
      if (!set) return;
      const index = [...bar.children].indexOf(button);
      if (index < 0) return;
      set.setAttribute("data-active", String(index));
      [...bar.children].forEach((child, childIndex) => {
        const item = child as HTMLElement;
        item.classList.toggle("active", childIndex === index);
        item.setAttribute("aria-selected", String(childIndex === index));
      });
    };
    host.addEventListener("click", onClick);
    return () => host.removeEventListener("click", onClick);
  }, [html]);

  return (
    <article
      className={className ? `markdown-body ${className}` : "markdown-body"}
      ref={hostRef}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}