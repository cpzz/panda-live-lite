import { describe, expect, it } from "vitest";
import {
  codeLanguage,
  highlightCodeToHtml,
} from "../../src/render/code-highlight";

describe("Shiki highlighter", () => {
  it("reads fence languages from code elements", () => {
    const code = document.createElement("code");
    code.className = "language-TS";

    expect(codeLanguage(code)).toBe("ts");
  });

  it("highlights aliased languages", async () => {
    const html = await highlightCodeToHtml("const x = 1;", "js", "light");

    expect(html).not.toBeNull();
    expect(html).toContain("const");
    expect(html).toContain("<span");
    expect(html).toContain("shiki");
  }, 20_000);

  it("highlights languages beyond the old whitelist", async () => {
    const html = await highlightCodeToHtml("(princ \"hello\")", "emacs-lisp", "light");

    expect(html).not.toBeNull();
    expect(html).toContain("shiki");
  }, 20_000);

  it("degrades unknown languages to plain text", async () => {
    expect(await highlightCodeToHtml("whatever", "not-a-real-language-xyz", "light")).toBeNull();
  }, 20_000);
});
