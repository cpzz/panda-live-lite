declare const require: (id: string) => { readFileSync(path: string, encoding: string): string };
declare const process: { cwd(): string };

import { describe, expect, it } from "vitest";

const fs = require("node:fs");

const pageJumpFiles = [
  "src/app/PreviewPane.tsx",
  "src/app/RenderedMarkdown.tsx",
  "src/app/WysiwygPane.tsx",
  "src/editor/editor.ts",
  "src/shared/scroll.ts",
];

function source(relativePath: string): string {
  return fs.readFileSync(process.cwd() + "/" + relativePath, "utf8");
}

describe("page jump positioning", () => {
  it("uses instant positioning instead of animated scrolling", () => {
    for (const relativePath of pageJumpFiles) {
      const code = source(relativePath);
      expect(code, relativePath).toContain('behavior: "auto"');
      expect(code, relativePath).not.toContain('behavior: "smooth"');
    }
  });
});
