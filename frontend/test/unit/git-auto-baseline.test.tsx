import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGitDiff, type GitDiffViewState } from "../../src/app/useGitDiff";
import type { PandaBridge } from "../../src/shared/bridge";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
let captured: GitDiffViewState | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
  captured = null;
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 450));
  });
}

function setup(text: (path: string, side: string, ref?: string) => Promise<unknown>, content: string): ReturnType<typeof vi.fn> {
  const spy = vi.fn(text);
  const bridge = {
    git: {
      text: spy,
      resolveRef: vi.fn(async () => "hash"),
      fileLog: vi.fn(async () => []),
    },
  } as unknown as PandaBridge;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <Capture bridge={bridge} content={content} />,
    ),
  );
  return spy;
}

function Capture({ bridge, content }: { bridge: PandaBridge; content: string }) {
  captured = useGitDiff({
    bridge,
    path: "C:/repo/note.md",
    content,
    enabled: true,
    selection: null,
    flags: DEFAULT_SETTINGS.git.flags,
    settings: DEFAULT_SETTINGS.git,
  });
  return null;
}

describe("useGitDiff auto baseline", () => {
  it("falls back to HEAD~1 when the buffer matches HEAD", async () => {
    const spy = setup(async (_path, side) => ({
      inRepo: true,
      repoRoot: "C:/repo",
      text: side === "head" ? "same\n" : "old\n",
      label: side,
      reason: "",
    }), "same\n");
    await settle();
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "head", undefined);
    expect(spy).toHaveBeenCalledWith("C:/repo/note.md", "commit", "HEAD~1");
    expect(captured?.status).toBe("ready");
    expect(captured?.label).toBe("HEAD~1");
    expect(captured?.oldHash).toBe("hash");
    expect(captured?.newHash).toBe("hash");
    expect(captured?.diff?.stats.changed).toBe(1);
    expect(captured?.rows.some((row) => row.kind === "change")).toBe(true);
  });

  it("stays on HEAD when the buffer has unsaved changes", async () => {
    const spy = setup(async () => ({
      inRepo: true,
      repoRoot: "C:/repo",
      text: "head\n",
      label: "HEAD",
      reason: "",
    }), "edited\n");
    await settle();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(captured?.label).toBe("HEAD");
    expect(captured?.diff?.stats.changed).toBe(1);
  });

  it("keeps a single baseline label when neither has changes", async () => {
    setup(async () => ({
      inRepo: true,
      repoRoot: "C:/repo",
      text: "same\n",
      label: "HEAD",
      reason: "",
    }), "same\n");
    await settle();
    expect(captured?.label).toBe("HEAD~1");
    expect(captured?.diff?.hunks).toHaveLength(0);
  });
});
