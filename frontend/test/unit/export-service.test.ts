import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PandaBridge } from "../../src/shared/bridge";

const fakeBridge = {
  fs: {
    readBase64: vi.fn(async () => ({ mime: "image/png", data: "aGVsbG8=" })),
  },
  export: {
    saveAs: vi.fn(async () => "C:\\docs\\out.html"),
    writeHtml: vi.fn(async () => undefined),
    pdf: vi.fn(async () => undefined),
  },
};

vi.mock("../../src/shared/bridge", () => ({
  installBridge: () => fakeBridge as unknown as PandaBridge,
}));

const renderDiagram = vi.fn(async () => ({
  ok: true as const,
  svg: '<svg class="rendered-diagram"><text>diagram</text></svg>',
}));

vi.mock("../../src/render/diagram", () => ({
  getDiagramService: () => ({ render: renderDiagram }),
}));

import {
  buildDocumentHtml,
  buildExportContent,
  buildExportHtml,
  exportCapabilitiesForPath,
  exportDocument,
} from "../../src/services/export-service";
import type { OutlineItem } from "../../src/formats/outline";

const outline: OutlineItem[] = [
  { index: 0, level: 1, text: "第一章", line: 1, kind: "heading", symbol: "标题" },
  { index: 1, level: 2, text: "小节", line: 3, kind: "heading", symbol: "标题" },
];

beforeEach(() => {
  vi.clearAllMocks();
  fakeBridge.export.saveAs.mockResolvedValue("C:\\docs\\out.html");
});

describe("export capabilities", () => {
  it("supports HTML and PDF for every document except binary PDFs", () => {
    for (const path of ["C:\\docs\\a.md", "C:\\docs\\a.html", "C:\\docs\\a.png", "C:\\docs\\a.svg", "C:\\docs\\a.mmd", "C:\\docs\\a.tex", "C:\\docs\\a.csv", "C:\\docs\\a.rs"]) {
      expect(exportCapabilitiesForPath(path)).toEqual({ html: true, pdf: true });
    }
    expect(exportCapabilitiesForPath("C:\\docs\\a.pdf")).toEqual({ html: false, pdf: false });
    expect(exportCapabilitiesForPath(null)).toEqual({ html: false, pdf: false });
  });
});

describe("export HTML", () => {
  it("wraps a rendered fragment in a standalone document with CSP and title", () => {
    const html = buildDocumentHtml("<h1>Hello</h1>", "A & B", "light");
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("<title>A &amp; B</title>");
    expect(html).toContain("<h1>Hello</h1>");
    expect(html).toContain(".katex");
  });

  it("escapes plain-text source documents", async () => {
    const html = await buildExportHtml({ path: "C:\\docs\\main.rs", content: "if a < b && c > 0 {}" }, "light");
    expect(html).toContain("if a &lt; b &amp;&amp; c &gt; 0 {}");
  });

  it("inlines relative images as data URLs", async () => {
    const html = await buildExportHtml(
      { path: "C:\\docs\\note.md", content: "![pic](assets/p.png)" },
      "light",
    );
    expect(fakeBridge.fs.readBase64).toHaveBeenCalledWith("C:\\docs\\assets\\p.png");
    expect(html).toContain('src="data:image/png;base64,aGVsbG8="');
  });

  it("keeps a full HTML document as-is", async () => {
    const source = "<!doctype html><html><head><title>Page</title></head><body><p>Hi</p></body></html>";
    const html = await buildExportHtml({ path: "C:\\docs\\page.html", content: source }, "light");
    expect(html).toBe(source);
  });

  it("renders SVG fences as inline SVG instead of source", async () => {
    const html = await buildExportHtml(
      { path: "C:\\docs\\note.md", content: "```svg\n<svg xmlns=\"http://www.w3.org/2000/svg\"><circle r=\"4\"/></svg>\n```" },
      "light",
    );
    expect(html).toContain('class="diagram-export"');
    expect(html).toContain("<circle");
    expect(html).not.toContain("language-svg");
  });

  it("renders Mermaid and PlantUML fences as SVG diagrams", async () => {
    const html = await buildExportHtml(
      { path: "C:\\docs\\note.md", content: "```mermaid\ngraph TD; A-->B\n```\n\n```plantuml\nAlice -> Bob\n```" },
      "light",
    );
    expect(renderDiagram).toHaveBeenCalledTimes(2);
    expect(html).toContain('<svg class="rendered-diagram">');
    expect(html).not.toContain("language-mermaid");
    expect(html).not.toContain("language-plantuml");
  });

  it("renders html fences as live markup with inline images and scripts", async () => {
    const html = await buildExportHtml(
      {
        path: "C:\\docs\\note.md",
        content: "```html\n<style>.card{color:red}</style>\n<div class=\"card\"><img src=\"pic.png\"></div>\n<script>window.demo=1;</script>\n```",
      },
      "light",
    );
    expect(html).toContain('class="export-html-page"');
    expect(html).toContain("<style>.card{color:red}</style>");
    expect(html).toContain('<div class="card"><img src="data:image/png;base64,aGVsbG8="></div>');
    expect(html).toContain("<script>window.demo=1;</script>");
    expect(html).not.toContain("language-html");
    expect(html).not.toContain("&lt;style&gt;");
  });
});

