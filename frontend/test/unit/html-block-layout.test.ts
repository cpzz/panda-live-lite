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

describe("embedded html block layout", () => {
  it("resets the UA iframe border and uses outline so the frame height matches the reported content height", () => {
    const body = ruleBodies(".markdown-body .html-block-frame {");
    expect(body).toContain("outline: 1px solid var(--border)");
    expect(body).toMatch(/^\s*border\s*:\s*0\s*;/m);
  });

  it("drops the trailing margin of the last block inside a grid column", () => {
    const body = ruleBodies(".markdown-body .myst-grid-item > *:last-child {");
    expect(body).toContain("margin-bottom: 0");
  });

  it("lets file drops reach the host document while dragging over an embedded frame", () => {
    const body = ruleBodies(".app-main.dragging .markdown-body .html-block-frame {");
    expect(body).toContain("pointer-events: none");
  });
});
