import { describe, expect, it, vi } from "vitest";
import type { PandaBridge } from "../../src/shared/bridge";
import { reorderDocuments } from "../../src/app/TabBar";
import {
  addRecent,
  buildSession,
  EMPTY_SESSION,
  maxLockOrder,
  parseSession,
  SESSION_SCHEMA_VERSION,
} from "../../src/shared/session";
import { loadSession, restoreSession, saveSession } from "../../src/services/session-store";

function bridgeWith(overrides: Partial<PandaBridge> = {}): PandaBridge {
  return {
    session: {
      get: vi.fn(async () => null),
      save: vi.fn(async () => null),
    },
    fs: {
      openFile: vi.fn(async () => ""),
      openDirectory: vi.fn(async () => ""),
      selectGitExecutable: vi.fn(async () => ""),
      readText: vi.fn(async () => ""),
      readImage: vi.fn(async () => ({ mime: "image/png", data: "" })),
      readBase64: vi.fn(async () => ({ mime: "image/png", data: "" })),
      saveImage: vi.fn(async () => ({ path: "assets/pic.png" })),
      readDocument: vi.fn(async () => ({
        content: "", hash: "", eol: "lf", bom: false, encoding: "utf8",
        readOnly: false, size: 0, modifiedAt: 0,
      })),
      stat: vi.fn(async () => ({ size: 0, modifiedAt: 0 })),
      listDirectory: vi.fn(async () => []),
      classifyDroppedPaths: vi.fn(async () => []),
    },
    shell: { openExternal: vi.fn(async () => {}) },
    ...overrides,
  } as PandaBridge;
}

