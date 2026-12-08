import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  patchSettings,
} from "../../src/shared/settings";

describe("Lite settings schema", () => {
  it("keeps appearance, editor, math and privacy groups", () => {
    expect(Object.keys(DEFAULT_SETTINGS).sort()).toEqual([
      "appearance",
      "editor",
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
    expect(Object.keys(DEFAULT_SETTINGS.math).sort()).toEqual(["singleDollar"]);
    expect(Object.keys(DEFAULT_SETTINGS.privacy)).toEqual(["logLevel"]);

    const serialized = JSON.stringify(DEFAULT_SETTINGS);
    expect(serialized).not.toContain("autoSave");
    expect(serialized).not.toContain("diagram");
    expect(serialized).not.toContain("git");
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
    expect("macros" in merged.math).toBe(false);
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
