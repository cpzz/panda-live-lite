import { describe, expect, it } from "vitest";
import { renderMarkdownToHtml } from "../../src/formats/markdown/preview";
import { extractOutline } from "../../src/services/outline";

describe("Markdown preview pipeline", () => {
  it("renders headings with slug anchors", async () => {
    const html = await renderMarkdownToHtml("# Lite Title\n\n## Math & Symbols\n");

    expect(html).toContain('id="lite-title"');
    expect(extractOutline(html)).toEqual([
      { id: "lite-title", title: "Lite Title", level: 1 },
      { id: "math-symbols", title: "Math & Symbols", level: 2 },
    ]);
  });

  it("renders KaTeX math and GFM tables", async () => {
    const html = await renderMarkdownToHtml(
      [
        "Inline $E=mc^2$",
        "",
        "$$x^2 + y^2 = z^2$$",
        "",
        "| a | b |",
        "|---|---|",
        "| 1 | 2 |",
      ].join("\n"),
    );

    expect(html).toContain("katex");
    expect(html).toContain("<table>");
    expect(html).toContain("<td>1</td>");
  });

  it("keeps non-whitelisted fence content as plain text", async () => {
    const html = await renderMarkdownToHtml("```mermaid\ngraph TD\n  A --> B\n```");

    expect(html).toContain("graph TD");
    expect(html).toContain('class="language-mermaid"');
    expect(html).not.toContain('data-highlighted="true"');
  });

  it("sanitizes scripts and event handlers from raw HTML", async () => {
    const html = await renderMarkdownToHtml(
      '<div onclick="alert(1)">safe text</div><script>alert(2)</script>',
    );

    expect(html).toContain("safe text");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onclick");
  });
});
