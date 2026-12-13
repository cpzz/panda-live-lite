import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitPane, groupChangeRows, renderedRevealLine } from "../../src/app/GitPane";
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
let renderMarkdown: (content: string) => string = (content) =>
  content
    .split("\n")
    .map((line, index) => `<p data-src-line="${index + 1}">${line}</p>`)
    .join("");

vi.mock("../../src/formats/markdown/preview", () => ({
  renderMarkdownToHtml: vi.fn(async (content: string) => renderMarkdown(content)),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

let host: HTMLDivElement | null = null;
let root: Root | null = null;
let fileLog: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  renderMarkdown = (content) =>
    content
      .split("\n")
      .map((line, index) => `<p data-src-line="${index + 1}">${line}</p>`)
      .join("");
  fileLog = vi.fn(() => new Promise<never[]>(() => {}));
  vi.mocked(foldRangesForText).mockImplementation(() => new Map());
  vi.mocked(tokenizeLineStyles).mockImplementation(async () => new Map());
});

function bridge(): PandaBridge {
  return {
    git: {
      text: vi.fn(async () => ({ inRepo: true, repoRoot: "", text: "", label: "", reason: "" })),
      resolveRef: vi.fn(async () => "hash"),
      fileLog,
    },
  } as unknown as PandaBridge;
}

function state(hashes: { oldHash?: string; newHash?: string } = {}): GitDiffViewState {
  const oldText = "a\nb\nc\n";
  const newText = "a\nB\nc\nd\n";
  const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
  const oldHash = hashes.oldHash ?? "";
  const newHash = hashes.newHash ?? "";
  return {
    status: "ready",
    label: "HEAD",
    leftSelection: { side: "head", ref: "" },
    rightSelection: { side: "worktree", ref: "" },
    oldLabel: oldHash ? `HEAD · ${oldHash}` : "HEAD",
    newLabel: "工作区",
    oldText,
    newText,
    diff,
    rows: buildAlignedRows(oldText, newText, diff),
    oldHash,
    newHash,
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
    leftSelection: { side: "head", ref: "" },
    rightSelection: { side: "worktree", ref: "" },
    oldLabel: "HEAD · aaaaaaa",
    newLabel: "工作区",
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
      onFontZoom={vi.fn()}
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
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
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
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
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
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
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
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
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
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    expect(host!.querySelector(".git-nav")?.firstElementChild?.className).toBe("git-nav-count");
    const buttons = [...host!.querySelectorAll<HTMLButtonElement>(".git-nav .git-tool-button")];
    expect(buttons).toHaveLength(4);
    expect(buttons.map((button) => button.disabled)).toEqual([false, true, false, false]);
    act(() => buttons[2]!.click());
    expect(host?.querySelector(".git-row.active")).not.toBeNull();
    act(() => buttons[0]!.click());
    expect(host?.querySelector(".git-row.active")).not.toBeNull();
  });

  it("keeps first and last change buttons enabled at both boundaries", () => {
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    const [first, previous, next, last] = [...host!.querySelectorAll<HTMLButtonElement>(".git-nav .git-tool-button")];
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("1/2");
    expect([first!.disabled, previous!.disabled, next!.disabled, last!.disabled]).toEqual([false, true, false, false]);

    act(() => next!.click());
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("2/2");
    expect([first!.disabled, previous!.disabled, next!.disabled, last!.disabled]).toEqual([false, false, true, false]);

    act(() => previous!.click());
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("1/2");
    expect([first!.disabled, previous!.disabled, next!.disabled, last!.disabled]).toEqual([false, true, false, false]);

    act(() => last!.click());
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("2/2");
    expect([first!.disabled, previous!.disabled, next!.disabled, last!.disabled]).toEqual([false, false, true, false]);
  });

  it("toggles diff flags and both baseline selections", async () => {
    fileLog.mockResolvedValue([
      { hash: "head-hash", shortHash: "head", subject: "head", author: "", date: "", body: "" },
      { hash: "parent-hash", shortHash: "parent", subject: "parent", author: "", date: "", body: "" },
    ]);
    const { onDiffChange } = mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    await act(async () => {
      await Promise.resolve();
    });
    const flags = [...host!.querySelectorAll<HTMLButtonElement>(".git-flag-group button")];
    const whitespace = flags.find((button) => button.title === "忽略空白")!;
    act(() => whitespace.click());
    expect(onDiffChange).toHaveBeenCalledWith({
      flags: { ...DEFAULT_SETTINGS.git.flags, ignoreWhitespace: true },
    });

    const [leftButton, rightButton] = [...host!.querySelectorAll<HTMLButtonElement>(".git-baseline-bar .git-baseline-button")];
    expect(leftButton).not.toBeUndefined();
    expect(rightButton).not.toBeUndefined();
    act(() => leftButton!.click());
    const leftItems = [...host!.querySelectorAll<HTMLButtonElement>(".git-baseline-menu button")];
    expect(leftItems.map((button) => button.textContent)).toEqual(["工作区", "HEAD", "HEAD~1", "选择提交…"]);
    act(() => leftItems[2]!.click());
    expect(onDiffChange).toHaveBeenCalledWith({
      left: { side: "commit", ref: "parent-hash", label: "HEAD~1" },
    });

    act(() => rightButton!.click());
    const rightItems = [...host!.querySelectorAll<HTMLButtonElement>(".git-baseline-menu button")];
    act(() => rightItems[0]!.click());
    expect(onDiffChange).toHaveBeenCalledWith({ right: { side: "worktree", ref: "" } });
  });

  it("hides HEAD~1 when the file has no previous commit", () => {
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    const leftButton = host!.querySelector<HTMLButtonElement>(".git-baseline-bar .git-baseline-button")!;
    act(() => leftButton.click());
    const items = [...host!.querySelectorAll<HTMLButtonElement>(".git-baseline-menu button")];
    expect(items.map((button) => button.textContent)).toEqual(["工作区", "HEAD", "选择提交…"]);
  });

  it("marks the active baseline in the dropdown", () => {
    mount({
      enabled: true,
      left: { side: "head", ref: "" },
      right: { side: "worktree", ref: "" },
      flags: DEFAULT_SETTINGS.git.flags,
      view: "unified",
    });
    const rightButton = host!.querySelectorAll<HTMLButtonElement>(".git-baseline-bar .git-baseline-button")[1]!;
    act(() => rightButton.click());
    const items = [...host!.querySelectorAll<HTMLButtonElement>(".git-baseline-menu button")];
    expect(items[0]!.getAttribute("aria-checked")).toBe("true");
    expect(items[1]!.getAttribute("aria-checked")).toBe("false");
  });

  it("marks resolved HEAD as the active baseline instead of choose-commit", () => {
    const viewState = state();
    viewState.leftSelection = { side: "commit", ref: "latest-hash", label: "HEAD" };
    mount(
      { enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" },
      vi.fn(),
      vi.fn(),
      viewState,
    );
    const leftButton = host!.querySelector<HTMLButtonElement>(".git-baseline-bar .git-baseline-button")!;
    act(() => leftButton.click());
    const items = [...host!.querySelectorAll<HTMLButtonElement>(".git-baseline-menu button")];
    expect(items.map((button) => button.textContent)).toEqual(["工作区", "HEAD", "选择提交…"]);
    expect(items[1]!.getAttribute("aria-checked")).toBe("true");
    expect(items[2]!.getAttribute("aria-checked")).toBe("false");
  });

  it("labels unified baselines as baseline and target", () => {
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" });
    const labels = [...host!.querySelectorAll(".git-baseline-bar-label")].map((node) => node.textContent);
    expect(labels).toEqual(["基线", "目标"]);
    expect(host!.querySelector(".git-baseline-bar-arrow")?.textContent).toBe("|");
  });

  it("switches diff display mode", () => {
    const { onDiffChange } = mount({
      enabled: true,
      left: null, right: null,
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

describe("GitPane change grouping", () => {
  it("merges consecutive changed rows into one group", () => {
    const oldText = "a\nb\nc\nd\ne\n";
    const newText = "a\nb\ne\n";
    const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
    expect(groupChangeRows(buildAlignedRows(oldText, newText, diff))).toEqual([[2, 3]]);

    const oldMixed = "a\nb\nc\n";
    const newMixed = "a\nB\nC\nd\n";
    const mixedDiff = computeLineDiff(oldMixed, newMixed, DEFAULT_SETTINGS.git.flags);
    expect(groupChangeRows(buildAlignedRows(oldMixed, newMixed, mixedDiff))).toEqual([[1, 2, 3]]);
  });

  it("counts a consecutive deletion block as one navigation change", () => {
    const oldText = "a\nb\nc\nd\ne\n";
    const newText = "a\nb\ne\n";
    const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
    mount(
      { enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "unified" },
      vi.fn(),
      vi.fn(),
      { ...state(), oldText, newText, diff, rows: buildAlignedRows(oldText, newText, diff) },
    );
    expect(host!.querySelector(".git-nav-count")?.textContent).toBe("1/1");
    expect(host!.querySelectorAll(".git-row.active")).toHaveLength(2);
  });
});

describe("GitPane defaults", () => {
  it("wraps long lines in both split editors", () => {
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags });
    expect(host!.querySelectorAll(".git-split-editor .cm-content.cm-lineWrapping")).toHaveLength(2);
  });

  it("does not attach change hints to split editor lines", () => {
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags });
    expect(host!.querySelectorAll(".git-split-editor .cm-diff-line-change")).toHaveLength(2);
    expect(host!.querySelectorAll(".git-split-editor .cm-line[data-change-hint]")).toHaveLength(0);
    expect(host!.querySelectorAll(".git-split-editor .cm-line[title]")).toHaveLength(0);
  });

  it("uses split view and starts at the first change", () => {
    mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags });
    expect(host?.querySelector(".git-split")).not.toBeNull();
    expect(foldRangesForText).not.toHaveBeenCalled();
    expect(tokenizeLineStyles).not.toHaveBeenCalled();
    expect(host?.querySelector(".git-nav-count")?.textContent).toBe("1/2");
    expect(host!.querySelectorAll(".git-split-editor .cm-diff-active-line")).toHaveLength(2);
    const buttons = [...host!.querySelectorAll<HTMLButtonElement>(".git-nav .git-tool-button")];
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
      leftSelection: { side: "head", ref: "" },
      rightSelection: { side: "worktree", ref: "" },
      oldLabel: "HEAD",
      newLabel: "工作区",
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
      mount({ enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags }, vi.fn(), vi.fn(), viewState);
      expect(host!.querySelectorAll(".git-split-editor .cm-diff-active-line")).toHaveLength(1);
      expect(revealSpy).toHaveBeenCalledWith(2, 1 / 3);
      expect(revealSpy).not.toHaveBeenCalledWith(1, 1 / 3);
    } finally {
      revealSpy.mockRestore();
    }
  });

  it("shows baseline labels on split sides", () => {
    mount(
      { enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags },
      vi.fn(),
      vi.fn(),
      state({ oldHash: "aaaaaaa", newHash: "bbbbbbb" }),
    );
    const labels = [...host!.querySelectorAll(".git-split-label")].map((node) => node.textContent);
    expect(labels).toEqual(["HEAD · aaaaaaa", "工作区"]);
  });

  it("keeps the current change when switching display mode", () => {
    const viewState = threeChanges();
    const docDiff = {
      enabled: true,
      left: null, right: null,
      flags: DEFAULT_SETTINGS.git.flags,
      view: "split" as const,
    };
    mount(docDiff, vi.fn(), vi.fn(), viewState);
    const splitNode = host!.querySelector(".git-split");
    const next = host!.querySelectorAll<HTMLButtonElement>(".git-nav .git-tool-button")[2]!;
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
        onFontZoom={vi.fn()}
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
        onFontZoom={vi.fn()}
      />,
    ));
    expect(host!.querySelector(".git-unified")).toBe(unifiedNode);
    expect(host!.querySelector(".git-split")).toBe(splitNode);
    expect(host!.querySelector<HTMLElement>(".git-split")!.closest<HTMLElement>(".git-view-pane")!.hidden).toBe(false);
  });

  it("renders only the target side with inline revision marks", async () => {
    mount({
      enabled: true,
      left: null,
      right: null,
      flags: DEFAULT_SETTINGS.git.flags,
      view: "rendered",
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(host!.querySelectorAll(".git-rendered-side")).toHaveLength(1);
    expect(
      [...host!.querySelectorAll(".git-baseline-bar .git-baseline-button span")].map(
        (node) => node.textContent,
      ),
    ).toEqual(["HEAD", "工作区"]);
    expect(host!.querySelector(".diff-render-change")?.getAttribute("title")).toBeNull();
    expect(host!.querySelector(".diff-render-change")?.hasAttribute("data-change-hint")).toBe(false);
    expect(host!.querySelector(".diff-render-ghost")).toBeNull();
    expect(host!.querySelector(".git-rendered-content del")?.textContent).toBe("b");
    expect(host!.querySelector(".git-rendered-content ins")?.textContent).toBe("B");
  });

  it("marks changed words in the unified view", () => {
    mount({
      enabled: true,
      left: null,
      right: null,
      flags: DEFAULT_SETTINGS.git.flags,
      view: "unified",
    });
    const added = [...host!.querySelectorAll(".git-change-line.added .git-word-add")];
    const removed = [...host!.querySelectorAll(".git-change-line.removed .git-word-del")];
    expect(added.map((node) => node.textContent)).toEqual(["B"]);
    expect(removed.map((node) => node.textContent)).toEqual(["b"]);
  });

  it("keeps inline code intact in the rendered view", async () => {
    const oldText = "Use the old .htm format\n";
    const newText = "Use the old .html format\n";
    renderMarkdown = (content) =>
      content
        .split("\n")
        .filter((line) => line.length > 0)
        .map(
          (line, index) =>
            `<p data-src-line="${index + 1}">Use the old <code>${line.includes(".html") ? ".html" : ".htm"}</code> format</p>`,
        )
        .join("");
    const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
    mount(
      { enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "rendered" },
      vi.fn(),
      vi.fn(),
      {
        ...state(),
        oldText,
        newText,
        diff,
        rows: buildAlignedRows(oldText, newText, diff),
      },
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(host!.querySelector(".git-rendered-content code ins")).toBeNull();
    expect(host!.querySelector(".git-rendered-content code del")).toBeNull();
    expect(host!.querySelector(".git-rendered-content code")?.textContent).toBe(".html");
    expect(host!.querySelector(".diff-render-change")).not.toBeNull();
  });

  it("keeps KaTeX structure intact in the rendered view", async () => {
    const oldText = "Value x old\n";
    const newText = "Value x new\n";
    renderMarkdown = (content) =>
      content
        .split("\n")
        .filter((line) => line.length > 0)
        .map(
          (line, index) =>
            `<p data-src-line="${index + 1}">Value <span class="katex">x</span> ${
              line.includes("new") ? "new" : "old"
            }</p>`,
        )
        .join("");
    const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
    mount(
      { enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "rendered" },
      vi.fn(),
      vi.fn(),
      {
        ...state(),
        oldText,
        newText,
        diff,
        rows: buildAlignedRows(oldText, newText, diff),
      },
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(host!.querySelector(".katex ins")).toBeNull();
    expect(host!.querySelector(".katex del")).toBeNull();
    expect(host!.querySelector(".katex")?.textContent).toBe("x");
    expect(host!.querySelector(".git-rendered-content del")?.textContent).toContain("old");
    expect(host!.querySelector(".git-rendered-content ins")?.textContent).toContain("new");
  });

  it("omits deleted content from the rendered view", async () => {
    const oldText = "keep\nremove\nkeep\n";
    const newText = "keep\nkeep\n";
    const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
    const viewState: GitDiffViewState = {
      ...state(),
      oldText,
      newText,
      diff,
      rows: buildAlignedRows(oldText, newText, diff),
    };
    mount(
      { enabled: true, left: null, right: null, flags: DEFAULT_SETTINGS.git.flags, view: "rendered" },
      vi.fn(),
      vi.fn(),
      viewState,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(host!.querySelectorAll(".git-rendered-side")).toHaveLength(1);
    expect(host!.querySelector(".diff-render-ghost")).toBeNull();
    expect(host!.querySelector(".git-rendered-content")?.textContent).not.toContain("remove");
  });

  it("maps deleted rows to the target insertion point", () => {
    const oldText = "keep\nremove\nkeep\n";
    const newText = "keep\nkeep\n";
    const diff = computeLineDiff(oldText, newText, DEFAULT_SETTINGS.git.flags);
    const rows = buildAlignedRows(oldText, newText, diff);
    const deleted = rows.find((row) => row.oldLine === 2 && row.newLine === null);
    expect(renderedRevealLine(deleted, diff)).toBe(2);
    expect(renderedRevealLine(rows[0], diff)).toBe(1);
  });
});
