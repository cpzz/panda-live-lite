import { beforeEach, describe, expect, it, vi } from "vitest";

const renderMock = vi.fn(async () => ({
  ok: true as const,
  svg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
}));

vi.mock("../../src/render/diagram", () => ({
  getDiagramService: () => ({ render: renderMock }),
  currentDiagramTheme: () => "light",
}));

import { renderStandalonePreview } from "../../src/render/standalone-preview";

const options = { id: "test-render" };

describe("standalone preview classification", () => {
  it("maps supported extensions to preview kinds", async () => {
    const { previewTargetForPath } = await import("../../src/shared/preview-kind");
    expect(previewTargetForPath("readme.md")).toEqual({ kind: "markdown" });
    expect(previewTargetForPath("diagram.svg")).toEqual({ kind: "svg" });
    expect(previewTargetForPath("flow.mmd")).toEqual({ kind: "diagram", diagram: "mermaid" });
    expect(previewTargetForPath("flow.puml")).toEqual({ kind: "diagram", diagram: "plantuml" });
    expect(previewTargetForPath("formula.tex")).toEqual({ kind: "tex" });
    expect(previewTargetForPath("formula.mathml")).toEqual({ kind: "mathml" });
    expect(previewTargetForPath("formula.mml")).toEqual({ kind: "mathml" });
    for (const name of ["photo.PNG", "photo.jpg", "photo.jpeg", "photo.gif", "photo.webp", "photo.bmp", "favicon.ico"]) {
      expect(previewTargetForPath(name)).toEqual({ kind: "image" });
    }
    for (const name of ["page.html", "page.htm", "page.xhtml"]) {
      expect(previewTargetForPath(name)).toEqual({ kind: "html" });
    }
    // SVG stays an editable text document with its standalone preview.
    expect(previewTargetForPath("diagram.SVG")).toEqual({ kind: "svg" });
    expect(previewTargetForPath("data.json")).toBeNull();
    expect(previewTargetForPath("data.yml")).toBeNull();
    expect(previewTargetForPath("sheet.csv")).toEqual({ kind: "table", delimiter: "," });
    expect(previewTargetForPath("sheet.tsv")).toEqual({ kind: "table", delimiter: "\t" });
    expect(previewTargetForPath("notes.txt")).toBeNull();
  });
});

describe("standalone preview renderers", () => {
  beforeEach(() => {
    renderMock.mockClear();
  });

  it("sanitizes SVG sources and rejects unsafe markup", async () => {
    const html = await renderStandalonePreview(
      '<svg viewBox="0 0 10 10"><script>alert(1)</script><circle cx="5" cy="5" r="4"/></svg>',
      { kind: "svg" },
      options,
    );
    expect(html).toContain("<circle");
    expect(html).not.toContain("<script");
  });

  it("renders diagrams through the sandbox service", async () => {
    const html = await renderStandalonePreview("graph TD\n A --> B", {
      kind: "diagram",
      diagram: "mermaid",
    }, options);
    expect(renderMock).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "mermaid", source: "graph TD\n A --> B", theme: "light" }),
    );
    expect(html).toContain("standalone-diagram");
    expect(html).toContain("<circle");
  });

  it("keeps style rules from the sanitized SVG so diagram colors survive", async () => {
    renderMock.mockResolvedValueOnce({
      ok: true as const,
      svg: '<svg viewBox="0 0 10 10"><style>.node rect{fill:#ECECFF;stroke:#9370DB}</style><rect class="node" width="4" height="4"/></svg>',
    });
    const html = await renderStandalonePreview("graph TD\n A --> B", {
      kind: "diagram",
      diagram: "mermaid",
    }, options);
    expect(html).toContain("<style>");
    expect(html).toContain("fill:#ECECFF");
  });

  it("renders a whole TeX file as a display formula", async () => {
    const html = await renderStandalonePreview("x^2 + y^2 = z^2", { kind: "tex" }, options);
    expect(html).toContain("standalone-tex");
    expect(html).toContain("katex");
  });

  it("renders and sanitizes a native MathML file", async () => {
    const html = await renderStandalonePreview(
      '<math><mi>x</mi><script>alert(1)</script><mo>+</mo><mn>1</mn></math>',
      { kind: "mathml" },
      options,
    );
    expect(html).toContain("standalone-mathml");
    expect(html).toContain("<math");
    expect(html).toContain("<mi>x</mi>");
    expect(html).not.toContain("<script");
  });

  it("reports invalid MathML instead of showing raw text", async () => {
    const html = await renderStandalonePreview("not a formula", { kind: "mathml" }, options);
    expect(html).toContain("standalone-error");
    expect(html).toContain("MathML 内容无效");
  });

  it("renders a TeX document through the subset renderer", async () => {
    const html = await renderStandalonePreview(
      "\\documentclass{article}\n\\begin{document}\n\\section{Intro}\nText $x^2$.\n\\end{document}",
      { kind: "tex" },
      options,
    );
    expect(html).toContain("tex-document");
    expect(html).toContain("Intro");
    expect(html).toContain("katex");
    expect(html).not.toContain("standalone-error");
  });

  it("reports bare-formula TeX errors instead of throwing", async () => {
    const html = await renderStandalonePreview("\\unknowncommand", { kind: "tex" }, options);
    expect(html).toContain("standalone-error");
    expect(html).toContain("公式渲染失败");
  });

  it("renders CSV and TSV as tables with the correct delimiter", async () => {
    const csv = await renderStandalonePreview("a,b\n1,2\n", { kind: "table", delimiter: "," }, options);
    expect(csv).toContain("<th>a</th>");
    expect(csv).toContain("<td>2</td>");

    const tsv = await renderStandalonePreview("a\tb\n1\t2\n", { kind: "table", delimiter: "\t" }, options);
    expect(tsv).toContain("<th>b</th>");
    expect(tsv).toContain("<td>1</td>");
  });

  it("honors quoted CSV fields and escapes cell text", async () => {
    const csv = await renderStandalonePreview('a,b\n"x,y","<b>"\n', { kind: "table", delimiter: "," }, options);
    expect(csv).toContain("<td>x,y</td>");
    expect(csv).toContain("&lt;b&gt;");
  });

  it("renders TeX images from resolved local resources", async () => {
    const html = await renderStandalonePreview(
      "\\documentclass{article}\n\\begin{document}\n\\includegraphics{fig.png}\n\\end{document}",
      { kind: "tex" },
      {
        ...options,
        tex: { resolveImage: async () => "data:image/png;base64,AAAA" },
      },
    );
    expect(html).toContain("tex-document");
    expect(html).toContain('<img class="tex-image"');
    expect(html).toContain("data:image/png;base64,AAAA");
    expect(html).not.toContain("tex-resource-error");
  });

  it("skips output when cancelled before a diagram finishes", async () => {
    const html = await renderStandalonePreview(
      "graph TD\n A --> B",
      { kind: "diagram", diagram: "mermaid" },
      { id: "cancelled", isCancelled: () => true },
    );
    expect(html).toBe("");
  });
});
