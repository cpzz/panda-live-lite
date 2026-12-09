import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import { EditorView, type Panel, type ViewUpdate } from "@codemirror/view";
import { StateEffect, StateField } from "@codemirror/state";
import { t } from "../i18n";
import { findIconSvg } from "../shared/find-icons";

/** Keeps the replace row state per editor state, including saved tab states. */
export const setReplaceVisible = StateEffect.define<boolean>();

export const replaceVisibleField = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setReplaceVisible)) return effect.value;
    }
    return value;
  },
});

interface OpenRequest {
  id: number;
  selectedText: string;
  replace: boolean;
}

const setOpenRequest = StateEffect.define<OpenRequest>();

/** Carries the shortcut request to a panel that may be created by the same dispatch. */
export const openRequestField = StateField.define<OpenRequest | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setOpenRequest)) return effect.value;
    }
    return value;
  },
});

let nextRequestId = 0;

interface Field {
  wrap: HTMLElement;
  input: HTMLInputElement;
  clear: HTMLButtonElement;
}

function iconButton(name: string, icon: string, label: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = `cm-search-button cm-search-${name}`;
  element.innerHTML = icon;
  element.title = label;
  element.setAttribute("aria-label", label);
  element.addEventListener("click", onClick);
  return element;
}

function iconToggle(
  name: string,
  icon: string,
  label: string,
  active: boolean,
  onClick: () => void,
): HTMLButtonElement {
  const element = iconButton(name, icon, label, onClick);
  element.setAttribute("aria-pressed", String(active));
  element.classList.toggle("active", active);
  return element;
}

/**
 * VS Code style floating find widget. The panel is absolutely positioned by
 * CSS, so it overlays the editor corner instead of consuming a document row.
 */
