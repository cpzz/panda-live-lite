import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { FileTypeIcon, Icon } from "./icons";

const TAB_DRAG_MIME = "application/x-panda-tab";

export interface OpenDocument {
  path: string;
  name: string;
  locked: boolean;
  lockOrder?: number;
  /** Unsaved local changes; shown as a dot before the name. */
  dirty?: boolean;
  /** The backing file disappeared; shown as a warning marker. */
  missing?: boolean;
}

/** Locked tabs first, ordered by the sequence in which they were locked. */
export function orderDocuments(documents: OpenDocument[]): OpenDocument[] {
  const locked = documents
    .filter((document) => document.locked)
    .sort((a, b) => (a.lockOrder ?? 0) - (b.lockOrder ?? 0));
  const unlocked = documents.filter((document) => !document.locked);
  return [...locked, ...unlocked];
}

export type TabDropPosition = "before" | "after";

/**
 * Move one tab relative to another while keeping locked tabs pinned to the
 * left. Cross-group drops clamp to the boundary of the moved tab's group.
 * Locked tabs are renumbered so a later lock toggle preserves the new order.
 */
export function reorderDocuments(
  documents: OpenDocument[],
  fromPath: string,
  toPath: string,
  position: TabDropPosition,
): OpenDocument[] {
  if (fromPath === toPath) return documents;
  const fromIndex = documents.findIndex((document) => document.path === fromPath);
  if (fromIndex < 0) return documents;
  const moved = documents[fromIndex]!;
  const rest = documents.filter((document) => document.path !== fromPath);
  const targetIndex = rest.findIndex((document) => document.path === toPath);
  if (targetIndex < 0) return documents;

  const lockedCount = rest.filter((document) => document.locked).length;
  const rawIndex = targetIndex + (position === "after" ? 1 : 0);
  const insertAt = moved.locked
    ? Math.min(rawIndex, lockedCount)
    : Math.max(rawIndex, lockedCount);
  if (insertAt === fromIndex) return documents;

  const next = [...rest];
  next.splice(insertAt, 0, moved);
  if (next.every((document, index) => document.path === documents[index]!.path)) return documents;
  if (!moved.locked) return next;

  let lockOrder = 0;
  return next.map((document) =>
    document.locked ? { ...document, lockOrder: ++lockOrder } : document,
  );
}

interface TabBarProps {
  documents: OpenDocument[];
  activePath: string;
  onSelect(path: string): void;
  onClose(path: string): void;
  onCloseAll(): void;
  onToggleLock(path: string): void;
  onReorder(fromPath: string, toPath: string, position: TabDropPosition): void;
  /** Trailing controls rendered at the far right of the strip. */
  trailing?: ReactNode;
}

