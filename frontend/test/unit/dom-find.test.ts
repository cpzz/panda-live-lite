import { describe, expect, it } from "vitest";
import { findTextRanges } from "../../src/shared/dom-find";
import { DEFAULT_SEARCH_OPTIONS } from "../../src/services/search";

function host(html: string): HTMLDivElement {
  const element = document.createElement("div");
  element.innerHTML = html;
  document.body.append(element);
  return element;
}

describe("DOM find", () => {
  it("matches text spanning inline elements", () => {
    const root = host("<p><strong>foo</strong>bar</p>");
    const ranges = findTextRanges(root, "foobar", DEFAULT_SEARCH_OPTIONS);
    expect(ranges).toHaveLength(1);
    expect(ranges[0]!.toString()).toBe("foobar");
    root.remove();
  });

  it("does not match across block boundaries", () => {
    const root = host("<p>foo</p><p>bar</p>");
    expect(findTextRanges(root, "foobar", DEFAULT_SEARCH_OPTIONS)).toHaveLength(0);
    root.remove();
  });

  it("skips script and style content", () => {
    const root = host("<p>visible</p><script>var hidden = 1;</script>");
    expect(findTextRanges(root, "hidden", DEFAULT_SEARCH_OPTIONS)).toHaveLength(0);
    root.remove();
  });

  it("supports case-sensitive matching", () => {
    const root = host("<p>Alpha alpha</p>");
    const ranges = findTextRanges(root, "alpha", {
      ...DEFAULT_SEARCH_OPTIONS,
      caseSensitive: true,
    });
    expect(ranges).toHaveLength(1);
    root.remove();
  });
});
