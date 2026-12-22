import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  mergeSettings,
  patchSettings,
  stepFontSize,
} from "../../src/shared/settings";

describe("Lite settings schema", () => {
  it("keeps appearance, editor, math, git and privacy groups", () => {
    expect(Object.keys(DEFAULT_SETTINGS).sort()).toEqual([
      "appearance",
      "editor",
      "git",
      "math",
      "privacy",
      "schemaVersion",
    ]);
    expect(Object.keys(DEFAULT_SETTINGS.appearance).sort()).toEqual([
      "fontSize",
      "language",
      "markdownImageMaxWidth",
      "theme",
    ]);
    expect(Object.keys(DEFAULT_SETTINGS.editor).sort()).toEqual([
      "eol",
      "insertSpaces",
      "showLineNumbers",
      "tabSize",
    ]);
    expect(Object.keys(DEFAULT_SETTINGS.math).sort()).toEqual(["macros", "singleDollar"]);
    expect(Object.keys(DEFAULT_SETTINGS.git).sort()).toEqual([
      "baseline",
      "branchSource",
      "command",
      "flags",
      "historyPageSize",
      "ref",
      "timeoutSeconds",
    ]);
    expect(Object.keys(DEFAULT_SETTINGS.git.flags).sort()).toEqual([
      "ignoreBlankLines",
      "ignoreCrAtEol",
      "ignoreWhitespace",
    ]);
    expect(Object.keys(DEFAULT_SETTINGS.privacy)).toEqual(["logLevel"]);

    const serialized = JSON.stringify(DEFAULT_SETTINGS);
    expect(serialized).not.toContain("autoSave");
    expect(serialized).not.toContain("diagram");
  });

  it("validates git settings on load", () => {
    const merged = mergeSettings({
      git: {
        command: "",
        baseline: "unknown",
        ref: "HEAD~3",
        flags: { ignoreWhitespace: "yes", ignoreBlankLines: true, ignoreCrAtEol: false },
        timeoutSeconds: 999,
        historyPageSize: 3,
      },
    });

    expect(merged.git.command).toBe("git");
    expect(
      mergeSettings({ git: { command: "C:\\Program Files\\Git\\bin\\git.exe" } }).git.command,
    ).toBe("C:\\Program Files\\Git\\bin\\git.exe");
    expect(merged.git.baseline).toBe("auto");
    expect(merged.git.ref).toBe("HEAD~3");
    expect(merged.git.flags).toEqual({
      ignoreWhitespace: false,
      ignoreBlankLines: true,
      ignoreCrAtEol: false,
    });
    expect(merged.git.timeoutSeconds).toBe(60);
    expect(merged.git.historyPageSize).toBe(10);
  });

  it("validates ranges and enum values on load", () => {
    const merged = mergeSettings({
      appearance: { theme: "glass-unknown", fontSize: 999 },
      editor: { tabSize: 99, insertSpaces: "yes", eol: "cr" },
      math: { macros: "legacy macro", singleDollar: "yes" },
      privacy: { logLevel: "trace" },
    });

    expect(merged.appearance.theme).toBe("light");
    expect(merged.appearance.fontSize).toBe(28);
    expect(merged.editor.tabSize).toBe(8);
    expect(merged.editor.insertSpaces).toBe(true);
    expect(merged.editor.eol).toBe("preserve");
    expect(merged.math.macros).toBe("legacy macro");
    expect(merged.math.singleDollar).toBe(true);
    expect(merged.privacy.logLevel).toBe("info");
  });

  it("patches one group without dropping the others", () => {
    const next = patchSettings(DEFAULT_SETTINGS, { math: { singleDollar: false } });

    expect(next.math.singleDollar).toBe(false);
    expect(next.appearance.theme).toBe(DEFAULT_SETTINGS.appearance.theme);
    expect(next.privacy.logLevel).toBe(DEFAULT_SETTINGS.privacy.logLevel);
  });
});

describe("stepFontSize", () => {
  it("enlarges on wheel up and shrinks on wheel down", () => {
    expect(stepFontSize(15, -100)).toBe(16);
    expect(stepFontSize(15, 100)).toBe(14);
  });

  it("clamps to the validated font-size range", () => {
    expect(stepFontSize(FONT_SIZE_MAX, -100)).toBe(FONT_SIZE_MAX);
    expect(stepFontSize(FONT_SIZE_MIN, 100)).toBe(FONT_SIZE_MIN);
  });

  it("ignores neutral and invalid input", () => {
    expect(stepFontSize(15, 0)).toBe(15);
    expect(stepFontSize(Number.NaN, -100)).toBe(Number.NaN);
    expect(stepFontSize(15, Number.NaN)).toBe(15);
  });
});
