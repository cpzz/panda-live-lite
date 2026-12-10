import { useEffect, useRef, useSyncExternalStore } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { confirmStore } from "../services/confirm";
import { Icon, type IconName } from "./icons";

const TONE_ICON: Record<"question" | "warning" | "info", IconName> = {
  question: "circle-help",
  warning: "triangle-alert",
  info: "info",
};

/**
 * In-app confirmation dialog driven by `confirmStore`. It replaces native
 * message boxes for every in-workbench prompt so font sizes and semantic icons
 * are consistent and readable. Enter activates the default button; Escape and
 * backdrop clicks select the last (cancel) button.
 */
export function ConfirmDialog() {
  const request = useSyncExternalStore(confirmStore.subscribe, confirmStore.getState);
  const dialogRef = useRef<HTMLDivElement>(null);

  const cancel = request?.buttons[request.buttons.length - 1] ?? "";
  const choose = (label: string): void => confirmStore.answer(label);

  useEffect(() => {
    if (!request) return;
    dialogRef.current?.focus();
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      confirmStore.cancel();
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [request]);

  if (!request) return null;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      choose(cancel);
      return;
    }
    // Only handle Enter when the dialog itself has focus; a focused button
    // already activates itself through the browser's native behavior.
    if (event.key === "Enter" && event.target === dialogRef.current) {
      event.preventDefault();
      event.stopPropagation();
      choose(request.defaultButton);
    }
  };

  return (
    <div className="dialog-backdrop confirm-backdrop" role="presentation" onClick={() => choose(cancel)}>
      <div
        ref={dialogRef}
        className="dialog confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="confirm-dialog-body">
          <span className={`confirm-dialog-icon ${request.tone}`} aria-hidden="true">
            <Icon name={TONE_ICON[request.tone]} size={22} />
          </span>
          <div className="confirm-dialog-copy">
            <h2 id="confirm-title" className="confirm-dialog-title">{request.title}</h2>
            <p id="confirm-message" className="confirm-dialog-message">{request.message}</p>
          </div>
        </div>
        <div className="confirm-dialog-actions">
          {request.buttons.map((label) => (
            <button
              key={label}
              type="button"
              className={`dialog-button${label === request.defaultButton ? " primary" : ""}`}
              onClick={() => choose(label)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
