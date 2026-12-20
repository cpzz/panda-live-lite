import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileTree } from "../../src/app/FileTree";
import type { DirectoryEntry, PandaBridge } from "../../src/shared/bridge";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rootEntries: DirectoryEntry[] = [
  { name: "Sub", path: "/notes/Sub", isDir: true, isEditable: false },
  { name: "doc.md", path: "/notes/doc.md", isDir: false, isEditable: true },
];
const subEntries: DirectoryEntry[] = [
  { name: "deep.md", path: "/notes/Sub/deep.md", isDir: false, isEditable: true },
];

let host: HTMLDivElement;
let reactRoot: Root;
let bridge: PandaBridge;
let writeText: ReturnType<typeof vi.fn>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  reactRoot = createRoot(host);
  bridge = {
    fs: {
      listDirectory: vi.fn(async (path: string) => {
        if (path === "/notes") return rootEntries;
        if (path === "/notes/Sub") return subEntries;
        return [];
      }),
    },
    shell: {
      revealInFileManager: vi.fn(async () => {}),
    },
  } as unknown as PandaBridge;
  writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  act(() => reactRoot.unmount());
  host.remove();
  vi.clearAllMocks();
});

function renderTree(
  rootPaths: string[],
  activePath = "",
  onRemoveRoot = vi.fn(),
  onRename = vi.fn(),
  options: {
    documents?: Array<{ path: string; name: string }>;
    onActivateDocument?: (path: string) => void;
    onRenameUntitled?: (path: string, newName: string) => void;
    onReorderRoots?: (nextRoots: string[]) => void;
  } = {},
): void {
  act(() => {
    reactRoot.render(
      <FileTree
        bridge={bridge}
        rootPaths={rootPaths}
        activePath={activePath}
        onOpenFile={vi.fn()}
        onOpenFileDialog={vi.fn()}
        onNewDocument={vi.fn()}
        onAddRoot={vi.fn()}
        onRename={onRename}
        onRemoveRoot={onRemoveRoot}
        onReorderRoots={options.onReorderRoots ?? vi.fn()}
        refreshToken={0}
        renamedNode={null}
        documents={options.documents}
        onActivateDocument={options.onActivateDocument}
        onRenameUntitled={options.onRenameUntitled}
      />,
    );
  });
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
}

async function clickMore(selector: string): Promise<void> {
  const anchor = host.querySelector<HTMLButtonElement>(`${selector} .tree-more`);
  expect(anchor).not.toBeNull();
  await act(async () => {
    anchor!.click();
  });
}

function menuItems(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>(".tree-menu button")];
}

/** Click the rename menu item and return the inline input on the target row. */
async function startRename(selector: string, itemIndex = 1): Promise<HTMLInputElement> {
  await clickMore(selector);
  await act(async () => menuItems()[itemIndex]!.click());
  const input = host.querySelector<HTMLInputElement>(`${selector} .tree-rename-input`);
  expect(input).not.toBeNull();
  return input!;
}

async function typeAndCommit(input: HTMLInputElement, value: string, key = "Enter"): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

