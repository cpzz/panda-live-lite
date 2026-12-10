import { describe, expect, it } from "vitest";
import { activePathAfterClose } from "../../src/utils/tabs";

const paths = ["a.md", "b.md", "c.md"];
const tabs = paths.map((path) => ({ path }));

describe("activePathAfterClose", () => {
  it("selects the left neighbour when closing a middle tab", () => {
    expect(activePathAfterClose([tabs[0]!, tabs[2]!], 1)).toBe("a.md");
  });

  it("selects the first tab on the right when closing the first tab", () => {
    expect(activePathAfterClose([tabs[1]!, tabs[2]!], 0)).toBe("b.md");
  });

  it("selects the left neighbour when closing the last tab", () => {
    expect(activePathAfterClose([tabs[0]!, tabs[1]!], 2)).toBe("b.md");
  });

  it("returns an empty path when no tabs remain", () => {
    expect(activePathAfterClose([], 0)).toBe("");
  });
});
