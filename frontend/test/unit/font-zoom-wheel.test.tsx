import { act, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFontZoomWheel } from "../../src/app/useFontZoomWheel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

const SELECTORS = [".doc-surface"];

function Harness({ enabled, onStep }: { enabled: boolean; onStep(deltaY: number): void }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  useFontZoomWheel(rootRef, enabled, SELECTORS, onStep);
  return (
    <div ref={rootRef}>
      <div className="doc-surface">
        <span data-testid="inside">text</span>
      </div>
      <div className="toolbar">
        <span data-testid="outside">button</span>
      </div>
    </div>
  );
}

function mount(node: ReactNode): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
}

function wheel(target: Element, init: WheelEventInit): WheelEvent {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("useFontZoomWheel", () => {
  it("steps font size on Ctrl+wheel inside a document surface", () => {
    const onStep = vi.fn();
    mount(<Harness enabled onStep={onStep} />);
    const inside = container!.querySelector('[data-testid="inside"]')!;

    const event = wheel(inside, { ctrlKey: true, deltaY: -100 });
    expect(event.defaultPrevented).toBe(true);
    expect(onStep).toHaveBeenCalledWith(-100);
  });

  it("accepts the Meta key as well", () => {
    const onStep = vi.fn();
    mount(<Harness enabled onStep={onStep} />);
    const inside = container!.querySelector('[data-testid="inside"]')!;

    wheel(inside, { metaKey: true, deltaY: 100 });
    expect(onStep).toHaveBeenCalledWith(100);
  });

  it("ignores plain wheel events", () => {
    const onStep = vi.fn();
    mount(<Harness enabled onStep={onStep} />);
    const inside = container!.querySelector('[data-testid="inside"]')!;

    const event = wheel(inside, { deltaY: -100 });
    expect(event.defaultPrevented).toBe(false);
    expect(onStep).not.toHaveBeenCalled();
  });

  it("ignores events outside document surfaces so the app can still zoom", () => {
    const onStep = vi.fn();
    mount(<Harness enabled onStep={onStep} />);
    const outside = container!.querySelector('[data-testid="outside"]')!;

    const event = wheel(outside, { ctrlKey: true, deltaY: -100 });
    expect(event.defaultPrevented).toBe(false);
    expect(onStep).not.toHaveBeenCalled();
  });

  it("does nothing when disabled", () => {
    const onStep = vi.fn();
    mount(<Harness enabled={false} onStep={onStep} />);
    const inside = container!.querySelector('[data-testid="inside"]')!;

    const event = wheel(inside, { ctrlKey: true, deltaY: -100 });
    expect(event.defaultPrevented).toBe(false);
    expect(onStep).not.toHaveBeenCalled();
  });
});
