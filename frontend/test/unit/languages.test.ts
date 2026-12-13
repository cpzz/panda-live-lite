import { describe, expect, it } from "vitest";
import {
  DEFAULT_NEW_DOCUMENT_EXTENSION,
  editorLanguageForPath,
  isEditablePath,
  isMarkdownPath,
  newDocumentFileName,
  newDocumentTypeInfo,
  normalizeExtension,
  resolveShikiLanguage,
  shikiLanguageForPath,
  shikiLanguageName,
  splitDocumentName,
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
    expect(shikiLanguageForPath("ietf-yang-types.yang")).toBe("yang");
    expect(resolveShikiLanguage("yang")).toBe("yang");
    expect(shikiLanguageForPath("no-extension")).toBeNull();
  });

  it("separates Markdown documents from other editable text files", () => {
    expect(isMarkdownPath("readme.MD")).toBe(true);
    expect(isMarkdownPath("guide.markdown")).toBe(true);
    expect(isMarkdownPath("main.ts")).toBe(false);
    expect(isEditablePath("main.ts")).toBe(true);
    expect(isEditablePath("notes.txt")).toBe(true);
    expect(isEditablePath("payload.exe")).toBe(false);
    expect(editorLanguageForPath("main.ts")).toBe("typescript");
    expect(editorLanguageForPath("model.yang")).toBe("yang");
    expect(isEditablePath("model.yang")).toBe(true);
    expect(editorLanguageForPath("notes")).toBe("text");
    expect(editorLanguageForPath("notes.custom")).toBe("text");
  });

  it("derives new-document type tags and final names from typed names", () => {
    expect(DEFAULT_NEW_DOCUMENT_EXTENSION).toBe("md");
    expect(normalizeExtension(".Py")).toBe("py");
    expect(splitDocumentName("notes.md")).toEqual({ stem: "notes", extension: "md" });
    expect(splitDocumentName("archive.TAR.GZ")).toEqual({ stem: "archive.TAR", extension: "gz" });
    expect(splitDocumentName(".gitignore")).toEqual({ stem: ".gitignore", extension: "" });

    expect(newDocumentTypeInfo("notes")).toEqual({
      language: "markdown",
      isDefault: true,
      isOther: false,
    });
    expect(newDocumentTypeInfo("hello.MD")).toEqual({
      language: "markdown",
      isDefault: false,
      isOther: false,
    });
    expect(newDocumentTypeInfo("notes.txt")).toEqual({
      language: "text",
      isDefault: false,
      isOther: false,
    });
    expect(newDocumentTypeInfo("data.json")).toEqual({
      language: "json",
      isDefault: false,
      isOther: false,
    });
    expect(newDocumentTypeInfo("model.yang")).toEqual({
      language: "yang",
      isDefault: false,
      isOther: false,
    });
    expect(newDocumentTypeInfo("snippet.unknown")).toEqual({
      language: null,
      isDefault: false,
      isOther: true,
    });

    expect(shikiLanguageName("json")).toBe("JSON");
    expect(shikiLanguageName("text")).toBe("Plain text");
    expect(shikiLanguageName("shellscript")).toBe("Shell");
    expect(shikiLanguageName("yang")).toBe("YANG");

    expect(newDocumentFileName("notes")).toBe("notes.md");
    expect(newDocumentFileName("notes.md")).toBe("notes.md");
    expect(newDocumentFileName("data.JSON")).toBe("data.JSON");
    expect(newDocumentFileName(".gitignore")).toBe(".gitignore.md");
  });
});
