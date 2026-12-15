import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewDocumentDialog, type NewDocumentRequest } from "../../src/app/NewDocumentDialog";
import type { PandaBridge } from "../../src/shared/bridge";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function makeBridge(overrides: {
  createDocument?: (path: string) => Promise<{ hash: string; size: number; modifiedAt: number }>;
  openDirectory?: () => Promise<string>;
} = {}): PandaBridge {
  return {
    fs: {
      createDocument: vi.fn(overrides.createDocument ?? (async () => ({
        hash: "h",
        size: 0,
        modifiedAt: 0,
      }))),
      openDirectory: vi.fn(overrides.openDirectory ?? (async () => "")),
    },
  } as unknown as PandaBridge;
}

function mount(
  bridge: PandaBridge,
  onCreated: (path: string) => void,
  onClose: () => void = () => {},
  overrides: Partial<NewDocumentRequest> = {},
  onSubmit?: (name: string, directory: string) => void,
): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <NewDocumentDialog
        bridge={bridge}
        request={{
          directory: "C:\\docs",
          rootPaths: ["C:\\docs", "D:\\notes"],
          ...overrides,
        }}
        onClose={onClose}
        onCreated={onCreated}
        onSubmit={onSubmit}
      />,
    ),
  );
}

function inputByLabel(label: string): HTMLInputElement {
  const input = [...(container?.querySelectorAll("input") ?? [])].find(
    (item) => item.getAttribute("aria-label") === label,
  ) as HTMLInputElement | undefined;
  if (!input) throw new Error(`input with label ${label} not found`);
  return input;
}

function selectByLabel(label: string): HTMLSelectElement {
  const select = [...(container?.querySelectorAll("select") ?? [])].find(
    (item) => item.getAttribute("aria-label") === label,
  ) as HTMLSelectElement | undefined;
  if (!select) throw new Error(`select with label ${label} not found`);
  return select;
}

