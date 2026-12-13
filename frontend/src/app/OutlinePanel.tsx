import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { OutlineItem, OutlineSymbol } from "../formats/outline";
import { t } from "../i18n";
import { Icon, OutlineSymbolIcon } from "./icons";

interface OutlinePanelProps {
  items: OutlineItem[];
  onSelect(item: OutlineItem): void;
}

/** Sidebar outline: grouped by syntax type, collapsible, keyboard navigable. */
export function OutlinePanel({ items, onSelect }: OutlinePanelProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<OutlineSymbol>>(
    () => new Set<OutlineSymbol>(),
  );
  const groupsRef = useRef<HTMLDivElement>(null);
  const baseLevel = items.length > 0 ? Math.min(...items.map((item) => item.level)) : 1;

  // Heading-only documents keep source order; structured documents group by
  // syntax type so every item sits under its category header.
  const isHeadingTree =
    items.length > 0 && items.every((item) => item.symbol === "标题" || item.symbol === "图标题");
  const groups = useMemo<Array<[OutlineSymbol, OutlineItem[]]> | null>(() => {
    if (items.length === 0 || isHeadingTree) return null;
    const map = new Map<OutlineSymbol, OutlineItem[]>();
    for (const item of items) {
      const list = map.get(item.symbol);
      if (list) list.push(item);
      else map.set(item.symbol, [item]);
    }
    return [...map.entries()];
  }, [items, isHeadingTree]);

  const toggleGroup = (symbol: OutlineSymbol): void => {
    setCollapsedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(symbol)) next.delete(symbol);
      else next.add(symbol);
      return next;
    });
  };

  const locateGroup = (symbol: OutlineSymbol): void => {
    setCollapsedGroups((current) => {
      if (!current.has(symbol)) return current;
      const next = new Set(current);
      next.delete(symbol);
      return next;
    });
    requestAnimationFrame(() => {
      const scroller = groupsRef.current;
      if (!scroller) return;
      const section = [...scroller.querySelectorAll<HTMLElement>(".outline-group")].find(
        (element) => element.dataset.symbol === symbol,
      );
      if (!section) return;
      const top =
        section.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop;
      scroller.scrollTo({ top: Math.max(0, top) });
    });
  };

  // Arrow keys move through items without Enter. Selection jumps focus to the
  // editor, so focus is returned to the item to keep keyboard browsing going.
  const moveSelection = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(".outline-item")];
    if (buttons.length === 0) return;
    const target = event.target;
    const itemElement =
      target instanceof HTMLElement ? target.closest<HTMLButtonElement>(".outline-item") : null;
    const current = itemElement ? buttons.indexOf(itemElement) : -1;
    const step = event.key === "ArrowDown" ? 1 : -1;
    const index = current < 0 ? (step === 1 ? 0 : buttons.length - 1) : current + step;
    const next = buttons[Math.min(Math.max(index, 0), buttons.length - 1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.click();
    requestAnimationFrame(() => next.focus());
  };

  const renderItem = (item: OutlineItem, indentByLevel: boolean) => (
    <li key={`${item.index}-${item.line}`}>
      <button
        type="button"
        className="outline-item"
        style={
          indentByLevel
            ? { paddingLeft: `${8 + Math.min(4, item.level - baseLevel) * 12}px` }
            : undefined
        }
        title={t("第 {0} 行", item.line)}
        onClick={(event) => {
          const button = event.currentTarget;
          onSelect(item);
          requestAnimationFrame(() => button.focus());
        }}
      >
        <OutlineSymbolIcon symbol={item.symbol} className="outline-item-icon" />
        <span className="outline-item-text">{item.text || t("（无标题）")}</span>
      </button>
    </li>
  );

  const renderList = (list: OutlineItem[], indentByLevel: boolean) => (
    <ul className="outline-list">{list.map((item) => renderItem(item, indentByLevel))}</ul>
  );

  return (
    <section className="outline-panel" aria-label={t("文档大纲")} onKeyDown={moveSelection}>
      {groups && (
        <div className="outline-toolbar">
          <select
            className="outline-group-select"
            aria-label={t("定位分类")}
            title={groups.map(([symbol]) => t(symbol)).join("\n")}
            value=""
            onChange={(event) => {
              if (event.target.value) locateGroup(event.target.value as OutlineSymbol);
            }}
          >
            <option value="">{`${t("分类")} (${groups.length})`}</option>
            {groups.map(([symbol, list]) => (
              <option key={symbol} value={symbol}>
                {`${t(symbol)} (${list.length})`}
              </option>
            ))}
          </select>
        </div>
      )}
      {items.length > 0 ? (
        groups ? (
          <div className="outline-groups" ref={groupsRef}>
            {groups.map(([symbol, list]) => {
              const isCollapsed = collapsedGroups.has(symbol);
              return (
                <section
                  className="outline-group"
                  key={symbol}
                  data-symbol={symbol}
                  aria-label={t(symbol)}
                >
                  <button
                    type="button"
                    className="outline-group-header"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroup(symbol)}
                  >
                    <Icon
                      name={isCollapsed ? "chevron-right" : "chevron-down"}
                      size={13}
                      className="outline-group-chevron"
                    />
                    <span className="outline-group-title">{t(symbol)}</span>
                    <span className="outline-group-count">{list.length}</span>
                  </button>
                  {!isCollapsed && renderList(list, false)}
                </section>
              );
            })}
          </div>
        ) : (
          renderList(items, true)
        )
      ) : (
        <p className="sidebar-empty">{t("当前文档没有大纲。")}</p>
      )}
    </section>
  );
}
