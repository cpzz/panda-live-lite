import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGitDiff, type DiffSelection, type GitDiffViewState } from "../../src/app/useGitDiff";
import type { PandaBridge } from "../../src/shared/bridge";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
let captured: GitDiffViewState | null = null;
let fileLog: ReturnType<typeof vi.fn>;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
  captured = null;
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

function setup(
  text: (path: string, side: string, ref?: string) => Promise<unknown>,
  content: string,
  leftSelection: DiffSelection | null = null,
  rightSelection: DiffSelection | null = null,
): ReturnType<typeof vi.fn> {
  const spy = vi.fn(text);
  const bridge = {
    git: {
      text: spy,
      resolveRef: vi.fn(async () => "hash"),
      fileLog,
    },
  } as unknown as PandaBridge;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <Capture
        bridge={bridge}
        content={content}
        leftSelection={leftSelection}
        rightSelection={rightSelection}
      />,
    ),
  );
  return spy;
}

function Capture({
  bridge,
  content,
  leftSelection,
  rightSelection,
}: {
  bridge: PandaBridge;
  content: string;
  leftSelection: DiffSelection | null;
  rightSelection: DiffSelection | null;
}) {
  captured = useGitDiff({
    bridge,
    path: "C:/repo/note.md",
    content,
    enabled: true,
    leftSelection,
    rightSelection,
    flags: DEFAULT_SETTINGS.git.flags,
    settings: DEFAULT_SETTINGS.git,
  });
  return null;
}

describe("useGitDiff default baselines", () => {
  beforeEach(() => {
    fileLog = vi.fn(async () => []);
  });

  it("compares HEAD with the work tree by default", async () => {
    const spy = setup(async (_path, side) => ({
      inRepo: true,
      repoRoot: "C:/repo",
      text: side === "head" ? "head\n" : "work\n",
      label: side,
      reason: "",
    }), "unsaved buffer\n");
    await settle();
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "head", undefined);
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "worktree", undefined);
    expect(spy).not.toHaveBeenCalledWith("C:/repo/note.md", "buffer", undefined);
    expect(captured?.leftSelection).toEqual({ side: "head", ref: "" });
    expect(captured?.rightSelection).toEqual({ side: "worktree", ref: "" });
    expect(captured?.newLabel).toBe("工作区");
    expect(captured?.diff?.stats.changed).toBe(1);
  });

  it("compares HEAD~1 with HEAD when the work tree is clean", async () => {
    fileLog.mockResolvedValue([
      { hash: "latest-hash", shortHash: "latest", subject: "latest", author: "", date: "", body: "" },
      { hash: "parent-hash", shortHash: "parent", subject: "parent", author: "", date: "", body: "" },
    ]);
    const spy = setup(
      async (_path, side, ref) => ({
        inRepo: true,
        repoRoot: "C:/repo",
        text: ref === "parent-hash" ? "old\n" : "latest\n",
        label: side,
        reason: "",
      }),
      "latest\n",
    );
    await settle();
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "commit", "latest-hash");
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "commit", "parent-hash");
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "worktree", undefined);
    expect(captured?.leftSelection).toEqual({ side: "commit", ref: "parent-hash", label: "HEAD~1" });
    expect(captured?.rightSelection).toEqual({ side: "commit", ref: "latest-hash", label: "HEAD" });
  });

  it("compares HEAD with the work tree when the work tree is dirty", async () => {
    fileLog.mockResolvedValue([
      { hash: "latest-hash", shortHash: "latest", subject: "latest", author: "", date: "", body: "" },
      { hash: "parent-hash", shortHash: "parent", subject: "parent", author: "", date: "", body: "" },
    ]);
    const spy = setup(
      async (_path, side, ref) => ({
        inRepo: true,
        repoRoot: "C:/repo",
        text: side === "worktree" ? "dirty\n" : ref === "parent-hash" ? "old\n" : "latest\n",
        label: side,
        reason: "",
      }),
      "dirty\n",
    );
    await settle();
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "commit", "latest-hash");
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "worktree", undefined);
    expect(spy).not.toHaveBeenCalledWith("C:/repo/note.md", "commit", "parent-hash");
    expect(captured?.leftSelection).toEqual({ side: "commit", ref: "latest-hash", label: "HEAD" });
    expect(captured?.rightSelection).toEqual({ side: "worktree", ref: "" });
  });

  it("resolves HEAD from the latest commit that changed the file", async () => {
    fileLog.mockResolvedValue([
      { hash: "latest-hash", shortHash: "latest", subject: "latest", author: "", date: "", body: "" },
    ]);
    const spy = setup(
      async (_path, side, ref) => ({
        inRepo: true,
        repoRoot: "C:/repo",
        text: side === "worktree" ? "work\n" : ref === "latest-hash" ? "latest\n" : "head\n",
        label: side,
        reason: "",
      }),
      "work\n",
      { side: "head", ref: "" },
      { side: "worktree", ref: "" },
    );
    await settle();
    expect(fileLog).toHaveBeenCalledWith("C:/repo/note.md", 1, 0);
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "commit", "latest-hash");
    expect(captured?.leftSelection).toEqual({ side: "commit", ref: "latest-hash", label: "HEAD" });
    expect(captured?.label).toBe("HEAD");
    expect(captured?.oldLabel).toBe("HEAD · hash");
  });

  it("resolves HEAD~1 from the file history", async () => {
    fileLog.mockResolvedValue([
      { hash: "head-hash", shortHash: "head", subject: "head", author: "", date: "", body: "" },
      { hash: "parent-hash", shortHash: "parent", subject: "parent", author: "", date: "", body: "" },
    ]);
    const spy = setup(
      async (_path, side, ref) => ({
        inRepo: true,
        repoRoot: "C:/repo",
        text: side === "head" ? "head\n" : ref === "parent-hash" ? "old\n" : "other\n",
        label: side,
        reason: "",
      }),
      "head\n",
      { side: "commit", ref: "HEAD~1" },
      { side: "head", ref: "" },
    );
    await settle();
    expect(fileLog).toHaveBeenCalledWith("C:/repo/note.md", 2, 0);
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "commit", "parent-hash");
    expect(captured?.leftSelection).toEqual({ side: "commit", ref: "parent-hash", label: "HEAD~1" });
    expect(captured?.label).toBe("HEAD~1");
    expect(captured?.oldLabel).toBe("HEAD~1 · hash");
  });

  it("falls back to HEAD when the file has no previous commit", async () => {
    setup(
      async () => ({
        inRepo: true,
        repoRoot: "C:/repo",
        text: "same\n",
        label: "HEAD",
        reason: "",
      }),
      "same\n",
      { side: "commit", ref: "HEAD~1" },
      { side: "head", ref: "" },
    );
    await settle();
    expect(captured?.leftSelection).toEqual({ side: "head", ref: "" });
    expect(captured?.label).toBe("HEAD");
  });
});
