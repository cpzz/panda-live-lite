import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StatusBar, type StatusZoomControls } from "../../src/app/StatusBar";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function props(zoomControls: StatusZoomControls | null = null) {
  return {
    document: undefined,
    fileStat: null,
    dirty: false,
    savedOnce: false,
    lineCount: 0,
    zoomControls,
  };
}

function mount(node: ReactNode): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
}

function button(label: string): HTMLButtonElement {
  const found = [...(container?.querySelectorAll("button") ?? [])].find(
    (item) => item.getAttribute("aria-label") === label,
  );
  if (!found) throw new Error(`button ${label} not found`);
  return found;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("status bar zoom controls", () => {
  it("is absent for plain text files", () => {
    mount(<StatusBar {...props()} />);
    expect(container?.querySelector(".status-zoom")).toBeNull();
  });

  it("shows the display name for an untitled document", () => {
    mount(
      <StatusBar
        {...props()}
        document={{ path: "untitled:/untitled.md", name: "untitled.md", locked: false }}
        dirty
      />,
    );
    expect(container?.querySelector(".status-path")?.textContent).toBe("untitled.md");
  });

  it("exposes zoom steps and default/fit-width actions", () => {
    const controls: StatusZoomControls = {
      zoom: 140,
      mode: "manual",
      changeZoom: vi.fn(),
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      applyDefault: vi.fn(),
      applyFitWidth: vi.fn(),
    };
    mount(
      <StatusBar
        {...props(controls)}
        document={{ path: "a.svg", name: "a.svg", locked: false }}
        lineCount={12}
      />,
    );

    const group = container?.querySelector(".status-zoom");
    expect(group).not.toBeNull();
    expect(group?.parentElement?.classList.contains("status-right")).toBe(true);
    const right = container?.querySelector(".status-right");
    const nodes = [...(right?.children ?? [])];
    expect(nodes.indexOf(group as Element)).toBeLessThan(
      nodes.findIndex((node) => node.classList.contains("status-lines")),
    );
    expect((container?.querySelector(".status-zoom-input") as HTMLInputElement).value).toBe("140");
    expect(container?.querySelector(".status-zoom-divider")).toBeNull();
    expect(container?.querySelector(".status-zoom-spacer")).not.toBeNull();
    expect(button("默认显示").disabled).toBe(false);
    expect(button("页宽显示").disabled).toBe(false);

    act(() => button("缩小").click());
    act(() => button("放大").click());
    act(() => button("默认显示").click());
    act(() => button("页宽显示").click());
    expect(controls.zoomOut).toHaveBeenCalledOnce();
    expect(controls.zoomIn).toHaveBeenCalledOnce();
    expect(controls.applyDefault).toHaveBeenCalledOnce();
    expect(controls.applyFitWidth).toHaveBeenCalledOnce();
  });

  it("disables the active mode button and commits typed percentages", () => {
    const controls: StatusZoomControls = {
      zoom: 100,
      mode: "default",
      changeZoom: vi.fn(),
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      applyDefault: vi.fn(),
      applyFitWidth: vi.fn(),
    };
    mount(<StatusBar {...props(controls)} />);
    expect(button("默认显示").disabled).toBe(true);

    const input = container?.querySelector(".status-zoom-input") as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setValue?.call(input, "175");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(controls.changeZoom).toHaveBeenCalledWith(175);
  });

  it("hides line information when the line count is null", () => {
    mount(
      <StatusBar
        {...props()}
        document={{ path: "a.svg", name: "a.svg", locked: false }}
        lineCount={null}
      />,
    );
    expect(container?.querySelector(".status-lines")).toBeNull();
  });

  it("omits dividers when zoom controls are the only status item", () => {
    mount(
      <StatusBar
        {...props({
          zoom: 100,
          mode: "default",
          changeZoom: vi.fn(),
          zoomIn: vi.fn(),
          zoomOut: vi.fn(),
          applyDefault: vi.fn(),
          applyFitWidth: vi.fn(),
        })}
        document={{ path: "a.svg", name: "a.svg", locked: false }}
        lineCount={null}
      />,
    );
    expect([...(container?.querySelector(".status-right")?.children ?? [])].map((node) => node.className)).toEqual([
      "status-zoom",
    ]);
  });

  it("separates zoom controls from file size when line information is hidden", () => {
    mount(
      <StatusBar
        {...props({
          zoom: 100,
          mode: "default",
          changeZoom: vi.fn(),
          zoomIn: vi.fn(),
          zoomOut: vi.fn(),
          applyDefault: vi.fn(),
          applyFitWidth: vi.fn(),
        })}
        document={{ path: "a.svg", name: "a.svg", locked: false }}
        fileStat={{ size: 2048, modifiedAt: 0 }}
        lineCount={null}
      />,
    );
    expect([...(container?.querySelector(".status-right")?.children ?? [])].map((node) => node.className)).toEqual([
      "status-zoom",
      "status-pipe",
      "status-meta",
    ]);
  });

  it("does not duplicate the divider when only the save state precedes zoom controls", () => {
    mount(
      <StatusBar
        {...props({
          zoom: 100,
          mode: "default",
          changeZoom: vi.fn(),
          zoomIn: vi.fn(),
          zoomOut: vi.fn(),
          applyDefault: vi.fn(),
          applyFitWidth: vi.fn(),
        })}
        document={{ path: "a.svg", name: "a.svg", locked: false }}
        fileStat={{ size: 2048, modifiedAt: 0 }}
        dirty
        lineCount={null}
      />,
    );
    expect([...(container?.querySelector(".status-right")?.children ?? [])].map((node) => node.className)).toEqual([
      "status-state unsaved",
      "status-pipe",
      "status-zoom",
      "status-pipe",
      "status-meta",
    ]);
  });

  it("places zoom controls before cursor and document stats", () => {
    mount(
      <StatusBar
        {...props({
          zoom: 100,
          mode: "default",
          changeZoom: vi.fn(),
          zoomIn: vi.fn(),
          zoomOut: vi.fn(),
          applyDefault: vi.fn(),
          applyFitWidth: vi.fn(),
        })}
        document={{ path: "a.svg", name: "a.svg", locked: false }}
        fileStat={{ size: 2048, modifiedAt: 0 }}
        cursor={{ line: 3, column: 7 }}
        lineCount={12}
      />,
    );
    expect([...(container?.querySelector(".status-right")?.children ?? [])].map((node) => node.className)).toEqual([
      "status-zoom",
      "status-pipe",
      "status-cursor",
      "status-pipe",
      "status-lines",
      "status-meta",
    ]);
  });

  it("keeps dividers around zoom controls when other status items are present", () => {
    mount(
      <StatusBar
        {...props({
          zoom: 100,
          mode: "default",
          changeZoom: vi.fn(),
          zoomIn: vi.fn(),
          zoomOut: vi.fn(),
          applyDefault: vi.fn(),
          applyFitWidth: vi.fn(),
        })}
        document={{ path: "a.svg", name: "a.svg", locked: false }}
        fileStat={{ size: 2048, modifiedAt: 0 }}
        dirty
        cursor={{ line: 3, column: 7 }}
        lineCount={12}
      />,
    );
    expect([...(container?.querySelector(".status-right")?.children ?? [])].map((node) => node.className)).toEqual([
      "status-state unsaved",
      "status-pipe",
      "status-zoom",
      "status-pipe",
      "status-cursor",
      "status-pipe",
      "status-lines",
      "status-meta",
    ]);
  });
});

describe("status bar notification entry", () => {
  it("is absent unless notice controls are supplied", () => {
    mount(<StatusBar {...props()} />);
    expect(container?.querySelector(".notice-button")).toBeNull();
  });

  it("shows the count badge and toggles on click", () => {
    const onToggle = vi.fn();
    mount(
      <StatusBar
        {...props()}
        noticeControls={{ count: 3, open: false, onToggle }}
      />,
    );
    const entry = button("通知历史");
    expect(entry.querySelector(".notice-badge")?.textContent).toBe("3");
    expect(entry.getAttribute("aria-expanded")).toBe("false");
    act(() => entry.click());
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("caps the badge at 99+ and hides it at zero", () => {
    mount(
      <StatusBar {...props()} noticeControls={{ count: 100, open: true, onToggle: () => {} }} />,
    );
    expect(button("通知历史").querySelector(".notice-badge")?.textContent).toBe("99+");
    expect(button("通知历史").getAttribute("aria-expanded")).toBe("true");
  });

  it("renders no badge when the count is zero", () => {
    mount(<StatusBar {...props()} noticeControls={{ count: 0, open: false, onToggle: () => {} }} />);
    expect(button("通知历史").querySelector(".notice-badge")).toBeNull();
  });
});
