import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { afterEach, describe, expect, it } from "vitest";
import { BlockToolbar } from "../../src/editor/block-toolbar";
import { markdownSchema } from "../../src/editor/schema";
import { setLocale } from "../../src/i18n";
import { parseMarkdown } from "../../src/formats/markdown/parse";

let view: EditorView | null = null;
let toolbar: BlockToolbar | null = null;

function mountToolbar(source: string, selectRange = false): BlockToolbar {
  const doc = markdownSchema.nodeFromJSON(parseMarkdown(source).doc);
  const selection = selectRange
    ? TextSelection.create(doc, 2, 6)
    : TextSelection.create(doc, 2);
  view = new EditorView(document.createElement("div"), {
    state: EditorState.create({ doc, selection }),
  });
  toolbar = new BlockToolbar(view, () => false, () => undefined, () => undefined);
  return toolbar;
}

function buttons(target: BlockToolbar): HTMLButtonElement[] {
  return [...target.dom.querySelectorAll<HTMLButtonElement>("button.block-toolbar-button")];
}

function byTitleKey(button: HTMLButtonElement, key: string): boolean {
  return button.dataset["titleKey"] === key;
}

afterEach(() => {
  toolbar?.destroy();
  toolbar = null;
  view?.destroy();
  view = null;
  setLocale("zh");
});

describe("行内格式工具栏按选区启用", () => {
  it("无选区时链接按钮禁用且提示需要选中文字", () => {
    const target = mountToolbar("hello **bold** world\n");
    const link = buttons(target).find((button) => byTitleKey(button, "链接"))!;
    expect(link.disabled).toBe(true);
    expect(link.getAttribute("data-tip")).toContain("需要选中文字");
  });

  it("选中文字后链接按钮启用且提示恢复基础文案", () => {
    const target = mountToolbar("hello **bold** world\n", true);
    const link = buttons(target).find((button) => byTitleKey(button, "链接"))!;
    expect(link.disabled).toBe(false);
    expect(link.getAttribute("data-tip")).toBe("链接 (Ctrl+K)");
  });

  it("无选区时行内格式按钮仍可用，提示为基础文案", () => {
    const target = mountToolbar("hello world\n");
    const bold = buttons(target).find((button) => byTitleKey(button, "粗体"))!;
    expect(bold.disabled).toBe(false);
    expect(bold.getAttribute("data-tip")).toBe("粗体 (Ctrl+B)");
  });

  it("选中文字后行内格式按钮提示恢复基础文案", () => {
    const target = mountToolbar("hello world\n", true);
    const bold = buttons(target).find((button) => byTitleKey(button, "粗体"))!;
    expect(bold.getAttribute("data-tip")).toBe("粗体 (Ctrl+B)");
  });

  it("光标在已有链接内时链接按钮仍可用", () => {
    const target = mountToolbar("[hello](https://example.com)\n");
    // TextSelection.create(doc, 2) 落在链接文本 "hello" 内。
    const link = buttons(target).find((button) => byTitleKey(button, "链接"))!;
    expect(link.disabled).toBe(false);
    expect(link.getAttribute("data-tip")).toBe("链接 (Ctrl+K)");
  });
});

describe("工具栏提示随语言切换更新", () => {
  it("切换到英文后无选区链接提示与 aria-label 均为英文", () => {
    const target = mountToolbar("hello world\n");
    setLocale("en");
    const link = buttons(target).find((button) => byTitleKey(button, "链接"))!;
    expect(link.getAttribute("aria-label")).toBe("Link");
    expect(link.getAttribute("data-tip")).toBe("Link (Ctrl+K) (select text first)");
  });

  it("切换到英文后行内格式提示为英文，切回中文恢复", () => {
    const target = mountToolbar("hello world\n");
    const bold = buttons(target).find((button) => byTitleKey(button, "粗体"))!;

    setLocale("en");
    expect(bold.getAttribute("aria-label")).toBe("Bold");
    expect(bold.getAttribute("data-tip")).toBe("Bold (Ctrl+B)");

    setLocale("zh");
    expect(bold.getAttribute("aria-label")).toBe("粗体");
    expect(bold.getAttribute("data-tip")).toBe("粗体 (Ctrl+B)");
  });

  it("销毁工具栏后退订语言变化，不再刷新旧节点", () => {
    const target = mountToolbar("hello world\n");
    const bold = buttons(target).find((button) => byTitleKey(button, "粗体"))!;
    target.destroy();
    toolbar = null;
    setLocale("en");
    expect(bold.getAttribute("aria-label")).toBe("粗体");
  });
});
