import { describe, expect, it } from "vitest";
import {
  WORKSPACE_CHANGED_EVENT,
  parseWorkspaceChanges,
} from "../../src/shared/workspace-change";

describe("parseWorkspaceChanges", () => {
  it("accepts backend directory and document changes", () => {
    expect(
      parseWorkspaceChanges({
        changes: [
          { path: "C:\\work", type: "change" },
          { path: "C:\\work\\note.md", type: "unlink" },
          { path: "C:\\work\\new.md", type: "add" },
        ],
      }),
    ).toEqual([
      { path: "C:\\work", type: "change" },
      { path: "C:\\work\\note.md", type: "unlink" },
      { path: "C:\\work\\new.md", type: "add" },
    ]);
  });

  it("uses the documented Wails event channel", () => {
    expect(WORKSPACE_CHANGED_EVENT).toBe("app:workspace-changed");
  });

  it("drops malformed payloads and entries", () => {
    expect(parseWorkspaceChanges(null)).toEqual([]);
    expect(parseWorkspaceChanges({ changes: "not-an-array" })).toEqual([]);
    expect(
      parseWorkspaceChanges({
        changes: [null, { path: "", type: "add" }, { path: "a.md", type: "rename" }, 42],
      }),
    ).toEqual([]);
  });
});
