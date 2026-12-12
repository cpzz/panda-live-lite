import { describe, expect, it } from "vitest";
import { initialDiffViewForPath, resolveBaseline } from "../../src/app/useGitDiff";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";

describe("Git diff initial view", () => {
  it("starts Markdown documents in rendered diff and other files in split diff", () => {
    expect(initialDiffViewForPath("notes.MD")).toBe("rendered");
    expect(initialDiffViewForPath("C:\\docs\\guide.markdown")).toBe("rendered");
    expect(initialDiffViewForPath("main.ts")).toBe("split");
    expect(initialDiffViewForPath("notes.txt")).toBe("split");
  });
});

describe("Git diff baseline resolution", () => {
  it("auto starts at HEAD for the left side", () => {
    expect(resolveBaseline(DEFAULT_SETTINGS.git)).toEqual({ side: "head", ref: "" });
    expect(resolveBaseline({ ...DEFAULT_SETTINGS.git, baseline: "auto" })).toEqual({ side: "head", ref: "" });
  });

  it("honors explicit baseline preferences", () => {
    expect(resolveBaseline({ ...DEFAULT_SETTINGS.git, baseline: "head" })).toEqual({ side: "head", ref: "" });
    expect(resolveBaseline({ ...DEFAULT_SETTINGS.git, baseline: "previous" })).toEqual({ side: "commit", ref: "HEAD~1" });
    expect(resolveBaseline({ ...DEFAULT_SETTINGS.git, baseline: "index" })).toEqual({ side: "index", ref: "" });
    expect(resolveBaseline({ ...DEFAULT_SETTINGS.git, baseline: "commit", ref: "abc123" })).toEqual({ side: "commit", ref: "abc123" });
  });
});
