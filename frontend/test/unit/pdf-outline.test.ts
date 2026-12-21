import { describe, expect, it } from "vitest";
import { buildPdfOutline, type PdfOutlineSource } from "../../src/services/pdf-outline";

function fakePdf(): PdfOutlineSource {
  const refs = { first: { num: 1 }, second: { num: 2 } };
  return {
    async getOutline() {
      return [
        { title: "Chapter 1", dest: "first", items: [{ title: "Section 1.1", dest: "second" }] },
        { title: "External", dest: "missing", url: "https://example.com" },
      ];
    },
    async getDestination(id) {
      if (id === "first") return [refs.first];
      if (id === "second") return [refs.second];
      return null;
    },
    async getPageIndex(ref) {
      return ref === refs.first ? 0 : ref === refs.second ? 9 : -1;
    },
  };
}

describe("PDF outline", () => {
  it("maps bookmarks to page-based outline entries and keeps hierarchy", async () => {
    const items = await buildPdfOutline(fakePdf());
    expect(items).toEqual([
      {
        index: 0,
        level: 1,
        text: "Chapter 1",
        line: 0,
        page: 1,
        kind: "heading",
        symbol: "标题",
      },
      {
        index: 1,
        level: 2,
        text: "Section 1.1",
        line: 0,
        page: 10,
        kind: "heading",
        symbol: "标题",
      },
    ]);
  });

  it("returns no outline when the PDF has no bookmarks", async () => {
    const pdf: PdfOutlineSource = {
      async getOutline() {
        return null;
      },
      async getDestination() {
        return null;
      },
      async getPageIndex() {
        return -1;
      },
    };
    expect(await buildPdfOutline(pdf)).toEqual([]);
  });
});
