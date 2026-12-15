import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoticeStore } from "../../src/services/notice-store";

describe("NoticeStore", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("writes a shown notice to both toast stack and history", () => {
    const store = new NoticeStore();
    store.showNotice("error", "open failed");
    const state = store.getState();
    expect(state.toasts).toHaveLength(1);
    expect(state.notices).toHaveLength(1);
    expect(state.notices[0]).toMatchObject({ kind: "error", message: "open failed", level: "high" });
  });

  it("records without a toast and marks info as low level", () => {
    const store = new NoticeStore();
    store.recordNotice("info", "synced");
    const state = store.getState();
    expect(state.toasts).toHaveLength(0);
    expect(state.notices).toHaveLength(1);
    expect(state.notices[0]).toMatchObject({ kind: "info", message: "synced", level: "low" });
  });

  it("keeps at most three toasts and newest-first history", () => {
    const store = new NoticeStore();
    for (let i = 1; i <= 4; i += 1) store.showNotice("info", `msg-${i}`);
    const state = store.getState();
    expect(state.toasts.map((item) => item.message)).toEqual(["msg-4", "msg-3", "msg-2"]);
    expect(state.notices.map((item) => item.message)).toEqual(["msg-4", "msg-3", "msg-2", "msg-1"]);
  });

  it("caps history at 200 entries", () => {
    const store = new NoticeStore();
    for (let i = 0; i < 205; i += 1) store.recordNotice("info", `m${i}`);
    expect(store.getState().notices).toHaveLength(200);
    expect(store.getState().notices[0]?.message).toBe("m204");
  });

  it("dismisses a toast after three seconds but keeps it in history", () => {
    const store = new NoticeStore();
    store.showNotice("error", "boom");
    vi.advanceTimersByTime(3000);
    expect(store.getState().toasts).toHaveLength(0);
    expect(store.getState().notices).toHaveLength(1);
  });

  it("dismisses a toast manually before the timer fires", () => {
    const store = new NoticeStore();
    store.showNotice("info", "hi");
    const id = store.getState().toasts[0]!.id;
    store.dismissToast(id);
    vi.advanceTimersByTime(3000);
    expect(store.getState().toasts).toHaveLength(0);
    expect(store.getState().notices).toHaveLength(1);
  });

  it("clears history and removes a single notice", () => {
    const store = new NoticeStore();
    store.recordNotice("info", "a");
    store.recordNotice("error", "b");
    const [newest, oldest] = store.getState().notices;
    expect(newest?.message).toBe("b");
    store.removeNotice(oldest!.id);
    expect(store.getState().notices.map((item) => item.message)).toEqual(["b"]);
    store.clearNotices();
    expect(store.getState().notices).toHaveLength(0);
  });

  it("notifies subscribers on each commit and unsubscribes cleanly", () => {
    const store = new NoticeStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.recordNotice("info", "x");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.recordNotice("info", "y");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
