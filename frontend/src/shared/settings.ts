/**
 * User settings for Panda Live Lite (Markdown viewer and editor).
 * Trimmed from panda-live: appearance, editor, math and privacy groups remain.
 * Unknown groups are preserved on read to survive future upgrades.
 */

/** UI language: Chinese, English, or follow system. */
export type LanguagePreference = "system" | "zh" | "en";

export const GLASS_THEMES = [
  "glass",
  "glass-light-blue",
  "glass-forest",
  "glass-mint",
  "glass-amber",
  "glass-wheat",
  "glass-red",
  "glass-pink",
] as const;

export type GlassTheme = (typeof GLASS_THEMES)[number];
export type ThemePreference = "light" | "dark" | GlassTheme;

/** Appearance font-size bounds (px) shared by settings validation and wheel zoom. */
export const FONT_SIZE_MIN = 12;
export const FONT_SIZE_MAX = 28;
export const FONT_SIZE_STEP = 1;

/** Save-time line ending policy; `preserve` keeps the document's detected EOL. */
export type SaveEol = "preserve" | "lf" | "crlf";

/** Baseline selection for the Git diff view. `head`/`previous` follow file history. */
export type GitBaselineMode = "auto" | "head" | "previous" | "index" | "commit";

/** Comparison flags aligned with git diff options. */
export interface GitDiffFlags {
  ignoreWhitespace: boolean;
  ignoreBlankLines: boolean;
  ignoreCrAtEol: boolean;
}

export type GitBranchSource = "remote" | "local";

export interface GitSettings {
  /** Git executable or command prefix; supports quoted paths and `wsl git`. */
  command: string;
  /** Default source for creating a new branch; dialogs may override temporarily. */
  branchSource: GitBranchSource;
  /** Default baseline; `auto` uses the file's latest commit. */
  baseline: GitBaselineMode;
  /** Commit reference used when `baseline` is `commit`. */
  ref: string;
  flags: GitDiffFlags;
  /** Read-only Git command timeout in seconds. */
  timeoutSeconds: number;
  /** Commit history page size for the diff commit picker. */
  historyPageSize: number;
}

export const GLASS_THEME_LABELS: Record<GlassTheme, string> = {
  glass: "深海蓝",
  "glass-light-blue": "浅蓝晨雾",
  "glass-forest": "森林深绿",
  "glass-mint": "薄荷浅绿",
  "glass-amber": "深琥珀",
  "glass-wheat": "浅麦黄",
  "glass-red": "绯红",
  "glass-pink": "樱粉",
};

export const GLASS_TOOLBAR_COLORS: Record<GlassTheme, string> = {
  glass: "#111827",
  "glass-light-blue": "#edf5ff",
  "glass-forest": "#0d211a",
  "glass-mint": "#edf9f4",
  "glass-amber": "#241a0d",
  "glass-wheat": "#fdf8eb",
  "glass-red": "#2a1016",
  "glass-pink": "#2a1226",
};

const LIGHT_GLASS_THEMES: readonly GlassTheme[] = ["glass-light-blue", "glass-mint", "glass-wheat"];

export function isGlassTheme(value: string): value is GlassTheme {
  return (GLASS_THEMES as readonly string[]).includes(value);
}

export function themeUsesDarkColors(theme: ThemePreference): boolean {
  return theme === "dark" || (isGlassTheme(theme) && !LIGHT_GLASS_THEMES.includes(theme));
}

export interface Settings {
  schemaVersion: number;
  appearance: {
    theme: ThemePreference;
    /** Preview prose font size in px. */
    fontSize: number;
    /** Max width (percent of content area) for embedded images in Markdown preview. */
    markdownImageMaxWidth: number;
    /** UI language; defaults to Chinese. */
    language: LanguagePreference;
  };
  editor: {
    /** Tab width in spaces; range 1-8. */
    tabSize: number;
    /** Tab inserts spaces instead of a hard tab. */
    insertSpaces: boolean;
    /** Show CodeMirror line numbers. */
    showLineNumbers: boolean;
    /** Line ending used when saving; preserve keeps the file's existing ending. */
    eol: SaveEol;
  };
  math: {
    /** KaTeX macros, one `\command = definition` per line. */
    macros: string;
    /** Parse `$...$` single-dollar inline math; off means only `$$...$$` and `\(...\)`. */
    singleDollar: boolean;
  };
  git: GitSettings;
  privacy: {
    logLevel: "error" | "warn" | "info" | "debug";
  };
  [key: string]: unknown;
}

export const SETTINGS_SCHEMA_VERSION = 1;

export const DEFAULT_SETTINGS: Settings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  appearance: { theme: "light", fontSize: 15, markdownImageMaxWidth: 50, language: "zh" },
  editor: { tabSize: 2, insertSpaces: true, showLineNumbers: true, eol: "preserve" },
  math: { macros: "\\Pr = \\operatorname{Pr}", singleDollar: true },
  git: {
    command: "git",
    branchSource: "remote",
    baseline: "auto",
    ref: "",
    flags: { ignoreWhitespace: false, ignoreBlankLines: false, ignoreCrAtEol: true },
    timeoutSeconds: 5,
    historyPageSize: 50,
  },
  privacy: { logLevel: "info" },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function pickNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

