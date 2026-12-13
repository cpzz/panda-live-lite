import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildOutlineTree, OutlinePanel } from "../../src/app/OutlinePanel";
import type { OutlineItem } from "../../src/formats/outline";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function item(index: number, text: string, symbol: OutlineItem["symbol"], level = 1): OutlineItem {
  return { index, text, symbol, level, line: index + 1, kind: "other" };
}

function mount(items: OutlineItem[], onSelect: (item: OutlineItem) => void): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<OutlinePanel items={items} onSelect={onSelect} />));
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("buildOutlineTree", () => {
  it("nests flat items by level and attaches gaps to the nearest ancestor", () => {
    const tree = buildOutlineTree([
      item(0, "A", "类", 1),
      item(1, "run", "方法", 2),
      item(2, "deep", "方法", 4),
      item(3, "B", "类", 1),
    ]);
    expect(tree.map((node) => node.item.text)).toEqual(["A", "B"]);
    expect(tree[0]!.children.map((node) => node.item.text)).toEqual(["run"]);
    expect(tree[0]!.children[0]!.children.map((node) => node.item.text)).toEqual(["deep"]);
    expect(tree[1]!.children).toHaveLength(0);
  });
});

describe("OutlinePanel", () => {
  it("shows the empty state", () => {
    mount([], () => {});
    expect(container!.textContent).toContain("当前文档没有大纲。");
    expect(container!.querySelector(".outline-tree")).toBeNull();
  });

  it("renders the outline as an indented source-order tree", () => {
    mount(
      [
        { ...item(0, "Intro", "标题", 1), kind: "heading" },
        { ...item(1, "Detail", "标题", 2), kind: "heading" },
      ],
      () => {},
    );
    const buttons = container!.querySelectorAll<HTMLElement>(".outline-item");
    expect([...buttons].map((button) => button.querySelector(".outline-item-text")?.textContent)).toEqual([
      "Intro",
      "Detail",
    ]);
    expect(container!.querySelector(".outline-group")).toBeNull();
    expect(container!.querySelector(".outline-toolbar")).toBeNull();
    expect(buttons[0]!.style.paddingLeft).toBe("8px");
    expect(buttons[1]!.style.paddingLeft).toBe("20px");
  });

  it("collapses and expands a parent node without hiding siblings", () => {
    mount(
      [item(0, "A", "类", 1), item(1, "run", "方法", 2), item(2, "B", "类", 1)],
      () => {},
    );
    const toggle = container!.querySelector<HTMLButtonElement>(".outline-node-toggle")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(container!.querySelectorAll(".outline-item")).toHaveLength(3);

    act(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(
      [...container!.querySelectorAll(".outline-item")].map(
        (b) => b.querySelector(".outline-item-text")?.textContent,
      ),
    ).toEqual(["A", "B"]);

    act(() => toggle.click());
    expect(container!.querySelectorAll(".outline-item")).toHaveLength(3);
  });

  it("locates a category by expanding the target's ancestors", () => {
    mount([item(0, "A", "类", 1), item(1, "run", "方法", 2)], () => {});
    const toggle = container!.querySelector<HTMLButtonElement>(".outline-node-toggle")!;
    act(() => toggle.click());
    expect(container!.querySelectorAll(".outline-item")).toHaveLength(1);

    const select = container!.querySelector<HTMLSelectElement>(".outline-group-select")!;
    act(() => {
      select.value = "方法";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container!.querySelectorAll(".outline-item")).toHaveLength(2);
  });

  it("reports the selected item and moves with arrow keys", () => {
    const selected: OutlineItem[] = [];
    mount([item(0, "A", "类"), item(1, "B", "函数")], (next) => selected.push(next));
    const buttons = container!.querySelectorAll<HTMLButtonElement>(".outline-item");
    act(() => buttons[0]!.click());
    expect(selected[0]?.text).toBe("A");

    act(() => {
      buttons[0]!.focus();
      buttons[0]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
    });
    expect(selected.at(-1)?.text).toBe("B");
  });

  it("uses the line number as the item tooltip", () => {
    mount([item(4, "Key", "键")], () => {});
    expect(container!.querySelector(".outline-item")?.getAttribute("title")).toBe("第 5 行");
  });
});
