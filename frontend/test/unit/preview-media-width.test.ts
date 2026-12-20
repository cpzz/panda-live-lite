declare const require: (id: string) => { readFileSync(path: string, encoding: string): string };
declare const process: { cwd(): string };

import { describe, expect, it } from "vitest";

const fs = require("node:fs");
const css = fs.readFileSync(process.cwd() + "/src/styles/markdown.css", "utf8");

/** Collect every declaration block whose selector line matches exactly. */
function ruleBodies(selector: string): string {
  const lines = css.split("\n");
  const found: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i]?.trim() !== selector) continue;
    const body: string[] = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j] ?? "";
      if (line.includes("}")) break;
      body.push(line);
    }
    found.push(body.join("\n"));
  }
  return found.join("\n");
}

describe("preview media width", () => {
  const previewSelectors = [
    ".markdown-body .image-viewer-host {",
    ".markdown-body img {",
    ".markdown-body .preview-diagram.diagram-svg-preview {",
  ];

  it("caps preview images and diagrams at the page width only", () => {
    for (const selector of previewSelectors) {
      const body = ruleBodies(selector);
      expect(body).toContain("max-width: 100%");
      expect(body).not.toContain("var(--markdown-image-max-width");
    }
  });

  it("keeps the WYSIWYG image and diagram width setting intact", () => {
    for (const selector of [".prose-editor .image-node {", ".prose-editor .diagram-node {"]) {
      expect(ruleBodies(selector)).toContain("var(--markdown-image-max-width, 50%)");
    }
  });
});
