import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ConfirmDialog } from "../../src/app/ConfirmDialog";
import { confirmStore } from "../../src/services/confirm";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<ConfirmDialog />));
}

function open(tone: "question" | "warning" | "info" = "question"): void {
  act(() => {
    void confirmStore.ask({
      title: "Unsaved changes",
      message: "Save before closing?",
      buttons: ["Save", "Discard", "Cancel"],
      defaultButton: "Cancel",
      tone,
    });
  });
}

function click(label: string): void {
  const button = [...(container?.querySelectorAll("button") ?? [])].find(
    (item) => item.textContent === label,
  );
  if (!button) throw new Error(`button ${label} not found`);
  act(() => button.click());
}

afterEach(() => {
  if (confirmStore.getState()) act(() => confirmStore.cancel());
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("ConfirmDialog", () => {
  it("renders nothing without a pending request", () => {
    mount();
    expect(container?.querySelector(".confirm-dialog")).toBeNull();
  });

  it("shows the title, message and every button with the default highlighted", () => {
    mount();
    open();
    const dialog = container?.querySelector(".confirm-dialog");
    expect(dialog?.getAttribute("role")).toBe("alertdialog");
    expect(container?.querySelector("#confirm-title")?.textContent).toBe("Unsaved changes");
    expect(container?.querySelector("#confirm-message")?.textContent).toBe("Save before closing?");
    const buttons = [...(container?.querySelectorAll(".confirm-dialog-actions button") ?? [])];
    expect(buttons.map((item) => item.textContent)).toEqual(["Save", "Discard", "Cancel"]);
    expect(buttons[2].classList.contains("primary")).toBe(true);
  });

  it("uses the warning icon for destructive prompts and question otherwise", () => {
    mount();
    open("warning");
    const icon = container?.querySelector(".confirm-dialog-icon");
    expect(icon?.classList.contains("warning")).toBe(true);
    expect(icon?.querySelector("svg")).not.toBeNull();

    act(() => confirmStore.cancel());
    open("question");
    expect(container?.querySelector(".confirm-dialog-icon")?.classList.contains("question")).toBe(
      true,
    );
  });

  it("resolves with the clicked label and closes the dialog", async () => {
    mount();
    let pending: Promise<string> = Promise.resolve("");
    act(() => {
      pending = confirmStore.ask({
        title: "Quit",
        message: "Leave?",
        buttons: ["Quit", "Cancel"],
        defaultButton: "Cancel",
        tone: "question",
      });
    });
    click("Quit");
    await expect(pending).resolves.toBe("Quit");
    expect(container?.querySelector(".confirm-dialog")).toBeNull();
  });

  it("activates the default button when Enter is pressed on the dialog", async () => {
    mount();
    let pending: Promise<string> = Promise.resolve("");
    act(() => {
      pending = confirmStore.ask({
        title: "Quit",
        message: "Leave?",
        buttons: ["Quit", "Cancel"],
        defaultButton: "Quit",
        tone: "question",
      });
    });
    const dialog = container?.querySelector(".confirm-dialog") as HTMLDivElement;
    act(() => {
      dialog.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    await expect(pending).resolves.toBe("Quit");
    expect(container?.querySelector(".confirm-dialog")).toBeNull();
  });

  it("treats Escape as the cancel button even when focus is outside the dialog", async () => {
    mount();
    let pending: Promise<string> = Promise.resolve("");
    act(() => {
      pending = confirmStore.ask({
        title: "Quit",
        message: "Leave?",
        buttons: ["Quit", "Cancel"],
        defaultButton: "Quit",
        tone: "question",
      });
    });
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    await expect(pending).resolves.toBe("Cancel");
    expect(container?.querySelector(".confirm-dialog")).toBeNull();
  });
});