describe("FileTree path menu", () => {
  it("offers copy actions and file-manager reveal on a file row", async () => {
    renderTree(["/notes"]);
    await flush();
    await clickMore('[data-path="/notes/doc.md"]');
    expect(menuItems().map((item) => item.textContent)).toEqual([
      "在文件浏览器中打开",
      "重命名",
      "复制路径",
      "复制相对路径",
    ]);
    expect(document.querySelector(".tree-menu-divider")).not.toBeNull();
  });

  it("closes the menu immediately after copying the absolute path", async () => {
    renderTree(["/notes"]);
    await flush();
    await clickMore('[data-path="/notes/doc.md"]');
    await act(async () => menuItems()[2].click());
    expect(writeText).toHaveBeenCalledWith("/notes/doc.md");
    expect(document.querySelector(".tree-menu")).toBeNull();
  });

  it("copies the path relative to the owning root", async () => {
    renderTree(["/notes"]);
    await flush();
    const toggle = host.querySelector<HTMLButtonElement>('[data-path="/notes/Sub"] .tree-toggle')!;
    await act(async () => toggle.click());
    await flush();
    await clickMore('[data-path="/notes/Sub/deep.md"]');
    await act(async () => menuItems()[3].click());
    expect(writeText).toHaveBeenCalledWith("Sub/deep.md");
  });

  it("copies a dot for the workspace root itself", async () => {
    renderTree(["/notes"]);
    await flush();
    await clickMore('[data-root="/notes"]');
    await act(async () => menuItems()[2].click());
    expect(writeText).toHaveBeenCalledWith(".");
  });

  it("reveals the entry in the file manager and closes the menu", async () => {
    renderTree(["/notes"]);
    await flush();
    await clickMore('[data-path="/notes/doc.md"]');
    await act(async () => menuItems()[0].click());
    expect(bridge.shell.revealInFileManager).toHaveBeenCalledWith("/notes/doc.md");
    expect(document.querySelector(".tree-menu")).toBeNull();
  });

  it("offers workspace removal only on a root row", async () => {
    renderTree(["/notes"]);
    await flush();
    await clickMore('[data-root="/notes"]');
    expect(menuItems().map((item) => item.textContent)).toEqual([
      "在文件浏览器中打开",
      "复制路径",
      "复制相对路径",
      "从工作区移除",
    ]);
    expect(document.querySelectorAll(".tree-menu-divider")).toHaveLength(2);
  });

  it("does not offer workspace removal on a child row", async () => {
    renderTree(["/notes"]);
    await flush();
    await clickMore('[data-path="/notes/doc.md"]');
    expect(menuItems().map((item) => item.textContent)).not.toContain("从工作区移除");
  });

  it("removes the root from the menu and closes it", async () => {
    const onRemoveRoot = vi.fn();
    renderTree(["/notes"], "", onRemoveRoot);
    await flush();
    await clickMore('[data-root="/notes"]');
    await act(async () => menuItems()[3].click());
    expect(onRemoveRoot).toHaveBeenCalledWith("/notes");
    expect(document.querySelector(".tree-menu")).toBeNull();
  });

  it("edits a file name inline and commits with its isDir flag", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename);
    await flush();
    const input = await startRename('[data-path="/notes/doc.md"]');
    expect(input.value).toBe("doc.md");
    expect(document.querySelector(".tree-menu")).toBeNull();
    expect(onRename).not.toHaveBeenCalled();
    await typeAndCommit(input, "renamed.md");
    expect(onRename).toHaveBeenCalledWith("/notes/doc.md", false, "renamed.md");
  });

  it("edits a directory name inline with its isDir flag", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename);
    await flush();
    const input = await startRename('[data-path="/notes/Sub"]');
    await typeAndCommit(input, "Sub2");
    expect(onRename).toHaveBeenCalledWith("/notes/Sub", true, "Sub2");
  });

  it("discards an inline rename on Escape", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename);
    await flush();
    const input = await startRename('[data-path="/notes/doc.md"]');
    await typeAndCommit(input, "should-not-save", "Escape");
    expect(onRename).not.toHaveBeenCalled();
    expect(host.querySelector(".tree-rename-input")).toBeNull();
  });

  it("commits an inline rename on blur", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename);
    await flush();
    const input = await startRename('[data-path="/notes/doc.md"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "blur-save.md");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(onRename).toHaveBeenCalledWith("/notes/doc.md", false, "blur-save.md");
  });

  it("keeps the original name when the inline edit is unchanged", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename);
    await flush();
    const input = await startRename('[data-path="/notes/doc.md"]');
    await typeAndCommit(input, "doc.md");
    expect(onRename).not.toHaveBeenCalled();
  });

  it("auto-dismisses the invalid-name error after a few seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      renderTree(["/notes"], "", vi.fn(), vi.fn());
      await flush();
      const input = await startRename('[data-path="/notes/doc.md"]');
      await typeAndCommit(input, "bad/name");
      expect(host.querySelector(".sidebar-error")?.textContent).toBe("名称无效");
      await act(async () => {
        vi.advanceTimersByTime(4000);
      });
      expect(host.querySelector(".sidebar-error")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not offer rename on the workspace root", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename);
    await flush();
    await clickMore('[data-root="/notes"]');
    expect(menuItems().map((item) => item.textContent)).not.toContain("重命名");
  });
});

