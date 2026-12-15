import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { t } from "../i18n";
import {
  newDocumentFileName,
  newDocumentTypeInfo,
  shikiLanguageName,
} from "../shared/languages";
import type { PandaBridge } from "../shared/bridge";
import { joinDocumentPath } from "../utils/paths";
import { Icon } from "./icons";

export interface NewDocumentRequest {
  /** Directory the file is created in; usually the first workspace root. */
  directory: string;
  /** Workspace roots offered as a quick directory switch. */
  rootPaths: string[];
  /** Pre-filled name, used when saving an untitled document with its own name. */
  initialName?: string;
  /** Dialog title; defaults to "新建文档". */
  title?: string;
  /** Submit button label; defaults to "创建". */
  submitLabel?: string;
  /** When true the typed name is used verbatim instead of appending .md. */
  keepNameAsTyped?: boolean;
}

interface NewDocumentDialogProps {
  bridge: PandaBridge;
  request: NewDocumentRequest | null;
  onClose(): void;
  /** Called after the file is created, with its full path. */
  onCreated(path: string): void;
  /** Called when the dialog should take over creation itself (e.g. untitled save). */
  onSubmit?(name: string, directory: string): void;
}

/**
 * In-app dialog for naming a text document and choosing its directory. Used
 * both to create a new empty file and to save an untitled document under a
 * user-chosen name.
 */
export function NewDocumentDialog({
  bridge,
  request,
  onClose,
  onCreated,
  onSubmit,
}: NewDocumentDialogProps) {
  const [name, setName] = useState("");
  const [directory, setDirectory] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!request) return;
    setName(request.initialName ?? "");
    setDirectory(request.directory);
    setError("");
    setBusy(false);
    nameRef.current?.focus();
  }, [request]);

  if (!request) return null;

  const typeInfo = name.trim() ? newDocumentTypeInfo(name) : null;
  const recognizedType =
    typeInfo && !typeInfo.isDefault && !typeInfo.isOther ? typeInfo.language : null;
  const typeLabel = !recognizedType
    ? ""
    : recognizedType === "text"
      ? t("纯文本")
      : shikiLanguageName(recognizedType);
  const directoryOptions = Array.from(new Set([...request.rootPaths, directory].filter(Boolean)));

  const onKeyDown = (event: ReactKeyboardEvent<HTMLFormElement>): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  const browse = async (): Promise<void> => {
    try {
      const picked = await bridge.fs.openDirectory();
      if (picked) {
        setDirectory(picked);
        setError("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const trimmedName = name.trim();
    if (
      !trimmedName ||
      /[\\/:*?"<>|]/.test(trimmedName) ||
      trimmedName === "." ||
      trimmedName === ".." ||
      trimmedName.endsWith(".")
    ) {
      setError(t("名称无效"));
      return;
    }
    if (!directory.trim()) {
      setError(t("请选择保存位置"));
      return;
    }
    const fileName = request.keepNameAsTyped ? trimmedName : newDocumentFileName(trimmedName);
    setBusy(true);
    setError("");
    if (onSubmit) {
      onSubmit(fileName, directory);
      return;
    }
    const path = joinDocumentPath(directory, fileName);
    try {
      await bridge.fs.createDocument(path);
      onCreated(path);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(
        message.startsWith("E_FILE_EXISTS:")
          ? t("同名文件已存在，请换一个名称")
          : message,
      );
      setBusy(false);
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <form
        className="dialog new-document-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-document-title"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
        onSubmit={(event) => void submit(event)}
      >
        <header className="dialog-header">
          <div className="dialog-heading">
            <Icon name="file-plus" size={16} className="dialog-heading-icon" />
            <h2 id="new-document-title" className="dialog-title">
              {t(request.title ?? "新建文档")}
            </h2>
          </div>
          <button
            type="button"
            className="icon-button dialog-close"
            aria-label={t("关闭")}
            title={t("关闭")}
            onClick={onClose}
          >
            <Icon name="close" size={15} />
          </button>
        </header>
        <div className="dialog-body new-document-body">
          <div className="new-document-field">
            <label className="new-document-label" htmlFor="new-document-name">
              {t("名称")}
            </label>
            <div className="new-document-name-row">
              <input
                id="new-document-name"
                ref={nameRef}
                className="new-document-input"
                aria-label={t("名称")}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError("");
                }}
                autoComplete="off"
              />
              <span className="new-document-type-slot">
                {typeLabel && <span className="new-document-type-tag" title={typeLabel}>{typeLabel}</span>}
              </span>
            </div>
          </div>
          <div className="new-document-field">
            <label className="new-document-label" htmlFor="new-document-directory">
              {t("保存位置")}
            </label>
            <div className="new-document-directory">
              <select
                id="new-document-directory"
                className="new-document-input"
                aria-label={t("保存位置")}
                value={directory}
                onChange={(event) => {
                  setDirectory(event.target.value);
                  setError("");
                }}
              >
                {directoryOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="dialog-button icon-only"
                aria-label={t("浏览")}
                title={t("浏览")}
                onClick={() => void browse()}
              >
                <Icon name="folder-open" size={14} />
              </button>
            </div>
          </div>
          {error && <p className="new-document-error" role="alert">{error}</p>}
        </div>
        <footer className="dialog-footer">
          <button type="button" className="dialog-button" onClick={onClose}>
            {t("取消")}
          </button>
          <button type="submit" className="dialog-button primary" disabled={busy}>
            {t(request.submitLabel ?? "创建")}
          </button>
        </footer>
      </form>
    </div>
  );
}
