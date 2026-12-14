import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { t } from "../i18n";
import { promptStore } from "../services/prompt";
import { Icon } from "./icons";

/** In-app single-line text prompt driven by `promptStore`. */
export function PromptDialog() {
  const request = useSyncExternalStore(promptStore.subscribe, promptStore.getState);
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!request) return;
    setValue(request.initial);
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [request]);

  if (!request) return null;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLFormElement>): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    promptStore.finish(null);
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const trimmed = value.trim();
    promptStore.finish(trimmed || null);
  };

  return (
    <div className="dialog-backdrop" role="presentation" onClick={() => promptStore.finish(null)}>
      <form
        className="dialog prompt-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="prompt-title"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
        onSubmit={submit}
      >
        <header className="dialog-header">
          <div className="dialog-heading">
            <Icon name="pencil" size={16} className="dialog-heading-icon" />
            <h2 id="prompt-title" className="dialog-title">{request.title}</h2>
          </div>
          <button
            type="button"
            className="icon-button dialog-close"
            aria-label={t("关闭")}
            title={t("关闭")}
            onClick={() => promptStore.finish(null)}
          >
            <Icon name="close" size={15} />
          </button>
        </header>
        <div className="dialog-body new-document-body">
          <div className="settings-field new-document-field">
            <span>{request.label}</span>
            <input
              ref={inputRef}
              className="new-document-input"
              aria-label={request.label}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              autoComplete="off"
            />
          </div>
        </div>
        <footer className="dialog-footer">
          <button type="button" className="dialog-button" onClick={() => promptStore.finish(null)}>
            {t("取消")}
          </button>
          <button type="submit" className="dialog-button primary">
            {request.confirmText}
          </button>
        </footer>
      </form>
    </div>
  );
}
