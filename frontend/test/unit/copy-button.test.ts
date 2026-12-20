import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachCopyButton,
  attachCopyButtons,
  createCopyButton,
  removeCopyButtons,
} from "../../src/shared/copy-button";

const writeText = vi.fn(async (_text: string) => undefined);

beforeEach(() => {
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("shared copy button", () => {
  it("copies the provided text and shows the copied state", async () => {
    const button = createCopyButton(() => "const value = 1");
    document.body.append(button);

    button.click();

    await vi.waitFor(() => expect(button.classList.contains("copied")).toBe(true));
    expect(writeText).toHaveBeenCalledWith("const value = 1");
    expect(button.title).toBe("已复制");
  });

  it("attaches copy buttons to code fences and rendered fences without duplicates", async () => {
    const host = document.createElement("div");
    host.innerHTML = "<pre><code>const x = 1;</code></pre>";
    const diagram = document.createElement("div");
    diagram.className = "preview-diagram";
    diagram.dataset.copySource = "graph TD\n  A --> B";
    host.append(diagram);
    document.body.append(host);

    attachCopyButtons(host);
    attachCopyButtons(host);

    const buttons = [...host.querySelectorAll<HTMLButtonElement>(".preview-copy")];
    expect(buttons).toHaveLength(2);
    buttons[0]!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("const x = 1;"));

    writeText.mockClear();
    buttons[1]!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("graph TD\n  A --> B"));
  });

  it("replaces an existing button attached to the same host", () => {
    const host = document.createElement("div");
    document.body.append(host);

    attachCopyButton(host, () => "first");
    attachCopyButton(host, () => "second", { inline: true });

    const buttons = host.querySelectorAll(".preview-copy");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.classList.contains("copy-button-inline")).toBe(true);

    removeCopyButtons(host);
    expect(host.querySelector(".preview-copy")).toBeNull();
  });
});
