/** In-process notification store: transient toasts plus a session notice history. */

export type NoticeKind = "info" | "error";
export type NoticeLevel = "low" | "medium" | "high";

export interface NoticeEntry {
  id: number;
  kind: NoticeKind;
  message: string;
  /** Creation time in milliseconds. */
  at: number;
  level: NoticeLevel;
}

export interface NoticeState {
  /** Bottom-right bubbles: at most 3, auto-dismissed after 3 seconds. */
  toasts: NoticeEntry[];
  /** Session notice history, newest first, at most 200 entries. */
  notices: NoticeEntry[];
}

const MAX_TOASTS = 3;
const MAX_NOTICES = 200;
const TOAST_TTL_MS = 3000;

export class NoticeStore {
  private state: NoticeState = { toasts: [], notices: [] };
  private readonly listeners = new Set<(state: NoticeState) => void>();
  private seq = 0;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  readonly getState = (): NoticeState => this.state;

  readonly subscribe = (listener: (state: NoticeState) => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Emit a transient toast and write it to history. */
  showNotice(kind: NoticeKind, message: string): void {
    this.notify(kind, message, true);
  }

  /** Write to history only, without a toast. */
  recordNotice(kind: NoticeKind, message: string): void {
    this.notify(kind, message, false);
  }

  dismissToast(id: number): void {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    if (!this.state.toasts.some((toast) => toast.id === id)) return;
    this.commit({ toasts: this.state.toasts.filter((toast) => toast.id !== id) });
  }

  clearNotices(): void {
    this.commit({ notices: [] });
  }

  removeNotice(id: number): void {
    this.commit({ notices: this.state.notices.filter((entry) => entry.id !== id) });
  }

  private notify(kind: NoticeKind, message: string, toast: boolean): void {
    const entry: NoticeEntry = {
      id: (this.seq += 1),
      kind,
      message,
      at: Date.now(),
      level: kind === "error" ? "high" : "low",
    };
    const notices = [entry, ...this.state.notices].slice(0, MAX_NOTICES);
    if (!toast) {
      this.commit({ notices });
      return;
    }
    const toasts = [entry, ...this.state.toasts].slice(0, MAX_TOASTS);
    this.commit({ toasts, notices });
    for (const [id, timer] of this.timers) {
      if (!toasts.some((item) => item.id === id)) {
        clearTimeout(timer);
        this.timers.delete(id);
      }
    }
    this.timers.set(
      entry.id,
      setTimeout(() => this.dismissToast(entry.id), TOAST_TTL_MS),
    );
  }

  private commit(patch: Partial<NoticeState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }
}

export const noticeStore = new NoticeStore();