describe("export outline", () => {
  it("adds a collapsible outline sidebar and bookmarks for Markdown", async () => {
    const { html, bookmarks } = await buildExportContent(
      { path: "C:\\docs\\note.md", content: "# 第一章\n\n## 小节\n", outline },
      "light",
    );
    expect(html).toContain('<body class="export-outline-open">');
    expect(html).toContain('<aside class="export-outline">');
    expect(html).toContain('class="export-outline-toggle" aria-expanded="true"');
    expect(html).toContain('<nav class="export-toc" id="export-outline-list"');
    expect(html).toContain('<a href="#panda-toc-0">第一章</a>');
    expect(html).toContain('<a href="#panda-toc-1">小节</a>');
    expect(html).toContain('<span id="panda-toc-0"></span>第一章');
    expect(html).toContain('<span id="panda-toc-1"></span>小节');
    expect(html).toContain("export-outline-collapsed");
    expect(html).toContain('[id^="panda-toc-"] { scroll-margin-top: 24px; }');
    expect(html).toContain("@media print");
    expect(html).toContain("print-color-adjust: exact");
    expect(html).toContain("addEventListener('click'");
    expect(bookmarks).toEqual([
      { id: "panda-toc-0", title: "第一章", level: 1 },
      { id: "panda-toc-1", title: "小节", level: 2 },
    ]);
  });

  it("omits the outline sidebar when no outline is supplied", async () => {
    const { html, bookmarks } = await buildExportContent(
      { path: "C:\\docs\\note.md", content: "# Hi" },
      "light",
    );
    expect(html).not.toContain("export-outline");
    expect(html).not.toContain("export-toc");
    expect(bookmarks).toEqual([]);
  });

  it("ignores headings rendered inside html fences when anchoring the Markdown outline", async () => {
    const content = "# 第一章\n\n```html\n<h1>示例标题</h1>\n```\n\n## 第二章\n";
    const mdOutline: OutlineItem[] = [
      { index: 0, level: 1, text: "第一章", line: 1, kind: "heading", symbol: "标题" },
      { index: 1, level: 2, text: "第二章", line: 6, kind: "heading", symbol: "标题" },
    ];
    const { html, bookmarks } = await buildExportContent(
      { path: "C:\\docs\\note.md", content, outline: mdOutline },
      "light",
    );
    expect(html).toContain('<span id="panda-toc-0"></span>第一章');
    expect(html).toContain('<span id="panda-toc-1"></span>第二章');
    expect(html).toContain('<h1>示例标题</h1>');
    expect(bookmarks).toEqual([
      { id: "panda-toc-0", title: "第一章", level: 1 },
      { id: "panda-toc-1", title: "第二章", level: 2 },
    ]);
  });

  it("anchors outline entries by line for plain text sources", async () => {
    const { html, bookmarks } = await buildExportContent(
      { path: "C:\\docs\\main.go", content: "package main\n\nfunc main() {}\n", outline },
      "light",
    );
    expect(html).toContain('<span id="panda-toc-0"></span>package main');
    expect(html).toContain('<span id="panda-toc-1"></span>\nfunc main() {}');
    expect(bookmarks).toHaveLength(2);
  });

  it("injects a collapsible outline sidebar into a full HTML document with an outline", async () => {
    const source = "<!doctype html><html><head><title>Page</title></head><body><h1 id=\"main\">第一章</h1></body></html>";
    const { html, bookmarks } = await buildExportContent(
      { path: "C:\\docs\\page.html", content: source, outline: [outline[0]!] },
      "light",
    );
    expect(html).toContain("<title>Page</title>");
    expect(html).toContain('<body class="export-outline-open">');
    expect(html).toContain('<aside class="export-outline">');
    expect(html).toContain('<nav class="export-toc"');
    expect(html).toContain('<span id="panda-toc-0"></span>');
    expect(html).toContain("export-outline-collapsed");
    expect(html).toContain("print-color-adjust: exact");
    expect(bookmarks).toEqual([{ id: "panda-toc-0", title: "第一章", level: 1 }]);
  });

  it("passes bookmark JSON to PDF export", async () => {
    fakeBridge.export.saveAs.mockResolvedValueOnce("C:\\docs\\note.pdf");
    await exportDocument({ path: "C:\\docs\\note.md", content: "# 第一章\n", outline: [outline[0]!] }, "pdf", "light");
    expect(fakeBridge.export.pdf).toHaveBeenCalledWith(
      expect.stringContaining('<a href="#panda-toc-0">第一章</a>'),
      "C:\\docs\\note.pdf",
      JSON.stringify([{ id: "panda-toc-0", title: "第一章", level: 1 }]),
    );
  });
});

