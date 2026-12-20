declare const require: (id: string) => { readFileSync(path: string, encoding: string): string };
declare const process: { cwd(): string };

import { describe, expect, it } from "vitest";

const fs = require("node:fs");
const css = fs.readFileSync(process.cwd() + "/src/styles/markdown.css", "utf8");

/** 收集某个选择器所有规则块的声明文本（选择器按行首精确匹配）。 */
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

describe("WYSIWYG code block wrap alignment", () => {
  it("keeps the editable pre in pre-wrap mode", () => {
    expect(ruleBodies(".prose-editor pre {")).toContain("white-space: pre-wrap");
  });

  it("makes the Shiki highlight layer wrap at the container width", () => {
    const body = ruleBodies(".prose-editor .code-block-highlight pre,");
    expect(body).toContain("width: 100%");
    expect(body).toContain("white-space: pre-wrap");
    expect(body).not.toContain("width: max-content");
  });

  it("keeps both pre layers on identical padding and line-height", () => {
    const editable = ruleBodies(".markdown-body pre {");
    const highlight = ruleBodies(".markdown-body pre.shiki {");
    expect(editable).toContain("padding: 13px 16px");
    expect(highlight).toContain("padding: 13px 16px");
    expect(editable).toContain("line-height: 1.6");
    expect(highlight).toContain("line-height: 1.6");
  });

  it("shows inline copy buttons on WYSIWYG node hover", () => {
    const visibility = ruleBodies(".prose-editor .code-block-node:hover .copy-button-inline,");
    expect(visibility).toContain("opacity: 1");
  });
});
