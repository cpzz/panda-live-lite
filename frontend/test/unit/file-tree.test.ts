import { describe, expect, it } from "vitest";
import {
  parentDirectories,
  refreshPathsForRoot,
  relativePathToRoot,
} from "../../src/app/FileTree";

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

describe("relativePathToRoot", () => {
  it("returns the path inside the owning root with its original separators", () => {
    const root = "D:\\Workspace\\MyNotes";
    expect(relativePathToRoot(root, "D:\\Workspace\\MyNotes\\Sub\\doc.md")).toBe("Sub\\doc.md");
  });

  it("returns a dot for the root itself", () => {
    expect(relativePathToRoot("/home/Notes/", "/home/Notes")).toBe(".");
  });

  it("matches the root case-insensitively", () => {
    expect(relativePathToRoot("D:\\Workspace\\MyNotes", "d:\\workspace\\mynotes\\doc.md")).toBe(
      "doc.md",
    );
  });

  it("keeps the absolute path when the entry is outside the root", () => {
    expect(relativePathToRoot("/home/Notes", "/home/Other/doc.md")).toBe("/home/Other/doc.md");
  });
});

describe("refreshPathsForRoot", () => {
  it("returns the root and its expanded descendants only", () => {
    const root = "D:\\Workspace\\MyNotes\\";
    expect(
      refreshPathsForRoot(root, [
        root,
        "D:\\Workspace\\MyNotes\\SubDir",
        "D:\\Workspace\\MyNotes\\SubDir\\Deep",
        "D:\\Workspace\\Other",
      ]),
    ).toEqual([
      root,
      "D:\\Workspace\\MyNotes\\SubDir",
      "D:\\Workspace\\MyNotes\\SubDir\\Deep",
    ]);
  });

  it("returns just the root when nothing is expanded", () => {
    expect(refreshPathsForRoot("/home/Notes", [])).toEqual(["/home/Notes"]);
  });
});
