import DOMPurify from "dompurify";

/** SVG elements that must be removed: scripts and HTML/script containers. */
const FORBIDDEN_TAGS = new Set(["script", "foreignobject", "iframe", "object", "embed"]);

/** Allowed URL forms: internal fragments and inline images only. */
function isSafeUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith("#") || /^data:image\/(png|jpeg|jpg|gif|webp);base64,/iu.test(trimmed);
}

/** Whether a width value is a fixed pixel size (plain number or Npx). */
function isFixedPixelWidth(value: string): boolean {
  return /^\s*\d+(\.\d+)?(px)?\s*$/iu.test(value);
}

/**
 * Natural width of a sanitized SVG from its width attribute or viewBox.
 * Falls back to a sensible default when neither provides a usable value.
 */
export function svgNaturalWidth(svg: string, fallback = 600): number {
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  const element = document.documentElement;
  if (element.tagName.toLowerCase() !== "svg" || document.querySelector("parsererror")) {
    return fallback;
  }
  const width = element.getAttribute("width");
  if (width && isFixedPixelWidth(width)) {
    const parsed = Number.parseFloat(width);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const viewBox = element.getAttribute("viewBox");
  if (viewBox) {
    const parsed = Number(viewBox.trim().split(/[\s,]+/u)[2]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

/** Extract max-width px from inline style; Mermaid encodes natural width there. */
function extractMaxWidthPx(style: string): number | null {
  for (const declaration of style.split(";")) {
    const separator = declaration.indexOf(":");
    if (separator < 0) continue;
    const property = declaration.slice(0, separator).trim().toLowerCase();
    if (property !== "max-width") continue;
    const match = /^(\d+(\.\d+)?)px$/iu.exec(declaration.slice(separator + 1).trim());
    const parsed = match ? Number.parseFloat(match[1]!) : Number.NaN;
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

/** Remove the max-width declaration from inline style, keep the rest. */
function removeMaxWidthDeclaration(style: string): string {
  const kept = style.split(";").filter((declaration) => {
    const separator = declaration.indexOf(":");
    if (separator < 0) return declaration.trim().length > 0;
    return declaration.slice(0, separator).trim().toLowerCase() !== "max-width";
  });
  return kept.join(";").trim();
}

/**
 * Parent-side SVG sanitization: DOMPurify SVG profile + explicit structural
 * cleanup. Engine output is untrusted: no scripts, event attributes or
 * external URLs.
 */
export function sanitizeDiagramSvg(svg: string): string {
  const purified = DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["script", "foreignObject", "iframe", "object", "embed"],
    ALLOW_DATA_ATTR: false,
  });

  // DOMPurify is incomplete on xlink:href external links in the XML namespace.
  const document = new DOMParser().parseFromString(purified, "image/svg+xml");
  if (document.querySelector("parsererror")) return "";

  const elements = Array.from(document.querySelectorAll("*"));
  for (const element of elements) {
    if (FORBIDDEN_TAGS.has(element.tagName.toLowerCase())) {
      element.remove();
      continue;
    }
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on")) {
        element.removeAttribute(attribute.name);
        continue;
      }
      if (name === "style" && element.tagName.toLowerCase() === "svg") {
        // Mermaid encodes natural width as inline max-width (width="100%"):
        // rewrite to a fixed width attribute so sizing works.
        const natural = extractMaxWidthPx(attribute.value);
        const rest = removeMaxWidthDeclaration(attribute.value);
        if (rest) element.setAttribute("style", rest);
        else element.removeAttribute("style");
        const currentWidth = element.getAttribute("width");
        if (natural !== null && !(currentWidth && isFixedPixelWidth(currentWidth))) {
          element.setAttribute("width", `${natural}`);
        }
        continue;
      }
      if ((name === "href" || name === "xlink:href") && !isSafeUrl(attribute.value)) {
        element.removeAttribute(attribute.name);
      }
    }
  }

  return new XMLSerializer().serializeToString(document.documentElement);
}
