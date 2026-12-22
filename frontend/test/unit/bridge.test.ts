import { describe, expect, it, vi } from "vitest";

vi.mock("../../wailsjs/go/backend/App", () => ({
  GetSettings: vi.fn(async () => null),
  SaveSettings: vi.fn(async () => undefined),
  GetSession: vi.fn(async () => null),
  SaveSession: vi.fn(async () => undefined),
  OpenFileDialog: vi.fn(async () => ""),
  OpenDirectoryDialog: vi.fn(async () => ""),
  ReadTextFile: vi.fn(async () => ""),
  ReadMarkdownDocument: vi.fn(async () => ({
    content: "",
    hash: "hash-1",
    eol: "lf",
    bom: false,
    encoding: "utf-8",
    readOnly: false,
    size: 0,
    modifiedAt: 0,
  })),
  WriteMarkdownDocument: vi.fn(async () => ({ hash: "hash-2", size: 3, modifiedAt: 1 })),
  CreateDocument: vi.fn(async () => ({ hash: "empty-hash", size: 0, modifiedAt: 2 })),
  RenamePath: vi.fn(async () => "D:\\notes\\renamed.md"),
  StatFile: vi.fn(async () => ({ size: 0, modifiedAt: 0 })),
  ListMarkdownDirectory: vi.fn(async () => []),
  ClassifyDroppedPaths: vi.fn(async () => []),
  WatchDocument: vi.fn(async () => "watch-1"),
  UnwatchDocument: vi.fn(async () => undefined),
  WatchWorkspace: vi.fn(async () => "workspace-1"),
  UnwatchWorkspace: vi.fn(async () => undefined),
  SearchWorkspace: vi.fn(async () => ({ hits: [], truncated: false })),
  OpenExternal: vi.fn(async () => undefined),
  GetFileAssociation: vi.fn(async () => false),
  SetFileAssociation: vi.fn(async () => undefined),
  GetPendingOpenPaths: vi.fn(async (): Promise<string[]> => []),
  ConfirmAction: vi.fn(async () => true),
  ConfirmChoice: vi.fn(async () => "Cancel"),
  SetUnsavedCount: vi.fn(async () => undefined),
  ApproveQuit: vi.fn(async () => undefined),
  CancelQuit: vi.fn(async () => undefined),
  OpenHtmlPreview: vi.fn(async () => ({ id: "session-1", url: "http://127.0.0.1:1/page.html" })),
  UpdateHtmlPreview: vi.fn(async () => undefined),
  CloseHtmlPreview: vi.fn(async () => undefined),
}));

import { confirmStore } from "../../src/services/confirm";
import { SettingsStore } from "../../src/services/settings-store";
import { installBridge } from "../../src/shared/bridge";

