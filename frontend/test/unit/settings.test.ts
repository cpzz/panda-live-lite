import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  patchSettings,
} from "../../src/shared/settings";

describe("Lite settings schema", () => {
  it("keeps only appearance, math and privacy groups", () => {
    expect(Object.keys(DEFAULT_SETTINGS).sort()).toEqual([
      "appearance",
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
    expect(Object.keys(DEFAULT_SETTINGS.math).sort()).toEqual(["macros", "singleDollar"]);
    expect(Object.keys(DEFAULT_SETTINGS.privacy)).toEqual(["logLevel"]);

    const serialized = JSON.stringify(DEFAULT_SETTINGS);
    expect(serialized).not.toContain("editor");
    expect(serialized).not.toContain("diagram");
    expect(serialized).not.toContain("git");
  });

  it("validates ranges and enum values on load", () => {
    const merged = mergeSettings({
      appearance: { theme: "glass-unknown", fontSize: 999 },
      math: { macros: "x".repeat(9_000), singleDollar: "yes" },
      privacy: { logLevel: "trace" },
    });

    expect(merged.appearance.theme).toBe("light");
    expect(merged.appearance.fontSize).toBe(28);
    expect(merged.math.macros).toHaveLength(8_000);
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
