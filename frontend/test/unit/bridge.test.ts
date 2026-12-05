import { describe, expect, it, vi } from "vitest";

vi.mock("../../wailsjs/go/main/App", () => ({
  GetSettings: vi.fn(async () => null),
  SaveSettings: vi.fn(async () => undefined),
  OpenFileDialog: vi.fn(async () => ""),
  OpenDirectoryDialog: vi.fn(async () => ""),
  ReadTextFile: vi.fn(async () => ""),
  ListMarkdownDirectory: vi.fn(async () => []),
  ClassifyDroppedPaths: vi.fn(async () => []),
  OpenExternal: vi.fn(async () => undefined),
}));

import { installBridge } from "../../src/shared/bridge";

describe("window.panda bridge", () => {
  it("installs one read-only bridge instance", () => {
    const first = installBridge();
    expect(installBridge()).toBe(first);
    expect(Object.keys(first).sort()).toEqual(["fs", "settings", "shell"]);
  });

  it("exposes only read capabilities", () => {
    const bridge = installBridge();
    expect(Object.keys(bridge.fs).sort()).toEqual([
      "classifyDroppedPaths",
      "listDirectory",
      "openDirectory",
      "openFile",
      "readText",
    ]);
    expect(Object.keys(bridge.shell)).toEqual(["openExternal"]);

    const fs = bridge.fs as unknown as Record<string, unknown>;
    for (const forbidden of [
      "writeText",
      "writeFile",
      "save",
      "saveAs",
      "create",
      "delete",
      "rename",
    ]) {
      expect(fs[forbidden]).toBeUndefined();
    }
  });
});