/** Document tabs with grouped scroll controls and an all-tabs menu. */
export function TabBar({
  documents,
  activePath,
  onSelect,
  onClose,
  onCloseAll,
  onToggleLock,
  onReorder,
  trailing,
}: TabBarProps) {
  const closableCount = documents.filter((document) => !document.locked).length;

  const scrollRef = useRef<HTMLDivElement>(null);
  const allTabsButtonRef = useRef<HTMLButtonElement>(null);
  const allTabsMenuRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [allTabsAnchor, setAllTabsAnchor] = useState<{ top: number; left: number } | null>(null);
  const [dragPath, setDragPath] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ path: string; position: TabDropPosition } | null>(null);

  const clearDrag = useCallback(() => {
    setDragPath(null);
    setDropHint(null);
  }, []);

  const dropPositionOf = (event: DragEvent<HTMLElement>): TabDropPosition => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientX < rect.left + rect.width / 2 ? "before" : "after";
  };

  const handleDragStart = (event: DragEvent<HTMLElement>, path: string): void => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(TAB_DRAG_MIME, path);
    event.dataTransfer.setData("text/plain", path);
    setDragPath(path);
  };

  const handleDragOver = (event: DragEvent<HTMLElement>, path: string): void => {
    if (!dragPath || dragPath === path) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const position = dropPositionOf(event);
    setDropHint((previous) =>
      previous?.path === path && previous.position === position ? previous : { path, position },
    );
  };

  const handleDrop = (event: DragEvent<HTMLElement>, path: string): void => {
    event.preventDefault();
    const from = dragPath ?? event.dataTransfer.getData(TAB_DRAG_MIME);
    if (from && from !== path) onReorder(from, path, dropPositionOf(event));
    clearDrag();
  };

  const updateScrollState = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    const overflow = element.scrollWidth - element.clientWidth;
    setHasOverflow(overflow > 1);
    setCanScrollLeft(element.scrollLeft > 1);
    setCanScrollRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 1);
  }, []);

  const revealActiveTab = useCallback(() => {
    scrollRef.current
      ?.querySelector<HTMLElement>(".tab-item.active")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);

  useEffect(() => {
    updateScrollState();
  }, [documents, updateScrollState]);

  // Track container resizes (window resize, sidebar collapse, pane changes).
  // Resizing also shifts the trailing mode bar, so re-align the active tab here.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      updateScrollState();
      revealActiveTab();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [updateScrollState, revealActiveTab]);

  // Keep the active tab visible when it changes or tabs are reordered (e.g. locking).
  // The inline key also covers the all-tabs menu and workspace file selection paths.
  const tabLayoutKey = documents.map((document) => `${document.path}:${document.locked}`).join("|");
  useEffect(() => {
    revealActiveTab();
  }, [activePath, tabLayoutKey, revealActiveTab]);

  useEffect(() => {
    if (!allTabsAnchor) return;
    const closeOnOutside = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (allTabsButtonRef.current?.contains(target) || allTabsMenuRef.current?.contains(target)) return;
      setAllTabsAnchor(null);
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setAllTabsAnchor(null);
    };
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [allTabsAnchor]);

  const scrollTabs = (direction: -1 | 1): void => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollBy({
      left: direction * Math.max(120, element.clientWidth / 2),
      behavior: "smooth",
    });
  };

  if (documents.length === 0) return null;

  return (
    <div className="tabstrip">
      {documents.length > 0 && (
        <div className="tab-all-tabs tab-all-leading">
          <button
            ref={allTabsButtonRef}
            type="button"
            className="tab-all-button"
            aria-label={t("全部标签")}
            title={t("全部标签")}
            aria-expanded={allTabsAnchor !== null}
            onClick={() => {
              if (allTabsAnchor) {
                setAllTabsAnchor(null);
                return;
              }
              const rect = allTabsButtonRef.current?.getBoundingClientRect();
              if (!rect) return;
              setAllTabsAnchor({ top: rect.bottom + 2, left: rect.left });
            }}
          >
            <Icon name="list" size={15} />
          </button>
          {allTabsAnchor &&
            createPortal(
              <div
                ref={allTabsMenuRef}
                className="tab-all-menu"
                role="menu"
                aria-label={t("全部标签")}
                style={{ top: allTabsAnchor.top, left: allTabsAnchor.left }}
              >
                <div className="tab-all-list">
                  {documents.map((document) => {
                    const active = document.path === activePath;
                    return (
                      <div key={document.path} className={active ? "tab-all-item active" : "tab-all-item"}>
                        <button
                          type="button"
                          role="menuitem"
                          className="tab-all-open"
                          title={document.path}
                          onClick={() => {
                            onSelect(document.path);
                            setAllTabsAnchor(null);
                          }}
                        >
                          <span className="tab-menu-glyph">
                            <FileTypeIcon
                              path={document.path}
                              size={13}
                              className="tab-menu-icon"
                              locked={document.locked}
                            />
                            {document.locked && <Icon name="lock" size={8} className="tab-menu-badge" />}
                          </span>
                          <span className="tab-menu-name">
                            {document.dirty && <span className="tab-dirty-dot" aria-hidden="true" />}
                            {document.missing && (
                              <Icon
                                name="triangle-alert"
                                size={11}
                                className="tab-missing-icon"
                                aria-label={t("文件已删除")}
                              />
                            )}
                            {document.name}
                          </span>
                          {active && <span className="tab-menu-mark">{t("当前")}</span>}
                        </button>
                      </div>
                    );
                  })}
                </div>
                <div className="tab-menu-footer">
                  <button
                    type="button"
                    role="menuitem"
                    className="tab-menu-action"
                    disabled={closableCount === 0}
                    title={closableCount === 0 ? t("锁定标签不可关闭") : t("关闭全部")}
                    onClick={() => {
                      setAllTabsAnchor(null);
                      if (closableCount === 0) return;
                      onCloseAll();
                    }}
                  >
                    <Icon name="close" size={12} />
                    {t("关闭全部")}
                  </button>
                </div>
              </div>,
              document.body,
            )}
        </div>
      )}
      <div
        className="tabstrip-tabs"
        ref={scrollRef}
        onScroll={updateScrollState}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropHint(null);
        }}
        role="tablist"
        aria-label={t("文档标签")}
      >
        {documents.map((document) => {
          const active = document.path === activePath;
          const lockLabel = document.locked
            ? t("解锁 {0}", document.name)
            : t("锁定 {0}", document.name);
          const classes = ["tab-item"];
          if (active) classes.push("active");
          if (dragPath === document.path) classes.push("dragging");
          if (dropHint?.path === document.path) classes.push(`drop-${dropHint.position}`);
          return (
            <div
              key={document.path}
              className={classes.join(" ")}
              role="tab"
              aria-selected={active}
              title={document.path}
              draggable
              onDragStart={(event) => handleDragStart(event, document.path)}
              onDragOver={(event) => handleDragOver(event, document.path)}
              onDrop={(event) => handleDrop(event, document.path)}
              onDragEnd={clearDrag}
            >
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
                <FileTypeIcon
                  path={document.path}
                  size={13}
                  className="tab-icon tab-file-icon"
                  locked={document.locked}
                />
                <Icon
                  name={document.locked ? "unlock" : "lock"}
                  size={12}
                  className={`tab-pin-hover ${document.locked ? "tab-unlock-icon" : "tab-lock-icon"}`}
                />
                {document.locked && <Icon name="lock" size={8} className="tab-pin-badge tab-lock-icon" />}
              </button>
              <button
                type="button"
                className="tab-label"
                onClick={() => onSelect(document.path)}
                title={document.path}
              >
                {document.dirty && <span className="tab-dirty-dot" aria-label={t("未保存")} />}
                {document.missing && (
                  <Icon
                    name="triangle-alert"
                    size={12}
                    className="tab-missing-icon"
                    aria-label={t("文件已删除")}
                  />
                )}
                {document.name}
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
      {hasOverflow && (
        <div className="tabstrip-actions">
          <div className="tab-scroll-group" role="group" aria-label={t("标签滚动")}>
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
          </div>
        </div>
      )}
      {trailing}
    </div>
  );
}