describe("window.panda bridge", () => {
  it("installs one bridge instance", () => {
    const first = installBridge();
    expect(installBridge()).toBe(first);
    expect(Object.keys(first).sort()).toEqual(["export", "fs", "git", "html", "session", "settings", "shell", "ui"]);
  });

  it("exposes standalone export capabilities", () => {
    const bridge = installBridge();
    expect(Object.keys(bridge.export).sort()).toEqual(["pdf", "saveAs", "writeHtml"]);
  });

  it("exposes document read/write, rename and watch capabilities without destructive file management", () => {
    const bridge = installBridge();
    expect(Object.keys(bridge.fs).sort()).toEqual([
      "classifyDroppedPaths",
      "createDocument",
      "listDirectory",
      "openDirectory",
      "openFile",
      "readBase64",
      "readDocument",
      "readImage",
      "readText",
      "rename",
      "saveImage",
      "searchWorkspace",
      "selectGitExecutable",
      "stat",
      "unwatchDocument",
      "unwatchWorkspace",
      "watchDocument",
      "watchWorkspace",
      "writeText",
    ]);
    expect(Object.keys(bridge.shell).sort()).toEqual([
      "getFileAssociation",
      "getPendingOpenPaths",
      "openExternal",
      "revealInFileManager",
      "setFileAssociation",
    ]);

    const fs = bridge.fs as unknown as Record<string, unknown>;
    for (const forbidden of ["writeFile", "save", "saveAs", "create", "delete"]) {
      expect(fs[forbidden]).toBeUndefined();
    }
  });

  it("delegates rich document reads and base-hash writes", async () => {
    const { ReadMarkdownDocument, WriteMarkdownDocument } =
      await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();

    const document = await bridge.fs.readDocument("D:\\notes\\a.md");
    expect(document.hash).toBe("hash-1");
    expect(ReadMarkdownDocument).toHaveBeenCalledWith("D:\\notes\\a.md");

    const request = {
      path: "D:\\notes\\a.md",
      content: "# edited\n",
      baseHash: "hash-1",
      eol: "crlf",
    };
    await expect(bridge.fs.writeText(request)).resolves.toEqual({
      hash: "hash-2",
      size: 3,
      modifiedAt: 1,
    });
    expect(WriteMarkdownDocument).toHaveBeenCalledWith(
      request.path,
      request.content,
      request.baseHash,
      request.eol,
    );
  });

  it("delegates exclusive document creation to the native binding", async () => {
    const { CreateDocument } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();
    await expect(bridge.fs.createDocument("D:\\notes\\new.md")).resolves.toEqual({
      hash: "empty-hash",
      size: 0,
      modifiedAt: 2,
    });
    expect(CreateDocument).toHaveBeenCalledWith("D:\\notes\\new.md");
  });

  it("delegates rename to the native binding", async () => {
    const { RenamePath } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();

    await expect(bridge.fs.rename("D:\\notes\\old.md", "new.md")).resolves.toBe(
      "D:\\notes\\renamed.md",
    );
    expect(RenamePath).toHaveBeenCalledWith("D:\\notes\\old.md", "new.md");
  });

  it("routes custom-button confirmations through the in-app dialog", async () => {
    const bridge = installBridge();
    expect(Object.keys(bridge.ui).sort()).toEqual([
      "approveQuit",
      "cancelQuit",
      "confirm",
      "confirmChoice",
      "setUnsavedCount",
    ]);

    const pending = bridge.ui.confirmChoice("Conflict", "Choose", {
      buttons: ["Overwrite", "Reload"],
      defaultButton: "Reload",
      tone: "warning",
    });
    expect(confirmStore.getState()).toMatchObject({
      title: "Conflict",
      message: "Choose",
      buttons: ["Overwrite", "Reload"],
      defaultButton: "Reload",
      tone: "warning",
    });
    confirmStore.answer("Reload");
    await expect(pending).resolves.toBe("Reload");
    expect(confirmStore.getState()).toBeNull();
  });

  it("delegates document watch lifecycle", async () => {
    const { WatchDocument, UnwatchDocument } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();
    expect(await bridge.fs.watchDocument("D:\\notes\\a.md")).toBe("watch-1");
    await bridge.fs.unwatchDocument("watch-1");
    expect(WatchDocument).toHaveBeenCalledWith("D:\\notes\\a.md");
    expect(UnwatchDocument).toHaveBeenCalledWith("watch-1");
  });

  it("delegates workspace watch lifecycle", async () => {
    const { WatchWorkspace, UnwatchWorkspace } = await import("../../wailsjs/go/backend/App");
    const bridge = installBridge();
    expect(await bridge.fs.watchWorkspace(["D:\\notes"])).toBe("workspace-1");
    await bridge.fs.unwatchWorkspace("workspace-1");
    expect(WatchWorkspace).toHaveBeenCalledWith(["D:\\notes"]);
    expect(UnwatchWorkspace).toHaveBeenCalledWith("workspace-1");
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

  it("routes confirmations through the in-app dialog", async () => {
    const bridge = installBridge();
    const pending = bridge.ui.confirm("Title", "Message");
    const request = confirmStore.getState();
    expect(request).toMatchObject({ title: "Title", message: "Message", tone: "question" });
    confirmStore.answer(request?.buttons[0] ?? "");
    await expect(pending).resolves.toBe(true);

    const declined = bridge.ui.confirm("Title", "Message");
    confirmStore.answer(confirmStore.getState()?.buttons[1] ?? "");
    await expect(declined).resolves.toBe(false);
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
