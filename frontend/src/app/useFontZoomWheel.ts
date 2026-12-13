import { useEffect, useRef, type RefObject } from "react";

/**
 * Ctrl/Cmd+wheel over a document surface enlarges or shrinks its text instead
 * of letting the event bubble to the WebView and zoom the entire application.
 * Events outside the given selectors are left untouched.
 */
export function useFontZoomWheel(
  rootRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  selectors: readonly string[],
  onStep: (deltaY: number) => void,
): void {
  const stepRef = useRef(onStep);
  stepRef.current = onStep;
  const selectorsRef = useRef(selectors);
  selectorsRef.current = selectors;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !enabled) return;
    const onWheel = (event: WheelEvent): void => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!selectorsRef.current.some((selector) => target.closest(selector) !== null)) return;
      event.preventDefault();
      stepRef.current(event.deltaY);
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, [rootRef, enabled]);
}
