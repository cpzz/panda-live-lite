import { describe, expect, it } from "vitest";
import { buildSearchRegex, DEFAULT_SEARCH_OPTIONS, findMatches } from "../../src/services/search";

describe("preview find", () => {
  it("matches literal text case-insensitively by default", () => {
    expect(findMatches("Alpha alpha ALPHA", "alpha", DEFAULT_SEARCH_OPTIONS)).toHaveLength(3);
  });

  it("supports case sensitive and whole word options", () => {
    expect(findMatches("Alpha alpha", "alpha", { ...DEFAULT_SEARCH_OPTIONS, caseSensitive: true })).toHaveLength(1);
    expect(findMatches("cat category", "cat", { ...DEFAULT_SEARCH_OPTIONS, wholeWord: true })).toHaveLength(1);
  });

  it("returns null for invalid regex", () => {
    expect(buildSearchRegex("[", { ...DEFAULT_SEARCH_OPTIONS, regex: true })).toBeNull();
  });
});
