import type { LanguagePreference } from "../shared/settings";

export type Locale = "zh" | "en";
export type { LanguagePreference };

/** Minimal English table for preview and workbench UI strings. */
const EN: Record<string, string> = {
  "页签 {0}": "Tab {0}",
  文档标签: "Document tabs",
  "向左滚动标签": "Scroll tabs left",
  "向右滚动标签": "Scroll tabs right",
  标签滚动: "Scroll tabs",
  全部标签: "All tabs",
  关闭全部: "Close all",
  关闭全部标签: "Close all tabs",
  "确定关闭全部 {0} 个标签吗？": "Close all {0} tabs?",
  当前: "Current",
  关闭: "Close",
  "关闭 {0}": "Close {0}",
  "打开 Markdown 文件": "Open Markdown file",
  打开文件: "Open file",
  "选择文件树根目录": "Choose file tree root",
  打开文件夹: "Open folder",
  选择文件夹: "Select folder",
  设置: "Settings",
  通用: "General",
  "关联 Markdown 文件": "Associate Markdown files",
  "将 .md 和 .markdown 文件默认用本应用打开（仅当前用户）":
    "Open .md and .markdown files with this app by default (current user only)",
  文件树: "File tree",
  文件: "Files",
  "选择根目录": "Choose root folder",
  折叠: "Collapse",
  展开: "Expand",
  "未选择文件夹": "No folder selected",
  "点击「打开文件夹」选择 Markdown 目录。": "Click Open folder to choose a Markdown directory.",
  大纲: "Outline",
  "显示大纲": "Show outline",
  "隐藏大纲": "Hide outline",
  "当前文档没有标题。": "This document has no headings.",
  行: "lines",
  大小: "Size",
  "最后修改": "Modified",
  "未打开文件": "No file open",
  文件不可用: "File unavailable",
  工作区工具栏: "Workspace toolbar",
  "定位文件夹": "Locate folder",
  文件夹: "Folders",
  新建文档: "New document",
  名称: "Name",
  纯文本: "Plain text",
  其他: "Other",
  保存位置: "Save location",
  浏览: "Browse",
  创建: "Create",
  名称无效: "Invalid name",
  请选择保存位置: "Choose a save location",
  "同名文件已存在，请换一个名称": "A file with this name already exists. Choose another name.",
  "未找到可用的文件名": "No available file name was found",
  添加文件夹: "Add folder",
  添加工作区文件夹: "Add workspace folder",
  "移除 {0}": "Remove {0}",
  从工作区移除文件夹: "Remove folder from workspace",
  "确定从工作区移除「{0}」吗？": "Remove \"{0}\" from the workspace?",
  "打开受支持的文本文件或添加文件夹开始阅读与编辑。":
    "Open a supported text file or add a folder to start reading and editing.",
  复位设置: "Reset settings",
  设置分区: "Settings sections",
  外观: "Appearance",
  关于: "About",
  主题: "Theme",
  浅色: "Light",
  深色: "Dark",
  正文字号: "Font size",
  图片最大宽度: "Max image width",
  界面语言: "Language",
  跟随系统: "Follow system",
  "解析 $…$ 单美元内联公式": "Parse $...$ single-dollar inline math",
  日志级别: "Log level",
  "本应用不上传文件内容；所有解析均在本地完成。":
    "File contents are never uploaded; all parsing happens locally.",
  "Panda Live Lite 是一款本地文本阅读与编辑工具，支持 Markdown 完整排版与 Shiki 支持的语言高亮，提供多文件夹工作区、多文档标签、大纲导航、查找替换和会话恢复。": "Panda Live Lite is a local text reader and editor with full Markdown rendering and Shiki-backed syntax highlighting, plus multi-folder workspaces, tabbed documents, outline navigation, find and replace, and session restore.",
  版本: "Version",
  技术栈: "Stack",
  能力: "Features",
  "Markdown / GFM / KaTeX / 代码高亮 / MyST": "Markdown / GFM / KaTeX / Code highlight / MyST",
  加载中: "Loading",
  "欢迎使用 Panda Live Lite": "Welcome to Panda Live Lite",
  "打开受支持的文本文件或选择文件夹开始阅读与编辑。":
    "Open a supported text file or choose a folder to start reading and editing.",
  "新建 Markdown 文件": "New Markdown file",
  "最近文件": "Recent files",
  "删除所有": "Clear all",
  "删除所有最近文件": "Remove all recent files",
  "从最近文件移除 {0}": "Remove {0} from recent files",
  "从最近文件移除": "Remove from recent files",
  渲染失败: "Render failed",
  "正在渲染图表…": "Rendering diagram…",
  "正在加载 HTML…": "Loading HTML…",
  "HTML 预览": "HTML preview",
  "图片加载失败：{0}": "Failed to load image: {0}",
  "图表渲染失败：{0}": "Diagram render failed: {0}",
  "图表渲染沙箱": "Diagram render sandbox",
  "图表输出未通过安全消毒，已丢弃": "Diagram output failed safety sanitization and was discarded",
  "图表源码超过 {0} KB，已拒绝渲染": "Diagram source exceeds {0} KB and was rejected",
  "第 {0} 行：不允许 !include / !import，请将依赖内容内联":
    "Line {0}: !include / !import is not allowed; inline the dependencies",
  "第 {0} 行：不允许远程 URL 引用": "Line {0}: remote URL references are not allowed",
  "第 {0} 行：不允许 click 外链": "Line {0}: click external links are not allowed",
  "图表源码为空": "Diagram source is empty",
  "渲染已取消": "Render cancelled",
  "图表渲染超时（{0} s），已重建渲染沙箱": "Diagram render timed out ({0} s); sandbox rebuilt",
  边栏: "Sidebar",
  边栏标签: "Sidebar tabs",
  工作区: "Workspace",
  折叠边栏: "Collapse sidebar",
  展开边栏: "Expand sidebar",
  "Panda Live Lite": "Panda Live Lite",
  "锁定 {0}": "Lock {0}",
  "解锁 {0}": "Unlock {0}",
  锁定标签不可关闭: "Locked tab cannot be closed",
  预览面板: "Preview pane",
  查找: "Find",
  替换: "Replace",
  查找内容: "Find text",
  清除: "Clear",
  区分大小写: "Case sensitive",
  正则: "Regex",
  使用正则表达式: "Use regular expression",
  全词: "Whole word",
  全词匹配: "Match whole word",
  正则无效: "Invalid regex",
  上一个: "Previous",
  下一个: "Next",
  切换替换栏: "Toggle replace",
  当前文档只读: "This document is read-only",
  全部替换: "Replace all",
  "上一个（Shift+Enter）": "Previous (Shift+Enter)",
  "下一个（Enter）": "Next (Enter)",
  "查找（Ctrl+F）": "Find (Ctrl+F)",
  拆分预览面板: "Split preview pane",
  关闭预览面板: "Close preview pane",
  松开以打开文件或文件夹: "Drop to open a file or folder",
  "仅支持 Markdown 文件与文件夹。": "Only Markdown files and folders are supported.",
  "仅支持受支持的文本文件与文件夹。": "Only supported text files and folders are accepted.",
  "此文件类型不支持预览": "Preview is not available for this file type",
  最小化: "Minimize",
  最大化: "Maximize",
  还原: "Restore",
  放大查看: "Enlarge",
  图片查看: "Image viewer",
  图表查看: "Diagram viewer",
  缩放: "Zoom",
  图片缩放: "Image zoom",
  图表缩放: "Diagram zoom",
  按Esc键返回: "Press Esc to return",
  缩小: "Zoom out",
  放大: "Zoom in",
  默认显示: "Default view",
  页宽显示: "Fit to width",
  图片: "Image",
  图表: "Diagram",
  "图片较大（{0} MB），未自动加载": "Image is large ({0} MB) and was not loaded automatically",
  加载图片: "Load image",
  "刷新 {0}": "Refresh {0}",
  "SVG 渲染失败：源码无效或不安全": "SVG render failed: invalid or unsafe source",
  "公式渲染失败：{0}": "Formula render failed: {0}",
  "TeX 引用文件不存在：{0}": "TeX include not found: {0}",
  "TeX 引用路径不受支持：{0}": "Unsupported TeX include path: {0}",
  "TeX 文件包含循环：{0}": "TeX include cycle: {0}",
  "TeX 文件包含层数过深": "TeX include depth exceeded",
  "TeX 引用内容过长：{0}": "TeX include is too long: {0}",
  "TeX 图片加载失败：{0}": "TeX image failed to load: {0}",
  "MathML 文件为空": "The MathML file is empty",
  "MathML 内容无效": "Invalid MathML content",
  表格文件为空: "The table file is empty",
  预览: "Preview",
  代码: "Source",
  分栏: "Split",
  视图模式: "View mode",
  预览模式: "Preview mode",
  编辑模式: "Edit mode",
  分栏模式: "Split mode",
  已保存: "Saved",
  未保存: "Unsaved",
  编辑器: "Editor",
  "Tab 宽度": "Tab width",
  "Tab 插入空格": "Insert spaces on Tab",
  显示行号: "Show line numbers",
  换行符: "Line ending",
  保留原文件: "Preserve file",
  覆盖: "Overwrite",
  重新载入: "Reload",
  放弃修改: "Discard changes",
  确定: "OK",
  退出应用: "Quit application",
  "确定要退出 Panda Live Lite 吗？": "Are you sure you want to quit Panda Live Lite?",
  取消: "Cancel",
  保存并关闭: "Save and close",
  "文件已被外部修改": "File changed externally",
  "「{0}」要覆盖还是重新载入？": '"{0}" — overwrite or reload?',
  "未保存的修改": "Unsaved changes",
  "「{0}」有未保存的修改，是否保存？": '"{0}" has unsaved changes. Save?',
  "有 {0} 个文档未保存，是否保存？": "{0} documents have unsaved changes. Save?",
  "是否在默认浏览器中打开？\n{0}": "Open in the default browser?\n{0}",
  "行 {0}，列 {1}": "Line {0}, column {1}",
  只读文件: "Read-only file",
  "该文件使用不支持写入的编码，仅可查看。": "This file uses an encoding that cannot be written back; it is view-only.",
};

/** Chinese is the source language; missing English falls back to Chinese. */
let currentLocale: Locale = "zh";

/** Preference → concrete locale; `system` follows the OS language (non-Chinese → English). */
export function resolveLocale(
  preference: LanguagePreference,
  systemLanguage: string,
): Locale {
  if (preference === "zh") return "zh";
  if (preference === "en") return "en";
  return systemLanguage.toLowerCase().startsWith("zh") ? "zh" : "en";
}

export function setLocale(locale: Locale): void {
  currentLocale = locale;
}

export function getLocale(): Locale {
  return currentLocale;
}

/**
 * Translate UI text: Chinese source is the key, English looked up in the table.
 * Interpolation uses `{0}`, `{1}` placeholders, e.g. `t("Tab {0}", index + 1)`.
 */
export function t(key: string, ...args: Array<string | number>): string {
  const template = currentLocale === "en" ? (EN[key] ?? key) : key;
  if (args.length === 0) return template;
  return template.replace(/\{(\d+)\}/g, (match, index: string) => {
    const value = args[Number(index)];
    return value === undefined ? match : String(value);
  });
}

/** Format time in the current locale; used by notices and session info. */
export function localeTag(): string {
  return currentLocale === "zh" ? "zh-CN" : "en-US";
}