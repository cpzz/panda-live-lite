import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_VIEW_MODE,
  initialModeForNewDocument,
  ModeBar,
  shouldFocusNewDocument,
  viewModeForPath,
} from "../../src/app/ModeBar";
import { makeUntitledPath } from "../../src/shared/untitled";
import { documentPathKey } from "../../src/utils/paths";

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

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.restoreAllMocks();
});

describe("viewModeForPath", () => {
  it("keeps each open path independent and defaults missing paths to preview", () => {
    const modes = new Map([[documentPathKey("C:/docs/a.md"), "source" as const]]);
    expect(viewModeForPath(modes, "C:\\docs\\a.md")).toBe("source");
    expect(viewModeForPath(modes, "C:\\docs\\b.md")).toBe(DEFAULT_VIEW_MODE);
    expect(viewModeForPath(modes, "")).toBe(DEFAULT_VIEW_MODE);
  });
});

describe("initialModeForNewDocument", () => {
  it("opens a new untitled document in source mode", () => {
    const path = makeUntitledPath("untitled.md");
    expect(initialModeForNewDocument(path)).toBe("source");
    const modes = new Map([[documentPathKey(path), initialModeForNewDocument(path)]]);
    expect(viewModeForPath(modes, path)).toBe("source");
  });

  it("keeps the default preview mode for regular documents", () => {
    expect(initialModeForNewDocument("C:/docs/a.md")).toBe(DEFAULT_VIEW_MODE);
  });
});

describe("shouldFocusNewDocument", () => {
  it("focuses once the pending new tab is active in source mode", () => {
    const path = makeUntitledPath("untitled.md");
    expect(shouldFocusNewDocument(path, path, "source")).toBe(true);
  });

  it("does not focus before the tab is active or outside source mode", () => {
    const path = makeUntitledPath("untitled.md");
    expect(shouldFocusNewDocument(path, "", "source")).toBe(false);
    expect(shouldFocusNewDocument(path, path, "preview")).toBe(false);
    expect(shouldFocusNewDocument(null, path, "source")).toBe(false);
  });
});

describe("ModeBar", () => {
  it("switches between preview, source and split views", () => {
    const onModeChange = vi.fn();
    const element = mount(<ModeBar mode="preview" onModeChange={onModeChange} />);
    const buttons = [...element.querySelectorAll<HTMLButtonElement>(".mode-button")];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "预览模式",
      "所见即所得",
      "编辑模式",
      "分栏模式",
    ]);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");
    act(() => buttons[3]!.click());
    expect(onModeChange).toHaveBeenCalledWith("split");
  });

  it("disables preview and split for text-only documents", () => {
    const onModeChange = vi.fn();
    const element = mount(
      <ModeBar
        mode="source"
        onModeChange={onModeChange}
        previewAvailable={false}
        wysiwygAvailable={false}
      />,
    );
    const buttons = [...element.querySelectorAll<HTMLButtonElement>(".mode-button")];
    expect(buttons.map((button) => button.disabled)).toEqual([true, false, true]);
    expect(buttons[0]?.getAttribute("title")).toBe("此文件类型不支持预览");
    act(() => buttons[0]!.click());
    expect(onModeChange).not.toHaveBeenCalled();
  });

  it("hides WYSIWYG for non-Markdown files", () => {
    const element = mount(
      <ModeBar mode="preview" onModeChange={() => {}} wysiwygAvailable={false} />,
    );
    const buttons = [...element.querySelectorAll<HTMLButtonElement>(".mode-button")];
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "预览模式",
      "编辑模式",
      "分栏模式",
    ]);
  });

  it("uses distinct icons for preview and WYSIWYG", () => {
    const element = mount(<ModeBar mode="source" onModeChange={() => {}} />);
    const glyphs = [...element.querySelectorAll<SVGElement>(".mode-button svg")].map((svg) =>
      svg.querySelector("path")?.getAttribute("d"),
    );
    expect(glyphs[0]).not.toBe(glyphs[1]);
    expect(element.querySelectorAll(".mode-edit-badge")).toHaveLength(0);
  });

  it("contains only the view mode group", () => {
    const element = mount(<ModeBar mode="source" onModeChange={() => {}} />);
    expect(element.querySelectorAll("button")).toHaveLength(4);
    expect(element.querySelector(".mode-save")).toBeNull();
    expect(element.querySelector(".mode-bar-divider")).toBeNull();
  });
});
