import { useEffect, useState } from "react";
import { t } from "../i18n";
import type { PandaBridge } from "../shared/bridge";
import {
  GLASS_THEMES,
  GLASS_THEME_LABELS,
  type LanguagePreference,
  type Settings,
} from "../shared/settings";
import { Icon, PandaMark, type IconName } from "./icons";

type SettingsSection = "general" | "appearance" | "editor" | "git" | "about";

function quoteGitPath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return "";
  return /\s/.test(trimmed) && !/^["']/.test(trimmed) ? `"${trimmed}"` : trimmed;
}

interface SettingsDialogProps {
  bridge: PandaBridge;
  settings: Settings;
  onClose(): void;
  onReset(): void;
  patchAppearance(patch: Partial<Settings["appearance"]>): void;
  patchEditor(patch: Partial<Settings["editor"]>): void;
  patchGit(patch: Partial<Settings["git"]>): void;
  patchMath(patch: Partial<Settings["math"]>): void;
  patchPrivacy(patch: Partial<Settings["privacy"]>): void;
}

const SECTIONS: Array<{ id: SettingsSection; label: string; icon: IconName }> = [
  { id: "appearance", label: "外观", icon: "palette" },
  { id: "editor", label: "编辑器", icon: "code" },
  { id: "git", label: "Git", icon: "git-compare" },
  { id: "general", label: "通用", icon: "link" },
  { id: "about", label: "关于", icon: "info" },
];

