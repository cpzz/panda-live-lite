import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGitDiff } from "../../src/app/useGitDiff";
import type { DiffFlags } from "../../src/shared/diff";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";
import type { PandaBridge } from "../../src/shared/bridge";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
});

function Probe({ bridge, flags }: { bridge: PandaBridge; flags: DiffFlags }) {
  useGitDiff({
    bridge,
    path: "C:/repo/note.md",
    content: "a\nB\n",
    dirty: true,
    enabled: true,
    selection: { side: "head", ref: "" },
    flags,
    settings: DEFAULT_SETTINGS.git,
  });
  return null;
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 450));
  });
}

describe("useGitDiff baseline cache", () => {
  it("does not re-read the baseline when only comparison flags change", async () => {
    const text = vi.fn(async () => ({
      inRepo: true,
      repoRoot: "C:/repo",
      text: "a\nb\n",
      label: "HEAD",
      reason: "",
    }));
    const bridge = {
      git: {
        text,
        resolveRef: vi.fn(async () => "hash"),
        fileLog: vi.fn(async () => []),
      },
    } as unknown as PandaBridge;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const flags = { ...DEFAULT_SETTINGS.git.flags };

    act(() =>
      root!.render(
        <Probe bridge={bridge} flags={flags} />,
      ),
    );
    await settle();
    expect(text).toHaveBeenCalledTimes(1);

    act(() =>
      root!.render(
        <Probe bridge={bridge} flags={{ ...flags, ignoreWhitespace: true }} />,
      ),
    );
    await settle();
    expect(text).toHaveBeenCalledTimes(1);
  });
});
