import { describe, expect, it } from "vitest";
import { renderMarkdownToHtml } from "../../src/formats/markdown/preview";

describe("Markdown preview pipeline", () => {
  it("renders headings with slug anchors", async () => {
    const html = await renderMarkdownToHtml("# Lite Title\n\n## Math & Symbols\n");

    expect(html).toContain('id="lite-title"');
    expect(html).toContain("<h1");
    expect(html).toContain('id="math-symbols"');
    expect(html).toContain("<h2");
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

  it("keeps raw block elements but drops style and script tags", async () => {
    // Inline raw HTML (div/table/etc.) survives sanitization; raw <style> and
    // <script> blocks are stripped, so full documents belong in ```html fences.
    const html = await renderMarkdownToHtml(
      [
        "<div class='card'>",
        "  <h3>Raw HTML card</h3>",
        "  <p>Inline <b>bold</b> and <a href='#x'>anchor</a>.</p>",
        "</div>",
        "",
        "<style>.card{border:1px solid #ccc}</style>",
        "",
        "<table><tr><td>cell</td></tr></table>",
      ].join("\n"),
    );

    expect(html).toContain('class="card"');
    expect(html).toContain("<h3>Raw HTML card</h3>");
    expect(html).toContain("<td>cell</td>");
    expect(html).not.toContain("<style");
    expect(html).not.toContain("<script");
  });
});
