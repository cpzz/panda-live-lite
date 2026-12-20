import type { EditorState, Transaction } from "prosemirror-state";
import { EditorState as State } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const confirm = vi.hoisted(() => vi.fn(async (_message: string, _options?: unknown) => true));

vi.mock("../../src/services/confirm-dialog", () => ({
  confirmDialog: confirm,
}));

import { CodeBlockNodeView } from "../../src/editor/nodeviews/code-block";
import { markdownSchema } from "../../src/editor/schema";

function createFixture(readOnly = false, text = "const x = 1;\n") {
  const doc = markdownSchema.node("doc", null, [
    markdownSchema.node(
      "code_block",
      { language: "ts" },
      text ? [markdownSchema.text(text)] : [],
    ),
  ]);
  const state: EditorState = State.create({ schema: markdownSchema, doc });
  const dispatch = vi.fn();
  const view = { state, dispatch, focus: vi.fn() } as unknown as EditorView;
  const nodeView = new CodeBlockNodeView(doc.firstChild!, view, () => 0, () => readOnly);
  const button = nodeView.dom.querySelector<HTMLButtonElement>(".code-clear-button");
  return { nodeView, button, dispatch };
}

beforeEach(() => {
  confirm.mockClear();
  confirm.mockResolvedValue(true);
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("WYSIWYG code block clear button", () => {
  it("asks for confirmation and clears only the body after approval", async () => {
    const { nodeView, button, dispatch } = createFixture();
    expect(button).not.toBeNull();

    button!.click();

    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
    expect(confirm).toHaveBeenCalledWith(
      "确定清除该代码块的内容吗？此操作无法撤销。",
      expect.objectContaining({
        title: "清除代码块内容",
        confirmText: "清除",
        cancelText: "取消",
        danger: true,
      }),
    );
    const tr = dispatch.mock.calls[0]![0] as Transaction;
    const cleared = tr.doc.firstChild!;
    expect(cleared.textContent).toBe("");
    expect(cleared.attrs["language"]).toBe("ts");
    nodeView.destroy();
  });

  it("keeps the content when confirmation is cancelled", async () => {
    confirm.mockResolvedValueOnce(false);
    const { nodeView, button, dispatch } = createFixture();

    button!.click();

    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(dispatch).not.toHaveBeenCalled();
    nodeView.destroy();
  });

  it("disables the button in read-only mode", () => {
    const { nodeView, button, dispatch } = createFixture(true);

    expect(button?.disabled).toBe(true);
    button!.click();

    expect(confirm).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    nodeView.destroy();
  });

  it("does not dispatch a transaction when the block is already empty", async () => {
    const { nodeView, button, dispatch } = createFixture(false, "");

    button!.click();

    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(dispatch).not.toHaveBeenCalled();
    nodeView.destroy();
  });
});
