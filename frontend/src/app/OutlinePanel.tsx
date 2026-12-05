import { t } from "../i18n";
import type { OutlineItem } from "../services/outline";

interface OutlinePanelProps {
  items: OutlineItem[];
  onSelect(id: string): void;
  visible: boolean;
  onToggle(): void;
}

/** Right-hand heading outline for the active document. */
export function OutlinePanel({ items, onSelect, visible, onToggle }: OutlinePanelProps) {
  if (!visible) {
    return (
      <button
        type="button"
        className="outline-restore"
        onClick={onToggle}
        title={t("显示大纲")}
        aria-label={t("显示大纲")}
      >
        ›
      </button>
    );
  }

  return (
    <aside className="outline" aria-label={t("大纲")}>
      <div className="sidebar-header">
        <span className="sidebar-title">{t("大纲")}</span>
        <button
          type="button"
          className="icon-button"
          onClick={onToggle}
          title={t("隐藏大纲")}
          aria-label={t("隐藏大纲")}
        >
          ›
        </button>
      </div>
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
    </aside>
  );
}
