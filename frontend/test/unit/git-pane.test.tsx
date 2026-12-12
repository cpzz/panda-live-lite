import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitPane } from "../../src/app/GitPane";
import type { DocDiffState, GitDiffViewState } from "../../src/app/useGitDiff";
import type { PandaBridge } from "../../src/shared/bridge";
import { buildAlignedRows, computeLineDiff } from "../../src/shared/diff";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";
import { foldRangesForText, SourceEditor } from "../../src/source/codemirror";
import { tokenizeLineStyles } from "../../src/source/shiki-highlight";

vi.mock("../../src/source/codemirror", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/source/codemirror")>();
  return { ...actual, foldRangesForText: vi.fn(() => new Map()) };
});
vi.mock("../../src/source/shiki-highlight", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/source/shiki-highlight")>();
  return { ...actual, tokenizeLineStyles: vi.fn(async () => new Map()) };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};

let host: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(foldRangesForText).mockImplementation(() => new Map());
  vi.mocked(tokenizeLineStyles).mockImplementation(async () => new Map());
});

function bridge(): PandaBridge {
  return {
    git: {
      text: vi.fn(async () => ({ inRepo: true, repoRoot: "", text: "", label: "", reason: "" })),
      resolveRef: vi.fn(async () => "hash"),
      fileLog: vi.fn(async () => []),
    },
  } as unknown as PandaBridge;
}

function state(hashes: { oldHash?: string; newHash?: string } = {}): GitDiffViewState {
  const oldText = "a\nb\nc\n";
  const newText = "a\nB\nc\nd\n";
  const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
  return {
    status: "ready",
    label: "HEAD",
    oldText,
    newText,
    diff,
    rows: buildAlignedRows(oldText, newText, diff),
    oldHash: hashes.oldHash ?? "",
    newHash: hashes.newHash ?? "",
    message: null,
  };
}

function threeChanges(): GitDiffViewState {
  const oldText = "a\nb\nc\nd\ne\n";
  const newText = "a\nB\nc\nD\ne\nF\n";
  const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
  return {
    status: "ready",
    label: "HEAD",
    oldText,
    newText,
    diff,
    rows: buildAlignedRows(oldText, newText, diff),
    oldHash: "aaaaaaa",
    newHash: "bbbbbbb",
    message: null,
  };
}

function mount(
  docDiff: DocDiffState & { flags: NonNullable<DocDiffState["flags"]> },
  onDiffChange = vi.fn(),
  onClose = vi.fn(),
  viewState: GitDiffViewState = state(),
) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(
    <GitPane
      bridge={bridge()}
      path="C:/repo/note.md"
      state={viewState}
      docDiff={docDiff}
      settings={DEFAULT_SETTINGS.git}
      language="markdown"
      onDiffChange={onDiffChange}
      onClose={onClose}
    />,
  ));
  return { onDiffChange, onClose };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
});

