/** Heading entry extracted from the sanitized preview HTML. */
export interface OutlineItem {
  id: string;
  title: string;
  level: number;
}

/**
 * Extract h1..h6 headings with slugs from rendered Markdown HTML.
 * The preview pipeline assigns an id to every heading (see rehypeHeadingSlug),
 * so the outline can link directly to those anchors.
 */
export function extractOutline(html: string): OutlineItem[] {
  if (!html || typeof DOMParser === "undefined") return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("h1, h2, h3, h4, h5, h6")]
    .map((element) => ({
      id: element.id,
      title: element.textContent?.trim() || "",
      level: Number(element.tagName.slice(1)),
    }))
    .filter((item) => item.id && item.title);
}