describe("Lite session schema", () => {
  it("returns an empty session for missing or malformed payloads", () => {
    expect(parseSession(null)).toEqual(EMPTY_SESSION);
    expect(parseSession("not an object")).toEqual(EMPTY_SESSION);
    expect(parseSession({ rootPaths: "C:\\docs" })).toEqual(EMPTY_SESSION);
  });

  it("sanitizes paths, locks and active document on load", () => {
    const parsed = parseSession({
      rootPaths: ["C:\\docs", "C:\\docs", "", 42, "D:\\notes"],
      documents: [
        { path: "C:\\docs\\a.md", name: "a.md", locked: true, lockOrder: 3 },
        { path: "", name: "bad.md", locked: false },
        { path: "C:\\docs\\b.md", name: "b.md", locked: "yes" },
        null,
      ],
      activePath: "missing.md",
    });

    expect(parsed.schemaVersion).toBe(SESSION_SCHEMA_VERSION);
    expect(parsed.rootPaths).toEqual(["C:\\docs", "D:\\notes"]);
    expect(parsed.documents).toEqual([
      { path: "C:\\docs\\a.md", name: "a.md", locked: true, lockOrder: 3 },
      { path: "C:\\docs\\b.md", name: "b.md", locked: false, lockOrder: undefined },
    ]);
    expect(parsed.activePath).toBe("C:\\docs\\a.md");
  });

  it("sanitizes untitled drafts and drops those without a tab", () => {
    const parsed = parseSession({
      documents: [
        { path: "untitled:/untitled.md", name: "untitled.md", locked: false },
        { path: "C:\\docs\\a.md", name: "a.md", locked: false },
      ],
      drafts: [
        { path: "untitled:/untitled.md", name: "untitled.md", content: "draft", locked: true, lockOrder: 2 },
        { path: "untitled:/missing.md", name: "missing.md", content: "orphan", locked: false },
        { path: "C:\\docs\\a.md", name: "a.md", content: "not a draft", locked: false },
        null,
      ],
      activePath: "untitled:/untitled.md",
    });

    expect(parsed.drafts).toEqual([
      {
        path: "untitled:/untitled.md",
        name: "untitled.md",
        content: "draft",
        locked: true,
        lockOrder: 2,
      },
    ]);
    expect(parsed.activePath).toBe("untitled:/untitled.md");
  });

  it("sanitizes recent files, drops untitled entries and caps the list", () => {
    const raw = {
      recent: [
        { path: "C:/docs/FIRST.md", name: "FIRST.md", openedAt: -4 },
        { path: "C:/docs/FIRST.MD", name: "duplicate.md", openedAt: 100 },
        { path: "untitled:/untitled.md", name: "untitled.md", openedAt: 200 },
        { path: "", name: "bad.md", openedAt: 300 },
        null,
        ...Array.from({ length: 14 }, (_, index) => ({
          path: `C:/docs/${index}.md`,
          name: `${index}.md`,
          openedAt: index,
        })),
      ],
    };
    const parsed = parseSession(raw);

    expect(parsed.recent).toHaveLength(12);
    expect(parsed.recent[0]).toEqual({
      path: "C:\\docs\\FIRST.md",
      name: "FIRST.md",
      openedAt: 0,
    });
    expect(parsed.recent[1]?.path).toBe("C:\\docs\\0.md");
    expect(parsed.recent.every((entry) => entry.openedAt >= 0)).toBe(true);
    expect(parsed.recent.some((entry) => entry.name === "duplicate.md")).toBe(false);
  });

  it("adds a recent file to the front and de-duplicates by path key", () => {
    const list = [
      { path: "C:\\docs\\a.md", name: "a.md", openedAt: 1 },
      { path: "D:\\notes\\b.md", name: "b.md", openedAt: 2 },
    ];
    const updated = addRecent(list, {
      path: "C:/DOCS/A.md",
      name: "A.md",
      openedAt: 3,
    });

    expect(updated).toEqual([
      { path: "C:/DOCS/A.md", name: "A.md", openedAt: 3 },
      { path: "D:\\notes\\b.md", name: "b.md", openedAt: 2 },
    ]);
    expect(list).toHaveLength(2);
  });

  it("keeps recent files independent from tabs when building a snapshot", () => {
    const snapshot = buildSession({
      rootPaths: [],
      documents: [],
      activePath: "",
      recent: [{ path: "C:/docs/closed.md", name: "closed.md", openedAt: 5 }],
    });
    expect(snapshot.documents).toEqual([]);
    expect(snapshot.recent).toEqual([
      { path: "C:\\docs\\closed.md", name: "closed.md", openedAt: 5 },
    ]);
  });

  it("collapses path variants of the same file into one tab", () => {
    const parsed = parseSession({
      documents: [
        { path: "D:\\notes\\a.md", name: "a.md", locked: false },
        { path: "D:\\notes\\.\\a.md", name: "a.md", locked: false },
        { path: "D:/notes/A.md", name: "A.md", locked: true, lockOrder: 1 },
      ],
      activePath: "D:/notes/./a.md",
    });

    expect(parsed.documents).toEqual([
      { path: "D:\\notes\\a.md", name: "a.md", locked: false, lockOrder: undefined },
    ]);
    expect(parsed.activePath).toBe("D:\\notes\\a.md");
  });

  it("keeps the dragged tab order when building a snapshot", () => {
    const snapshot = buildSession({
      rootPaths: [],
      documents: [
        { path: "a.md", name: "a.md", locked: false },
        { path: "b.md", name: "b.md", locked: false },
        { path: "c.md", name: "c.md", locked: false },
      ],
      activePath: "b.md",
    });
    const reordered = reorderDocuments(snapshot.documents, "c.md", "a.md", "before");

    expect(reordered.map((item) => item.path)).toEqual(["c.md", "a.md", "b.md"]);
    expect(
      buildSession({ rootPaths: [], documents: reordered, activePath: "b.md" }).documents.map(
        (item) => item.path,
      ),
    ).toEqual(["c.md", "a.md", "b.md"]);
  });

  it("drops duplicate documents and keeps lock order when building a snapshot", () => {
    const snapshot = buildSession({
      rootPaths: ["C:\\docs"],
      documents: [
        { path: "a.md", name: "a.md", locked: true, lockOrder: 2 },
        { path: "a.md", name: "a.md", locked: true, lockOrder: 2 },
        { path: "b.md", name: "b.md", locked: false },
      ],
      activePath: "b.md",
    });

    expect(snapshot.documents.map((item) => item.path)).toEqual(["a.md", "b.md"]);
    expect(snapshot.activePath).toBe("b.md");
    expect(maxLockOrder(snapshot.documents)).toBe(2);
  });

  it("keeps untitled content in a session snapshot", () => {
    const snapshot = buildSession({
      rootPaths: [],
      documents: [{ path: "untitled:/untitled.md", name: "untitled.md", locked: false }],
      activePath: "untitled:/untitled.md",
      drafts: [
        { path: "untitled:/untitled.md", name: "untitled.md", content: "# draft", locked: false },
      ],
    });
    expect(snapshot.drafts.map((draft) => draft.content)).toEqual(["# draft"]);
  });
});

