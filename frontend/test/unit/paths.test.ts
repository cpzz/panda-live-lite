import { describe, expect, it } from "vitest";
import {
  documentPathKey,
  isExternalResource,
  normalizeDocumentPath,
  resolveRelativePath,
} from "../../src/utils/paths";

describe("resolveRelativePath", () => {
  it("resolves a sibling image in the markdown directory", () => {
    expect(resolveRelativePath("D:\\docs\\guide.md", "./pic.png")).toBe("D:\\docs\\pic.png");
  });

  it("resolves percent-encoded Chinese segments", () => {
    const encoded = "./%E7%B3%BB%E7%BB%9F/pic.png";
    expect(resolveRelativePath("D:\\docs\\guide.md", encoded)).toBe("D:\\docs\\系统\\pic.png");
  });

  it("resolves parent segments and refuses traversal above the root", () => {
    expect(resolveRelativePath("D:\\docs\\sub\\guide.md", "../pic.png")).toBe("D:\\docs\\pic.png");
    expect(resolveRelativePath("D:\\guide.md", "../../pic.png")).toBeNull();
  });

  it("strips query and hash fragments", () => {
    expect(resolveRelativePath("D:/docs/guide.md", "./pic.png?v=2#frag")).toBe("D:/docs/pic.png");
  });

  it("rejects absolute paths and protocol URLs", () => {
    for (const src of ["/etc/passwd", "C:\\secret.png", "file:///C:/secret.png", "https://example.com/a.png"]) {
      expect(resolveRelativePath("D:\\docs\\guide.md", src)).toBeNull();
    }
  });

  it("keeps the raw value for malformed percent sequences", () => {
    expect(resolveRelativePath("D:/docs/guide.md", "./bad%ZZ.png")).toBe("D:/docs/bad%ZZ.png");
  });
});

describe("normalizeDocumentPath", () => {
  it("canonicalizes separators and relative segments", () => {
    expect(normalizeDocumentPath("D:\\docs\\.\\sub\\..\\a.md")).toBe("D:\\docs\\a.md");
    expect(normalizeDocumentPath("D:/docs/sub/../a.md")).toBe("D:\\docs\\a.md");
    expect(normalizeDocumentPath("D:\\docs\\..\\a.md")).toBe("D:\\a.md");
    expect(normalizeDocumentPath("\\\\server\\share\\.\\a.md")).toBe("\\\\server\\share\\a.md");
    expect(normalizeDocumentPath("/home/u/./a.md")).toBe("/home/u/a.md");
    expect(normalizeDocumentPath("./a.md")).toBe("a.md");
    expect(normalizeDocumentPath("  ")).toBe("");
  });

  it("matches a tree path opened through a link with relative segments", () => {
    const treePath = "D:\\notes\\assets\\链接目标.md";
    // classifyHref decodes the href before App.onOpenLocalFile builds this path.
    const linkPath = "D:\\notes\\assets\\.\\链接目标.md";
    expect(documentPathKey(resolveRelativePath("D:\\notes\\a.md", "./assets/./链接目标.md") ?? ""))
      .toBe(documentPathKey(treePath));
    expect(documentPathKey(normalizeDocumentPath(linkPath))).toBe(documentPathKey(treePath));
  });

  it("uses a case-insensitive identity key", () => {
    expect(documentPathKey("D:\\Docs\\A.md")).toBe(documentPathKey("D:/docs/./a.md"));
    expect(documentPathKey("D:\\Docs\\A.md")).not.toBe(documentPathKey("D:\\Docs\\B.md"));
  });
});

describe("isExternalResource", () => {
  it("recognizes remote and inline resources", () => {
    for (const src of ["https://example.com/a.png", "HTTP://example.com/a.png", "data:image/png;base64,AAA", "blob:http://x/y"]) {
      expect(isExternalResource(src)).toBe(true);
    }
  });

  it("leaves relative paths to local resolution", () => {
    expect(isExternalResource("./pic.png")).toBe(false);
    expect(isExternalResource("pic.jpg")).toBe(false);
  });
});