describe("GitPane unified diff", () => {
  it("renders change rows and +/- statistics", () => {
    mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    expect(host?.querySelectorAll(".git-row.added")).toHaveLength(1);
    const change = host?.querySelector(".git-row.change");
    expect(change).not.toBeNull();
    expect(change?.querySelectorAll(".git-change-line")).toHaveLength(2);
    expect(change?.querySelector(".git-change-line.removed .git-text")?.textContent).toContain("b");
    expect(change?.querySelector(".git-change-line.added .git-text")?.textContent).toContain("B");
    const removedNumbers = [...change!.querySelectorAll(".git-change-line.removed .git-line-number")];
    const addedNumbers = [...change!.querySelectorAll(".git-change-line.added .git-line-number")];
    expect(removedNumbers.map((node) => node.textContent)).toEqual(["2", ""]);
    expect(addedNumbers.map((node) => node.textContent)).toEqual(["", "2"]);
    expect([...change!.querySelectorAll(".git-sign")].every((node) => node.textContent?.trim() === "")).toBe(true);
    expect(host?.querySelector(".git-count")?.textContent).toContain("+2");
    expect(host?.querySelector(".git-count")?.textContent).toContain("−1");
  });

  it("folds and expands blocks in the unified view", () => {
    vi.mocked(foldRangesForText).mockImplementation(() => new Map([[1, { start: 2, end: 2 }]]));
    mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    expect(host!.querySelectorAll(".git-change-line")).toHaveLength(2);
    const toggle = host!.querySelector<HTMLButtonElement>(".git-fold-toggle");
    expect(toggle).not.toBeNull();
    act(() => toggle!.click());
    expect(host!.querySelectorAll(".git-change-line")).toHaveLength(0);
    expect(host!.querySelector(".git-row.change .git-fold-placeholder")).not.toBeNull();
    act(() => host!.querySelector<HTMLButtonElement>(".git-fold-toggle")!.click());
    expect(host!.querySelectorAll(".git-change-line")).toHaveLength(2);
  });

  it("expands a folded block by clicking its placeholder", () => {
    vi.mocked(foldRangesForText).mockImplementation(() => new Map([[1, { start: 2, end: 2 }]]));
    mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    act(() => host!.querySelector<HTMLButtonElement>(".git-fold-toggle")!.click());
    expect(host!.querySelectorAll(".git-change-line")).toHaveLength(0);
    const placeholder = host!.querySelector<HTMLButtonElement>(".git-row.change .git-fold-placeholder");
    expect(placeholder?.tagName).toBe("BUTTON");
    act(() => placeholder!.click());
    expect(host!.querySelectorAll(".git-change-line")).toHaveLength(2);
  });

  it("renders highlighted tokens in the unified view", async () => {
    vi.mocked(tokenizeLineStyles).mockImplementation(async (code) =>
      code.includes("\nB\n")
        ? new Map([[2, [{ text: "B", style: "color: rgb(1, 2, 3);" }]]])
        : new Map([[2, [{ text: "b", style: "color: rgb(4, 5, 6);" }]]]),
    );
    mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const removed = host!.querySelector(".git-change-line.removed .git-text span");
    const added = host!.querySelector(".git-change-line.added .git-text span");
    expect(removed?.textContent).toBe("b");
    expect(removed?.getAttribute("style")).toContain("rgb(4, 5, 6)");
    expect(added?.textContent).toBe("B");
    expect(added?.getAttribute("style")).toContain("rgb(1, 2, 3)");
  });

  it("wires change navigation buttons", () => {
    mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    const buttons = [...host!.querySelectorAll<HTMLButtonElement>(".git-nav button")];
    expect(buttons).toHaveLength(4);
    expect(buttons.map((button) => button.disabled)).toEqual([true, true, false, false]);
    act(() => buttons[2]!.click());
    expect(host?.querySelector(".git-row.active")).not.toBeNull();
    act(() => buttons[0]!.click());
    expect(host?.querySelector(".git-row.active")).not.toBeNull();
  });

  it("disables change navigation buttons at the first and last change", () => {
    mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    const [first, previous, next, last] = [...host!.querySelectorAll<HTMLButtonElement>(".git-nav button")];
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("1/2");
    expect([first!.disabled, previous!.disabled, next!.disabled, last!.disabled]).toEqual([true, true, false, false]);

    act(() => next!.click());
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("2/2");
    expect([first!.disabled, previous!.disabled, next!.disabled, last!.disabled]).toEqual([false, false, true, true]);

    act(() => previous!.click());
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("1/2");
    expect([first!.disabled, previous!.disabled, next!.disabled, last!.disabled]).toEqual([true, true, false, false]);

    act(() => last!.click());
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("2/2");
    expect([first!.disabled, previous!.disabled, next!.disabled, last!.disabled]).toEqual([false, false, true, true]);
  });

  it("toggles diff flags and baseline selection", () => {
    const { onDiffChange } = mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    const flags = [...host!.querySelectorAll<HTMLButtonElement>(".git-flag-group button")];
    const whitespace = flags.find((button) => button.title === "忽略空白")!;
    act(() => whitespace.click());
    expect(onDiffChange).toHaveBeenCalledWith({
      flags: { ...DEFAULT_SETTINGS.git.flags, ignoreWhitespace: true },
    });
    const baseline = host!.querySelector<HTMLButtonElement>(".git-baseline-wrap button")!;
    act(() => baseline.click());
    const menuButtons = [...host!.querySelectorAll<HTMLButtonElement>(".git-baseline-menu button")];
    act(() => menuButtons[0]!.click());
    expect(onDiffChange).toHaveBeenCalledWith({ selection: { side: "head", ref: "" } });
  });

  it("switches diff display mode", () => {
    const { onDiffChange } = mount({
      enabled: true,
      selection: null,
      flags: DEFAULT_SETTINGS.git.flags,
      view: "unified",
    });
    const buttons = [...host!.querySelectorAll<HTMLButtonElement>(".git-view-group button")];
    expect(buttons).toHaveLength(3);
    expect(buttons.map((button) => button.title)).toEqual(["单页对比", "分栏对比", "渲染对比"]);
    act(() => buttons[1]!.click());
    expect(onDiffChange).toHaveBeenCalledWith({ view: "split" });
  });
});

