import { describe, expect, it } from "vitest";
import {
  detachedDocuments,
  parentDirectories,
  refreshPathsForRoot,
  reorderRoots,
  relativePathToRoot,
  type TreeDocument,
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

describe("detachedDocuments", () => {
  const documents: TreeDocument[] = [
    { path: "D:\\ws\\in-root.md", name: "in-root.md" },
    { path: "D:\\outside\\loose.md", name: "loose.md" },
    { path: "untitled:/draft.md", name: "draft.md" },
  ];

  it("keeps untitled drafts and files outside every workspace root", () => {
    expect(detachedDocuments(documents, ["D:\\ws"])).toEqual([
      documents[1],
      documents[2],
    ]);
  });

  it("drops entries once their directory joins the workspace", () => {
    expect(detachedDocuments(documents, ["D:\\ws", "D:\\outside"])).toEqual([documents[2]]);
  });

  it("returns all documents for an empty workspace", () => {
    expect(detachedDocuments(documents, [])).toEqual(documents);
  });

  it("matches roots case-insensitively", () => {
    expect(detachedDocuments(documents, ["d:/WS"])).toEqual([documents[1], documents[2]]);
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

describe("reorderRoots", () => {
  const roots = ["D:\\ws\\a", "D:\\ws\\b", "D:\\ws\\c"];

  it("moves a root before another", () => {
    expect(reorderRoots(roots, "D:\\ws\\c", "D:\\ws\\a", "before")).toEqual([
      "D:\\ws\\c",
      "D:\\ws\\a",
      "D:\\ws\\b",
    ]);
  });

  it("moves a root after another", () => {
    expect(reorderRoots(roots, "D:\\ws\\a", "D:\\ws\\c", "after")).toEqual([
      "D:\\ws\\b",
      "D:\\ws\\c",
      "D:\\ws\\a",
    ]);
  });

  it("matches paths case-insensitively", () => {
    expect(reorderRoots(["D:\\ws\\A", "D:\\ws\\b"], "d:/WS/B", "D:\\ws\\A", "before")).toEqual([
      "D:\\ws\\b",
      "D:\\ws\\A",
    ]);
  });

  it("returns the original array for the same or unknown root", () => {
    expect(reorderRoots(roots, "D:\\ws\\a", "D:\\ws\\a", "after")).toBe(roots);
    expect(reorderRoots(roots, "D:\\ws\\missing", "D:\\ws\\a", "before")).toBe(roots);
    expect(reorderRoots(roots, "D:\\ws\\a", "D:\\ws\\missing", "before")).toEqual(roots);
  });
});
