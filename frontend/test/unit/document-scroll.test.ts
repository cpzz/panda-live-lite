import { describe, expect, it } from "vitest";
import {
  forgetDocumentScroll,
  pruneDocumentScrolls,
  readDocumentScroll,
  rememberDocumentScroll,
} from "../../src/shared/document-scroll";

describe("document scroll memory", () => {
  it("keeps independent offsets per scope and path", () => {
    rememberDocumentScroll("source", "C:/docs/source.md", 120);
    rememberDocumentScroll("preview", "C:/docs/source.md", 240);
    rememberDocumentScroll("wysiwyg", "C:/docs/source.md", 360);

    expect(readDocumentScroll("source", "C:/docs/source.md")).toBe(120);
    expect(readDocumentScroll("preview", "C:/docs/source.md")).toBe(240);
    expect(readDocumentScroll("wysiwyg", "C:/docs/source.md")).toBe(360);

    forgetDocumentScroll("source", "C:/docs/source.md");
    expect(readDocumentScroll("source", "C:/docs/source.md")).toBeUndefined();
    expect(readDocumentScroll("preview", "C:/docs/source.md")).toBe(240);
  });

  it("drops only closed paths across every scope", () => {
    const keep = "C:/docs/keep-scroll.md";
    const close = "C:/docs/close-scroll.md";
    rememberDocumentScroll("source", keep, 30);
    rememberDocumentScroll("preview", close, 60);
    rememberDocumentScroll("wysiwyg", close, 90);

    pruneDocumentScrolls([keep]);

    expect(readDocumentScroll("source", keep)).toBe(30);
    expect(readDocumentScroll("preview", close)).toBeUndefined();
    expect(readDocumentScroll("wysiwyg", close)).toBeUndefined();
  });
});