function type(label: string, text: string): void {
  const input = inputByLabel(label);
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function typeTag(): string {
  return container?.querySelector(".new-document-type-tag")?.textContent ?? "";
}

function typeSlot(): HTMLElement {
  const slot = container?.querySelector(".new-document-type-slot");
  if (!slot) throw new Error("type slot not found");
  return slot as HTMLElement;
}

function submit(): void {
  const form = container?.querySelector("form") as HTMLFormElement;
  act(() => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("NewDocumentDialog", () => {
  it("keeps a fixed type slot and hides the tag and example placeholder until a recognized name", () => {
    mount(makeBridge(), () => {});
    expect(container?.querySelector(".new-document-dialog .dialog-heading-icon")).not.toBeNull();
    const slot = typeSlot();
    expect(typeTag()).toBe("");
    expect(container?.querySelector(".new-document-type-hint")).toBeNull();
    expect(inputByLabel("名称").getAttribute("placeholder")).toBeNull();
    type("名称", "   ");
    expect(typeTag()).toBe("");
    expect(container?.querySelector(".new-document-type-slot")).toBe(slot);
    const saveSelect = selectByLabel("保存位置");
    expect(saveSelect.value).toBe("C:\\docs");
    expect([...saveSelect.options].map((option) => option.value)).toEqual([
      "C:\\docs",
      "D:\\notes",
    ]);
  });

  it("closes on Escape", () => {
    const onClose = vi.fn();
    mount(makeBridge(), () => {}, onClose);
    act(() => {
      inputByLabel("名称").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows Markdown and keeps a typed extension exactly as entered", async () => {
    const bridge = makeBridge();
    const created: string[] = [];
    mount(bridge, (path) => created.push(path));
    type("名称", "hello.MD");
    expect(typeTag()).toBe("Markdown");
    await act(async () => submit());
    expect(bridge.fs.createDocument).toHaveBeenCalledWith("C:\\docs\\hello.MD");
    expect(created).toEqual(["C:\\docs\\hello.MD"]);
  });

  it("shows plain text for a .txt extension", async () => {
    const bridge = makeBridge();
    mount(bridge, () => {});
    type("名称", "notes.txt");
    expect(typeTag()).toBe("纯文本");
    await act(async () => submit());
    expect(bridge.fs.createDocument).toHaveBeenCalledWith("C:\\docs\\notes.txt");
  });

  it("shows the detected language name for a recognized code extension", async () => {
    const bridge = makeBridge();
    mount(bridge, () => {});
    type("名称", "data.json");
    expect(typeTag()).toBe("JSON");
    await act(async () => submit());
    expect(bridge.fs.createDocument).toHaveBeenCalledWith("C:\\docs\\data.json");
  });

  it("hides the type tag for an unrecognized extension and keeps the name", async () => {
    const bridge = makeBridge();
    const created: string[] = [];
    mount(bridge, (path) => created.push(path));
    type("名称", "snippet.unknown");
    expect(typeTag()).toBe("");
    expect(container?.querySelector(".new-document-type-hint")).toBeNull();
    await act(async () => submit());
    expect(created).toEqual(["C:\\docs\\snippet.unknown"]);
  });

  it("appends .md to a bare name without showing a default type tag", async () => {
    const bridge = makeBridge();
    const created: string[] = [];
    mount(bridge, (path) => created.push(path));
    type("名称", "draft");
    expect(typeTag()).toBe("");
    await act(async () => submit());
    expect(created).toEqual(["C:\\docs\\draft.md"]);
  });

  it("keeps the same type slot while recognized and unrecognized names change", () => {
    mount(makeBridge(), () => {});
    const slot = typeSlot();
    type("名称", "data.json");
    expect(typeTag()).toBe("JSON");
    type("名称", "snippet.unknown");
    expect(typeTag()).toBe("");
    expect(container?.querySelector(".new-document-type-slot")).toBe(slot);
  });

  it("adds a browsed directory to the save-location dropdown", async () => {
    mount(makeBridge({ openDirectory: async () => "D:\\other" }), () => {});
    const browseButton = [...(container?.querySelectorAll("button") ?? [])].find(
      (button) => button.getAttribute("aria-label") === "浏览",
    );
    expect(browseButton).toBeDefined();
    expect(browseButton?.textContent).toBe("");
    await act(async () => browseButton!.click());
    const saveSelect = selectByLabel("保存位置");
    expect(saveSelect.value).toBe("D:\\other");
    expect([...saveSelect.options].map((option) => option.value)).toContain("D:\\other");
  });

  it("pre-fills a name and uses the typed name verbatim in save mode", async () => {
    const bridge = makeBridge();
    const submitted: Array<[string, string]> = [];
    mount(
      bridge,
      () => {},
      () => {},
      {
        initialName: "untitled.md",
        title: "保存文档",
        submitLabel: "保存",
        keepNameAsTyped: true,
      },
      (name, directory) => submitted.push([name, directory]),
    );
    expect(inputByLabel("名称").value).toBe("untitled.md");
    expect(container?.querySelector(".dialog-title")?.textContent).toBe("保存文档");
    expect(container?.querySelector("button[type=submit]")?.textContent).toBe("保存");
    type("名称", "my-note.MD");
    await act(async () => submit());
    expect(submitted).toEqual([["my-note.MD", "C:\\docs"]]);
    expect(bridge.fs.createDocument).not.toHaveBeenCalled();
  });

  it("keeps a bare typed name without appending an extension in save mode", async () => {
    const bridge = makeBridge();
    const submitted: Array<[string, string]> = [];
    mount(
      bridge,
      () => {},
      () => {},
      { keepNameAsTyped: true },
      (name, directory) => submitted.push([name, directory]),
    );
    type("名称", "plainname");
    await act(async () => submit());
    expect(submitted).toEqual([["plainname", "C:\\docs"]]);
  });

  it("rejects an invalid name and reports an existing file", async () => {
    const bridge = makeBridge({
      createDocument: async () => {
        throw new Error("E_FILE_EXISTS: file already exists");
      },
    });
    mount(bridge, () => {});
    type("名称", "bad/name");
    await act(async () => submit());
    expect(bridge.fs.createDocument).not.toHaveBeenCalled();
    expect(container?.querySelector(".new-document-error")?.textContent).toBe("名称无效");

    type("名称", "taken.md");
    await act(async () => submit());
    expect(bridge.fs.createDocument).toHaveBeenCalledWith("C:\\docs\\taken.md");
    expect(container?.querySelector(".new-document-error")?.textContent).toContain("同名文件已存在");
  });
});
