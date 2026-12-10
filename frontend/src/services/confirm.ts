/**
 * Promise-based store for the in-app confirmation dialog. The renderer owns
 * these dialogs so typography, icons and buttons match the rest of the UI;
 * native dialogs remain only for OS file pickers.
 */
export type ConfirmTone = "question" | "warning" | "info";

/** A single pending request; callers always resolve through `answer`. */
export interface ConfirmRequest {
  title: string;
  message: string;
  buttons: string[];
  defaultButton: string;
  tone: ConfirmTone;
  resolve(choice: string): void;
}

export type ConfirmRequestData = Omit<ConfirmRequest, "resolve">;

let pending: ConfirmRequest | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export const confirmStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getState(): ConfirmRequest | null {
    return pending;
  },

  /**
   * Open a dialog and resolve with the selected label. A second request while
   * one is open is answered with its cancel button so no dialog is lost or
   * stacked over another.
   */
  ask(request: ConfirmRequestData): Promise<string> {
    if (pending) {
      const cancel = pending.buttons[pending.buttons.length - 1] ?? "";
      return Promise.resolve(cancel);
    }
    return new Promise<string>((resolve) => {
      pending = { ...request, resolve };
      notify();
    });
  },

  /** Answer the open dialog; a stale answer is ignored. */
  answer(choice: string): void {
    const request = pending;
    pending = null;
    notify();
    request?.resolve(choice);
  },

  /** Answer with the last (cancel) button. */
  cancel(): void {
    if (!pending) return;
    this.answer(pending.buttons[pending.buttons.length - 1] ?? "");
  },
};
