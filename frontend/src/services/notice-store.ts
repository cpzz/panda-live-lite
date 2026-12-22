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
const HISTORY_STORAGE_KEY = "panda.notice-history";

function parseNoticeHistory(raw: string | null): NoticeEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is NoticeEntry => {
        if (typeof item !== "object" || item === null) return false;
        const entry = item as Partial<NoticeEntry>;
        return (
          typeof entry.id === "number" &&
          typeof entry.message === "string" &&
          (entry.kind === "info" || entry.kind === "error") &&
          typeof entry.at === "number" &&
          (entry.level === "low" || entry.level === "medium" || entry.level === "high")
        );
      })
      .slice(0, MAX_NOTICES);
  } catch {
    return [];
  }
}

export class NoticeStore {
  private state: NoticeState = { toasts: [], notices: [] };
  private readonly listeners = new Set<(state: NoticeState) => void>();
  private seq = 0;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private storage?: Storage;

  readonly getState = (): NoticeState => this.state;

  readonly subscribe = (listener: (state: NoticeState) => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Restore persisted history and enable write-through on subsequent changes. */
  load(storage?: Storage): void {
    const target = storage ?? (typeof window === "undefined" ? undefined : window.localStorage);
    if (!target) return;
    this.storage = target;
    let entries: NoticeEntry[] = [];
    try {
      entries = parseNoticeHistory(target.getItem(HISTORY_STORAGE_KEY));
    } catch {
      // Storage may be unavailable; keep the in-memory history.
    }
    this.state = { toasts: this.state.toasts, notices: entries };
    for (const entry of entries) this.seq = Math.max(this.seq, entry.id);
    this.emit();
  }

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
    if (patch.notices) this.persist();
    this.emit();
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(this.state.notices));
    } catch {
      // Persistence is best-effort; in-memory state stays authoritative.
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.state);
  }
}

/** Select the complete text of a notice cell, including text hidden by ellipsis. */
export function selectNoticeMessage(element: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
}

export const noticeStore = new NoticeStore();
