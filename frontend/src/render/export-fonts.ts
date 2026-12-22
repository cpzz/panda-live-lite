import katexCss from "katex/dist/katex.min.css?raw";

const fonts = import.meta.glob("/node_modules/katex/dist/fonts/*.woff2", {
  eager: true,
  query: "?inline",
  import: "default",
}) as Record<string, string>;

let cached: string | null = null;

/** Replace KaTeX woff2 font URLs with data URLs so exported HTML works offline. */
export function katexCssInline(): string {
  if (cached) return cached;
  cached = katexCss.replace(/url\(([^)]+)\)/g, (match, raw: string) => {
    const cleaned = raw.replace(/["']/g, "").trim();
    if (!cleaned.startsWith("fonts/") || !cleaned.endsWith(".woff2")) return match;
    const name = cleaned.slice("fonts/".length);
    const key = Object.keys(fonts).find((item) => item.endsWith(`/${name}`));
    const dataUrl = key ? fonts[key] : undefined;
    return dataUrl ? `url(${dataUrl})` : match;
  });
  return cached;
}
