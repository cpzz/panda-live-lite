/**
 * Promise-based store for the in-app text-input dialog. Renaming and similar
 * single-field prompts stay inside the workbench so typography and buttons
 * match the rest of the UI; native dialogs remain only for OS file pickers.
 */
export interface PromptRequestData {
  title: string;
  label: string;
  initial: string;
  confirmText: string;
}

export interface PromptRequest extends PromptRequestData {
  resolve(value: string | null): void;
}

let pending: PromptRequest | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export const promptStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getState(): PromptRequest | null {
    return pending;
  },

  /** Open a prompt. A second request while one is open cancels with null. */
  ask(request: PromptRequestData): Promise<string | null> {
    if (pending) {
      pending.resolve(null);
      pending = null;
      notify();
    }
    return new Promise<string | null>((resolve) => {
      pending = { ...request, resolve };
      notify();
    });
  },

  /** Resolve the open prompt; a stale answer is ignored. */
  finish(value: string | null): void {
    const request = pending;
    pending = null;
    notify();
    request?.resolve(value);
  },
};