describe("FileTree default folder", () => {
  const documents = [
    { path: "/notes/doc.md", name: "doc.md" },
    { path: "/outside/loose.md", name: "loose.md" },
    { path: "untitled:/draft.md", name: "draft.md" },
  ];

  it("is hidden when no untitled or detached documents exist", async () => {
    renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents: [documents[0]!] });
    await flush();
    expect(host.querySelector("[data-default-root]")).toBeNull();
  });

  it("lists detached and untitled documents before the workspace roots", async () => {
    renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents });
    await flush();
    const defaultRoot = host.querySelector("[data-default-root]");
    expect(defaultRoot).not.toBeNull();
    expect(defaultRoot!.querySelector(".tree-name")!.textContent).toBe("默认");
    expect([...defaultRoot!.querySelectorAll("[data-virtual]")].map((row) =>
      row.getAttribute("data-path"),
    )).toEqual(["/outside/loose.md", "untitled:/draft.md"]);
    const roots = [...host.querySelectorAll(".tree-root")];
    expect(roots[0]).toBe(defaultRoot);
  });

  it("activates an existing tab without re-opening the file", async () => {
    const onActivate = vi.fn();
    renderTree(["/notes"], "", vi.fn(), vi.fn(), {
      documents,
      onActivateDocument: onActivate,
    });
    await flush();
    const row = host.querySelector<HTMLButtonElement>('[data-path="untitled:/draft.md"] .tree-label');
    await act(async () => row!.click());
    expect(onActivate).toHaveBeenCalledWith("untitled:/draft.md");
  });

  it("offers no menu on the default folder root, but does on untitled drafts", async () => {
    renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents });
    await flush();
    const defaultRoot = host.querySelector("[data-default-root]");
    expect(defaultRoot!.querySelector(".root-row .tree-more")).toBeNull();
    expect(host.querySelector('[data-path="untitled:/draft.md"] .tree-more')).not.toBeNull();
  });

  it("offers only rename on an untitled draft and routes to the untitled handler", async () => {
    const onRename = vi.fn();
    const onRenameUntitled = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename, { documents, onRenameUntitled });
    await flush();
    await clickMore('[data-path="untitled:/draft.md"]');
    expect(menuItems().map((item) => item.textContent)).toEqual(["重命名"]);
    expect(document.querySelector(".tree-menu-divider")).toBeNull();
    await act(async () => menuItems()[0].click());
    const input = host.querySelector<HTMLInputElement>('[data-path="untitled:/draft.md"] .tree-rename-input');
    expect(input).not.toBeNull();
    expect(input!.value).toBe("draft.md");
    await typeAndCommit(input!, "renamed-draft.md");
    expect(onRenameUntitled).toHaveBeenCalledWith("untitled:/draft.md", "renamed-draft.md");
    expect(onRename).not.toHaveBeenCalled();
  });

  it("offers the full path menu on a detached real file", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename, { documents });
    await flush();
    await clickMore('[data-path="/outside/loose.md"]');
    expect(menuItems().map((item) => item.textContent)).toEqual([
      "在文件浏览器中打开",
      "重命名",
      "复制路径",
      "复制相对路径",
    ]);
    await act(async () => menuItems()[2].click());
    expect(writeText).toHaveBeenCalledWith("/outside/loose.md");
  });

  it("uses the file name as the relative path of a detached file", async () => {
    renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents });
    await flush();
    await clickMore('[data-path="/outside/loose.md"]');
    await act(async () => menuItems()[3].click());
    expect(writeText).toHaveBeenCalledWith("loose.md");
  });

  it("renames a detached file through inline editing", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename, { documents });
    await flush();
    const input = await startRename('[data-path="/outside/loose.md"]');
    await typeAndCommit(input, "loose-2.md");
    expect(onRename).toHaveBeenCalledWith("/outside/loose.md", false, "loose-2.md");
  });

  it("reveals a detached file in the file manager through the menu", async () => {
    renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents });
    await flush();
    await clickMore('[data-path="/outside/loose.md"]');
    await act(async () => menuItems()[0].click());
    expect(bridge.shell.revealInFileManager).toHaveBeenCalledWith("/outside/loose.md");
  });

  it("lists the default folder in the folder selector only when visible", async () => {
    renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents: [documents[0]!] });
    await flush();
    const options = () => [...host.querySelectorAll(".folder-select option")].map((option) => option.textContent);
    expect(options()).toEqual(["文件夹 (1)", "notes"]);
    expect(host.querySelector<HTMLSelectElement>(".folder-select")!.disabled).toBe(false);

    renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents });
    await flush();
    expect(options()).toEqual(["文件夹 (1)", "默认", "notes"]);
  });

  it("locates the default folder from the folder selector", async () => {
    const scrollTo = vi.fn();
    const originalScrollTo = Element.prototype.scrollTo;
    Element.prototype.scrollTo = scrollTo;
    try {
      renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents });
      await flush();
      await settle();
      scrollTo.mockClear();
      const toggle = host.querySelector<HTMLButtonElement>("[data-default-root] .tree-toggle")!;
      await act(async () => toggle.click());
      expect(host.querySelectorAll("[data-virtual]")).toHaveLength(0);
      scrollTo.mockClear();
      const select = host.querySelector<HTMLSelectElement>(".folder-select")!;
      await act(async () => {
        select.value = "virtual:default";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await settle();
      expect(host.querySelectorAll("[data-virtual]")).toHaveLength(2);
      expect(scrollTo).toHaveBeenCalled();
    } finally {
      Element.prototype.scrollTo = originalScrollTo;
    }
  });

  it("collapses and expands on the folder arrow", async () => {
    renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents });
    await flush();
    const root = host.querySelector<HTMLButtonElement>("[data-default-root] .tree-toggle")!;
    expect(root.getAttribute("aria-expanded")).toBe("true");
    await act(async () => root.click());
    expect(host.querySelectorAll("[data-virtual]")).toHaveLength(0);
    await act(async () => root.click());
    expect(host.querySelectorAll("[data-virtual]")).toHaveLength(2);
  });

  it("reveals the active detached document when switching tabs", async () => {
    const scrollTo = vi.fn();
    const originalScrollTo = Element.prototype.scrollTo;
    Element.prototype.scrollTo = scrollTo;
    try {
      // Start with no active file, fold the default folder, then activate a
      // detached document via its tab.
      renderTree(["/notes"], "", vi.fn(), vi.fn(), { documents });
      await flush();
      await settle();
      await act(async () => {
        host.querySelector<HTMLButtonElement>("[data-default-root] .tree-toggle")!.click();
      });
      expect(host.querySelectorAll("[data-virtual]")).toHaveLength(0);
      scrollTo.mockClear();

      renderTree(["/notes"], "/outside/loose.md", vi.fn(), vi.fn(), { documents });
      await flush();
      await settle();
      expect(host.querySelectorAll("[data-virtual]")).toHaveLength(2);
      expect(
        host.querySelector(`[data-path="/outside/loose.md"]`)?.className,
      ).toContain("active");
      expect(scrollTo).toHaveBeenCalled();
    } finally {
      Element.prototype.scrollTo = originalScrollTo;
    }
  });

  it("reveals an active untitled draft from the default folder", async () => {
    const scrollTo = vi.fn();
    const originalScrollTo = Element.prototype.scrollTo;
    Element.prototype.scrollTo = scrollTo;
    try {
      renderTree(["/notes"], "untitled:/draft.md", vi.fn(), vi.fn(), { documents });
      await flush();
      await settle();
      expect(host.querySelector(`[data-path="untitled:/draft.md"]`)?.className).toContain("active");
      expect(scrollTo).toHaveBeenCalled();
    } finally {
      Element.prototype.scrollTo = originalScrollTo;
    }
  });
});

