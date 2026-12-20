import { t } from "../i18n";
import { copyText } from "../utils/clipboard";

const COPY_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path></svg>';
const CHECK_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path></svg>';

const BUTTON_CLASS = "preview-copy";
const INLINE_CLASS = "copy-button-inline";
const FEEDBACK_MS = 1200;

export interface CopyButtonOptions {
  /** Use the inline variant for editor node headers. */
  inline?: boolean;
  /** Accessible label and tooltip; defaults to "Copy code". */
  label?: string;
}

/** Create a hover copy button that reports success with a check icon. */
export function createCopyButton(
  getText: () => string | null,
  options: CopyButtonOptions = {},
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = options.inline ? `${BUTTON_CLASS} ${INLINE_CLASS}` : BUTTON_CLASS;
  const label = options.label ?? t("复制代码");
  button.setAttribute("aria-label", label);
  button.title = label;
  button.innerHTML = COPY_ICON;

  let resetTimer: number | null = null;
  const reset = (): void => {
    button.innerHTML = COPY_ICON;
    button.classList.remove("copied");
    button.title = label;
  };

  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const text = getText();
    if (text === null) return;
    void copyText(text).then((copied) => {
      if (!copied) {
        button.title = t("复制失败");
        return;
      }
      button.innerHTML = CHECK_ICON;
      button.classList.add("copied");
      button.title = t("已复制");
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(reset, FEEDBACK_MS);
    });
  });

  return button;
}

/** Drop all copy buttons managed by this module from a subtree. */
export function removeCopyButtons(root: ParentNode): void {
  for (const existing of [...root.querySelectorAll(`.${BUTTON_CLASS}`)]) existing.remove();
}

/** Attach one copy button to a host, replacing any button already attached. */
export function attachCopyButton(
  host: HTMLElement,
  getText: () => string | null,
  options: CopyButtonOptions = {},
): HTMLButtonElement {
  for (const child of [...host.children]) {
    if (child instanceof HTMLElement && child.classList.contains(BUTTON_CLASS)) child.remove();
  }
  const button = createCopyButton(getText, options);
  host.append(button);
  return button;
}

/**
 * Attach copy buttons to plain code fences and to rendered fences that keep
 * their original source in `data-copy-source` (diagrams, SVG and live HTML).
 */
export function attachCopyButtons(root: ParentNode): void {
  for (const pre of [...root.querySelectorAll("pre")]) {
    const code = pre.querySelector("code");
    if (!code) continue;
    let wrapper = pre.parentElement;
    if (!wrapper || !wrapper.classList.contains("code-block")) {
      wrapper = document.createElement("div");
      wrapper.className = "code-block";
      pre.replaceWith(wrapper);
      wrapper.append(pre);
    }
    attachCopyButton(wrapper, () => (code.innerText ?? code.textContent ?? "").replace(/\n$/, ""));
  }

  for (const block of [...root.querySelectorAll<HTMLElement>("[data-copy-source]")]) {
    attachCopyButton(block, () => block.dataset.copySource ?? null);
  }
}
