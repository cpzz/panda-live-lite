declare const require: (id: string) => { readFileSync(path: string, encoding: string): string };
declare const process: { cwd(): string };

import { describe, expect, it } from "vitest";

const fs = require("node:fs");
const css = fs.readFileSync(process.cwd() + "/src/styles/markdown.css", "utf8");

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

describe("copy button layout", () => {
  it("shows copy buttons on rendered preview blocks", () => {
    const visibility = ruleBodies(".markdown-body .code-block:hover .preview-copy,");
    expect(visibility).toContain(".markdown-body .html-block:hover .preview-copy");
    expect(visibility).toContain(".markdown-body .preview-diagram:hover .preview-copy");
    expect(visibility).toContain("opacity: 1");
  });

  it("keeps the enlarge button out of the copy button slot", () => {
    const expand = ruleBodies(".markdown-body .preview-diagram > .diagram-expand {");
    expect(expand).toContain("top: -24px");
    expect(expand).toContain("right: 38px");
  });

  it("shows the clear button on WYSIWYG code block hover with a danger hover color", () => {
    const visibility = ruleBodies(".prose-editor .code-block-node:hover .code-clear-button,");
    expect(visibility).toContain("opacity: 1");
    expect(ruleBodies(".code-clear-button:hover:not(:disabled) {")).toContain("var(--danger)");
  });
});
