import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { PromptDialog } from "../../src/app/PromptDialog";
import { promptStore } from "../../src/services/prompt";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<PromptDialog />));
}

function open(initial = "old.md"): Promise<string | null> {
  let result: Promise<string | null> = Promise.resolve(null);
  act(() => {
    result = promptStore.ask({
      title: "Rename",
      label: "New name",
      initial,
      confirmText: "Rename",
    });
  });
  return result;
}

function input(): HTMLInputElement {
  const element = container?.querySelector<HTMLInputElement>(".prompt-dialog input");
  if (!element) throw new Error("prompt input not found");
  return element;
}

function button(label: string): HTMLButtonElement {
  const element = [...(container?.querySelectorAll("button") ?? [])].find(
    (item) => item.textContent === label,
  );
  if (!element) throw new Error(`button ${label} not found`);
  return element;
}

afterEach(() => {
  if (promptStore.getState()) act(() => promptStore.finish(null));
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("PromptDialog", () => {
  it("renders nothing without a pending request", () => {
    mount();
    expect(container?.querySelector(".prompt-dialog")).toBeNull();
  });

  it("prefills the initial value and resolves the trimmed input on submit", async () => {
    mount();
    let resolved: string | null = "unset";
    const pending = open("old.md").then((value) => {
      resolved = value;
    });
    expect(input().value).toBe("old.md");
    // React controlled input needs the native value setter to trigger onChange.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input(), "  new name.md  ");
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => button("Rename").click());
    await pending;
    expect(resolved).toBe("new name.md");
  });

  it("resolves null on cancel", async () => {
    mount();
    let resolved: string | null = "unset";
    const pending = open().then((value) => {
      resolved = value;
    });
    act(() => button("取消").click());
    await pending;
    expect(resolved).toBeNull();
  });

  it("resolves null on Escape", async () => {
    mount();
    let resolved: string | null = "unset";
    const pending = open().then((value) => {
      resolved = value;
    });
    act(() => {
      input().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    await pending;
    expect(resolved).toBeNull();
  });
});
