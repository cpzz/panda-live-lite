import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OutlinePanel } from "../../src/app/OutlinePanel";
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

describe("OutlinePanel", () => {
  it("shows the empty state", () => {
    mount([], () => {});
    expect(container!.textContent).toContain("当前文档没有大纲。");
    expect(container!.querySelector(".outline-groups")).toBeNull();
  });

  it("keeps heading documents in source order without category headers", () => {
    mount(
      [
        { ...item(0, "Intro", "标题", 1), kind: "heading" },
        { ...item(1, "Detail", "标题", 2), kind: "heading" },
      ],
      () => {},
    );
    expect(container!.querySelectorAll(".outline-item")).toHaveLength(2);
    expect(container!.querySelector(".outline-group")).toBeNull();
    expect(container!.querySelector(".outline-toolbar")).toBeNull();
  });

  it("groups structured symbols and collapses a group on header click", () => {
    mount(
      [item(0, "A", "类"), item(1, "run", "方法"), item(2, "boot", "函数")],
      () => {},
    );
    const groups = container!.querySelectorAll<HTMLElement>(".outline-group");
    expect(groups).toHaveLength(3);
    expect(container!.querySelector(".outline-toolbar")).not.toBeNull();

    const header = groups[0]!.querySelector<HTMLButtonElement>(".outline-group-header")!;
    expect(header.getAttribute("aria-expanded")).toBe("true");
    act(() => header.click());
    expect(header.getAttribute("aria-expanded")).toBe("false");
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