describe("exportDocument", () => {
  it("returns empty without prompting for unsupported formats", async () => {
    expect(await exportDocument({ path: "C:\\docs\\a.pdf", content: "" }, "html", "light")).toBe("");
    expect(fakeBridge.export.saveAs).not.toHaveBeenCalled();
  });

  it("returns empty when the save dialog is cancelled", async () => {
    fakeBridge.export.saveAs.mockResolvedValueOnce("");
    expect(await exportDocument({ path: "C:\\docs\\a.md", content: "# Hi" }, "html", "light")).toBe("");
    expect(fakeBridge.export.writeHtml).not.toHaveBeenCalled();
  });

  it("writes standalone HTML to the selected path", async () => {
    fakeBridge.export.saveAs.mockResolvedValueOnce("C:\\docs\\a.html");
    const path = await exportDocument({ path: "C:\\docs\\a.md", content: "# Hi" }, "html", "light");
    expect(path).toBe("C:\\docs\\a.html");
    expect(fakeBridge.export.saveAs).toHaveBeenCalledWith("C:\\docs", "a.html", "html", "HTML files");
    expect(fakeBridge.export.writeHtml).toHaveBeenCalledWith("C:\\docs\\a.html", expect.stringContaining("id=\"hi\""));
  });

  it("renders PDF from the same standalone HTML", async () => {
    fakeBridge.export.saveAs.mockResolvedValueOnce("C:\\docs\\a.pdf");
    const path = await exportDocument({ path: "C:\\docs\\a.md", content: "# Hi" }, "pdf", "dark");
    expect(path).toBe("C:\\docs\\a.pdf");
    expect(fakeBridge.export.saveAs).toHaveBeenCalledWith("C:\\docs", "a.pdf", "pdf", "PDF files");
    expect(fakeBridge.export.pdf).toHaveBeenCalledWith(expect.stringContaining("id=\"hi\""), "C:\\docs\\a.pdf", "[]");
  });
});
