import { useState } from "react";
import { t } from "../i18n";
import {
  GLASS_THEMES,
  GLASS_THEME_LABELS,
  type LanguagePreference,
  type Settings,
} from "../shared/settings";

type SettingsSection = "appearance" | "math" | "privacy" | "about";

interface SettingsDialogProps {
  settings: Settings;
  onClose(): void;
  patchAppearance(patch: Partial<Settings["appearance"]>): void;
  patchMath(patch: Partial<Settings["math"]>): void;
  patchPrivacy(patch: Partial<Settings["privacy"]>): void;
}

const SECTIONS: Array<{ id: SettingsSection; label: string }> = [
  { id: "appearance", label: "外观" },
  { id: "math", label: "数学" },
  { id: "privacy", label: "隐私" },
  { id: "about", label: "关于" },
];

/** Four-section settings dialog; all changes apply immediately through the settings store. */
export function SettingsDialog({
  settings,
  onClose,
  patchAppearance,
  patchMath,
  patchPrivacy,
}: SettingsDialogProps) {
  const [section, setSection] = useState<SettingsSection>("appearance");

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
          <button type="button" className="icon-button" onClick={onClose} aria-label={t("关闭")}>
            ×
          </button>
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
                {t(item.label)}
              </button>
            ))}
          </nav>
          <div className="dialog-content">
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
                <label className="settings-field">
                  <span>{t("正文字号")}：{settings.appearance.fontSize}px</span>
                  <input
                    type="range"
                    min={12}
                    max={28}
                    value={settings.appearance.fontSize}
                    onChange={(event) =>
                      patchAppearance({ fontSize: Number(event.target.value) })
                    }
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

            {section === "math" && (
              <section className="settings-section">
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={settings.math.singleDollar}
                    onChange={(event) => patchMath({ singleDollar: event.target.checked })}
                  />
                  {t("解析 $…$ 单美元内联公式")}
                </label>
                <label className="settings-field">
                  <span>{t("KaTeX 宏（每行一条）")}</span>
                  <textarea
                    rows={8}
                    spellCheck={false}
                    value={settings.math.macros}
                    onChange={(event) => patchMath({ macros: event.target.value })}
                  />
                </label>
              </section>
            )}

            {section === "privacy" && (
              <section className="settings-section">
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

            {section === "about" && (
              <section className="settings-section">
                <h3>Panda Live Lite</h3>
                <p className="settings-note">{t("基于 Wails 的只读 Markdown 预览器。")}</p>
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
      </div>
    </div>
  );
}
