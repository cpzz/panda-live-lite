import { describe, expect, it } from "vitest";
import {
  documentPathKey,
  isExternalResource,
  isPathUnderRoot,
  normalizeDocumentPath,
  rebasePath,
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

describe("isPathUnderRoot", () => {
  it("accepts the root itself and its descendants", () => {
    expect(isPathUnderRoot("D:\\notes", "D:\\notes")).toBe(true);
    expect(isPathUnderRoot("D:\\notes\\sub\\a.md", "D:\\notes")).toBe(true);
    expect(isPathUnderRoot("/home/notes/a.md", "/home/notes/")).toBe(true);
  });

  it("matches case-insensitively and across separators", () => {
    expect(isPathUnderRoot("d:/NOTES/./a.md", "D:\\notes")).toBe(true);
  });

  it("rejects sibling-prefix and unrelated paths", () => {
    expect(isPathUnderRoot("D:\\notes2\\a.md", "D:\\notes")).toBe(false);
    expect(isPathUnderRoot("D:\\other\\a.md", "D:\\notes")).toBe(false);
    expect(isPathUnderRoot("untitled:/a.md", "D:\\notes")).toBe(false);
  });

  it("rejects untitled paths for an empty root list", () => {
    expect(isPathUnderRoot("untitled:/a.md", "")).toBe(false);
  });
});

describe("rebasePath", () => {
  it("maps a directory itself to the new path", () => {
    expect(rebasePath("/ws/docs", "/ws/docs", "/ws/notes")).toBe("/ws/notes");
  });

  it("rebase children while preserving the original separator and case", () => {
    expect(rebasePath("/ws/docs/sub/a.md", "/ws/docs", "/ws/notes")).toBe("/ws/notes/sub/a.md");
    expect(rebasePath("D://Ws//Docs//sub//a.md", "d://ws//docs", "D://Ws//Notes")).toBe(
      "D://Ws//Notes//sub//a.md",
    );
  });

  it("returns null for unrelated or sibling-prefix paths", () => {
    expect(rebasePath("/ws/docs2/a.md", "/ws/docs", "/ws/notes")).toBeNull();
    expect(rebasePath("/other/a.md", "/ws/docs", "/ws/notes")).toBeNull();
  });

  it("handles case-only renames via documentPathKey comparison", () => {
    expect(rebasePath("D://ws//docs//a.md", "D://ws//docs", "D://ws//DOCS")).toBe(
      "D://ws//DOCS//a.md",
    );
  });
});
