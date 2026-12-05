import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileTree } from "../../src/app/FileTree";
import { SettingsDialog } from "../../src/app/SettingsDialog";
import { StatusBar } from "../../src/app/StatusBar";
import { TabBar } from "../../src/app/TabBar";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";
import type { PandaBridge } from "../../src/shared/bridge";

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
    (item) => (item.getAttribute("aria-label") ?? item.textContent ?? "").trim() === label,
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
  it("shows four settings sections with icons and reset/close actions", () => {
    let resetCalls = 0;
    let closeCalls = 0;
    const element = mount(
      <SettingsDialog
        settings={DEFAULT_SETTINGS}
        onClose={() => {
          closeCalls += 1;
        }}
        onReset={() => {
          resetCalls += 1;
        }}
        patchAppearance={() => {}}
        patchMath={() => {}}
        patchPrivacy={() => {}}
      />,
    );

    const labels = [...element.querySelectorAll(".dialog-nav-item")].map((item) =>
      item.textContent?.trim(),
    );
    expect(labels).toEqual(["外观", "数学", "隐私", "关于"]);
    expect(element.querySelectorAll(".dialog-nav-item svg")).toHaveLength(4);
    expect(element.textContent).not.toContain("图表适配宽度");
    expect(element.textContent).not.toContain("Git");
    expect(element.querySelector(".settings-field-inline input[type=number]")).not.toBeNull();

    clickButton(element, "数学");
    expect(element.textContent).toContain("解析 $…$ 单美元内联公式");
    clickButton(element, "关于");
    expect(element.querySelector(".about-title svg")).not.toBeNull();
    expect(element.textContent).toContain("基于 Wails 的只读 Markdown 预览器。");

    const footer = element.querySelector(".dialog-footer");
    expect(footer?.textContent).toContain("复位设置");
    expect(footer?.textContent).toContain("关闭");
    expect(footer?.querySelectorAll("svg")).toHaveLength(2);
    clickButton(element, "复位设置");
    clickButton(element, "关闭");
    expect(resetCalls).toBe(1);
    expect(closeCalls).toBe(1);
  });

  it("puts the active document full path first in the status bar", () => {
    const element = mount(
      <StatusBar
        document={{ path: "C:\\docs\\readme.md", name: "readme.md", locked: false }}
        lineCount={42}
      />,
    );

    expect(element.querySelector(".statusbar")?.firstElementChild?.className).toBe("status-path");
    expect(element.querySelector(".status-path")?.textContent?.trim()).toBe("C:\\docs\\readme.md");
    expect(element.querySelector(".status-readonly")).toBeNull();
    expect(element.textContent).toContain("42 行");
  });

  it("offers lock/unlock and close on each read-only document tab", () => {
    const element = mount(
      <TabBar
        documents={[
          { path: "C:\\docs\\readme.md", name: "readme.md", locked: false },
          { path: "C:\\docs\\locked.md", name: "locked.md", locked: true },
        ]}
        activePath="C:\\docs\\readme.md"
        onSelect={() => {}}
        onClose={() => {}}
        onToggleLock={() => {}}
      />,
    );

    const scrollButtons = [...element.querySelectorAll(".tab-scroll-button")];
    expect(scrollButtons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "向左滚动标签",
      "向右滚动标签",
    ]);
    const actions = [...element.querySelectorAll("button:not(.tab-scroll-button)")].map((button) =>
      (button.getAttribute("aria-label") ?? button.textContent ?? "").trim(),
    );
    expect(actions).toEqual([
      "readme.md",
      "锁定 readme.md",
      "关闭 readme.md",
      "locked.md",
      "解锁 locked.md",
      "关闭 locked.md",
    ]);
    const slots = [...element.querySelectorAll(".tab-pin-slot")];
    expect(slots).toHaveLength(2);
    expect(slots[0]?.querySelector(".tab-file-icon")).not.toBeNull();
    expect(slots[0]?.querySelector(".tab-pin-badge")).toBeNull();
    expect(slots[1]?.querySelector(".tab-pin-badge")).not.toBeNull();
    expect(slots[1]?.querySelector(".tab-unlock-icon")).not.toBeNull();

    const closeButtons = [...element.querySelectorAll("button")].filter((button) =>
      button.getAttribute("aria-label")?.startsWith("关闭"),
    );
    expect(closeButtons[1]?.disabled).toBe(true);
    expect(element.textContent).not.toMatch(/保存|导出|Git|所见即所得/);
  });

  it("hides tab scroll buttons when no document is open", () => {
    const element = mount(
      <TabBar
        documents={[]}
        activePath=""
        onSelect={() => {}}
        onClose={() => {}}
        onToggleLock={() => {}}
      />,
    );

    expect(element.querySelectorAll(".tab-scroll-button")).toHaveLength(0);
  });

  it("renders multiple workspace roots with toolbar actions", async () => {
    const bridge = {
      fs: {
        listDirectory: vi.fn(async (path: string) =>
          path === "C:\\docs"
            ? [{ name: "a.md", path: "C:\\docs\\a.md", isDir: false, isMarkdown: true }]
            : [],
        ),
      },
    } as unknown as PandaBridge;
    const element = mount(
      <FileTree
        bridge={bridge}
        rootPaths={["C:\\docs", "D:\\notes"]}
        activePath=""
        onOpenFile={() => {}}
        onOpenFileDialog={() => {}}
        onAddRoot={() => {}}
        onRemoveRoot={() => {}}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    const toolbarLabels = [...element.querySelectorAll(".workspace-toolbar button")].map((button) =>
      button.getAttribute("aria-label"),
    );
    expect(toolbarLabels).toEqual(["打开文件", "添加文件夹"]);
    expect(element.querySelector(".folder-select")?.querySelectorAll("option")).toHaveLength(3);
    expect(
      [...element.querySelectorAll(".tree-row")].some(
        (row) => row.getAttribute("data-path") === "C:\\docs\\a.md",
      ),
    ).toBe(true);
    expect(element.querySelectorAll(".tree-root")).toHaveLength(2);
    expect(element.textContent).toContain("docs");
    expect(element.textContent).toContain("notes");
    expect(element.textContent).toContain("a.md");
    expect(element.textContent).not.toContain("未选择文件夹");
  });
});
