import { describe, expect, it } from "vitest";
import { resolveBaseline } from "../../src/app/useGitDiff";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";

describe("Git diff baseline resolution", () => {
  it("auto starts at HEAD and leaves HEAD~1 fallback to the diff effect", () => {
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