/**
 * Merge persisted settings with defaults: validate types and ranges per field,
 * keep unknown fields as-is. Version is only used for migration; no migrations yet.
 */
export function mergeSettings(raw: unknown): Settings {
  const source = isRecord(raw) ? raw : {};
  const appearance = isRecord(source.appearance) ? source.appearance : {};
  const editor = isRecord(source.editor) ? source.editor : {};
  const math = isRecord(source.math) ? source.math : {};
  const git = isRecord(source.git) ? source.git : {};
  const gitFlags = isRecord(git.flags) ? git.flags : {};
  const privacy = isRecord(source.privacy) ? source.privacy : {};

  return {
    ...source,
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    appearance: {
      ...appearance,
      theme: pickEnum(appearance.theme, ["light", "dark", ...GLASS_THEMES] as const, "light"),
      fontSize: pickNumber(
        appearance.fontSize,
        DEFAULT_SETTINGS.appearance.fontSize,
        FONT_SIZE_MIN,
        FONT_SIZE_MAX,
      ),
      markdownImageMaxWidth: pickNumber(
        appearance.markdownImageMaxWidth,
        DEFAULT_SETTINGS.appearance.markdownImageMaxWidth,
        30,
        100,
      ),
      language: pickEnum(
        appearance.language,
        ["system", "zh", "en"] as const,
        DEFAULT_SETTINGS.appearance.language,
      ),
    },
    editor: {
      tabSize: pickNumber(editor.tabSize, DEFAULT_SETTINGS.editor.tabSize, 1, 8),
      insertSpaces:
        typeof editor.insertSpaces === "boolean"
          ? editor.insertSpaces
          : DEFAULT_SETTINGS.editor.insertSpaces,
      showLineNumbers:
        typeof editor.showLineNumbers === "boolean"
          ? editor.showLineNumbers
          : DEFAULT_SETTINGS.editor.showLineNumbers,
      eol: pickEnum(editor.eol, ["preserve", "lf", "crlf"] as const, DEFAULT_SETTINGS.editor.eol),
    },
    math: {
      macros:
        typeof math.macros === "string" ? math.macros : DEFAULT_SETTINGS.math.macros,
      singleDollar:
        typeof math.singleDollar === "boolean"
          ? math.singleDollar
          : DEFAULT_SETTINGS.math.singleDollar,
    },
    git: {
      // Keep the raw value while typing: trimming here would swallow spaces
      // in paths such as "C:\Program Files\Git\bin\git.exe".
      command:
        typeof git.command === "string" && git.command.trim().length > 0
          ? git.command
          : DEFAULT_SETTINGS.git.command,
      branchSource: pickEnum(
        git.branchSource,
        ["remote", "local"] as const,
        DEFAULT_SETTINGS.git.branchSource,
      ),
      baseline: pickEnum(
        git.baseline,
        ["auto", "head", "previous", "index", "commit"] as const,
        DEFAULT_SETTINGS.git.baseline,
      ),
      ref: typeof git.ref === "string" ? git.ref.trim() : DEFAULT_SETTINGS.git.ref,
      flags: {
        ignoreWhitespace:
          typeof gitFlags.ignoreWhitespace === "boolean"
            ? gitFlags.ignoreWhitespace
            : DEFAULT_SETTINGS.git.flags.ignoreWhitespace,
        ignoreBlankLines:
          typeof gitFlags.ignoreBlankLines === "boolean"
            ? gitFlags.ignoreBlankLines
            : DEFAULT_SETTINGS.git.flags.ignoreBlankLines,
        ignoreCrAtEol:
          typeof gitFlags.ignoreCrAtEol === "boolean"
            ? gitFlags.ignoreCrAtEol
            : DEFAULT_SETTINGS.git.flags.ignoreCrAtEol,
      },
      timeoutSeconds: pickNumber(git.timeoutSeconds, DEFAULT_SETTINGS.git.timeoutSeconds, 1, 60),
      historyPageSize: pickNumber(
        git.historyPageSize,
        DEFAULT_SETTINGS.git.historyPageSize,
        10,
        100,
      ),
    },
    privacy: {
      ...privacy,
      logLevel: pickEnum(privacy.logLevel, ["error", "warn", "info", "debug"] as const, "info"),
    },
  };
}

/** Deep-merge a settings patch; used by the settings dialog to submit changed groups only. */
export function patchSettings(base: Settings, patch: unknown): Settings {
  if (!isRecord(patch)) return mergeSettings(base);
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = base[key];
    merged[key] = isRecord(value) && isRecord(current) ? { ...current, ...value } : value;
  }
  return mergeSettings(merged);
}

/**
 * Advance the appearance font size by one wheel step, clamped to the allowed
 * range. A negative delta (wheel up) enlarges the text; invalid input is ignored.
 */
export function stepFontSize(current: number, deltaY: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(deltaY)) return current;
  const direction = deltaY < 0 ? 1 : deltaY > 0 ? -1 : 0;
  if (direction === 0) return current;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, current + direction * FONT_SIZE_STEP));
}