describe("FileTree root ordering", () => {
  it("makes real root rows draggable and removes the per-root refresh button", async () => {
    const documents = [{ path: "/loose.md", name: "loose.md" }];
    renderTree(["/notes", "/other"], "", vi.fn(), vi.fn(), { documents });
    await flush();
    const roots = host.querySelectorAll<HTMLElement>("[data-root]");
    expect(roots).toHaveLength(2);
    for (const row of roots) expect(row.getAttribute("draggable")).toBe("true");
    expect(host.querySelector(".root-row .tree-action:not(.tree-more)")).toBeNull();
    expect(
      Array.from(host.querySelectorAll(".root-row button")).some((button) =>
        (button.getAttribute("aria-label") ?? "").includes("刷新"),
      ),
    ).toBe(false);
    const virtual = host.querySelector<HTMLElement>("[data-default-root='true'] .root-row");
    expect(virtual?.getAttribute("draggable")).toBeNull();
  });

  it("persists a new root order when a row is dropped on another", async () => {
    const onReorderRoots = vi.fn();
    renderTree(["/notes", "/other", "/third"], "", vi.fn(), vi.fn(), {
      onReorderRoots,
    });
    await flush();
    const rows = host.querySelectorAll<HTMLElement>("[data-root]");
    const transfer = {
      data: new Map<string, string>(),
      effectAllowed: "",
      dropEffect: "",
      setData(type: string, value: string) {
        this.data.set(type, value);
      },
      getData(type: string) {
        return this.data.get(type) ?? "";
      },
    };
    const dragEvent = (type: string, target: HTMLElement): void => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "dataTransfer", { value: transfer });
      Object.defineProperty(event, "clientY", { value: 5 });
      Object.defineProperty(event, "clientX", { value: 10 });
      target.getBoundingClientRect = () =>
        ({ top: 0, height: 40, bottom: 40, left: 0, right: 200, width: 200, x: 0, y: 0 }) as DOMRect;
      act(() => target.dispatchEvent(event));
    };
    dragEvent("dragstart", rows[2]!);
    dragEvent("dragover", rows[0]!);
    expect(host.querySelector('[data-root="/notes"]')?.className).toContain("drop-before");
    dragEvent("drop", rows[0]!);
    expect(onReorderRoots).toHaveBeenCalledWith(["/third", "/notes", "/other"]);
  });
});

describe("FileTree workspace changes", () => {
  it("does not re-anchor the viewport when a root is added", async () => {
    const scrollTo = vi.fn();
    const originalScrollTo = Element.prototype.scrollTo;
    Element.prototype.scrollTo = scrollTo;
    try {
      renderTree(["/notes"], "/notes/doc.md");
      await flush();
      await settle();
      expect(scrollTo).toHaveBeenCalled();
      scrollTo.mockClear();
      renderTree(["/notes", "/other"]);
      await flush();
      await settle();
      expect(scrollTo).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollTo = originalScrollTo;
    }
  });
});
