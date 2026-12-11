import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WelcomePane, type WelcomePaneProps } from "../../src/app/WelcomePane";
import type { RecentEntry } from "../../src/shared/session";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function handlers(): WelcomePaneProps {
  return {
    recent: [],
    onNewDocument: vi.fn(),
    onOpenFile: vi.fn(),
    onOpenFolder: vi.fn(),
    onOpenRecent: vi.fn(),
    onRemoveRecent: vi.fn(),
    onClearRecent: vi.fn(),
  };
}

function mount(props: WelcomePaneProps): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<WelcomePane {...props} />));
}

function click(selector: string): void {
  const button = container?.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(`button ${selector} not found`);
  act(() => button.click());
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("WelcomePane", () => {
  it("shows three actions with a key hint only on new document", () => {
    const props = handlers();
    mount(props);
    const actions = [...(container?.querySelectorAll(".welcome-action") ?? [])];
    expect(actions).toHaveLength(3);
    expect(actions.map((item) => item.querySelector("span")?.textContent)).toEqual([
      "新建 Markdown 文件",
      "打开文件",
      "打开文件夹",
    ]);
    expect(actions[0]?.querySelector("kbd")?.textContent).toBe("Ctrl+N");
    expect(actions[1]?.querySelector("kbd")).toBeNull();
    expect(actions[2]?.querySelector("kbd")).toBeNull();

    click(".welcome-action:nth-child(1)");
    click(".welcome-action:nth-child(2)");
    click(".welcome-action:nth-child(3)");
    expect(props.onNewDocument).toHaveBeenCalledOnce();
    expect(props.onOpenFile).toHaveBeenCalledOnce();
    expect(props.onOpenFolder).toHaveBeenCalledOnce();
  });

  it("renders recent files and wires open, remove and clear actions", () => {
    const recent: RecentEntry[] = [
      { path: "C:/docs/one.md", name: "one.md", openedAt: 2 },
      { path: "C:/docs/two.md", name: "two.md", openedAt: 1 },
    ];
    const props = { ...handlers(), recent };
    mount(props);

    expect(container?.querySelector(".recent-header h3")?.textContent).toBe("最近文件");
    const items = [...(container?.querySelectorAll(".recent-item") ?? [])];
    expect(items.map((item) => item.textContent)).toEqual(["one.md", "two.md"]);
    expect(items[0]?.getAttribute("title")).toBe("C:/docs/one.md");

    click(".recent-item");
    click(".recent-remove");
    click(".recent-clear");
    expect(props.onOpenRecent).toHaveBeenCalledWith("C:/docs/one.md");
    expect(props.onRemoveRecent).toHaveBeenCalledWith("C:/docs/one.md");
    expect(props.onClearRecent).toHaveBeenCalledOnce();
  });

  it("hides the recent section when history is empty", () => {
    mount(handlers());
    expect(container?.querySelector(".recent")).toBeNull();
  });
});
