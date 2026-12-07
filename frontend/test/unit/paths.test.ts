import { describe, expect, it } from "vitest";
import { isExternalResource, resolveRelativePath } from "../../src/utils/paths";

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
