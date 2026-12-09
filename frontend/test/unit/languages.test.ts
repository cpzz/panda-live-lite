import { describe, expect, it } from "vitest";
import {
  isEditablePath,
  isMarkdownPath,
  resolveShikiLanguage,
  shikiLanguageForPath,
} from "../../src/shared/languages";

describe("Shiki language mapping", () => {
  it("resolves Shiki aliases and file extensions", () => {
    expect(resolveShikiLanguage("js")).toBe("javascript");
    expect(resolveShikiLanguage("yml")).toBe("yaml");
    expect(resolveShikiLanguage("not-a-language")).toBeNull();
    expect(shikiLanguageForPath("C:\\docs\\Main.TSX")).toBe("tsx");
    expect(shikiLanguageForPath("/tmp/config.yml")).toBe("yaml");
    expect(shikiLanguageForPath("shape.svg")).toBe("xml");
    expect(shikiLanguageForPath("flow.puml")).toBe("text");
    expect(shikiLanguageForPath("flow.uml")).toBe("text");
    expect(shikiLanguageForPath("flow.plantuml")).toBe("text");
    expect(shikiLanguageForPath("no-extension")).toBeNull();
  });

  it("separates Markdown documents from other editable text files", () => {
    expect(isMarkdownPath("readme.MD")).toBe(true);
    expect(isMarkdownPath("guide.markdown")).toBe(true);
    expect(isMarkdownPath("main.ts")).toBe(false);
    expect(isEditablePath("main.ts")).toBe(true);
    expect(isEditablePath("notes.txt")).toBe(true);
    expect(isEditablePath("payload.exe")).toBe(false);
  });
});
