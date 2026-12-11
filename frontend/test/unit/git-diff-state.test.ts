import { describe, expect, it } from "vitest";
import { resolveBaseline } from "../../src/app/useGitDiff";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";

describe("Git diff baseline resolution", () => {
  it("compares dirty documents against HEAD and clean ones against HEAD~1", () => {
    expect(resolveBaseline(DEFAULT_SETTINGS.git, true)).toEqual({ side: "head", ref: "" });
    expect(resolveBaseline(DEFAULT_SETTINGS.git, false)).toEqual({ side: "commit", ref: "HEAD~1" });
  });

  it("honors explicit baseline preferences", () => {
    expect(resolveBaseline({ ...DEFAULT_SETTINGS.git, baseline: "head" }, false)).toEqual({ side: "head", ref: "" });
    expect(resolveBaseline({ ...DEFAULT_SETTINGS.git, baseline: "previous" }, true)).toEqual({ side: "commit", ref: "HEAD~1" });
    expect(resolveBaseline({ ...DEFAULT_SETTINGS.git, baseline: "index" }, true)).toEqual({ side: "index", ref: "" });
    expect(resolveBaseline({ ...DEFAULT_SETTINGS.git, baseline: "commit", ref: "abc123" }, false)).toEqual({ side: "commit", ref: "abc123" });
  });
});
