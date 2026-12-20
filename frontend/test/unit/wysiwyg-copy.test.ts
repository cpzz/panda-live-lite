import type { EditorView } from "prosemirror-view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const diagram = vi.hoisted(() => ({
  render: vi.fn(async (request: { id: string }) => ({
    id: request.id,
    ok: true as const,
    svg: "<svg></svg>",
  })),
  cancel: vi.fn(),
}));

vi.mock("../../src/render/diagram", () => ({
  currentDiagramTheme: () => "light",
  getDiagramService: () => ({ render: diagram.render, cancel: diagram.cancel }),
  onDiagramThemeChange: () => () => undefined,
}));

import { CodeBlockNodeView } from "../../src/editor/nodeviews/code-block";
import { DiagramNodeView } from "../../src/editor/nodeviews/diagram";
import { markdownSchema } from "../../src/editor/schema";

const writeText = vi.fn(async (_text: string) => undefined);
const fakeView = { dispatch: vi.fn() } as unknown as EditorView;

beforeEach(() => {
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("WYSIWYG copy buttons", () => {
  it("copies the code block source without the trailing fence newline", async () => {
    const node = markdownSchema.node("code_block", { language: "ts" }, [
      markdownSchema.text("const x = 1;\n"),
    ]);
    const nodeView = new CodeBlockNodeView(node, fakeView, () => 0, () => false);
    const button = nodeView.dom.querySelector<HTMLButtonElement>(".preview-copy");
    expect(button).not.toBeNull();
    document.body.append(nodeView.dom);

    button!.click();

    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("const x = 1;"));
    nodeView.destroy();
  });

  it("copies the diagram source without the trailing fence newline", async () => {
    const node = markdownSchema.node("diagram_block", {
      kind: "mermaid",
      source: "graph TD\n  A --> B\n",
      nodeId: "n1",
    });
    const nodeView = new DiagramNodeView(node, fakeView, () => 0, "doc-1", () => false);
    const button = nodeView.dom.querySelector<HTMLButtonElement>(".preview-copy");
    expect(button).not.toBeNull();
    document.body.append(nodeView.dom);

    button!.click();

    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("graph TD\n  A --> B"));
    nodeView.destroy();
  });
});
