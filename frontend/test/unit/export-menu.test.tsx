import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExportMenu } from "../../src/app/ExportMenu";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: ReactNode): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
  return container;
}

function click(element: Element | null): void {
  expect(element).toBeTruthy();
  act(() => (element as HTMLElement).click());
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("export dropdown", () => {
  it("uses an icon-only trigger button", () => {
    mount(<ExportMenu capabilities={{ html: true, pdf: true }} onExport={() => undefined} />);
    const button = document.querySelector<HTMLButtonElement>(".tab-export-button");
    expect(button?.textContent).toBe("");
    expect(button?.getAttribute("aria-label")).toBe("导出");
    expect(button?.querySelector("svg")).toBeTruthy();
  });

  it("lists only supported formats and reports the chosen one", () => {
    const onExport = vi.fn();
    mount(<ExportMenu capabilities={{ html: true, pdf: true }} onExport={onExport} />);
    const button = document.querySelector<HTMLButtonElement>(".tab-export-button");
    expect(button?.getAttribute("aria-haspopup")).toBe("menu");
    click(button);
    const menu = document.querySelector<HTMLElement>(".export-menu");
    expect(menu).toBeTruthy();
    const items = [...menu!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(items.map((item) => item.querySelector(".export-menu-label")?.textContent)).toEqual([
      "导出 HTML",
      "导出 PDF",
    ]);
    expect(items.map((item) => item.querySelector(".file-type-icon text")?.textContent)).toEqual([
      "HTM",
      "PDF",
    ]);
    click(items[1]!);
    expect(onExport).toHaveBeenCalledWith("pdf");
    expect(document.querySelector(".export-menu")).toBeNull();
  });

  it("closes on Escape", () => {
    mount(<ExportMenu capabilities={{ html: true, pdf: false }} onExport={() => undefined} />);
    click(document.querySelector(".tab-export-button"));
    const items = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(items.map((item) => item.querySelector(".export-menu-label")?.textContent)).toEqual([
      "导出 HTML",
    ]);
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector(".export-menu")).toBeNull();
  });
});
