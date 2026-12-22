import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitSourcePanel } from "../../src/app/GitSourcePanel";
import { confirmStore } from "../../src/services/confirm";
import type { GitSnapshot, PandaBridge } from "../../src/shared/bridge";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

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

function snapshot(overrides: Partial<GitSnapshot> = {}): GitSnapshot {
  return {
    inRepo: true,
    root: "/repo",
    branch: "main",
    detached: false,
    upstream: "origin/main",
    ahead: 0,
    behind: 0,
    remotes: [{ name: "origin", url: "https://example.com/repo.git" }],
    branches: ["main"],
    remoteBranches: ["origin/main"],
    defaultBranch: "origin/main",
    operation: "",
    changes: [],
    ...overrides,
  };
}

function makeBridge(overrides: {
  snapshot?: ReturnType<typeof vi.fn>;
  log?: ReturnType<typeof vi.fn>;
  logFiltered?: ReturnType<typeof vi.fn>;
  stage?: ReturnType<typeof vi.fn>;
  unstage?: ReturnType<typeof vi.fn>;
  commit?: ReturnType<typeof vi.fn>;
  pull?: ReturnType<typeof vi.fn>;
  push?: ReturnType<typeof vi.fn>;
  checkout?: ReturnType<typeof vi.fn>;
  createBranch?: ReturnType<typeof vi.fn>;
  commitDetail?: ReturnType<typeof vi.fn>;
  repos?: ReturnType<typeof vi.fn>;
} = {}): PandaBridge {
  return {
    git: {
      repos: overrides.repos ?? vi.fn(async () => []),
      snapshot: overrides.snapshot ?? vi.fn(async () => snapshot()),
      log: overrides.log ?? vi.fn(async () => []),
      logFiltered: overrides.logFiltered ?? vi.fn(async () => []),
      stage: overrides.stage ?? vi.fn(async () => snapshot()),
      unstage: overrides.unstage ?? vi.fn(async () => snapshot()),
      commit: overrides.commit ?? vi.fn(async () => snapshot()),
      pull: overrides.pull ?? vi.fn(async () => snapshot()),
      push: overrides.push ?? vi.fn(async () => snapshot()),
      checkout: overrides.checkout ?? vi.fn(async () => snapshot()),
      createBranch: overrides.createBranch ?? vi.fn(async () => snapshot()),
      commitDetail: overrides.commitDetail ?? vi.fn(async () => ({
        hash: "aaa", shortHash: "aaa1111", subject: "subject",
        author: "Author", date: "2026-01-01", body: "", rawMessage: "subject",
        files: ["a.md"], fileChanges: [{ path: "a.md", status: "M" }],
      })),
    },
  } as unknown as PandaBridge;
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

function mount(
  bridge: PandaBridge,
  active = true,
  refreshToken = 0,
  pageSize = 50,
  onOpenFile = vi.fn(),
  branchSource: "remote" | "local" = "remote",
): void {
  act(() => {
    root.render(
      <GitSourcePanel
        bridge={bridge}
        path="/repo/note.md"
        workspacePaths={["/repo"]}
        refreshToken={refreshToken}
        historyPageSize={pageSize}
        branchSource={branchSource}
        active={active}
        onOpenFile={onOpenFile}
        onNotice={vi.fn()}
      />,
    );
  });
}

function buttonsByLabel(label: string): HTMLButtonElement[] {
  return [...host.querySelectorAll<HTMLButtonElement>("button")].filter(
    (button) => button.getAttribute("aria-label") === label || button.getAttribute("title") === label,
  );
}

describe("GitSourcePanel", () => {
  it("shows the not-a-repository state", async () => {
    const bridge = makeBridge({
      snapshot: vi.fn(async () => snapshot({ inRepo: false, remotes: [] })),
    });
    mount(bridge);
    await flush();
    expect(host.textContent).toContain("当前工作区不是 Git 仓库");
  });

  it("lists staged and unstaged changes and stages a file", async () => {
    const stagedSnapshot = snapshot({
      changes: [
        {
          path: "a.md", origPath: "", kind: "modified", staged: true, unstaged: false,
          untracked: false, conflicted: false, submodule: false, indexStatus: "M", worktreeStatus: ".",
        },
      ],
    });
    const stage = vi.fn(async () => stagedSnapshot);
    const bridge = makeBridge({
      snapshot: vi.fn(async () => stagedSnapshot),
      stage,
    });
    mount(bridge);
    await flush();
    expect(host.textContent).toContain("已暂存");
    expect(host.querySelector(".git-source-row-name")).not.toBeNull();
  });

  it("commits staged changes with the typed message", async () => {
    const withChange = snapshot({
      changes: [
        {
          path: "a.md", origPath: "", kind: "modified", staged: true, unstaged: false,
          untracked: false, conflicted: false, submodule: false, indexStatus: "M", worktreeStatus: ".",
        },
      ],
    });
    const commit = vi.fn(async () => snapshot());
    const bridge = makeBridge({
      snapshot: vi.fn(async () => withChange),
      commit,
    });
    mount(bridge);
    await flush();
    const textarea = host.querySelector<HTMLTextAreaElement>(".git-source-message")!;
    const commitButton = host.querySelector<HTMLButtonElement>(".git-source-commit-actions .dialog-button")!;
    expect(commitButton.disabled).toBe(true);
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(textarea, "commit message");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(commitButton.disabled).toBe(false);
    await act(async () => {
      commitButton.click();
    });
    await flush();
    expect(commit).toHaveBeenCalledWith("/repo", "commit message", false);
  });

  it("loads commit history and opens a detail", async () => {
    const bridge = makeBridge({
      log: vi.fn(async () => [
        { hash: "aaa1111", shortHash: "aaa1111", subject: "first", author: "A", date: "2026-01-01" },
      ]),
    });
    mount(bridge);
    await flush();
    const historyTab = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "历史",
    );
    await act(async () => {
      historyTab!.click();
    });
    expect(host.textContent).toContain("first");
    const entry = host.querySelector<HTMLButtonElement>(".git-source-history button")!;
    await act(async () => {
      entry.click();
    });
    await flush();
    expect(host.querySelector(".git-source-commit-expand")).not.toBeNull();
    expect(host.textContent).toContain("a.md");
  });

  it("nests submodules under the parent repo and toggles them", async () => {
    const snapshotFn = vi.fn(async () => snapshot());
    const repos = [
      { path: "/repo", name: "repo", submodule: false },
      { path: "/repo/sub", name: "sub", submodule: true, parent: "/repo" },
    ];
    const bridge = makeBridge({ snapshot: snapshotFn, repos: vi.fn(async () => repos) });
    mount(bridge);
    await flush();

    const trigger = buttonsByLabel("选择仓库")[0]!;
    await act(async () => {
      trigger.click();
    });
    const menu = host.querySelector(".git-source-repo-tree-menu")!;
    expect(menu).not.toBeNull();
    expect(menu.textContent).toContain("repo");
    expect(menu.textContent).not.toContain("sub");

    const toggle = menu.querySelector<HTMLButtonElement>(".git-source-repo-tree-toggle")!;
    expect(toggle.getAttribute("aria-label")).toBe("展开");
    await act(async () => {
      toggle.click();
    });
    const expanded = host.querySelector(".git-source-repo-tree-menu")!;
    expect(expanded.textContent).toContain("sub");

    const subName = [...expanded.querySelectorAll<HTMLButtonElement>(".git-source-repo-tree-name")].find(
      (button) => button.textContent?.includes("sub"),
    )!;
    await act(async () => {
      subName.click();
    });
    expect(snapshotFn).toHaveBeenCalledWith("/repo/sub");
    expect(host.querySelector(".git-source-repo-tree-menu")).toBeNull();
  });

  it("lays out repo, branch and actions in three separate rows", async () => {
    mount(makeBridge());
    await flush();
    expect(host.querySelector(".git-source-head .git-source-repo")).not.toBeNull();
    expect(host.querySelector(".git-source-head .git-source-actions")).toBeNull();
    const branchRow = host.querySelector(".git-source-branch-row")!;
    const lines = [...branchRow.querySelectorAll(".git-branch-line")];
    expect(lines.length).toBe(2);
    expect(lines[0]!.querySelector("svg")).not.toBeNull();
    expect(lines[1]!.querySelector("svg")).not.toBeNull();
    expect(lines[0]!.querySelector(".git-branch-label.current")?.textContent).toBe("main");
    expect(lines[1]!.querySelector(".git-branch-label.base")?.textContent).toContain("origin/main");
    expect(branchRow.querySelector(".git-branch-origin")?.textContent).toBe("远端");
    expect(branchRow.querySelector("select")).toBeNull();
    expect(host.querySelector(".git-source-actions-row .git-source-actions")).not.toBeNull();
  });

  it("shows ahead and behind counts on the actions row", async () => {
    mount(makeBridge({ snapshot: vi.fn(async () => snapshot({ ahead: 1, behind: 2 })) }));
    await flush();
    const counts = host.querySelector(".git-source-actions-row .git-source-counts");
    expect(counts).not.toBeNull();
    expect(counts!.textContent).toContain("↑1");
    expect(counts!.textContent).toContain("↓2");
    expect(host.querySelector(".git-source-head .git-source-counts")).toBeNull();
  });

  it("switches branch from a local-branch dialog", async () => {
    const checkout = vi.fn(async () => snapshot({ branch: "feature" }));
    const bridge = makeBridge({
      checkout,
      snapshot: vi.fn(async () => snapshot({ branches: ["main", "feature"] })),
    });
    mount(bridge);
    await flush();
    const branchRow = host.querySelector(".git-source-branch-row")!;
    expect(branchRow.querySelector(".git-source-repo svg")).not.toBeNull();
    await act(async () => {
      buttonsByLabel("切换分支")[0]!.click();
    });
    const dialog = document.querySelector<HTMLFormElement>(".git-branch-dialog")!;
    expect(dialog).not.toBeNull();
    const select = dialog.querySelector<HTMLSelectElement>("select")!;
    expect([...select.options].map((option) => option.value)).toEqual(["main", "feature"]);
    await act(async () => {
      select.value = "feature";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const confirm = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "确定",
    )!;
    await act(async () => {
      confirm.click();
    });
    await flush();
    expect(checkout).toHaveBeenCalledWith("/repo", "feature");
    expect(document.querySelector(".git-branch-dialog")).toBeNull();
  });

  it("shows commit file status icons and colors", async () => {
    const bridge = makeBridge({
      log: vi.fn(async () => [
        { hash: "aaa1111", shortHash: "aaa1111", subject: "first", author: "A", date: "2026-01-01" },
      ]),
      commitDetail: vi.fn(async () => ({
        hash: "aaa1111", shortHash: "aaa1111", subject: "first",
        author: "A", date: "2026-01-01", body: "", rawMessage: "first",
        files: ["added.md", "gone.md"],
        fileChanges: [
          { path: "added.md", status: "A" },
          { path: "gone.md", status: "D" },
        ],
      })),
    });
    mount(bridge);
    await flush();
    const historyTab = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "历史",
    );
    await act(async () => {
      historyTab!.click();
    });
    const entry = host.querySelector<HTMLButtonElement>(".git-source-history button")!;
    await act(async () => {
      entry.click();
    });
    await flush();
    expect(host.querySelector(".git-source-detail-file.git-file-a")).not.toBeNull();
    expect(host.querySelector(".git-source-detail-file.git-file-d")).not.toBeNull();
  });

  it("does not open submodule directories from commit details", async () => {
    const onOpenFile = vi.fn();
    const bridge = makeBridge({
      repos: vi.fn(async () => [
        { path: "/repo", name: "repo", submodule: false },
        { path: "/repo/sub", name: "sub", submodule: true, parent: "/repo" },
      ]),
      log: vi.fn(async () => [
        { hash: "aaa1111", shortHash: "aaa1111", subject: "first", author: "A", date: "2026-01-01" },
      ]),
      commitDetail: vi.fn(async () => ({
        hash: "aaa1111", shortHash: "aaa1111", subject: "first",
        author: "A", date: "2026-01-01", body: "", rawMessage: "first",
        files: ["sub", "note.md"],
        fileChanges: [
          { path: "sub", status: "M" },
          { path: "note.md", status: "M" },
        ],
      })),
    });
    mount(bridge, true, 0, 50, onOpenFile);
    await flush();
    const historyTab = [...host.querySelectorAll<HTMLButtonElement>(".sidebar-tab")]
      .find((button) => button.textContent === "历史")!;
    await act(async () => historyTab.click());
    await act(async () => host.querySelector<HTMLButtonElement>(".git-source-history button")!.click());
    await flush();

    const files = host.querySelectorAll<HTMLButtonElement>(".git-source-detail-file");
    expect(files).toHaveLength(2);
    expect(files[0].disabled).toBe(true);
    expect(files[1].disabled).toBe(false);
    await act(async () => files[0].click());
    expect(onOpenFile).not.toHaveBeenCalled();
    await act(async () => files[1].click());
    expect(onOpenFile).toHaveBeenCalledWith("/repo/note.md");
  });

  it("does not expose remote management controls", async () => {
    mount(makeBridge());
    await flush();
    expect(buttonsByLabel("远程")).toHaveLength(0);
    expect(host.querySelector(".git-source-remote-popover")).toBeNull();
  });

  it("pages history with previous and next buttons", async () => {
    const commits = Array.from({ length: 51 }, (_, index) => ({
      hash: `h${index}`,
      shortHash: `h${index}`,
      subject: `subject ${index}`,
      author: "A",
      date: "2026-01-01",
    }));
    const log = vi.fn(async (_root: string, _limit: number, skip: number) =>
      commits.slice(skip, skip + 51),
    );
    mount(makeBridge({ log }));
    await flush();
    const historyTab = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "历史",
    );
    await act(async () => {
      historyTab!.click();
    });
    const previous = buttonsByLabel("上一页")[0]!;
    const next = buttonsByLabel("下一页")[0]!;
    expect(host.querySelector(".git-source-pager")).not.toBeNull();
    expect(log).toHaveBeenCalledWith("/repo", 51, 0);
    expect(host.textContent).toContain("subject 0");
    expect(host.textContent).not.toContain("subject 50");
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    await act(async () => {
      next.click();
    });
    await flush();
    expect(log).toHaveBeenCalledWith("/repo", 51, 50);
    expect(host.textContent).toContain("subject 50");
    expect(previous.disabled).toBe(false);
    expect(next.disabled).toBe(true);

    await act(async () => {
      previous.click();
    });
    await flush();
    expect(host.textContent).toContain("subject 0");
  });

  it("triggers pull and push", async () => {
    const pull = vi.fn(async () => snapshot());
    const push = vi.fn(async () => snapshot());
    const bridge = makeBridge({ pull, push });
    mount(bridge);
    await flush();
    await act(async () => {
      buttonsByLabel("拉取")[0]!.click();
    });
    await flush();
    await act(async () => {
      buttonsByLabel("推送")[0]!.click();
    });
    await flush();
    expect(pull).toHaveBeenCalledWith("/repo", "merge");
    expect(push).toHaveBeenCalled();
  });

  it("defers loading while hidden and reuses state after reactivation", async () => {
    const bridge = makeBridge();
    mount(bridge, false);
    await flush();
    expect(bridge.git.snapshot).not.toHaveBeenCalled();
    expect(host.querySelector(".git-source-panel")!.hasAttribute("hidden")).toBe(true);

    mount(bridge, true);
    await flush();
    expect(bridge.git.snapshot).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".git-source-panel")!.hasAttribute("hidden")).toBe(false);

    mount(bridge, false);
    await flush();
    mount(bridge, true);
    await flush();
    expect(bridge.git.snapshot).toHaveBeenCalledTimes(1);

    mount(bridge, true, 1);
    await flush();
    expect(bridge.git.snapshot).toHaveBeenCalledTimes(2);
  });

  it("has no manual refresh button", async () => {
    mount(makeBridge());
    await flush();
    expect(buttonsByLabel("刷新")).toHaveLength(0);
  });

  it("reloads the history window when the page size changes", async () => {
    const log = vi.fn(async () => []);
    const bridge = makeBridge({ log });
    mount(bridge, true, 0, 50);
    await flush();
    expect(log).toHaveBeenCalledWith("/repo", 51, 0);

    mount(bridge, true, 0, 20);
    await flush();
    expect(log).toHaveBeenLastCalledWith("/repo", 21, 0);
  });

  it("keeps the commit search toolbar collapsed until toggled", async () => {
    mount(makeBridge());
    await flush();
    const historyTab = [...host.querySelectorAll<HTMLButtonElement>(".sidebar-tab")]
      .find((button) => button.textContent === "历史")!;
    await act(async () => historyTab.click());
    await flush();
    expect(host.querySelector(".git-filter-toggle")).not.toBeNull();
    expect(host.querySelector(".git-filter-bar")).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-toggle")!.click());
    expect(host.querySelector(".git-filter-bar")).not.toBeNull();
    const head = host.querySelector(".git-filter-head")!;
    expect(head.textContent).toContain("历史提交搜索");
    expect(head.querySelector(".git-filter-search")).not.toBeNull();
    expect(head.querySelector(".toolbar-divider")).not.toBeNull();
    expect(buttonsByLabel("关闭历史提交搜索面板")).toHaveLength(1);
  });

  it("filters history by an independently enabled author criterion", async () => {
    const logFiltered = vi.fn(async () => []);
    const log = vi.fn(async () => []);
    const bridge = makeBridge({ log, logFiltered });
    mount(bridge);
    await flush();
    const historyTab = [...host.querySelectorAll<HTMLButtonElement>(".sidebar-tab")]
      .find((button) => button.textContent === "历史")!;
    await act(async () => historyTab.click());
    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-toggle")!.click());

    const rows = host.querySelectorAll<HTMLElement>(".git-filter-row");
    const authorRow = rows[0]!;
    const checkbox = authorRow.querySelector<HTMLInputElement>("input[type='checkbox']")!;
    const input = authorRow.querySelector<HTMLInputElement>(".git-filter-input")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(input, "alice");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => checkbox.click());
    await flush();
    expect(logFiltered).not.toHaveBeenCalled();

    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-search")!.click());
    await flush();
    expect(logFiltered).toHaveBeenCalled();
    const filter = (logFiltered.mock.calls as unknown[][]).at(-1)?.[3] as {
      authorOn: boolean; author: string; messageOn: boolean;
    };
    expect(filter.authorOn).toBe(true);
    expect(filter.author).toBe("alice");
    expect(filter.messageOn).toBe(false);
  });

  it("composes date and time inputs into a git date criterion", async () => {
    const logFiltered = vi.fn(async () => []);
    mount(makeBridge({ logFiltered }));
    await flush();
    const historyTab = [...host.querySelectorAll<HTMLButtonElement>(".sidebar-tab")]
      .find((button) => button.textContent === "历史")!;
    await act(async () => historyTab.click());
    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-toggle")!.click());

    const sinceRow = host.querySelectorAll<HTMLElement>(".git-filter-row")[2]!;
    const checkbox = sinceRow.querySelector<HTMLInputElement>("input[type='checkbox']")!;
    const dateInput = sinceRow.querySelector<HTMLInputElement>("input[type='date']")!;
    const timeInput = sinceRow.querySelector<HTMLInputElement>("input[type='time']")!;
    expect(dateInput).not.toBeNull();
    expect(timeInput).not.toBeNull();
    expect(timeInput.disabled).toBe(true);
    await act(async () => checkbox.click());
    expect(timeInput.disabled).toBe(true);

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    const setInput = (input: HTMLInputElement, value: string): void => {
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    await act(async () => setInput(dateInput, "2024-01-02"));
    expect(timeInput.disabled).toBe(false);
    await act(async () => setInput(timeInput, "08:30"));
    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-search")!.click());
    await flush();

    expect(logFiltered).toHaveBeenCalled();
    const filter = (logFiltered.mock.calls as unknown[][]).at(-1)?.[3] as {
      since: string; sinceOn: boolean;
    };
    expect(filter.sinceOn).toBe(true);
    expect(filter.since).toBe("2024-01-02 08:30:00");
  });

  it("falls back to plain log when a filter input is cleared", async () => {
    const logFiltered = vi.fn(async () => []);
    const log = vi.fn(async () => []);
    const bridge = makeBridge({ log, logFiltered });
    mount(bridge);
    await flush();
    const historyTab = [...host.querySelectorAll<HTMLButtonElement>(".sidebar-tab")]
      .find((button) => button.textContent === "历史")!;
    await act(async () => historyTab.click());
    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-toggle")!.click());

    const authorRow = host.querySelector<HTMLElement>(".git-filter-row")!;
    const checkbox = authorRow.querySelector<HTMLInputElement>("input[type='checkbox']")!;
    const input = authorRow.querySelector<HTMLInputElement>(".git-filter-input")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(input, "alice");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => checkbox.click());
    await flush();
    expect(logFiltered).not.toHaveBeenCalled();
    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-search")!.click());
    await flush();
    expect(logFiltered).toHaveBeenCalledTimes(1);

    const logCallsBeforeClear = log.mock.calls.length;
    const clear = authorRow.querySelector<HTMLButtonElement>(".git-filter-clear")!;
    expect(clear).not.toBeNull();
    await act(async () => clear.click());
    await flush();
    expect(input.value).toBe("");
    expect(logFiltered).toHaveBeenCalledTimes(1);
    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-search")!.click());
    await flush();
    expect(log.mock.calls.length).toBeGreaterThan(logCallsBeforeClear);
    expect(logFiltered).toHaveBeenCalledTimes(1);

    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-toggle")!.click());
    await flush();
    expect(logFiltered).toHaveBeenCalledTimes(1);
  });

  it("separates switch branch from push and shows the search toggle only on the history tab", async () => {
    mount(makeBridge());
    await flush();
    const actions = host.querySelector(".git-source-actions")!;
    expect(actions.querySelector(".git-filter-toggle")).toBeNull();
    expect(actions.querySelectorAll(".toolbar-divider").length).toBe(1);
    expect(actions.querySelector(".toolbar-divider")?.nextElementSibling?.getAttribute("aria-label")).toBe("切换分支");

    const historyTab = [...host.querySelectorAll<HTMLButtonElement>(".sidebar-tab")]
      .find((button) => button.textContent === "历史")!;
    await act(async () => historyTab.click());
    const labels = [...actions.querySelectorAll<HTMLButtonElement>("button")]
      .map((button) => button.getAttribute("aria-label"));
    expect(labels).toEqual(["拉取", "推送", "切换分支", "新建分支", "打开历史提交搜索面板"]);
    const toggle = actions.querySelector<HTMLButtonElement>(".git-filter-toggle")!;
    expect(toggle.textContent).toBe("");
    expect(actions.querySelectorAll(".toolbar-divider").length).toBe(2);
  });

  it("closes the search panel with the close button and with Escape", async () => {
    mount(makeBridge());
    await flush();
    const historyTab = [...host.querySelectorAll<HTMLButtonElement>(".sidebar-tab")]
      .find((button) => button.textContent === "历史")!;
    await act(async () => historyTab.click());
    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-toggle")!.click());
    expect(host.querySelector(".git-filter-bar")).not.toBeNull();

    const close = buttonsByLabel("关闭历史提交搜索面板")[0]!;
    await act(async () => close.click());
    expect(host.querySelector(".git-filter-bar")).toBeNull();

    await act(async () => host.querySelector<HTMLButtonElement>(".git-filter-toggle")!.click());
    expect(host.querySelector(".git-filter-bar")).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(host.querySelector(".git-filter-bar")).toBeNull();
  });

  it("keeps the panel skeleton mounted while the first snapshot is loading", async () => {
    let resolveSnapshot!: (value: GitSnapshot) => void;
    const pending = new Promise<GitSnapshot>((resolve) => { resolveSnapshot = resolve; });
    const bridge = makeBridge({ snapshot: vi.fn(async () => pending) });
    act(() => {
      root.render(
        <GitSourcePanel
          bridge={bridge}
          path="/repo/note.md"
          workspacePaths={["/repo"]}
          refreshToken={0}
          historyPageSize={50}
          branchSource="remote"
          active
          onOpenFile={vi.fn()}
          onNotice={vi.fn()}
        />,
      );
    });
    await flush();
    expect(host.querySelector(".git-source-head")).not.toBeNull();
    // The controls keep their final shape while loading, so the header height
    // does not jump once the snapshot arrives.
    const repoTrigger = host.querySelector(".git-source-head .git-source-repo-trigger");
    expect(repoTrigger).not.toBeNull();
    expect(repoTrigger?.hasAttribute("disabled")).toBe(true);
    const branchLabels = host.querySelector(".git-source-branch-row .git-branch-labels")!;
    expect(branchLabels).not.toBeNull();
    const baseLine = branchLabels.querySelectorAll(".git-branch-line")[1]!;
    const baseLabel = baseLine.querySelector(".git-branch-label.base")!;
    expect(baseLabel.textContent).toBe("");
    expect(baseLine.querySelector("svg")).not.toBeNull();
    expect(host.querySelector(".git-source-actions-row")).not.toBeNull();
    expect(host.querySelector(".git-source-tabs")).not.toBeNull();
    expect(host.querySelector(".git-source-body .placeholder")?.textContent).toContain("读取 Git 状态");
    expect(host.querySelector(".git-source-commit")?.nextElementSibling?.textContent).toContain("读取 Git 状态");
    expect(host.querySelector(".git-source-message")).not.toBeNull();
    const commitButton = host.querySelector<HTMLButtonElement>(".git-source-commit-actions .dialog-button")!;
    expect(commitButton.textContent).toBe("提交");
    expect(commitButton.disabled).toBe(true);

    await act(async () => { resolveSnapshot(snapshot()); });
    await flush();
    expect(host.querySelector(".git-source-body")?.textContent).not.toContain("读取 Git 状态");
    expect(host.querySelector(".git-source-message")).not.toBeNull();
    expect(host.querySelector(".git-source-head .git-source-repo-trigger")).toBe(repoTrigger);
    expect(host.querySelector(".git-source-branch-row .git-branch-labels")).toBe(branchLabels);
    expect(branchLabels.querySelectorAll(".git-branch-line")[1]).toBe(baseLine);
    expect(baseLabel.textContent).toContain("origin/main");
    expect(baseLabel.querySelector(".git-branch-origin")?.textContent).toBe("远端");
  });

  it("creates a branch from a remote start point with the short name pre-filled", async () => {
    const createBranch = vi.fn(async () => snapshot({ branch: "feature", upstream: "origin/feature" }));
    const bridge = makeBridge({
      createBranch,
      snapshot: vi.fn(async () => snapshot({
        branches: ["main", "feature"],
        remoteBranches: ["origin/main", "origin/feature"],
        defaultBranch: "origin/main",
        upstream: "origin/feature",
      })),
    });
    mount(bridge);
    await flush();
    await act(async () => {
      buttonsByLabel("新建分支")[0]!.click();
    });
    const dialog = document.querySelector<HTMLFormElement>(".git-branch-dialog")!;
    expect(dialog).not.toBeNull();
    const select = dialog.querySelector<HTMLSelectElement>("select")!;
    expect(select.value).toBe("origin/feature");
    const input = dialog.querySelector<HTMLInputElement>("input[type=text]")!;
    expect(input.value).toBe("feature");
    const confirm = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "确定",
    )!;
    await act(async () => {
      confirm.click();
    });
    await flush();
    expect(createBranch).toHaveBeenCalledWith("/repo", "feature", "origin/feature");
  });

  it("uses the same upstream branch as the sidebar for the create dialog start point", async () => {
    const bridge = makeBridge({
      snapshot: vi.fn(async () => snapshot({
        branch: "feature",
        branches: ["main", "feature"],
        remoteBranches: ["origin/main", "origin/feature/NOS_ADV_00013-RCS_DEV"],
        defaultBranch: "origin/main",
        upstream: "origin/feature/NOS_ADV_00013-RCS_DEV",
      })),
    });
    mount(bridge);
    await flush();
    const sidebarBase = host.querySelector(".git-source-branch-row .git-branch-label.base")!;
    expect(sidebarBase.textContent).toContain("origin/feature/NOS_ADV_00013-RCS_DEV");

    await act(async () => {
      buttonsByLabel("新建分支")[0]!.click();
    });
    const dialog = document.querySelector<HTMLFormElement>(".git-branch-dialog")!;
    const select = dialog.querySelector<HTMLSelectElement>("select")!;
    expect(select.value).toBe("origin/feature/NOS_ADV_00013-RCS_DEV");
    expect(dialog.querySelector<HTMLInputElement>("input[type=text]")!.value).toBe("feature/NOS_ADV_00013-RCS_DEV");
    act(() => [...dialog.querySelectorAll("button")].find((button) => button.textContent === "取消")!.click());
  });

  it("uses the default branch source from settings in the create dialog", async () => {
    const bridge = makeBridge({
      snapshot: vi.fn(async () => snapshot({
        branches: ["main", "feature"],
        remoteBranches: ["origin/main", "origin/feature"],
        defaultBranch: "origin/main",
        upstream: "origin/feature",
      })),
    });
    mount(bridge, true, 0, 50, vi.fn(), "local");
    await flush();
    await act(async () => {
      buttonsByLabel("新建分支")[0]!.click();
    });
    const dialog = document.querySelector<HTMLFormElement>(".git-branch-dialog")!;
    const select = dialog.querySelector<HTMLSelectElement>("select")!;
    expect(select.value).toBe("main");
    expect(dialog.querySelector<HTMLInputElement>("input[type=text]")!.value).toBe("");
    const cancel = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "取消",
    )!;
    act(() => cancel.click());
  });

  it("orders create-branch fields and toggles remote start points with a checkbox", async () => {
    const bridge = makeBridge({
      snapshot: vi.fn(async () => snapshot({
        branches: ["main", "feature"],
        remoteBranches: ["origin/main", "origin/feature"],
        defaultBranch: "origin/main",
        upstream: "origin/feature",
      })),
    });
    mount(bridge);
    await flush();
    await act(async () => {
      buttonsByLabel("新建分支")[0]!.click();
    });
    const dialog = document.querySelector<HTMLFormElement>(".git-branch-dialog")!;
    const fields = [...dialog.querySelectorAll(".git-branch-field")];
    expect(fields.map((field) => field.querySelector("span")?.textContent)).toEqual(["新分支名", "起点分支"]);
    expect(fields[0]!.querySelector("input[type=text]")).not.toBeNull();
    expect(fields[1]!.querySelector("select")).not.toBeNull();
    const checkbox = dialog.querySelector<HTMLInputElement>(".git-branch-check input[type=checkbox]")!;
    expect(checkbox).not.toBeNull();
    expect(checkbox.checked).toBe(true);
    expect(dialog.querySelector(".git-branch-check")?.textContent).toBe("远端分支");
    const select = fields[1]!.querySelector<HTMLSelectElement>("select")!;
    expect([...select.options].map((option) => option.value)).toEqual(["origin/main", "origin/feature"]);

    await act(async () => {
      checkbox.click();
    });
    expect(checkbox.checked).toBe(false);
    expect([...select.options].map((option) => option.value)).toEqual(["main", "feature"]);
    expect(dialog.querySelector<HTMLInputElement>("input[type=text]")!.value).toBe("");

    await act(async () => {
      checkbox.click();
    });
    expect(checkbox.checked).toBe(true);
    expect(dialog.querySelector<HTMLInputElement>("input[type=text]")!.value).toBe("feature");
    act(() => [...dialog.querySelectorAll("button")].find((button) => button.textContent === "取消")!.click());
  });

  it("opens the switch dialog even with local changes and reports the git checkout error", async () => {
    const gitError = "error: Your local changes to the following files would be overwritten by checkout:\n\tnote.md\nPlease commit your changes or stash them before you switch branches.\nAborting.";
    const checkout = vi.fn(async () => {
      throw new Error(gitError);
    });
    const bridge = makeBridge({
      checkout,
      snapshot: vi.fn(async () => snapshot({
        branches: ["main", "feature"],
        changes: [{
          path: "note.md", kind: "modified", staged: false, unstaged: true,
          untracked: false, conflicted: false, submodule: false,
          indexStatus: ".M", worktreeStatus: "..",
        }],
      })),
    });
    mount(bridge);
    await flush();
    await act(async () => {
      buttonsByLabel("切换分支")[0]!.click();
    });
    const dialog = document.querySelector<HTMLFormElement>(".git-branch-dialog")!;
    expect(dialog).not.toBeNull();
    const select = dialog.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      select.value = "feature";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const confirm = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "确定",
    )!;
    await act(async () => {
      confirm.click();
    });
    await flush();
    expect(checkout).toHaveBeenCalledWith("/repo", "feature");
    expect(confirmStore.getState()?.tone).toBe("warning");
    expect(confirmStore.getState()?.message).toContain("note.md");
    act(() => confirmStore.answer("确定"));
  });

  it("shows a blocking wait dialog until git checkout finishes", async () => {
    let finishCheckout!: (value: GitSnapshot) => void;
    const checkout = vi.fn(async () => new Promise<GitSnapshot>((resolve) => { finishCheckout = resolve; }));
    const bridge = makeBridge({
      checkout,
      snapshot: vi.fn(async () => snapshot({ branches: ["main", "feature"] })),
    });
    mount(bridge);
    await flush();
    await act(async () => {
      buttonsByLabel("切换分支")[0]!.click();
    });
    const select = document.querySelector<HTMLFormElement>(".git-branch-dialog")!.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      select.value = "feature";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      [...document.querySelectorAll<HTMLButtonElement>(".git-branch-dialog button")]
        .find((button) => button.textContent === "确定")!.click();
    });
    const wait = document.querySelector<HTMLElement>(".git-branch-wait-dialog")!;
    expect(wait).not.toBeNull();
    expect(wait.getAttribute("aria-busy")).toBe("true");
    expect(wait.textContent).toContain("正在切换到 feature");
    expect(wait.querySelectorAll("button").length).toBe(0);
    expect(checkout).toHaveBeenCalledWith("/repo", "feature");

    await act(async () => { finishCheckout(snapshot({ branch: "feature" })); });
    await flush();
    expect(document.querySelector(".git-branch-wait-dialog")).toBeNull();
    expect(confirmStore.getState()).toBeNull();
  });

  it("shows a warning when checkout fails", async () => {
    const checkout = vi.fn(async () => {
      throw new Error("checkout failed");
    });
    const bridge = makeBridge({
      checkout,
      snapshot: vi.fn(async () => snapshot({ branches: ["main", "feature"] })),
    });
    mount(bridge);
    await flush();
    await act(async () => {
      buttonsByLabel("切换分支")[0]!.click();
    });
    const dialog = document.querySelector<HTMLFormElement>(".git-branch-dialog")!;
    const select = dialog.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      select.value = "feature";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const confirm = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "确定",
    )!;
    await act(async () => {
      confirm.click();
    });
    await flush();
    expect(document.querySelector(".git-branch-wait-dialog")).toBeNull();
    expect(confirmStore.getState()?.message).toContain("checkout failed");
    act(() => confirmStore.answer("确定"));
  });
});
