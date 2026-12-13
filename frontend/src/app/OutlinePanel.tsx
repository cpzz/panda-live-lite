import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { OutlineItem, OutlineSymbol } from "../formats/outline";
import { t } from "../i18n";
import { Icon, OutlineSymbolIcon } from "./icons";

interface OutlinePanelProps {
  items: OutlineItem[];
  onSelect(item: OutlineItem): void;
}

interface OutlineNode {
  item: OutlineItem;
  children: OutlineNode[];
}

/** Nest a flat, source-ordered outline by level. Level gaps attach to the
 * nearest shallower ancestor instead of creating empty tiers. */
export function buildOutlineTree(items: readonly OutlineItem[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  for (const item of items) {
    const node: OutlineNode = { item, children: [] };
    while (stack.length > 0 && stack[stack.length - 1]!.item.level >= item.level) stack.pop();
    if (stack.length === 0) roots.push(node);
    else stack[stack.length - 1]!.children.push(node);
    stack.push(node);
  }
  return roots;
}

function flattenTree(nodes: readonly OutlineNode[], collapsed: ReadonlySet<number>): OutlineNode[] {
  const result: OutlineNode[] = [];
  const walk = (list: readonly OutlineNode[]): void => {
    for (const node of list) {
      result.push(node);
      if (!collapsed.has(node.item.index)) walk(node.children);
    }
  };
  walk(nodes);
  return result;
}

/** Sidebar outline: source-ordered hierarchy with collapsible parent nodes. */
export function OutlinePanel({ items, onSelect }: OutlinePanelProps) {
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set<number>());
  const treeRef = useRef<HTMLDivElement>(null);
  const tree = useMemo(() => buildOutlineTree(items), [items]);
  const baseLevel = items.length > 0 ? Math.min(...items.map((item) => item.level)) : 1;
  const categories = useMemo(() => {
    const map = new Map<OutlineSymbol, number>();
    for (const item of items) map.set(item.symbol, (map.get(item.symbol) ?? 0) + 1);
    return [...map.entries()];
  }, [items]);
  const visible = useMemo(() => flattenTree(tree, collapsed), [tree, collapsed]);

  const toggleNode = (index: number): void => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const locateCategory = (symbol: OutlineSymbol): void => {
    const first = items.find((item) => item.symbol === symbol);
    if (!first) return;
    setCollapsed((previous) => {
      if (previous.size === 0) return previous;
      const next = new Set(previous);
      const walk = (nodes: readonly OutlineNode[], chain: number[]): boolean => {
        for (const node of nodes) {
          const path = [...chain, node.item.index];
          if (node.item.index === first.index) {
            for (const index of path.slice(0, -1)) next.delete(index);
            return true;
          }
          if (walk(node.children, path)) return true;
        }
        return false;
      };
      walk(tree, []);
      return next;
    });
    requestAnimationFrame(() => {
      const scroller = treeRef.current;
      if (!scroller) return;
      const button = [...scroller.querySelectorAll<HTMLElement>(".outline-item")].find(
        (element) => element.dataset.index === String(first.index),
      );
      if (!button) return;
      const top =
        button.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop;
      scroller.scrollTo({ top: Math.max(0, top - 4) });
      button.focus();
    });
  };

  // Arrow keys move through visible items without Enter. Selection jumps focus
  // to the editor, so focus is returned to the item to keep browsing going.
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

  const renderNode = (node: OutlineNode) => {
    const parent = node.children.length > 0;
    const isCollapsed = collapsed.has(node.item.index);
    return (
      <li key={node.item.index}>
        <div className="outline-node-row">
          {parent ? (
            <button
              type="button"
              className="outline-node-toggle"
              aria-label={isCollapsed ? t("展开") : t("折叠")}
              aria-expanded={!isCollapsed}
              title={isCollapsed ? t("展开") : t("折叠")}
              onClick={() => toggleNode(node.item.index)}
            >
              <Icon name={isCollapsed ? "chevron-right" : "chevron-down"} size={13} />
            </button>
          ) : (
            <span className="outline-node-spacer" aria-hidden="true" />
          )}
          <button
            type="button"
            className="outline-item"
            data-index={node.item.index}
            style={{ paddingLeft: `${8 + Math.min(4, node.item.level - baseLevel) * 12}px` }}
            title={t("第 {0} 行", node.item.line)}
            onClick={(event) => {
              const button = event.currentTarget;
              onSelect(node.item);
              requestAnimationFrame(() => button.focus());
            }}
          >
            <OutlineSymbolIcon symbol={node.item.symbol} className="outline-item-icon" />
            <span className="outline-item-text">{node.item.text || t("（无标题）")}</span>
          </button>
        </div>
      </li>
    );
  };

  return (
    <section className="outline-panel" aria-label={t("文档大纲")} onKeyDown={moveSelection}>
      {categories.length > 1 && (
        <div className="outline-toolbar">
          <select
            className="outline-group-select"
            aria-label={t("定位分类")}
            title={categories.map(([symbol]) => t(symbol)).join("\n")}
            value=""
            onChange={(event) => {
              if (event.target.value) locateCategory(event.target.value as OutlineSymbol);
            }}
          >
            <option value="">{`${t("分类")} (${categories.length})`}</option>
            {categories.map(([symbol, count]) => (
              <option key={symbol} value={symbol}>
                {`${t(symbol)} (${count})`}
              </option>
            ))}
          </select>
        </div>
      )}
      {visible.length > 0 ? (
        <div className="outline-list" ref={treeRef}>
          <ul className="outline-tree">{visible.map(renderNode)}</ul>
        </div>
      ) : (
        <p className="sidebar-empty">{t("当前文档没有大纲。")}</p>
      )}
    </section>
  );
}