export class SearchPanel implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;
  private readonly searchField: Field;
  private readonly replaceField: Field;
  private readonly replaceRow: HTMLElement;
  private readonly toggleReplace: HTMLButtonElement;
  private readonly count: HTMLElement;
  private readonly caseToggle: HTMLButtonElement;
  private readonly wordToggle: HTMLButtonElement;
  private readonly regexToggle: HTMLButtonElement;
  private readonly prevButton: HTMLButtonElement;
  private readonly nextButton: HTMLButtonElement;
  private query: SearchQuery;
  private lastRequestId = 0;

  constructor(private readonly view: EditorView) {
    this.query = getSearchQuery(view.state);
    this.dom = document.createElement("div");
    this.dom.className = "cm-panda-search";

    const findRow = document.createElement("div");
    findRow.className = "cm-search-row cm-find-row";
    this.toggleReplace = iconButton(
      "toggle-replace",
      findIconSvg("chevronRight"),
      t("切换替换栏"),
      () => {
        const visible = !view.state.field(replaceVisibleField);
        view.dispatch({ effects: setReplaceVisible.of(visible) });
        this.syncReplaceRow();
        if (visible) this.replaceField.input.focus();
      },
    );
    this.searchField = this.buildField(t("查找"), "search", true);
    this.count = document.createElement("span");
    this.count.className = "cm-search-count";
    this.count.setAttribute("aria-live", "polite");
    this.caseToggle = iconToggle(
      "case",
      findIconSvg("caseSensitive"),
      t("区分大小写"),
      this.query.caseSensitive,
      () => this.commit({ caseSensitive: !this.query.caseSensitive }),
    );
    this.wordToggle = iconToggle(
      "word",
      findIconSvg("wholeWord"),
      t("全词"),
      this.query.wholeWord,
      () => this.commit({ wholeWord: !this.query.wholeWord }),
    );
    this.regexToggle = iconToggle(
      "regex",
      findIconSvg("regex"),
      t("正则"),
      this.query.regexp,
      () => this.commit({ regexp: !this.query.regexp }),
    );
    this.prevButton = iconButton("previous", findIconSvg("previous"), t("上一个"), () => findPrevious(view));
    this.nextButton = iconButton("next", findIconSvg("next"), t("下一个"), () => findNext(view));
    const close = iconButton("close", findIconSvg("close"), t("关闭"), () => {
      closeSearchPanel(view);
      view.focus();
    });
    findRow.append(
      this.toggleReplace,
      this.searchField.wrap,
      this.count,
      this.caseToggle,
      this.wordToggle,
      this.regexToggle,
      this.prevButton,
      this.nextButton,
      close,
    );

    this.replaceRow = document.createElement("div");
    this.replaceRow.className = "cm-search-row cm-replace-row";
    this.replaceField = this.buildField(t("替换"), "replace", false);
    if (view.state.readOnly) {
      this.toggleReplace.disabled = true;
      this.toggleReplace.title = t("当前文档只读");
    } else {
      this.replaceRow.append(
        this.replaceField.wrap,
        iconButton("replace", findIconSvg("replace"), t("替换"), () => replaceNext(view)),
        iconButton("replace-all", findIconSvg("replaceAll"), t("全部替换"), () => replaceAll(view)),
      );
    }
    this.dom.append(findRow, this.replaceRow);
    this.dom.addEventListener("keydown", (event) => this.onKeyDown(event));
    this.syncReplaceRow();
    this.setQuery(this.query);
  }

  private buildField(placeholder: string, name: "search" | "replace", main: boolean): Field {
    const wrap = document.createElement("div");
    wrap.className = "cm-search-field";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "cm-search-input";
    input.placeholder = placeholder;
    input.setAttribute("aria-label", placeholder);
    input.autocomplete = "off";
    input.spellcheck = false;
    input.name = name;
    if (main) input.setAttribute("main-field", "true");
    const clear = iconButton("clear", findIconSvg("close", 12), t("清除"), () => {
      input.value = "";
      input.focus();
      this.commit(name === "search" ? { search: "" } : { replace: "" });
    });
    clear.classList.add("cm-search-clear");
    input.addEventListener("input", () => {
      this.commit(name === "search" ? { search: input.value } : { replace: input.value });
    });
    wrap.append(input, clear);
    return { wrap, input, clear };
  }

  private commit(change: Partial<{
    search: string;
    replace: string;
    caseSensitive: boolean;
    wholeWord: boolean;
    regexp: boolean;
  }>): void {
    const next = new SearchQuery({
      search: this.searchField.input.value,
      replace: this.replaceField.input.value,
      caseSensitive: this.query.caseSensitive,
      wholeWord: this.query.wholeWord,
      regexp: this.query.regexp,
      ...change,
    });
    if (next.eq(this.query)) return;
    this.query = next;
    this.view.dispatch({ effects: setSearchQuery.of(next) });
    this.updateCount();
  }

  private syncReplaceRow(): void {
    const visible = this.view.state.field(replaceVisibleField) && !this.view.state.readOnly;
    this.replaceRow.hidden = !visible;
    this.toggleReplace.classList.toggle("expanded", visible);
    this.toggleReplace.innerHTML = findIconSvg(visible ? "chevronDown" : "chevronRight");
  }

  private setQuery(query: SearchQuery): void {
    this.query = query;
    if (this.searchField.input.value !== query.search) this.searchField.input.value = query.search;
    if (this.replaceField.input.value !== query.replace) this.replaceField.input.value = query.replace;
    for (const [element, active] of [
      [this.caseToggle, query.caseSensitive],
      [this.wordToggle, query.wholeWord],
      [this.regexToggle, query.regexp],
    ] as const) {
      element.setAttribute("aria-pressed", String(active));
      element.classList.toggle("active", active);
    }
    this.updateCount();
  }

  private updateCount(): void {
    const state = this.view.state;
    const query = this.query;
    const hasQuery = Boolean(query.valid && query.search);
    this.searchField.wrap.classList.toggle("has-query", hasQuery);
    this.searchField.clear.disabled = !hasQuery;
    this.replaceField.clear.disabled = !this.replaceField.input.value;
    if (!hasQuery) {
      this.count.textContent = "";
      this.prevButton.disabled = true;
      this.nextButton.disabled = true;
      return;
    }
    let total = 0;
    let active = 0;
    const head = state.selection.main.head;
    const cursor = query.getCursor(state);
    for (let next = cursor.next(); !next.done && total < 9999; next = cursor.next()) {
      total += 1;
      if (next.value.from <= head) active = total;
    }
    this.count.textContent = total ? `${active || 1}/${total}` : "0/0";
    const disabled = total === 0;
    this.prevButton.disabled = disabled;
    this.nextButton.disabled = disabled;
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSearchPanel(this.view);
      this.view.focus();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (event.target === this.searchField.input) {
        if (event.shiftKey) findPrevious(this.view);
        else findNext(this.view);
      } else if (event.target === this.replaceField.input && !this.view.state.readOnly) {
        replaceNext(this.view);
      }
    }
  }

  /**
   * Focus the field that matches the shortcut: Ctrl+F -> search, Ctrl+H ->
   * replace only when the selection was copied into the search field.
   */
  private applyRequest(request: OpenRequest | null): void {
    if (!request || request.id === this.lastRequestId) return;
    this.lastRequestId = request.id;
    this.syncReplaceRow();
    const focusReplace = request.replace && !this.replaceRow.hidden && Boolean(request.selectedText);
    if (focusReplace) {
      this.replaceField.input.focus();
    } else {
      this.searchField.input.focus();
      this.searchField.input.select();
    }
  }

  mount(): void {
    const request = this.view.state.field(openRequestField);
    if (request && request.id !== this.lastRequestId) this.applyRequest(request);
    else this.searchField.input.select();
  }

  update(update: ViewUpdate): void {
    this.syncReplaceRow();
    let changed = false;
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        if (effect.is(setSearchQuery) && !effect.value.eq(this.query)) {
          this.setQuery(effect.value);
          changed = true;
        }
      }
    }
    if (!changed) this.updateCount();
    this.applyRequest(update.state.field(openRequestField));
  }
}

/** Panel factory for `search({ createPanel })`. */
export function createSearchPanel(view: EditorView): Panel {
  return new SearchPanel(view);
}

/** Open find (Ctrl+F) or find with replace (Ctrl+H). */
export function openSearch(view: EditorView, replace = false): void {
  const selection = view.state.selection.main;
  const selectedText = selection.empty ? "" : view.state.sliceDoc(selection.from, selection.to);
  const current = getSearchQuery(view.state);
  let queryEffects: StateEffect<unknown>[] = [];
  if (selectedText) {
    const next = new SearchQuery({
      search: selectedText,
      replace: current.replace,
      caseSensitive: current.caseSensitive,
      wholeWord: current.wholeWord,
      regexp: current.regexp,
      literal: current.literal,
    });
    if (!next.eq(current)) queryEffects = [setSearchQuery.of(next)];
  }
  view.dispatch({
    effects: [
      ...queryEffects,
      setReplaceVisible.of(replace),
      setOpenRequest.of({ id: ++nextRequestId, selectedText, replace }),
    ],
  });
  openSearchPanel(view);
}
