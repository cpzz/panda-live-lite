import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startResizeDrag } from "../../src/utils/resize-drag";

describe("startResizeDrag", () => {
  let splitter: HTMLDivElement;
  let captureMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    splitter = document.createElement("div");
    splitter.className = "resizer sidebar-resizer";
    document.body.append(splitter);
    captureMock = vi.fn();
    splitter.setPointerCapture = captureMock as (pointerId: number) => void;
  });

  afterEach(() => {
    splitter.remove();
    document.body.classList.remove("resizing");
  });

  it("captures the pointer, forwards moves, and cleans up on pointerup", () => {
    const onMove = vi.fn();
    const onEnd = vi.fn();
    startResizeDrag(splitter, 7, { onMove, onEnd });

    expect(captureMock).toHaveBeenCalledWith(7);
    expect(document.body.classList.contains("resizing")).toBe(true);

    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 320 }));
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove.mock.calls[0]![0].clientX).toBe(320);

    window.dispatchEvent(new PointerEvent("pointerup"));
    expect(document.body.classList.contains("resizing")).toBe(false);
    expect(onEnd).toHaveBeenCalledTimes(1);

    // Listeners are removed; stray moves after pointerup are ignored.
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 400 }));
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("cleans up on pointercancel so the drag never gets stuck", () => {
    const onEnd = vi.fn();
    startResizeDrag(splitter, 1, { onMove: vi.fn(), onEnd });

    window.dispatchEvent(new PointerEvent("pointercancel"));
    expect(document.body.classList.contains("resizing")).toBe(false);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("cleans up on lostpointercapture and is idempotent", () => {
    const onEnd = vi.fn();
    startResizeDrag(splitter, 1, { onMove: vi.fn(), onEnd });

    splitter.dispatchEvent(new Event("lostpointercapture"));
    window.dispatchEvent(new PointerEvent("pointerup"));
    expect(document.body.classList.contains("resizing")).toBe(false);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("still forwards moves when pointer capture is unavailable", () => {
    splitter.setPointerCapture = vi.fn(() => {
      throw new Error("capture unavailable");
    });
    const onMove = vi.fn();
    const onEnd = vi.fn();
    startResizeDrag(splitter, 1, { onMove, onEnd });

    expect(document.body.classList.contains("resizing")).toBe(true);
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 260 }));
    expect(onMove).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new PointerEvent("pointerup"));
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(document.body.classList.contains("resizing")).toBe(false);
  });
});
