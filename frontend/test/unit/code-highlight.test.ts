import { describe, expect, it } from "vitest";
import {
  codeLanguage,
  highlightCodeToHtml,
  tokenizeCode,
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

  it("tokenizes source files with both theme variants", async () => {
    const tokens = await tokenizeCode("const value = 1;\n", "ts");
    expect(tokens).not.toBeNull();
    expect(tokens![0].length).toBeGreaterThan(0);
    expect(tokens![0][0].variants.light).toBeDefined();
    expect(tokens![0][0].variants.dark).toBeDefined();
  }, 20_000);

  it("highlights YANG with the local custom grammar", async () => {
    const source = [
      "module example {",
      '  namespace "urn:example";',
      "  // a leaf",
      "  leaf count {",
      "    type uint32;",
      "  }",
      "}",
    ].join("\n");
    const tokens = await tokenizeCode(source, "yang");
    expect(tokens).not.toBeNull();
    const flat = tokens!.flat();
    expect(flat.length).toBeGreaterThan(0);
    const styled = flat.filter((token) => token.variants.light?.color);
    expect(styled.length).toBeGreaterThan(0);

    const html = await highlightCodeToHtml(source, "yang", "light");
    expect(html).not.toBeNull();
    expect(html).toContain("shiki");
    expect(html).toContain("<span");
  }, 20_000);

  it("keeps plaintext without a grammar module", async () => {
    expect(await tokenizeCode("hello\n", "text")).not.toBeNull();
  }, 20_000);

  it("degrades unknown languages to plain text", async () => {
    expect(await highlightCodeToHtml("whatever", "not-a-real-language-xyz", "light")).toBeNull();
  }, 20_000);
});