describe("GitPane defaults", () => {
  it("uses split view and starts at the first change", () => {
    mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags });
    expect(host?.querySelector(".git-split")).not.toBeNull();
    expect(foldRangesForText).not.toHaveBeenCalled();
    expect(tokenizeLineStyles).not.toHaveBeenCalled();
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("1/2");
    expect(host!.querySelectorAll(".git-split-editor .cm-diff-active-line")).toHaveLength(2);
    const buttons = [...host!.querySelectorAll<HTMLButtonElement>(".git-nav button")];
    act(() => buttons[2]!.click());
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("2/2");
    expect(host!.querySelectorAll(".git-split-editor .cm-diff-active-line")).toHaveLength(1);
    act(() => buttons[0]!.click());
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("1/2");
  });

  it("reveals a deleted change on the old side instead of scrolling to the top", () => {
    const oldText = "a\nb\nc\nd\n";
    const newText = "a\nc\nd\n";
    const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
    const viewState: GitDiffViewState = {
      status: "ready",
      label: "HEAD",
      oldText,
      newText,
      diff,
      rows: buildAlignedRows(oldText, newText, diff),
      oldHash: "",
      newHash: "",
      message: null,
    };
    const revealSpy = vi.spyOn(SourceEditor.prototype, "revealLineAtRatio").mockImplementation(() => {});
    try {
      mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags }, vi.fn(), vi.fn(), viewState);
      expect(host!.querySelectorAll(".git-split-editor .cm-diff-active-line")).toHaveLength(1);
      expect(revealSpy).toHaveBeenCalledWith(2, 1 / 3);
      expect(revealSpy).not.toHaveBeenCalledWith(1, 1 / 3);
    } finally {
      revealSpy.mockRestore();
    }
  });

  it("shows commit hashes on both split sides", () => {
    mount(
      { enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags },
      vi.fn(),
      vi.fn(),
      state({ oldHash: "aaaaaaa", newHash: "bbbbbbb" }),
    );
    const labels = [...host!.querySelectorAll(".git-split-label")].map((node) => node.textContent);
    expect(labels).toEqual(["HEAD · aaaaaaa", "当前缓冲区 · HEAD bbbbbbb"]);
  });

  it("keeps the current change when switching display mode", () => {
    const viewState = threeChanges();
    const docDiff = {
      enabled: true,
      selection: null,
      flags: DEFAULT_SETTINGS.git.flags,
      view: "split" as const,
    };
    mount(docDiff, vi.fn(), vi.fn(), viewState);
    const splitNode = host!.querySelector(".git-split");
    const next = host!.querySelectorAll<HTMLButtonElement>(".git-nav button")[2]!;
    act(() => next.click());
    act(() => next.click());
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("3/3");

    act(() => root!.render(
      <GitPane
        bridge={bridge()}
        path="C:/repo/note.md"
        state={viewState}
        docDiff={{ ...docDiff, view: "unified" }}
        settings={DEFAULT_SETTINGS.git}
        language="markdown"
        onDiffChange={vi.fn()}
        onClose={vi.fn()}
      />,
    ));
    const unifiedNode = host!.querySelector(".git-unified");
    expect(host!.querySelector(".git-split")).toBe(splitNode);
    expect(host!.querySelector<HTMLElement>(".git-split")!.closest<HTMLElement>(".git-view-pane")!.hidden).toBe(true);
    expect(unifiedNode).not.toBeNull();
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("3/3");
    expect(host?.querySelector(".git-row.active")).not.toBeNull();

    act(() => root!.render(
      <GitPane
        bridge={bridge()}
        path="C:/repo/note.md"
        state={viewState}
        docDiff={docDiff}
        settings={DEFAULT_SETTINGS.git}
        language="markdown"
        onDiffChange={vi.fn()}
        onClose={vi.fn()}
      />,
    ));
    expect(host!.querySelector(".git-unified")).toBe(unifiedNode);
    expect(host!.querySelector(".git-split")).toBe(splitNode);
    expect(host!.querySelector<HTMLElement>(".git-split")!.closest<HTMLElement>(".git-view-pane")!.hidden).toBe(false);
  });
});
