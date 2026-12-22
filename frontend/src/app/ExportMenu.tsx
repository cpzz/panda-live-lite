import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import type { ExportCapabilities, ExportFormat } from "../services/export-service";
import { FileTypeIcon, Icon } from "./icons";

interface ExportMenuProps {
  capabilities: ExportCapabilities;
  onExport(format: ExportFormat): void;
}

/** Single export dropdown shown at the far right of the tab strip. */
export function ExportMenu({ capabilities, onExport }: ExportMenuProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);

  useEffect(() => {
    if (!anchor) return;
    const closeOnOutside = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setAnchor(null);
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setAnchor(null);
    };
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [anchor]);

  const toggle = (): void => {
    if (anchor) {
      setAnchor(null);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setAnchor({ top: rect.bottom + 2, right: window.innerWidth - rect.right });
  };

  return (
    <div className="export-menu-host">
      <button
        ref={buttonRef}
        type="button"
        className="tab-export-button"
        aria-label={t("导出")}
        title={t("导出")}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={toggle}
      >
        <Icon name="download" size={15} />
      </button>
      {anchor &&
        createPortal(
          <div
            ref={menuRef}
            className="tab-all-menu export-menu"
            role="menu"
            aria-label={t("导出")}
            style={{ top: anchor.top, right: anchor.right }}
          >
            {capabilities.html && (
              <button
                type="button"
                role="menuitem"
                className="tab-menu-action"
                onClick={() => {
                  setAnchor(null);
                  onExport("html");
                }}
              >
                <FileTypeIcon path="a.html" size={15} />
                <span className="export-menu-label">{t("导出 HTML")}</span>
              </button>
            )}
            {capabilities.pdf && (
              <button
                type="button"
                role="menuitem"
                className="tab-menu-action"
                onClick={() => {
                  setAnchor(null);
                  onExport("pdf");
                }}
              >
                <FileTypeIcon path="a.pdf" size={15} />
                <span className="export-menu-label">{t("导出 PDF")}</span>
              </button>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
