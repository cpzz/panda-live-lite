import { describe, expect, it } from "vitest";
import {
  DEFAULT_UNTITLED_NAME,
  isUntitledPath,
  makeUntitledPath,
  nextUntitledName,
  untitledName,
  withNameOrdinal,
} from "../../src/shared/untitled";
import { documentPathKey, normalizeDocumentPath } from "../../src/utils/paths";

describe("Untitled document paths", () => {
  it("keeps the virtual path stable through path normalization", () => {
    const path = makeUntitledPath(DEFAULT_UNTITLED_NAME);
    expect(path).toBe("untitled:/untitled.md");
    expect(isUntitledPath(path)).toBe(true);
    expect(normalizeDocumentPath(path)).toBe(path);
    expect(documentPathKey(path)).toBe(path);
    expect(untitledName(path)).toBe("untitled.md");
    expect(untitledName("C:\\docs\\untitled.md")).toBe("");
    expect(isUntitledPath("notes/untitled.md")).toBe(false);
  });

  it("avoids names already used by open untitled tabs", () => {
    expect(nextUntitledName([])).toBe("untitled.md");
    expect(nextUntitledName(["untitled.md"])).toBe("untitled-2.md");
    expect(nextUntitledName(["UNTITLED.MD", "untitled-2.md"])).toBe("untitled-3.md");
  });

  it("adds ordinals without changing the extension", () => {
    expect(withNameOrdinal("untitled.md", 1)).toBe("untitled.md");
    expect(withNameOrdinal("untitled.md", 4)).toBe("untitled-4.md");
    expect(withNameOrdinal("no-extension", 2)).toBe("no-extension-2");
  });
});