describe("Lite session store", () => {
  it("loads through the bridge and falls back on failure", async () => {
    const payload = { rootPaths: ["C:\\docs"], documents: [], activePath: "" };
    const ok = bridgeWith({ session: { get: vi.fn(async () => payload), save: vi.fn(async () => null) } });
    expect((await loadSession(ok)).rootPaths).toEqual(["C:\\docs"]);

    const failing = bridgeWith({
      session: { get: vi.fn(async () => { throw new Error("unreadable"); }), save: vi.fn(async () => null) },
    });
    expect(await loadSession(failing)).toEqual(EMPTY_SESSION);
  });

  it("drops roots and documents that no longer exist", async () => {
    const bridge = bridgeWith({
      fs: {
        openFile: vi.fn(async () => ""),
        openDirectory: vi.fn(async () => ""),
      selectGitExecutable: vi.fn(async () => ""),
        readText: vi.fn(async (path: string) => {
          if (path === "C:\\docs\\gone.md") throw new Error("missing");
          return `# ${path}`;
        }),
        readImage: vi.fn(async () => ({ mime: "image/png", data: "" })),
        readBase64: vi.fn(async () => ({ mime: "image/png", data: "" })),
        saveImage: vi.fn(async () => ({ path: "assets/pic.png" })),
        stat: vi.fn(async () => ({ size: 0, modifiedAt: 0 })),
        listDirectory: vi.fn(async (path: string) => {
          if (path === "D:\\gone") throw new Error("missing");
          return [];
        }),
        classifyDroppedPaths: vi.fn(async () => []),
        readDocument: vi.fn(async () => ({
          content: "",
          hash: "hash-1",
          eol: "lf",
          bom: false,
          encoding: "utf-8",
          readOnly: false,
          size: 0,
          modifiedAt: 0,
        })),
        writeText: vi.fn(async () => ({ hash: "hash-2", size: 0, modifiedAt: 0 })),
        createDocument: vi.fn(async () => ({ hash: "hash-2", size: 0, modifiedAt: 0 })),
        rename: vi.fn(async () => "renamed.md"),
        watchDocument: vi.fn(async () => "watch-1"),
        unwatchDocument: vi.fn(async () => undefined),
        watchWorkspace: vi.fn(async () => "workspace-1"),
        unwatchWorkspace: vi.fn(async () => undefined),
        searchWorkspace: vi.fn(async () => ({ hits: [], truncated: false })),
      },
    });
    const session = parseSession({
      rootPaths: ["C:\\docs", "D:\\gone"],
      documents: [
        { path: "C:\\docs\\a.md", name: "a.md", locked: true, lockOrder: 1 },
        { path: "C:\\docs\\gone.md", name: "gone.md", locked: false },
      ],
      activePath: "C:\\docs\\gone.md",
    });

    const result = await restoreSession(bridge, session);
    expect(result.session.rootPaths).toEqual(["C:\\docs"]);
    expect(result.session.documents.map((item) => item.path)).toEqual(["C:\\docs\\a.md"]);
    expect(result.session.activePath).toBe("C:\\docs\\a.md");
    expect(result.contents.get("C:\\docs\\a.md")).toBe("# C:\\docs\\a.md");
    expect(result.contents.has("C:\\docs\\gone.md")).toBe(false);
  });

  it("restores untitled drafts without reading them from disk", async () => {
    const readText = vi.fn(async (path: string) => `disk:${path}`);
    const bridge = bridgeWith({
      fs: {
        openFile: vi.fn(async () => ""),
        openDirectory: vi.fn(async () => ""),
      selectGitExecutable: vi.fn(async () => ""),
        readText,
        readImage: vi.fn(async () => ({ mime: "image/png", data: "" })),
        readBase64: vi.fn(async () => ({ mime: "image/png", data: "" })),
        saveImage: vi.fn(async () => ({ path: "assets/pic.png" })),
        readDocument: vi.fn(async () => ({
          content: "",
          hash: "hash",
          eol: "lf",
          bom: false,
          encoding: "utf-8",
          readOnly: false,
          size: 0,
          modifiedAt: 0,
        })),
        writeText: vi.fn(async () => ({ hash: "hash", size: 0, modifiedAt: 0 })),
        createDocument: vi.fn(async () => ({ hash: "hash", size: 0, modifiedAt: 0 })),
        rename: vi.fn(async () => "renamed.md"),
        listDirectory: vi.fn(async () => []),
        stat: vi.fn(async () => null),
        classifyDroppedPaths: vi.fn(async () => []),
        watchDocument: vi.fn(async () => "watch-1"),
        unwatchDocument: vi.fn(async () => undefined),
        watchWorkspace: vi.fn(async () => "workspace-1"),
        unwatchWorkspace: vi.fn(async () => undefined),
        searchWorkspace: vi.fn(async () => ({ hits: [], truncated: false })),
      },
    });
    const session = parseSession({
      documents: [
        { path: "untitled:/untitled.md", name: "untitled.md", locked: false },
        { path: "C:\\docs\\a.md", name: "a.md", locked: false },
      ],
      drafts: [
        { path: "untitled:/untitled.md", name: "untitled.md", content: "draft body", locked: false },
      ],
      activePath: "untitled:/untitled.md",
    });

    const result = await restoreSession(bridge, session);
    expect(readText).not.toHaveBeenCalledWith("untitled:/untitled.md");
    expect(result.contents.get("untitled:/untitled.md")).toBe("draft body");
    expect(result.contents.get("C:\\docs\\a.md")).toBe("disk:C:\\docs\\a.md");
    expect(result.session.activePath).toBe("untitled:/untitled.md");
  });

  it("saves through the bridge without propagating errors", async () => {
    const save = vi.fn(async () => null);
    await saveSession(bridgeWith({ session: { get: vi.fn(async () => null), save } }), EMPTY_SESSION);
    expect(save).toHaveBeenCalledWith(EMPTY_SESSION);

    const failing = vi.fn(async () => { throw new Error("disk full"); });
    await expect(
      saveSession(
        bridgeWith({ session: { get: vi.fn(async () => null), save: failing } }),
        EMPTY_SESSION,
      ),
    ).resolves.toBeUndefined();
  });
});
