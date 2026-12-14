import { t } from "../i18n";
import { isUntitledPath } from "../shared/untitled";
import { documentPathKey } from "../utils/paths";
import { Icon, type IconName } from "./icons";

/** Visible panes: WYSIWYG, preview, source, or both source/preview side by side. */
export type ViewMode = "wysiwyg" | "preview" | "source" | "split";

export const DEFAULT_VIEW_MODE: ViewMode = "preview";

/** Each tab keeps its own mode while open; a newly opened file starts in preview. */
export function viewModeForPath(modes: Map<string, ViewMode>, path: string): ViewMode {
  if (!path) return DEFAULT_VIEW_MODE;
  return modes.get(documentPathKey(path)) ?? DEFAULT_VIEW_MODE;
}

/** Untitled drafts open in the editor so typing starts immediately; opened files use the default preview. */
export function initialModeForNewDocument(path: string): ViewMode {
  return isUntitledPath(path) ? "source" : DEFAULT_VIEW_MODE;
}

/** A freshly created document focuses the editor once its tab becomes the active source view. */
export function shouldFocusNewDocument(
  pendingPath: string | null,
  activePath: string,
  mode: ViewMode,
): boolean {
  return pendingPath !== null && pendingPath === activePath && mode === "source";
}

interface ModeBarProps {
  mode: ViewMode;
  onModeChange(mode: ViewMode): void;
  /** Text-only files have no preview or split view. */
  previewAvailable?: boolean;
  /** WYSIWYG editing is Markdown-only. */
  wysiwygAvailable?: boolean;
}

const MODES: Array<{ id: ViewMode; icon: IconName; label: string }> = [
  { id: "wysiwyg", icon: "pencil", label: "所见即所得" },
  { id: "preview", icon: "eye", label: "预览模式" },
  { id: "source", icon: "code", label: "编辑模式" },
  { id: "split", icon: "columns", label: "分栏模式" },
];

function modeDisabled(
  id: ViewMode,
  previewAvailable: boolean,
  wysiwygAvailable: boolean,
): boolean {
  if (id === "wysiwyg") return !wysiwygAvailable;
  if (id !== "source") return !previewAvailable;
  return false;
}

/** Right-aligned view mode switcher. Saving stays available through Ctrl+S. */
export function ModeBar({
  mode,
  onModeChange,
  previewAvailable = true,
  wysiwygAvailable = true,
}: ModeBarProps) {
  return (
    <div className="mode-bar" role="toolbar" aria-label={t("视图模式")}>
      <div className="mode-bar-modes" role="group" aria-label={t("视图模式")}>
        {MODES.map((item) => {
          const disabled = modeDisabled(item.id, previewAvailable, wysiwygAvailable);
          return (
            <button
              key={item.id}
              type="button"
              className={item.id === mode ? "mode-button active" : "mode-button"}
              aria-label={t(item.label)}
              aria-pressed={item.id === mode}
              disabled={disabled}
              title={
                disabled
                  ? t(item.id === "wysiwyg" ? "仅 Markdown 支持所见即所得" : "此文件类型不支持预览")
                  : t(item.label)
              }
              onClick={() => onModeChange(item.id)}
            >
              <Icon name={item.icon} size={15} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
