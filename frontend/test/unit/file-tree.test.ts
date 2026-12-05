import { describe, expect, it } from "vitest";
import { parentDirectories } from "../../src/app/FileTree";

describe("parentDirectories", () => {
  it("preserves the original case of directory segments", () => {
    const root = "D:\\Workspace\\MyNotes";
    const file = "D:\\Workspace\\MyNotes\\SubDir\\Deep\\doc.md";

    expect(parentDirectories(root, file)).toEqual([
      root,
      "D:\\Workspace\\MyNotes\\SubDir",
      "D:\\Workspace\\MyNotes\\SubDir\\Deep",
    ]);
  });

  it("matches the root case-insensitively and rebuilds from the root's own casing", () => {
    const root = "D:\\Workspace\\MyNotes";
    const file = "d:\\workspace\\mynotes\\SubDir\\doc.md";

    expect(parentDirectories(root, file)).toEqual([root, "D:\\Workspace\\MyNotes\\SubDir"]);
  });

  it("returns only the root for a file directly inside it", () => {
    const root = "/home/Notes";
    expect(parentDirectories(root, "/home/Notes/readme.md")).toEqual([root]);
  });

  it("returns an empty list when the file is outside the root", () => {
    expect(parentDirectories("D:\\Workspace\\MyNotes", "D:\\Other\\doc.md")).toEqual([]);
  });
});
