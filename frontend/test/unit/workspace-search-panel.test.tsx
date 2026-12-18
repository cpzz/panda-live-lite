import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceSearchPanel } from "../../src/app/WorkspaceSearchPanel";
import type { PandaBridge, WorkspaceSearchResult } from "../../src/shared/bridge";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const result: WorkspaceSearchResult = {
  hits: [
    {
      path: "/workspace/notes/readme.md",
      nameHit: false,
      matches: [{ line: 3, column: 2, length: 4, text: "ab TODO cd" }],
    },
    {
      path: "/workspace/TODO.md",
      nameHit: true,
      matches: [],
    },
  ],
  truncated: false,
};

function makeBridge(search = vi.fn(async () => result)): { bridge: PandaBridge; search: typeof search } {
  const bridge = {
    fs: { searchWorkspace: search },
  } as unknown as PandaBridge;
  return { bridge, search };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function type(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function mount(bridge: PandaBridge, onOpenResult = vi.fn()): void {
  act(() => {
    root.render(
      <WorkspaceSearchPanel
        bridge={bridge}
        rootPaths={["/workspace", "/other"]}
        onClose={vi.fn()}
        onOpenResult={onOpenResult}
      />,
    );
  });
}

function clickSearch(): void {
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find((b) => b.textContent?.trim() === "搜索")!;
  act(() => button.click());
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe("WorkspaceSearchPanel", () => {
  it("starts with an empty state and no results", () => {
    const { bridge } = makeBridge();
    mount(bridge);
    expect(host.textContent).toContain("输入关键字开始搜索");
    expect(host.querySelector(".workspace-search-hits")).toBeNull();
  });

  it("searches all roots by default and renders hits", async () => {
    const { bridge, search } = makeBridge();
    mount(bridge);
    type(host.querySelector<HTMLInputElement>(".workspace-search-input")!, "todo");
    clickSearch();
    await flush();

    const [request, roots] = search.mock.calls[0] as unknown as [Record<string, unknown>, string[]];
    expect(request.query).toBe("todo");
    expect(request.roots).toEqual([]);
    expect(roots).toEqual(["/workspace", "/other"]);
    expect(host.querySelectorAll(".workspace-search-file")).toHaveLength(2);
    expect(host.textContent).toContain("readme.md");
    expect(host.textContent).toContain("TODO.md");
  });

  it("restricts the search to a selected root", async () => {
    const { bridge, search } = makeBridge();
    mount(bridge);
    type(host.querySelector<HTMLInputElement>(".workspace-search-input")!, "todo");
    const rootCheckbox = host.querySelector<HTMLInputElement>(".workspace-search-scope-root input")!;
    act(() => rootCheckbox.click());
    clickSearch();
    await flush();

    const [request] = search.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(request.roots).toEqual(["/workspace"]);
  });

  it("opens a content match at its line and a name hit at the top", async () => {
    const { bridge } = makeBridge();
    const onOpenResult = vi.fn();
    mount(bridge, onOpenResult);
    type(host.querySelector<HTMLInputElement>(".workspace-search-input")!, "todo");
    clickSearch();
    await flush();

    const matches = host.querySelectorAll<HTMLButtonElement>(".workspace-search-match");
    act(() => matches[0]!.click());
    expect(onOpenResult).toHaveBeenCalledWith("/workspace/notes/readme.md", 3);

    const nameButton = host.querySelector<HTMLButtonElement>(".workspace-search-file-name")!;
    const files = host.querySelectorAll<HTMLButtonElement>(".workspace-search-file-name");
    act(() => files[1]!.click());
    expect(onOpenResult).toHaveBeenCalledWith("/workspace/TODO.md", 0);
    expect(nameButton).toBeTruthy();
  });

  it("shows a truncation notice when the backend caps results", async () => {
    const truncated = { ...result, truncated: true };
    const { bridge } = makeBridge(vi.fn(async () => truncated));
    mount(bridge);
    type(host.querySelector<HTMLInputElement>(".workspace-search-input")!, "todo");
    clickSearch();
    await flush();
    expect(host.textContent).toContain("结果已截断");
  });
});
