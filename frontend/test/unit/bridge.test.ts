import { describe, expect, it, vi } from "vitest";

vi.mock("../../wailsjs/go/backend/App", () => ({
  GetSettings: vi.fn(async () => null),
  SaveSettings: vi.fn(async () => undefined),
  GetSession: vi.fn(async () => null),
  SaveSession: vi.fn(async () => undefined),
  OpenFileDialog: vi.fn(async () => ""),
  OpenDirectoryDialog: vi.fn(async () => ""),
  ReadTextFile: vi.fn(async () => ""),
  StatFile: vi.fn(async () => ({ size: 0, modifiedAt: 0 })),
  ListMarkdownDirectory: vi.fn(async () => []),
  ClassifyDroppedPaths: vi.fn(async () => []),
  WatchDocument: vi.fn(async () => "watch-1"),
  UnwatchDocument: vi.fn(async () => undefined),
  OpenExternal: vi.fn(async () => undefined),
  GetFileAssociation: vi.fn(async () => false),
  SetFileAssociation: vi.fn(async () => undefined),
  GetPendingOpenPaths: vi.fn(async (): Promise<string[]> => []),
  ConfirmAction: vi.fn(async () => true),
}));

import { SettingsStore } from "../../src/services/settings-store";
import { installBridge } from "../../src/shared/bridge";

describe("window.panda bridge", () => {
  it("installs one read-only bridge instance", () => {
    const first = installBridge();
    expect(installBridge()).toBe(first);
    expect(Object.keys(first).sort()).toEqual(["fs", "session", "settings", "shell", "ui"]);
  });

  it("exposes only read capabilities", () => {
    const bridge = installBridge();
    expect(Object.keys(bridge.fs).sort()).toEqual([
      "classifyDroppedPaths",
      "listDirectory",
      "openDirectory",
      "openFile",
      "readImage",
      "readText",
      "stat",
      "unwatchDocument",
      "watchDocument",
    ]);
    expect(Object.keys(bridge.shell).sort()).toEqual([
      "getFileAssociation",
      "getPendingOpenPaths",
      "openExternal",
      "setFileAssociation",
    ]);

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

  it("delegates document watch lifecycle", async () => {
    const { WatchDocument, UnwatchDocument } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();
    expect(await bridge.fs.watchDocument("D:\\notes\\a.md")).toBe("watch-1");
    await bridge.fs.unwatchDocument("watch-1");
    expect(WatchDocument).toHaveBeenCalledWith("D:\\notes\\a.md");
    expect(UnwatchDocument).toHaveBeenCalledWith("watch-1");
  });

  it("persists the session snapshot without exposing document writes", async () => {
    const { GetSession, SaveSession } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();
    expect(Object.keys(bridge.session).sort()).toEqual(["get", "save"]);

    const snapshot = { rootPaths: [], documents: [], activePath: "" };
    await bridge.session.get();
    await bridge.session.save(snapshot);
    expect(GetSession).toHaveBeenCalled();
    expect(SaveSession).toHaveBeenCalledWith(snapshot);
  });

  it("passes plain objects to the RawMessage bindings", async () => {
    const { SaveSettings } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();
    const settings = { appearance: { theme: "dark" } };

    await bridge.settings.update(settings);
    expect(SaveSettings).toHaveBeenCalledWith(settings);
  });

  it("reads and writes the file association through the native bindings", async () => {
    const { GetFileAssociation, SetFileAssociation } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();

    vi.mocked(GetFileAssociation).mockResolvedValueOnce(true);
    await expect(bridge.shell.getFileAssociation()).resolves.toBe(true);
    expect(GetFileAssociation).toHaveBeenCalled();

    await bridge.shell.setFileAssociation(true);
    expect(SetFileAssociation).toHaveBeenCalledWith(true);
  });

  it("reads launch Markdown paths through the native binding", async () => {
    const { GetPendingOpenPaths } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();

    vi.mocked(GetPendingOpenPaths).mockResolvedValueOnce(["C:\\docs\\readme.md"]);
    await expect(bridge.shell.getPendingOpenPaths()).resolves.toEqual(["C:\\docs\\readme.md"]);
    expect(GetPendingOpenPaths).toHaveBeenCalled();
  });

  it("routes confirmations to the native dialog and fails safe on error", async () => {
    const { ConfirmAction } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();
    expect(Object.keys(bridge.ui)).toEqual(["confirm"]);

    await expect(bridge.ui.confirm("Title", "Message")).resolves.toBe(true);
    expect(ConfirmAction).toHaveBeenCalledWith("Title", "Message");

    vi.mocked(ConfirmAction).mockRejectedValueOnce(new Error("dialog failed"));
    await expect(bridge.ui.confirm("Title", "Message")).resolves.toBe(false);
  });

  it("reads file metadata as a nullable value", async () => {
    const { StatFile } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();

    vi.mocked(StatFile).mockResolvedValueOnce({ size: 1234, modifiedAt: 1 } as never);
    await expect(bridge.fs.stat("readme.md")).resolves.toEqual({ size: 1234, modifiedAt: 1 });
    vi.mocked(StatFile).mockRejectedValueOnce(new Error("missing file"));
    await expect(bridge.fs.stat("missing.md")).resolves.toBeNull();
  });

  it("restores non-default settings from a legacy double-encoded payload", async () => {
    const { GetSettings } = await import("../../wailsjs/go/backend/App");
    vi.mocked(GetSettings).mockResolvedValueOnce(
      JSON.stringify({ schemaVersion: 1, appearance: { theme: "dark", fontSize: 20 } }) as never,
    );

    const store = new SettingsStore();
    const loaded = await store.load(installBridge());
    expect(loaded.appearance.theme).toBe("dark");
    expect(loaded.appearance.fontSize).toBe(20);
  });

  it("unwraps legacy double-encoded payloads on read", async () => {
    const { GetSettings, GetSession } = await import("../../wailsjs/go/backend/App");
    vi.mocked(GetSettings).mockResolvedValueOnce(
      '{"schemaVersion":1,"appearance":{"theme":"dark"}}' as never,
    );
    vi.mocked(GetSession).mockResolvedValueOnce(
      '{"rootPaths":[],"documents":[],"activePath":""}' as never,
    );
    const bridge = installBridge();

    await expect(bridge.settings.get()).resolves.toEqual({
      schemaVersion: 1,
      appearance: { theme: "dark" },
    });
    await expect(bridge.session.get()).resolves.toEqual({
      rootPaths: [],
      documents: [],
      activePath: "",
    });
  });
});
