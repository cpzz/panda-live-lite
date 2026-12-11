import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GitPane } from "../../src/app/GitPane";
import type { DocDiffState, GitDiffViewState } from "../../src/app/useGitDiff";
import type { PandaBridge } from "../../src/shared/bridge";
import { buildAlignedRows, computeLineDiff } from "../../src/shared/diff";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function bridge(): PandaBridge {
  return {
    git: {
      text: vi.fn(async () => ({ inRepo: true, repoRoot: "", text: "", label: "", reason: "" })),
      resolveRef: vi.fn(async () => "hash"),
      fileLog: vi.fn(async () => []),
    },
  } as unknown as PandaBridge;
}

function state(): GitDiffViewState {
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
    message: null,
  };
}

function mount(docDiff: DocDiffState & { flags: NonNullable<DocDiffState["flags"]> }, onDiffChange = vi.fn(), onClose = vi.fn()) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(
    <GitPane
      bridge={bridge()}
      path="C:/repo/note.md"
      state={state()}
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
    mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags });
    expect(host?.querySelectorAll(".git-row.added")).toHaveLength(1);
    const change = host?.querySelector(".git-row.change");
    expect(change).not.toBeNull();
    expect(change?.querySelectorAll(".git-change-line")).toHaveLength(2);
    expect(change?.querySelector(".git-change-line.removed .git-text")?.textContent).toContain("b");
    expect(change?.querySelector(".git-change-line.added .git-text")?.textContent).toContain("B");
    expect(host?.querySelector(".git-count")?.textContent).toContain("+2");
    expect(host?.querySelector(".git-count")?.textContent).toContain("−1");
  });

  it("wires change navigation buttons", () => {
    mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags });
    const buttons = [...host!.querySelectorAll<HTMLButtonElement>(".git-nav button")];
    expect(buttons).toHaveLength(4);
    expect(buttons.every((button) => !button.disabled)).toBe(true);
    act(() => buttons[2]!.click());
    expect(host?.querySelector(".git-row.active")).not.toBeNull();
    act(() => buttons[0]!.click());
    expect(host?.querySelector(".git-row.active")).not.toBeNull();
  });

  it("toggles diff flags and baseline selection", () => {
    const { onDiffChange } = mount({ enabled: true, selection: null, flags: DEFAULT_SETTINGS.git.flags });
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
    expect(buttons.map((button) => button.title)).toEqual(["单文件对比", "分栏对比", "渲染对比"]);
    act(() => buttons[1]!.click());
    expect(onDiffChange).toHaveBeenCalledWith({ view: "split" });
  });
});
