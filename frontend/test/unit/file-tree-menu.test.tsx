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
        refreshToken={0}
        renamedNode={null}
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

  it("requests a rename for a file with its isDir flag", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename);
    await flush();
    await clickMore('[data-path="/notes/doc.md"]');
    await act(async () => menuItems()[1].click());
    expect(onRename).toHaveBeenCalledWith("/notes/doc.md", false);
    expect(document.querySelector(".tree-menu")).toBeNull();
  });

  it("requests a rename for a directory with its isDir flag", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename);
    await flush();
    await clickMore('[data-path="/notes/Sub"]');
    await act(async () => menuItems()[1].click());
    expect(onRename).toHaveBeenCalledWith("/notes/Sub", true);
  });

  it("does not offer rename on the workspace root", async () => {
    const onRename = vi.fn();
    renderTree(["/notes"], "", vi.fn(), onRename);
    await flush();
    await clickMore('[data-root="/notes"]');
    expect(menuItems().map((item) => item.textContent)).not.toContain("重命名");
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
