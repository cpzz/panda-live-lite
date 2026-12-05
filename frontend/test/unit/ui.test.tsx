import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsDialog } from "../../src/app/SettingsDialog";
import { StatusBar } from "../../src/app/StatusBar";
import { TabBar } from "../../src/app/TabBar";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: ReactNode): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
  return container;
}

function clickButton(element: HTMLElement, label: string): void {
  const button = [...element.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === label,
  );
  if (!button) throw new Error(`button ${label} not found`);
  act(() => button.click());
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("Lite viewer UI", () => {
  it("shows four settings sections and no disabled features", () => {
    const element = mount(
      <SettingsDialog
        settings={DEFAULT_SETTINGS}
        onClose={() => {}}
        patchAppearance={() => {}}
        patchMath={() => {}}
        patchPrivacy={() => {}}
      />,
    );

    const labels = [...element.querySelectorAll(".dialog-nav-item")].map((item) =>
      item.textContent?.trim(),
    );
    expect(labels).toEqual(["外观", "数学", "隐私", "关于"]);
    expect(element.textContent).not.toContain("图表适配宽度");
    expect(element.textContent).not.toContain("Git");

    clickButton(element, "数学");
    expect(element.textContent).toContain("解析 $…$ 单美元内联公式");

    clickButton(element, "关于");
    expect(element.textContent).toContain("基于 Wails 的只读 Markdown 预览器。");
  });

  it("marks the active document as read-only", () => {
    const element = mount(
      <StatusBar
        document={{ path: "C:\\docs\\readme.md", name: "readme.md" }}
        lineCount={42}
      />,
    );

    expect(element.querySelector(".status-readonly")?.textContent?.trim()).toBe("只读");
    expect(element.textContent).toContain("C:\\docs\\readme.md");
    expect(element.textContent).toContain("42 行");
  });

  it("offers only open, folder and settings actions in the tab strip", () => {
    const element = mount(
      <TabBar
        documents={[{ path: "C:\\docs\\readme.md", name: "readme.md" }]}
        activePath="C:\\docs\\readme.md"
        onSelect={() => {}}
        onClose={() => {}}
        onOpen={() => {}}
        onOpenFolder={() => {}}
        onSettings={() => {}}
      />,
    );

    const actions = [...element.querySelectorAll("button")].map(
      (button) => (button.getAttribute("aria-label") ?? button.textContent ?? "").trim(),
    );
    expect(actions).toEqual(["readme.md", "关闭 readme.md", "打开文件", "打开文件夹", "设置"]);
    expect(element.textContent).not.toMatch(/保存|导出|Git|所见即所得/);
  });
});
