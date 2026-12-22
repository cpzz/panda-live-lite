import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileTree } from "../../src/app/FileTree";
import { SettingsDialog } from "../../src/app/SettingsDialog";
import { Sidebar, type SidebarTab } from "../../src/app/Sidebar";
import { formatFileSize, formatModifiedAt, StatusBar } from "../../src/app/StatusBar";
import { TabBar, orderDocuments, reorderDocuments } from "../../src/app/TabBar";
import type { OpenDocument } from "../../src/app/TabBar";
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

function settingsBridge(overrides: Partial<PandaBridge["shell"]> = {}): PandaBridge {
  return {
    shell: {
      openExternal: vi.fn(async () => undefined),
      getFileAssociation: vi.fn(async () => false),
      setFileAssociation: vi.fn(async () => undefined),
      ...overrides,
    },
  } as unknown as PandaBridge;
}

function clickButton(element: HTMLElement, label: string): void {
  const button = [...element.querySelectorAll("button")].find(
    (item) => (item.getAttribute("aria-label") ?? item.textContent ?? "").trim() === label,
  );
  if (!button) throw new Error(`button ${label} not found`);
  act(() => button.click());
}

/** jsdom has no layout; simulate tab strip overflow for the scroll controls. */
function mockTabStripWidth(scrollWidth: number, clientWidth: number): void {
  Object.defineProperty(Element.prototype, "scrollWidth", {
    configurable: true,
    get(this: Element) {
      return this.classList.contains("tabstrip-tabs") ? scrollWidth : 0;
    },
  });
  Object.defineProperty(Element.prototype, "clientWidth", {
    configurable: true,
    get(this: Element) {
      return this.classList.contains("tabstrip-tabs") ? clientWidth : 0;
    },
  });
}

function fakeDataTransfer() {
  const data = new Map<string, string>();
  return {
    effectAllowed: "none",
    dropEffect: "none",
    setData(type: string, value: string) {
      data.set(type, value);
    },
    getData(type: string) {
      return data.get(type) ?? "";
    },
  };
}

function dragEvent(
  type: string,
  init: { clientX?: number; dataTransfer?: ReturnType<typeof fakeDataTransfer> } = {},
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: init.dataTransfer });
  Object.defineProperty(event, "clientX", { value: init.clientX ?? 0 });
  return event;
}

const nativeScrollWidth = Object.getOwnPropertyDescriptor(Element.prototype, "scrollWidth");
const nativeClientWidth = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth");

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.restoreAllMocks();
  if (nativeScrollWidth) Object.defineProperty(Element.prototype, "scrollWidth", nativeScrollWidth);
  else Reflect.deleteProperty(Element.prototype, "scrollWidth");
  if (nativeClientWidth) Object.defineProperty(Element.prototype, "clientWidth", nativeClientWidth);
  else Reflect.deleteProperty(Element.prototype, "clientWidth");
});

