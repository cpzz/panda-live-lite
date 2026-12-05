import { t } from "../i18n";
import type { OutlineItem } from "../services/outline";

interface OutlinePanelProps {
  items: OutlineItem[];
  onSelect(id: string): void;
}

/** Outline tab body: headings of the active document. */
export function OutlinePanel({ items, onSelect }: OutlinePanelProps) {
  return (
    <div className="outline-scroll">
      {items.length === 0 ? (
        <p className="sidebar-empty">{t("当前文档没有标题。")}</p>
      ) : (
        items.map((item) => (
          <button
            key={`${item.id}-${item.level}`}
            type="button"
            className="outline-item"
            style={{ paddingLeft: 8 + (item.level - 1) * 12 }}
            onClick={() => onSelect(item.id)}
            title={item.title}
          >
            <span className={`outline-level level-${Math.min(item.level, 6)}`}>
              H{item.level}
            </span>
            {item.title}
          </button>
        ))
      )}
    </div>
  );
}
