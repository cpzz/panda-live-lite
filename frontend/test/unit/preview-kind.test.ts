import { describe, expect, it } from "vitest";
import { previewTargetForPath } from "../../src/shared/preview-kind";

describe("preview target detection", () => {
  it("opens PDF documents as read-only previews", () => {
    expect(previewTargetForPath("docs/report.PDF")).toEqual({ kind: "pdf" });
  });

  it("keeps PDF out of the text and image pipelines", () => {
    expect(previewTargetForPath("docs/photo.png")).toEqual({ kind: "image" });
    expect(previewTargetForPath("docs/note.md")).toEqual({ kind: "markdown" });
  });
});
