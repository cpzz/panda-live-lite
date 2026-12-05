import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { Icon } from "./icons";

export interface OpenDocument {
  path: string;
  name: string;
  locked: boolean;
}

interface TabBarProps {
  documents: OpenDocument[];
  activePath: string;
  onSelect(path: string): void;
  onClose(path: string): void;
  onToggleLock(path: string): void;
}

/** Document tabs with always-visible scroll buttons and per-tab lock/unlock actions. */
export function TabBar({ documents, activePath, onSelect, onClose, onToggleLock }: TabBarProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    setCanScrollLeft(element.scrollLeft > 1);
    setCanScrollRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 1);
  }, []);

  useEffect(() => {
    updateScrollState();
  }, [documents, updateScrollState]);

  const scrollTabs = (direction: -1 | 1): void => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollBy({
      left: direction * Math.max(120, element.clientWidth / 2),
      behavior: "smooth",
    });
  };

  return (
    <div className="tabstrip">
      {documents.length > 0 && (
        <button
          type="button"
          className="tab-scroll-button"
          aria-label={t("向左滚动标签")}
          title={t("向左滚动标签")}
          disabled={!canScrollLeft}
          onClick={() => scrollTabs(-1)}
        >
          <Icon name="chevron-left" size={14} />
        </button>
      )}
      <div
        className="tabstrip-tabs"
        ref={scrollRef}
        onScroll={updateScrollState}
        role="tablist"
        aria-label={t("文档标签")}
      >
        {documents.map((document) => {
          const active = document.path === activePath;
          const lockLabel = document.locked
            ? t("解锁 {0}", document.name)
            : t("锁定 {0}", document.name);
          return (
            <div
              key={document.path}
              className={active ? "tab-item active" : "tab-item"}
              role="tab"
              aria-selected={active}
              title={document.path}
            >
              <button
                type="button"
                className="tab-label"
                onClick={() => onSelect(document.path)}
                title={document.path}
              >
                {document.name}
              </button>
              <button
                type="button"
                className="tab-pin-slot"
                aria-label={lockLabel}
                title={lockLabel}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleLock(document.path);
                }}
              >
                <Icon name="file-text" size={13} className="tab-icon tab-file-icon" />
                <Icon
                  name={document.locked ? "unlock" : "lock"}
                  size={12}
                  className={`tab-pin-hover ${document.locked ? "tab-unlock-icon" : "tab-lock-icon"}`}
                />
                {document.locked && <Icon name="lock" size={9} className="tab-pin-badge tab-lock-icon" />}
              </button>
              <button
                type="button"
                className="tab-action"
                aria-label={t("关闭 {0}", document.name)}
                title={document.locked ? t("锁定标签不可关闭") : t("关闭")}
                disabled={document.locked}
                onClick={() => onClose(document.path)}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
          );
        })}
      </div>
      {documents.length > 0 && (
        <button
          type="button"
          className="tab-scroll-button"
          aria-label={t("向右滚动标签")}
          title={t("向右滚动标签")}
          disabled={!canScrollRight}
          onClick={() => scrollTabs(1)}
        >
          <Icon name="chevron-right" size={14} />
        </button>
      )}
    </div>
  );
}
