import { describe, expect, it } from "vitest";
import {
  DOCUMENT_CHANGED_EVENT,
  parseDocumentChange,
} from "../../src/shared/document-change";

describe("parseDocumentChange", () => {
  it("accepts the three backend change types", () => {
    expect(parseDocumentChange({ path: "D:\\notes\\a.md", type: "change" })).toEqual({
      path: "D:\\notes\\a.md",
      type: "change",
    });
    expect(parseDocumentChange({ path: "D:\\notes\\a.md", type: "add" })?.type).toBe("add");
    expect(parseDocumentChange({ path: "D:\\notes\\a.md", type: "unlink" })?.type).toBe("unlink");
  });

  it("uses the documented Wails event channel", () => {
    expect(DOCUMENT_CHANGED_EVENT).toBe("app:document-changed");
  });

  it("rejects malformed payloads", () => {
    for (const payload of [
      null,
      undefined,
      "D:\\notes\\a.md",
      { type: "change" },
      { path: "", type: "change" },
      { path: 42, type: "change" },
      { path: "D:\\notes\\a.md", type: "rename" },
    ]) {
      expect(parseDocumentChange(payload)).toBeNull();
    }
  });
});
