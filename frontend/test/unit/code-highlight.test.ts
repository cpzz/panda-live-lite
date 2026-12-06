import { describe, expect, it } from "vitest";
import {
  codeLanguage,
  highlightCodeToHtml,
} from "../../src/render/code-highlight";

describe("Shiki whitelist highlighter", () => {
  it("reads fence languages from code elements", () => {
    const code = document.createElement("code");
    code.className = "language-TS";

    expect(codeLanguage(code)).toBe("ts");
  });

  it("highlights whitelisted languages", async () => {
    const html = await highlightCodeToHtml("const x = 1;", "js", "light");

    expect(html).not.toBeNull();
    expect(html).toContain("const");
    expect(html).toContain("<span");
    expect(html).toContain("shiki");
  }, 20_000);

  it("degrades languages outside the whitelist to plain text", async () => {
    expect(await highlightCodeToHtml("graph TD", "mermaid", "light")).toBeNull();
    expect(await highlightCodeToHtml("#+BEGIN_SRC", "emacs-lisp", "light")).toBeNull();
  }, 20_000);
});
