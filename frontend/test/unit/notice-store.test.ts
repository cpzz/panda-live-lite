import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoticeStore, selectNoticeMessage } from "../../src/services/notice-store";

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

describe("NoticeStore persistence", () => {
  const key = "panda.notice-history";

  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());

  it("restores history on reload and continues the id sequence without restoring toasts", () => {
    const first = new NoticeStore();
    first.load();
    first.recordNotice("info", "exported A");
    first.showNotice("error", "failed B");

    const persisted = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    expect(persisted.map((entry: { message: string }) => entry.message)).toEqual([
      "failed B",
      "exported A",
    ]);

    const second = new NoticeStore();
    second.load();
    expect(second.getState().notices.map((entry) => entry.message)).toEqual([
      "failed B",
      "exported A",
    ]);
    expect(second.getState().toasts).toEqual([]);
    second.recordNotice("info", "next");
    expect(second.getState().notices[0]?.id).toBe(3);
  });

  it("persists single removal and clear all", () => {
    const store = new NoticeStore();
    store.load();
    store.recordNotice("info", "a");
    store.recordNotice("error", "b");
    const oldest = store.getState().notices[1]!;
    store.removeNotice(oldest.id);
    expect(JSON.parse(window.localStorage.getItem(key) ?? "[]")).toHaveLength(1);
    store.clearNotices();
    expect(window.localStorage.getItem(key)).toBe("[]");
  });

  it("ignores corrupted or invalid persisted history", () => {
    window.localStorage.setItem(key, "{broken");
    const store = new NoticeStore();
    store.load();
    expect(store.getState().notices).toEqual([]);

    window.localStorage.setItem(key, JSON.stringify([{ id: 1, message: "valid" }, null, 5]));
    const restored = new NoticeStore();
    restored.load();
    expect(restored.getState().notices).toEqual([]);
  });
});

describe("selectNoticeMessage", () => {
  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    document.body.innerHTML = "";
  });

  it("selects the full message text, including content clipped by ellipsis", () => {
    const message = "已导出 PDF: C:\\Users\\naonao\\Downloads\\RDMA_RoCEv2_ECN_PFC_Workshop.pdf";
    const cell = document.createElement("span");
    cell.className = "notice-message";
    cell.textContent = message;
    document.body.appendChild(cell);

    selectNoticeMessage(cell);

    const selection = window.getSelection();
    expect(selection?.toString()).toBe(message);
    expect(selection?.rangeCount).toBe(1);
    expect(selection?.getRangeAt(0).startContainer).toBe(cell);
    expect(selection?.getRangeAt(0).endContainer).toBe(cell);
  });

  it("replaces an existing selection instead of extending it", () => {
    const first = document.createElement("span");
    first.textContent = "first notice";
    const second = document.createElement("span");
    second.textContent = "second notice";
    document.body.append(first, second);

    selectNoticeMessage(first);
    selectNoticeMessage(second);

    expect(window.getSelection()?.toString()).toBe("second notice");
  });
});