/** Settings dialog; all changes apply immediately through the settings store. */
export function SettingsDialog({
  bridge,
  settings,
  onClose,
  onReset,
  patchAppearance,
  patchEditor,
  patchGit,
  patchMath,
  patchPrivacy,
}: SettingsDialogProps) {
  const [section, setSection] = useState<SettingsSection>("appearance");
  const [fileAssociated, setFileAssociated] = useState(false);
  const [associationError, setAssociationError] = useState("");
  const [gitBrowseError, setGitBrowseError] = useState("");

  useEffect(() => {
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [onClose]);

  // Read the actual registry state when the dialog opens so the checkbox
  // reflects the system rather than a cached preference.
  useEffect(() => {
    let disposed = false;
    void bridge.shell
      .getFileAssociation()
      .then((associated) => {
        if (!disposed) setFileAssociated(associated);
      })
      .catch((err: unknown) => {
        if (!disposed) setAssociationError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      disposed = true;
    };
  }, [bridge]);

  const toggleFileAssociation = (enabled: boolean): void => {
    setFileAssociated(enabled);
    setAssociationError("");
    void bridge.shell
      .setFileAssociation(enabled)
      .then(() => {
        void bridge.shell.getFileAssociation().then(setFileAssociated);
      })
      .catch((err: unknown) => {
        setFileAssociated(!enabled);
        setAssociationError(err instanceof Error ? err.message : String(err));
      });
  };

  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <div
        className="dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("设置")}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="dialog-header">
          <h2>{t("设置")}</h2>
        </header>
        <div className="dialog-body">
          <nav className="dialog-nav" aria-label={t("设置分区")}>
            {SECTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.id === section ? "dialog-nav-item active" : "dialog-nav-item"}
                onClick={() => setSection(item.id)}
              >
                <Icon name={item.icon} size={15} />
                <span>{t(item.label)}</span>
              </button>
            ))}
          </nav>
          <div className="dialog-content">
            {section === "general" && (
              <section className="settings-section">
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={fileAssociated}
                    onChange={(event) => toggleFileAssociation(event.target.checked)}
                  />
                  {t("关联 Markdown 文件")}
                </label>
                <p className="settings-note">
                  {t("将 .md 和 .markdown 文件默认用本应用打开（仅当前用户）")}
                </p>
                {associationError && <p className="sidebar-error">{associationError}</p>}
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={settings.math.singleDollar}
                    onChange={(event) => patchMath({ singleDollar: event.target.checked })}
                  />
                  {t("解析 $…$ 单美元内联公式")}
                </label>
                <label className="settings-field">
                  <span>{t("日志级别")}</span>
                  <select
                    value={settings.privacy.logLevel}
                    onChange={(event) =>
                      patchPrivacy({
                        logLevel: event.target.value as Settings["privacy"]["logLevel"],
                      })
                    }
                  >
                    <option value="error">error</option>
                    <option value="warn">warn</option>
                    <option value="info">info</option>
                    <option value="debug">debug</option>
                  </select>
                </label>
                <p className="settings-note">
                  {t("本应用不上传文件内容；所有解析均在本地完成。")}
                </p>
              </section>
            )}

            {section === "appearance" && (
              <section className="settings-section">
                <label className="settings-field">
                  <span>{t("主题")}</span>
                  <select
                    value={settings.appearance.theme}
                    onChange={(event) =>
                      patchAppearance({
                        theme: event.target.value as Settings["appearance"]["theme"],
                      })
                    }
                  >
                    <option value="light">{t("浅色")}</option>
                    <option value="dark">{t("深色")}</option>
                    {GLASS_THEMES.map((theme) => (
                      <option key={theme} value={theme}>
                        {GLASS_THEME_LABELS[theme]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="settings-field settings-field-inline">
                  <span>{t("正文字号")}：</span>
                  <input
                    type="number"
                    min={12}
                    max={28}
                    step={1}
                    value={settings.appearance.fontSize}
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      if (Number.isFinite(value)) patchAppearance({ fontSize: value });
                    }}
                  />
                </label>
                <label className="settings-field">
                  <span>{t("图片最大宽度")}：{settings.appearance.markdownImageMaxWidth}%</span>
                  <input
                    type="range"
                    min={30}
                    max={100}
                    value={settings.appearance.markdownImageMaxWidth}
                    onChange={(event) =>
                      patchAppearance({ markdownImageMaxWidth: Number(event.target.value) })
                    }
                  />
                </label>
                <label className="settings-field">
                  <span>{t("界面语言")}</span>
                  <select
                    value={settings.appearance.language}
                    onChange={(event) =>
                      patchAppearance({ language: event.target.value as LanguagePreference })
                    }
                  >
                    <option value="system">{t("跟随系统")}</option>
                    <option value="zh">中文</option>
                    <option value="en">English</option>
                  </select>
                </label>
              </section>
            )}

            {section === "editor" && (
              <section className="settings-section">
                <label className="settings-field settings-field-inline">
                  <span>{t("Tab 宽度")}：</span>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    step={1}
                    value={settings.editor.tabSize}
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      if (Number.isFinite(value)) patchEditor({ tabSize: value });
                    }}
                  />
                </label>
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={settings.editor.insertSpaces}
                    onChange={(event) => patchEditor({ insertSpaces: event.target.checked })}
                  />
                  {t("Tab 插入空格")}
                </label>
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={settings.editor.showLineNumbers}
                    onChange={(event) => patchEditor({ showLineNumbers: event.target.checked })}
                  />
                  {t("显示行号")}
                </label>
                <label className="settings-field">
                  <span>{t("换行符")}</span>
                  <select
                    value={settings.editor.eol}
                    onChange={(event) =>
                      patchEditor({ eol: event.target.value as Settings["editor"]["eol"] })
                    }
                  >
                    <option value="preserve">{t("保留原文件")}</option>
                    <option value="lf">LF</option>
                    <option value="crlf">CRLF</option>
                  </select>
                </label>
              </section>
            )}

            {section === "git" && (
              <section className="settings-section">
                <div className="settings-field">
                  <span>{t("Git 命令")}</span>
                  <div className="settings-input-row">
                    <input
                      type="text"
                      value={settings.git.command}
                      spellCheck={false}
                      onChange={(event) => patchGit({ command: event.target.value })}
                    />
                    <button
                      type="button"
                      className="icon-button settings-browse"
                      aria-label={t("选择 Git 可执行文件")}
                      title={t("选择 Git 可执行文件")}
                      onClick={() => {
                        void bridge.fs
                          .selectGitExecutable()
                          .then((selected) => {
                            const quoted = quoteGitPath(selected);
                            if (quoted) {
                              setGitBrowseError("");
                              patchGit({ command: quoted });
                            }
                          })
                          .catch((error: unknown) => {
                            setGitBrowseError(error instanceof Error ? error.message : String(error));
                          });
                      }}
                    >
                      <Icon name="folder-open" size={14} />
                    </button>
                  </div>
                </div>
                <p className="settings-note">
                  {gitBrowseError ||
                    t("默认使用系统 PATH 中的 git；可填写带引号的绝对路径，或填写 wsl git。")}
                </p>
                <label className="settings-field">
                  <span>{t("默认对比基线")}</span>
                  <select
                    value={settings.git.baseline}
                    onChange={(event) =>
                      patchGit({ baseline: event.target.value as Settings["git"]["baseline"] })
                    }
                  >
                    <option value="auto">{t("自动（有改动比 HEAD，无改动比 HEAD~1）")}</option>
                    <option value="head">HEAD</option>
                    <option value="previous">HEAD~1</option>
                    <option value="index">{t("暂存区")}</option>
                    <option value="commit">{t("指定提交")}</option>
                  </select>
                </label>
                {settings.git.baseline === "commit" && (
                  <label className="settings-field">
                    <span>{t("提交引用")}</span>
                    <input
                      type="text"
                      value={settings.git.ref}
                      spellCheck={false}
                      placeholder="HEAD~3"
                      onChange={(event) => patchGit({ ref: event.target.value })}
                    />
                  </label>
                )}
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={settings.git.flags.ignoreWhitespace}
                    onChange={(event) =>
                      patchGit({
                        flags: { ...settings.git.flags, ignoreWhitespace: event.target.checked },
                      })
                    }
                  />
                  {t("默认忽略空白")}
                </label>
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={settings.git.flags.ignoreBlankLines}
                    onChange={(event) =>
                      patchGit({
                        flags: { ...settings.git.flags, ignoreBlankLines: event.target.checked },
                      })
                    }
                  />
                  {t("默认忽略空行")}
                </label>
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={settings.git.flags.ignoreCrAtEol}
                    onChange={(event) =>
                      patchGit({
                        flags: { ...settings.git.flags, ignoreCrAtEol: event.target.checked },
                      })
                    }
                  />
                  {t("默认忽略行尾 CR")}
                </label>
                <label className="settings-field settings-field-inline">
                  <span>{t("Git 命令超时（秒）")}：</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    step={1}
                    value={settings.git.timeoutSeconds}
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      if (Number.isFinite(value)) patchGit({ timeoutSeconds: value });
                    }}
                  />
                </label>
                <label className="settings-field settings-field-inline">
                  <span>{t("提交历史每页条数")}：</span>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    step={10}
                    value={settings.git.historyPageSize}
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      if (Number.isFinite(value)) patchGit({ historyPageSize: value });
                    }}
                  />
                </label>
                <p className="settings-note">
                  {t("差异对比只读取本地 Git 对象，不执行提交、推送等写操作。")}
                </p>
              </section>
            )}

            {section === "about" && (
              <section className="settings-section">
                <h3 className="about-title">
                  <PandaMark size={56} className="about-mark" />
                  <span>Panda Live Lite</span>
                </h3>
                <p className="settings-note">{t("Panda Live Lite 是一款本地文本阅读与编辑工具，支持 Markdown 完整排版与 Shiki 支持的语言高亮，提供多文件夹工作区、多文档标签、大纲导航、查找替换和会话恢复。")}</p>
                <dl className="about-list">
                  <dt>{t("版本")}</dt>
                  <dd>0.1.0</dd>
                  <dt>{t("技术栈")}</dt>
                  <dd>Wails 2 / Go / React / WebView2</dd>
                  <dt>{t("能力")}</dt>
                  <dd>{t("Markdown / GFM / KaTeX / 代码高亮 / MyST")}</dd>
                </dl>
              </section>
            )}
          </div>
        </div>
        <footer className="dialog-footer">
          <button type="button" className="dialog-button" onClick={onReset}>
            <Icon name="rotate-ccw" size={15} />
            <span>{t("复位设置")}</span>
          </button>
          <button type="button" className="dialog-button primary" onClick={onClose}>
            <Icon name="close" size={15} />
            <span>{t("关闭")}</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
