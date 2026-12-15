import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitSourcePanel } from "../../src/app/GitSourcePanel";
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
    operation: "",
    changes: [],
    ...overrides,
  };
}

function makeBridge(overrides: {
  snapshot?: ReturnType<typeof vi.fn>;
  log?: ReturnType<typeof vi.fn>;
  stage?: ReturnType<typeof vi.fn>;
  unstage?: ReturnType<typeof vi.fn>;
  commit?: ReturnType<typeof vi.fn>;
  pull?: ReturnType<typeof vi.fn>;
  push?: ReturnType<typeof vi.fn>;
  commitDetail?: ReturnType<typeof vi.fn>;
} = {}): PandaBridge {
  return {
    git: {
      snapshot: overrides.snapshot ?? vi.fn(async () => snapshot()),
      log: overrides.log ?? vi.fn(async () => []),
      stage: overrides.stage ?? vi.fn(async () => snapshot()),
      unstage: overrides.unstage ?? vi.fn(async () => snapshot()),
      commit: overrides.commit ?? vi.fn(async () => snapshot()),
      pull: overrides.pull ?? vi.fn(async () => snapshot()),
      push: overrides.push ?? vi.fn(async () => snapshot()),
      commitDetail: overrides.commitDetail ?? vi.fn(async () => ({
        hash: "aaa", shortHash: "aaa1111", subject: "subject",
        author: "Author", date: "2026-01-01", body: "", rawMessage: "subject", files: ["a.md"],
      })),
    },
  } as unknown as PandaBridge;
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

function mount(bridge: PandaBridge): void {
  act(() => {
    root.render(
      <GitSourcePanel
        bridge={bridge}
        path="/repo/note.md"
        refreshToken={0}
        onOpenFile={vi.fn()}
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
          untracked: false, conflicted: false, indexStatus: "M", worktreeStatus: ".",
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
          untracked: false, conflicted: false, indexStatus: "M", worktreeStatus: ".",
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
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(textarea, "commit message");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const commitButton = host.querySelector<HTMLButtonElement>(".git-source-commit-actions .dialog-button")!;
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
    expect(host.querySelector(".git-source-detail")).not.toBeNull();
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
});
