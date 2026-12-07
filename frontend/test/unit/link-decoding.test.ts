import { describe, expect, it } from "vitest";
import { classifyHref } from "../../src/app/RenderedMarkdown";

describe("preview link decoding", () => {
  it("decodes percent-encoded local paths into real file names", () => {
    // Markdown renderers encode non-ASCII hrefs; the local handler must see
    // the decoded path, otherwise Go opens a literal %XX name and fails.
    const encoded = "./02_%E7%B3%BB%E7%BB%9F%E6%9E%B6%E6%9E%84%E6%B7%B1%E5%BA%A6%E8%A7%A3%E6%9E%90.md";
    const result = classifyHref(encoded);

    expect(result.kind).toBe("local");
    expect(result.decoded).toBe("./02_系统架构深度解析.md");
  });

  it("keeps plain ASCII local paths unchanged", () => {
    const result = classifyHref("./README.md");

    expect(result.kind).toBe("local");
    expect(result.decoded).toBe("./README.md");
  });

  it("decodes encoded spaces in local paths", () => {
    const result = classifyHref("./my%20notes.md");

    expect(result.kind).toBe("local");
    expect(result.decoded).toBe("./my notes.md");
  });

  it("still classifies external URLs using the decoded value", () => {
    const result = classifyHref("https://example.com/a%20b");

    expect(result.kind).toBe("external");
    expect(result.decoded).toBe("https://example.com/a b");
  });

  it("rejects root-absolute paths after decoding", () => {
    expect(classifyHref("%2Fetc%2Fpasswd").kind).toBe("denied");
    expect(classifyHref("\\windows\\system32").kind).toBe("denied");
  });

  it("keeps anchors undecoded for the anchor handler", () => {
    const hash = "#section-%E6%A0%87%E9%A2%98";
    const result = classifyHref(hash);

    expect(result.kind).toBe("anchor");
    expect(result.decoded).toBe(hash);
  });

  it("tolerates malformed percent-encoding without throwing", () => {
    const result = classifyHref("./bad%ZZ.md");

    expect(result.kind).toBe("local");
    expect(result.decoded).toBe("./bad%ZZ.md");
  });
});