describe("Lite viewer UI", () => {
  it("shows five settings sections with icons and reset/close actions", async () => {
    let resetCalls = 0;
    let closeCalls = 0;
    const element = mount(
      <SettingsDialog
        bridge={settingsBridge()}
        settings={DEFAULT_SETTINGS}
        onClose={() => {
          closeCalls += 1;
        }}
        onReset={() => {
          resetCalls += 1;
        }}
        patchAppearance={() => {}}
        patchEditor={() => {}}
        patchGit={() => {}}
        patchMath={() => {}}
        patchPrivacy={() => {}}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    const labels = [...element.querySelectorAll(".dialog-nav-item")].map((item) =>
      item.textContent?.trim(),
    );
    expect(labels).toEqual(["外观", "编辑器", "Git", "通用", "关于"]);
    expect(element.querySelectorAll(".dialog-nav-item svg")).toHaveLength(5);
    expect(element.querySelector(".settings-field-inline input[type=number]")).not.toBeNull();
    expect(element.textContent).not.toContain("图表适配宽度");
    expect(element.textContent).not.toContain("KaTeX 宏");

    clickButton(element, "编辑器");
    expect(element.textContent).toContain("Tab 宽度");
    expect(element.textContent).toContain("Tab 插入空格");
    expect(element.textContent).toContain("显示行号");
    expect(element.textContent).toContain("换行符");
    expect(element.querySelector(".settings-field select")?.textContent).toContain("保留原文件");

    clickButton(element, "Git");
    expect(element.textContent).toContain("Git 命令");
    expect(element.textContent).toContain("默认忽略空白");
    expect(element.textContent).toContain("Git 命令超时（秒）");
    expect(element.textContent).toContain("提交历史每页条数");

    clickButton(element, "通用");
    expect(element.textContent).toContain("关联 Markdown 文件");
    expect(element.textContent).toContain("解析 $…$ 单美元内联公式");
    expect(element.textContent).toContain("日志级别");
    expect(element.querySelector("textarea")).toBeNull();
    clickButton(element, "关于");
    expect(element.querySelector(".about-title svg")).not.toBeNull();
    expect(element.querySelector(".about-mark")?.getAttribute("width")).toBe("56");
    expect(element.textContent).toContain(
      "Panda Live Lite 是一款本地文本阅读与编辑工具，支持 Markdown 完整排版与 Shiki 支持的语言高亮，提供多文件夹工作区、多文档标签、大纲导航、查找替换和会话恢复。",
    );
    expect(element.textContent).not.toContain("只读");

    const footer = element.querySelector(".dialog-footer");
    expect(footer?.textContent).toContain("复位设置");
    expect(footer?.textContent).toContain("关闭");
    expect(footer?.querySelectorAll("svg")).toHaveLength(2);
    clickButton(element, "复位设置");
    clickButton(element, "关闭");
    expect(resetCalls).toBe(1);
    expect(closeCalls).toBe(1);
  });

  it("closes the settings dialog on Escape", async () => {
    let closeCalls = 0;
    mount(
      <SettingsDialog
        bridge={settingsBridge()}
        settings={DEFAULT_SETTINGS}
        onClose={() => {
          closeCalls += 1;
        }}
        onReset={() => {}}
        patchAppearance={() => {}}
        patchEditor={() => {}}
        patchGit={() => {}}
        patchMath={() => {}}
        patchPrivacy={() => {}}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(closeCalls).toBe(1);
  });

  it("reflects and toggles the Markdown file association", async () => {
    const setFileAssociation = vi.fn(async () => undefined);
    let associated = true;
    const getFileAssociation = vi.fn(async () => associated);
    const element = mount(
      <SettingsDialog
        bridge={settingsBridge({
          getFileAssociation,
          setFileAssociation,
        })}
        settings={DEFAULT_SETTINGS}
        onClose={() => {}}
        onReset={() => {}}
        patchAppearance={() => {}}
        patchEditor={() => {}}
        patchGit={() => {}}
        patchMath={() => {}}
        patchPrivacy={() => {}}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    clickButton(element, "通用");
    expect(getFileAssociation).toHaveBeenCalled();
    const checkbox = element.querySelector<HTMLInputElement>(".settings-check input[type=checkbox]")!;
    expect(checkbox.checked).toBe(true);

    associated = false;
    await act(async () => {
      checkbox.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(setFileAssociation).toHaveBeenCalledWith(false);
    expect(checkbox.checked).toBe(false);
  });

  it("keeps the path on the left and groups status info on the right", () => {
    const element = mount(
      <StatusBar
        document={{ path: "C:\\docs\\readme.md", name: "readme.md", locked: false }}
        fileStat={{ size: 2048, modifiedAt: Date.UTC(2026, 11, 6, 2, 30) }}
        dirty={false}
        savedOnce={false}
        cursor={{ line: 10, column: 5 }}
        lineCount={300}
      />,
    );

    const children = [...(element.querySelector(".statusbar")?.children ?? [])];
    expect(children.map((item) => item.className)).toEqual([
      "status-path",
      "status-right",
    ]);
    const right = element.querySelector(".status-right");
    expect([...(right?.children ?? [])].map((item) => item.className)).toEqual([
      "status-cursor",
      "status-lines",
      "status-meta",
    ]);
    expect(element.querySelector(".status-path")?.textContent?.trim()).toBe("C:\\docs\\readme.md");
    expect(right?.textContent).toContain("行 10");
    expect(right?.textContent).toContain("列 5");
    expect(right?.textContent).toContain("300 行");
    expect(right?.textContent).toContain("大小 2.0 KB");
    expect(right?.textContent).not.toContain("2026");
    expect(element.querySelector(".status-save")).toBeNull();
    expect(element.querySelector(".status-state")).toBeNull();
    expect(element.querySelector(".status-action")).toBeNull();
  });

  it("shows an unsaved state without a save button", () => {
    const element = mount(
      <StatusBar
        document={{ path: "C:\\docs\\readme.md", name: "readme.md", locked: false }}
        fileStat={{ size: 2048, modifiedAt: 0 }}
        dirty
        savedOnce={false}
        cursor={{ line: 10, column: 5 }}
        lineCount={300}
      />,
    );
    const right = element.querySelector(".status-right");
    expect([...(right?.children ?? [])].map((item) => item.className)).toEqual([
      "status-state unsaved",
      "status-pipe",
      "status-cursor",
      "status-lines",
      "status-meta",
    ]);
    expect(element.querySelector(".status-state.unsaved")?.textContent).toBe("未保存");
    expect(element.querySelector(".status-save")).toBeNull();
  });

  it("shows a labelled Git toggle followed by a divider", () => {
    const onToggle = vi.fn();
    const element = mount(
      <StatusBar
        document={{ path: "C:\\docs\\readme.md", name: "readme.md", locked: false }}
        fileStat={{ size: 2048, modifiedAt: 0 }}
        dirty={false}
        savedOnce={false}
        lineCount={300}
        gitControls={{
          enabled: false,
          label: "显示差异",
          tooltip: "显示差异（Ctrl+Shift+D）",
          onToggle,
        }}
      />,
    );
    const button = element.querySelector<HTMLButtonElement>(".statusbar-button.diff-toggle");
    expect(button?.textContent).toContain("显示差异");
    expect(button?.title).toBe("显示差异（Ctrl+Shift+D）");
    expect(button?.nextElementSibling?.className).toBe("status-pipe");
    act(() => button!.click());
    expect(onToggle).toHaveBeenCalled();
  });

  it("disables the Git toggle with an unsaved-file tooltip", () => {
    const onToggle = vi.fn();
    const element = mount(
      <StatusBar
        document={{ path: "C:\\docs\\readme.md", name: "readme.md", locked: false }}
        fileStat={{ size: 2048, modifiedAt: 0 }}
        dirty
        savedOnce={false}
        lineCount={300}
        gitControls={{
          enabled: false,
          label: "显示差异",
          tooltip: "readme.md文件未保存",
          disabled: true,
          onToggle,
        }}
      />,
    );
    const button = element.querySelector<HTMLButtonElement>(".statusbar-button.diff-toggle");
    expect(button?.disabled).toBe(true);
    expect(button?.title).toBe("readme.md文件未保存");
    act(() => button!.click());
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("shows saved only after a document has been saved", () => {
    const saved = mount(
      <StatusBar
        document={{ path: "C:\\docs\\readme.md", name: "readme.md", locked: false }}
        fileStat={{ size: 2048, modifiedAt: 0 }}
        dirty={false}
        savedOnce
        lineCount={300}
      />,
    );
    expect(saved.querySelector(".status-state.saved")?.textContent).toBe("已保存");
    expect(saved.querySelector(".status-save")).toBeNull();

    act(() =>
      root!.render(
        <StatusBar
          document={{ path: "C:\\docs\\clean.md", name: "clean.md", locked: false }}
          fileStat={{ size: 2048, modifiedAt: 0 }}
          dirty={false}
          savedOnce={false}
          lineCount={300}
        />,
      ),
    );
    expect(saved.querySelector(".status-state")).toBeNull();
    expect(saved.querySelector(".status-pipe")).toBeNull();
  });

  it("formats status bar size and timestamp values", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(3 * 1024 * 1024)).toBe("3.0 MB");
    expect(formatFileSize(-1)).toBe("-");
    expect(formatModifiedAt(0)).toBe("-");
    expect(formatModifiedAt(Date.UTC(2026, 11, 6, 2, 30))).toContain("2026");
  });

  it("shows the tab icon before the label with grouped scroll and all-tabs actions", () => {
    mockTabStripWidth(800, 300);
    let selectedPath = "";
    const element = mount(
      <TabBar
        documents={[
          { path: "C:\\docs\\readme.md", name: "readme.md", locked: false },
          { path: "C:\\docs\\locked.md", name: "locked.md", locked: true },
        ]}
        activePath={"C:\\docs\\readme.md"}
        onSelect={(path) => {
          selectedPath = path;
        }}
        onClose={() => {}}
        onCloseAll={() => {}}
        onToggleLock={() => {}}
        onReorder={() => {}}
      />,
    );

    const scrollButtons = [...element.querySelectorAll(".tab-scroll-button")];
    expect(scrollButtons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "向左滚动标签",
      "向右滚动标签",
    ]);
    const strip = element.querySelector(".tabstrip");
    expect(strip?.firstElementChild?.classList.contains("tab-all-tabs")).toBe(true);
    expect(strip?.firstElementChild?.classList.contains("tab-all-leading")).toBe(true);
    const actionsGroup = element.querySelector(".tabstrip-actions");
    expect(actionsGroup?.querySelector(".tab-scroll-group")).not.toBeNull();
    expect(actionsGroup?.querySelector(".tab-all-tabs")).toBeNull();

    const tabs = [...element.querySelectorAll(".tab-item")];
    expect(tabs[0]?.firstElementChild?.classList.contains("tab-pin-slot")).toBe(true);
    expect(tabs[0]?.children[1]?.classList.contains("tab-label")).toBe(true);
    const actions = [...element.querySelectorAll("button.tab-pin-slot, button.tab-label, button.tab-action")].map(
      (button) => (button.getAttribute("aria-label") ?? button.textContent ?? "").trim(),
    );
    expect(actions).toEqual([
      "锁定 readme.md",
      "readme.md",
      "关闭 readme.md",
      "解锁 locked.md",
      "locked.md",
      "关闭 locked.md",
    ]);
    const slots = [...element.querySelectorAll(".tab-pin-slot")];
    expect(slots[0]?.querySelector(".tab-file-icon")).not.toBeNull();
    expect(slots[0]?.querySelector(".file-type-icon text")?.textContent).toBe("MD");
    expect(slots[1]?.querySelector(".file-type-icon text")?.textContent).toBe("MD");
    expect(slots[0]?.querySelector(".file-type-icon text")?.getAttribute("x")).toBe("11.5");
    expect(slots[1]?.querySelector(".file-type-icon text")?.getAttribute("x")).toBe("10.5");
    expect(slots[0]?.querySelector(".tab-pin-badge")).toBeNull();
    expect(slots[1]?.querySelector(".tab-pin-badge")).not.toBeNull();
    expect(slots[1]?.querySelector(".tab-unlock-icon")).not.toBeNull();

    const closeButtons = [...element.querySelectorAll("button")].filter((button) =>
      button.getAttribute("aria-label")?.startsWith("关闭"),
    );
    expect(closeButtons[1]?.disabled).toBe(true);

    const allButton = element.querySelector<HTMLButtonElement>(".tab-all-button");
    expect(allButton?.textContent).toBe("");
    expect(allButton?.querySelectorAll("svg")).toHaveLength(1);

    clickButton(element, "全部标签");
    const menu = document.querySelector(".tab-all-menu");
    expect(menu?.querySelectorAll(".tab-all-open")).toHaveLength(2);
    expect(menu?.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
    expect(menu?.lastElementChild?.classList.contains("tab-menu-footer")).toBe(true);
    expect(menu?.querySelector(".tab-all-list .tab-menu-footer")).toBeNull();
    expect(menu?.querySelector(".tab-menu-mark")?.textContent).toBe("当前");
    const lockedItem = [...(menu?.querySelectorAll<HTMLElement>(".tab-all-open") ?? [])].find((item) =>
      item.textContent?.includes("locked.md"),
    );
    const unlockedItem = [...(menu?.querySelectorAll<HTMLElement>(".tab-all-open") ?? [])].find((item) =>
      item.textContent?.includes("readme.md"),
    );
    expect(lockedItem?.querySelector(".tab-menu-glyph .tab-menu-badge")).not.toBeNull();
    expect(unlockedItem?.querySelector(".tab-menu-glyph .tab-menu-badge")).toBeNull();
    expect(menu?.querySelector(".tab-menu-pin")).toBeNull();
    const menuItem = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])].find(
      (button) => button.textContent?.includes("locked.md"),
    );
    expect(menuItem).toBeDefined();
    act(() => menuItem!.click());
    expect(selectedPath).toBe("C:\\docs\\locked.md");
    expect(document.querySelector(".tab-all-menu")).toBeNull();
    expect(element.textContent).not.toMatch(/保存|导出|Git|所见即所得/);
  });

  it("marks a tab whose backing file was deleted while keeping unsaved state", () => {
    mockTabStripWidth(800, 300);
    const element = mount(
      <TabBar
        documents={[
          {
            path: "C:\\docs\\gone.md",
            name: "gone.md",
            locked: false,
            dirty: true,
            missing: true,
          },
        ]}
        activePath="C:\\docs\\gone.md"
        onSelect={() => {}}
        onClose={() => {}}
        onCloseAll={() => {}}
        onToggleLock={() => {}}
        onReorder={() => {}}
      />,
    );
    const warning = element.querySelector<SVGElement>(".tab-item .tab-missing-icon");
    expect(warning?.getAttribute("aria-label")).toBe("文件已删除");
    expect(element.querySelector(".tab-item .tab-dirty-dot")).not.toBeNull();
  });

  it("hides the scroll buttons when all tabs fit in the strip", () => {
    mockTabStripWidth(300, 300);
    const element = mount(
      <TabBar
        documents={[
          { path: "C:\\docs\\readme.md", name: "readme.md", locked: false },
          { path: "C:\\docs\\locked.md", name: "locked.md", locked: false },
        ]}
        activePath="C:\\docs\\readme.md"
        onSelect={() => {}}
        onClose={() => {}}
        onCloseAll={() => {}}
        onToggleLock={() => {}}
        onReorder={() => {}}
      />,
    );
    expect(element.querySelector(".tabstrip-actions")).toBeNull();
    expect(element.querySelectorAll(".tab-scroll-button")).toHaveLength(0);
    // All-tabs button stays available regardless of overflow.
    expect(element.querySelector(".tab-all-button")).not.toBeNull();
  });

  it("scrolls the active tab into view when selection changes", () => {
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");
    const documents: OpenDocument[] = [
      { path: "C:\\docs\\a.md", name: "a.md", locked: false },
      { path: "C:\\docs\\b.md", name: "b.md", locked: false },
    ];
    mount(
      <TabBar
        documents={documents}
        activePath={documents[0]!.path}
        onSelect={() => {}}
        onClose={() => {}}
        onCloseAll={() => {}}
        onToggleLock={() => {}}
        onReorder={() => {}}
      />,
    );

    expect(scrollSpy).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    expect((scrollSpy.mock.instances[0] as HTMLElement | undefined)?.className).toBe("tab-item active");
  });

  it("orders locked tabs first by lock sequence and unlocked tabs by open order", () => {
    const documents: OpenDocument[] = [
      { path: "a.md", name: "a.md", locked: true, lockOrder: 2 },
      { path: "b.md", name: "b.md", locked: false },
      { path: "c.md", name: "c.md", locked: true, lockOrder: 1 },
      { path: "d.md", name: "d.md", locked: false },
    ];

    expect(orderDocuments(documents).map((item) => item.path)).toEqual([
      "c.md",
      "a.md",
      "b.md",
      "d.md",
    ]);
    expect(documents.map((item) => item.path)).toEqual(["a.md", "b.md", "c.md", "d.md"]);
  });

  it("reorders tabs within their lock group and keeps locked tabs pinned", () => {
    const documents: OpenDocument[] = [
      { path: "p1.md", name: "p1.md", locked: true, lockOrder: 1 },
      { path: "p2.md", name: "p2.md", locked: true, lockOrder: 2 },
      { path: "u1.md", name: "u1.md", locked: false },
      { path: "u2.md", name: "u2.md", locked: false },
    ];

    const unlocked = reorderDocuments(documents, "u2.md", "u1.md", "before");
    expect(unlocked.map((item) => item.path)).toEqual(["p1.md", "p2.md", "u2.md", "u1.md"]);

    const locked = reorderDocuments(documents, "p2.md", "p1.md", "before");
    expect(locked.map((item) => item.path)).toEqual(["p2.md", "p1.md", "u1.md", "u2.md"]);
    expect(locked.map((item) => item.lockOrder)).toEqual([1, 2, undefined, undefined]);
    expect(orderDocuments(locked).map((item) => item.path)).toEqual([
      "p2.md",
      "p1.md",
      "u1.md",
      "u2.md",
    ]);

    // Cross-group drops clamp to the boundary of the moved tab's group.
    expect(reorderDocuments(documents, "u1.md", "p1.md", "before")).toBe(documents);
    expect(reorderDocuments(documents, "p2.md", "u2.md", "after")).toBe(documents);
    expect(reorderDocuments(documents, "u2.md", "p2.md", "after").map((item) => item.path)).toEqual([
      "p1.md",
      "p2.md",
      "u2.md",
      "u1.md",
    ]);
    expect(reorderDocuments(documents, "u1.md", "u2.md", "before")).toBe(documents);
    expect(reorderDocuments(documents, "u1.md", "u1.md", "after")).toBe(documents);
    expect(reorderDocuments(documents, "missing.md", "u1.md", "after")).toBe(documents);
  });

  it("drags a tab onto another and reports the drop side", () => {
    const documents: OpenDocument[] = [
      { path: "a.md", name: "a.md", locked: false },
      { path: "b.md", name: "b.md", locked: false },
      { path: "c.md", name: "c.md", locked: false },
    ];
    const onReorder = vi.fn();
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 100,
      top: 0,
      bottom: 30,
      width: 100,
      height: 30,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const element = mount(
      <TabBar
        documents={documents}
        activePath={documents[0]!.path}
        onSelect={() => {}}
        onClose={() => {}}
        onCloseAll={() => {}}
        onToggleLock={() => {}}
        onReorder={onReorder}
      />,
    );
    const tabs = [...element.querySelectorAll<HTMLElement>(".tab-item")];
    const dataTransfer = fakeDataTransfer();

    act(() => {
      tabs[0]!.dispatchEvent(dragEvent("dragstart", { dataTransfer }));
    });
    expect(tabs[0]?.classList.contains("dragging")).toBe(true);
    expect(dataTransfer.effectAllowed).toBe("move");
    expect(dataTransfer.getData("application/x-panda-tab")).toBe("a.md");

    act(() => {
      tabs[2]!.dispatchEvent(dragEvent("dragover", { clientX: 90, dataTransfer }));
    });
    expect(tabs[2]?.classList.contains("drop-after")).toBe(true);
    expect(dataTransfer.dropEffect).toBe("move");

    act(() => {
      tabs[2]!.dispatchEvent(dragEvent("drop", { clientX: 90, dataTransfer }));
    });
    expect(onReorder).toHaveBeenCalledWith("a.md", "c.md", "after");
    expect(tabs[0]?.classList.contains("dragging")).toBe(false);
    expect(tabs[2]?.classList.contains("drop-after")).toBe(false);

    act(() => {
      tabs[1]!.dispatchEvent(dragEvent("dragover", { clientX: 10, dataTransfer }));
    });
    expect(tabs[1]?.classList.contains("drop-before")).toBe(false);
  });

  it("renders no tab strip when no document is open", () => {
    const element = mount(
      <TabBar
        documents={[]}
        activePath=""
        onSelect={() => {}}
        onClose={() => {}}
        onCloseAll={() => {}}
        onToggleLock={() => {}}
        onReorder={() => {}}
        trailing={<span className="tab-test-trailing" />}
      />,
    );

    expect(element.querySelector(".tabstrip")).toBeNull();
    expect(element.querySelector(".tabstrip-tabs")).toBeNull();
    expect(element.querySelector(".tabstrip-actions")).toBeNull();
    expect(element.querySelector(".tab-all-button")).toBeNull();
    expect(element.querySelector(".tab-test-trailing")).toBeNull();
    expect(document.querySelector(".tab-all-menu")).toBeNull();
  });

  it("closes all unlocked tabs from the all-tabs menu", () => {
    let closeAllCalls = 0;
    const element = mount(
      <TabBar
        documents={[
          { path: "C:\\docs\\readme.md", name: "readme.md", locked: false },
          { path: "C:\\docs\\locked.md", name: "locked.md", locked: true },
        ]}
        activePath="C:\\docs\\readme.md"
        onSelect={() => {}}
        onClose={() => {}}
        onCloseAll={() => {
          closeAllCalls += 1;
        }}
        onToggleLock={() => {}}
        onReorder={() => {}}
      />,
    );

    clickButton(element, "全部标签");
    const footer = document.querySelector(".tab-menu-footer");
    expect(footer?.querySelector("button")?.disabled).toBe(false);
    act(() => footer!.querySelector("button")!.click());
    expect(closeAllCalls).toBe(1);
    expect(document.querySelector(".tab-all-menu")).toBeNull();
  });

  it("disables close-all when every tab is locked", () => {
    let closeAllCalls = 0;
    const element = mount(
      <TabBar
        documents={[{ path: "C:\\docs\\locked.md", name: "locked.md", locked: true }]}
        activePath="C:\\docs\\locked.md"
        onSelect={() => {}}
        onClose={() => {}}
        onCloseAll={() => {
          closeAllCalls += 1;
        }}
        onToggleLock={() => {}}
        onReorder={() => {}}
      />,
    );

    clickButton(element, "全部标签");
    const action = document.querySelector<HTMLButtonElement>(".tab-menu-action")!;
    expect(action.disabled).toBe(true);
    act(() => action.click());
    expect(closeAllCalls).toBe(0);
  });

  it("renders multiple workspace roots with toolbar actions", async () => {
    const bridge = {
      fs: {
        listDirectory: vi.fn(async (path: string) =>
          path === "C:\\docs"
            ? [{ name: "a.md", path: "C:\\docs\\a.md", isDir: false, isEditable: true }]
            : [],
        ),
      },
    } as unknown as PandaBridge;
    const onOpenSearch = vi.fn();
    const element = mount(
      <FileTree
        bridge={bridge}
        rootPaths={["C:\\docs", "D:\\notes"]}
        activePath=""
        onOpenFile={() => {}}
        onOpenFileDialog={() => {}}
        onNewDocument={() => {}}
        onAddRoot={() => {}}
        onRename={() => {}}
        onRemoveRoot={() => {}}
        onReorderRoots={() => {}}
        refreshToken={0}
        renamedNode={null}
        onOpenSearch={onOpenSearch}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    const toolbarLabels = [...element.querySelectorAll(".workspace-toolbar button")].map((button) =>
      button.getAttribute("aria-label"),
    );
    expect(toolbarLabels).toEqual(["新建文档", "打开文件", "添加文件夹", "工作区搜索"]);
    const addFolderButton = element.querySelector(".workspace-toolbar button[aria-label='添加文件夹']");
    expect(addFolderButton?.getAttribute("title")).toBe("添加文件夹");
    expect(element.querySelectorAll(".workspace-toolbar .toolbar-divider")).toHaveLength(1);
    clickButton(element, "工作区搜索");
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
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

  it("does not show an empty-folder hint in the workspace", () => {
    const element = mount(
      <FileTree
        bridge={{} as PandaBridge}
        rootPaths={[]}
        activePath=""
        onOpenFile={() => {}}
        onOpenFileDialog={() => {}}
        onNewDocument={() => {}}
        onAddRoot={() => {}}
        onRename={() => {}}
        onRemoveRoot={() => {}}
        onReorderRoots={() => {}}
        refreshToken={0}
        renamedNode={null}
      />,
    );

    expect(element.querySelectorAll(".tree-root")).toHaveLength(0);
    expect(element.textContent).not.toContain("选择 Markdown 目录");
  });

  it("delegates workspace folder removal to the owner for confirmation", async () => {
    let removed = "";
    const bridge = {
      fs: { listDirectory: vi.fn(async () => []) },
    } as unknown as PandaBridge;
    const element = mount(
      <FileTree
        bridge={bridge}
        rootPaths={["C:\\docs"]}
        activePath=""
        onOpenFile={() => {}}
        onOpenFileDialog={() => {}}
        onNewDocument={() => {}}
        onAddRoot={() => {}}
        onRename={() => {}}
        onRemoveRoot={(path) => {
          removed = path;
        }}
        onReorderRoots={() => {}}
        refreshToken={0}
        renamedNode={null}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    clickButton(element, "更多");
    const removeItem = [...document.querySelectorAll<HTMLButtonElement>(".tree-menu button")].find(
      (item) => item.textContent?.trim() === "从工作区移除",
    );
    expect(removeItem).toBeDefined();
    act(() => removeItem!.click());
    expect(removed).toBe("C:\\docs");
  });

  it("marks unsaved tabs with a dot", () => {
    const documents: OpenDocument[] = [
      { path: "C:\\docs\\saved.md", name: "saved.md", locked: false },
      { path: "C:\\docs\\dirty.md", name: "dirty.md", locked: false, dirty: true },
    ];
    const element = mount(
      <TabBar
        documents={documents}
        activePath={documents[1]!.path}
        onSelect={() => {}}
        onClose={() => {}}
        onCloseAll={() => {}}
        onToggleLock={() => {}}
        onReorder={() => {}}
      />,
    );
    const dots = [...element.querySelectorAll(".tab-dirty-dot")];
    expect(dots).toHaveLength(1);
    expect(dots[0]?.getAttribute("aria-label")).toBe("未保存");
  });
});

describe("Sidebar tab switching", () => {
  const noop = () => {};

  const listDirectorySpy = vi.fn(async (path: string) => {
    if (path === "C:\\docs") {
      return [
        { name: "a.md", path: "C:\\docs\\a.md", isDir: false, isEditable: true },
        { name: "sub", path: "C:\\docs\\sub", isDir: true, isEditable: false },
      ];
    }
    if (path === "C:\\docs\\sub") {
      return [{ name: "b.md", path: "C:\\docs\\sub\\b.md", isDir: false, isEditable: true }];
    }
    return [];
  });

  function SidebarHarness({ activePath = "C:\\docs\\a.md" }: { activePath?: string } = {}) {
    const [tab, setTab] = useState<SidebarTab>("files");
    const bridge = {
      fs: {
        listDirectory: listDirectorySpy,
      },
    } as unknown as PandaBridge;
    return (
      <Sidebar
        bridge={bridge}
        tab={tab}
        onTabChange={setTab}
        rootPaths={["C:\\docs", "D:\\notes"]}
        activePath={activePath}
        outline={[]}
        onOpenFile={noop}
        onOpenFileDialog={noop}
        onNewDocument={noop}
        onAddRoot={noop}
        onRename={noop}
        onRemoveRoot={noop}
        onReorderRoots={noop}
        onSelectHeading={noop}
        refreshToken={0}
        renamedNode={null}
        documents={[]}
        onActivateDocument={noop}
        onRenameUntitled={noop}
        gitPath=""
        gitWorkspacePaths={[]}
        gitRefreshToken={0}
        gitHistoryPageSize={50}
        gitBranchSource="remote"
        onGitOpenFile={noop}
        onGitNotice={noop}
        onOpenSearch={noop}
      />
    );
  }

  const rootRow = (element: HTMLElement, root: string): HTMLElement | undefined =>
    [...element.querySelectorAll<HTMLElement>(".tree-row.root-row")].find(
      (row) => row.dataset["root"] === root,
    );

  const rootExpanded = (element: HTMLElement, root: string): string | null =>
    rootRow(element, root)
      ?.querySelector<HTMLElement>(".tree-toggle")
      ?.getAttribute("aria-expanded") ?? null;

  const rowByPath = (element: HTMLElement, path: string): HTMLElement | undefined =>
    [...element.querySelectorAll<HTMLElement>(".tree-row[data-path]")].find(
      (row) => row.dataset["path"] === path,
    );

  const rowExpanded = (element: HTMLElement, path: string): string | null =>
    rowByPath(element, path)
      ?.querySelector<HTMLElement>(".tree-toggle")
      ?.getAttribute("aria-expanded") ?? null;

  const flushTree = async (): Promise<void> => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  const clickTab = (element: HTMLElement, label: string): void => {
    const tab = [...element.querySelectorAll<HTMLButtonElement>(".sidebar-tab")].find(
      (item) => item.getAttribute("aria-label") === label,
    );
    if (!tab) throw new Error(`tab ${label} not found`);
    act(() => tab.click());
  };

  const collapseAllRoots = (element: HTMLElement): void => {
    for (const root of ["C:\\docs", "D:\\notes"]) {
      if (rootExpanded(element, root) === "true") {
        const toggle = rootRow(element, root)?.querySelector<HTMLButtonElement>(".tree-toggle");
        act(() => toggle!.click());
      }
    }
  };

  it("keeps the file tree mounted and hidden while switching tabs", async () => {
    const element = mount(<SidebarHarness />);
    await flushTree();

    const tree = element.querySelector(".file-tree");
    expect(tree).not.toBeNull();
    expect(tree?.hasAttribute("hidden")).toBe(false);

    clickTab(element, "大纲");
    expect(element.querySelector(".file-tree")).toBe(tree);
    expect(tree?.hasAttribute("hidden")).toBe(true);
    expect(element.querySelector(".outline-panel")).not.toBeNull();

    clickTab(element, "工作区");
    await flushTree();
    expect(element.querySelector(".file-tree")).toBe(tree);
    expect(tree?.hasAttribute("hidden")).toBe(false);
    expect(element.querySelector(".outline-panel")).toBeNull();
  });

  it("reveals only the focused file's parent chain when returning from another tab", async () => {
    const element = mount(<SidebarHarness activePath={"C:\\docs\\sub\\b.md"} />);
    await flushTree();

    expect(rowExpanded(element, "C:\\docs\\sub")).toBe("true");
    const subToggle = rowByPath(element, "C:\\docs\\sub")?.querySelector<HTMLButtonElement>(
      ".tree-toggle",
    );
    act(() => subToggle!.click());
    collapseAllRoots(element);
    expect(rootExpanded(element, "C:\\docs")).toBe("false");
    expect(rootExpanded(element, "D:\\notes")).toBe("false");

    clickTab(element, "大纲");
    clickTab(element, "工作区");
    await flushTree();

    expect(rootExpanded(element, "C:\\docs")).toBe("true");
    expect(rowExpanded(element, "C:\\docs\\sub")).toBe("true");
    expect(rootExpanded(element, "D:\\notes")).toBe("false");
    expect(rowByPath(element, "C:\\docs\\sub\\b.md")?.classList.contains("active")).toBe(true);
  });
});
