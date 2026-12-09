import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { FileTypeIcon, fileTypeLabel, Icon, type IconName } from "../../src/app/icons";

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

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("fileTypeLabel", () => {
  it("uses the first three extension letters, uppercased", () => {
    expect(fileTypeLabel("C:\\docs\\readme.md")).toBe("MD");
    expect(fileTypeLabel("src/index.tsx")).toBe("TSX");
    expect(fileTypeLabel("data.JSON")).toBe("JSO");
    expect(fileTypeLabel("config.yaml")).toBe("YAM");
    expect(fileTypeLabel("project.v1/README")).toBe("");
    expect(fileTypeLabel("README")).toBe("");
    expect(fileTypeLabel(null)).toBe("");
  });

  it("truncates longer extensions to three characters", () => {
    expect(fileTypeLabel("archive.tar.gz")).toBe("GZ");
    expect(fileTypeLabel("notes.memorandum")).toBe("MEM");
    expect(fileTypeLabel("Main.java")).toBe("JAV");
    expect(fileTypeLabel("Types.mathml")).toBe("MAT");
  });
});

describe("FileTypeIcon", () => {
  it("places a small three-letter label inside the Lucide outline", () => {
    const element = mount(<FileTypeIcon path="docs/Main.java" size={14} />);
    const svg = element.querySelector("svg.file-type-icon");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg?.querySelector('path[d^="M6 22"]')).not.toBeNull();
    const text = svg?.querySelector("text");
    expect(text?.textContent).toBe("JAV");
    expect(text?.getAttribute("font-size")).toBe("6");
    expect(text?.getAttribute("y")).toBe("16.5");
    expect(svg?.getAttribute("stroke-width")).toBe("2");
  });

  it("omits the label for extensionless documents", () => {
    const element = mount(<FileTypeIcon path="LICENSE" />);
    expect(element.querySelector("svg.file-type-icon")).not.toBeNull();
    expect(element.querySelector("text")).toBeNull();
  });
});

describe("Icon", () => {
  it("renders Lucide outlines without a runtime icon dependency", () => {
    const names: IconName[] = ["search", "close", "lock", "file-text", "folder", "eye", "refresh"];
    for (const name of names) {
      const element = mount(<Icon name={name} />);
      const svg = element.querySelector("svg");
      expect(svg?.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svg?.querySelector("path, rect, circle, line")).not.toBeNull();
      act(() => root?.unmount());
      container?.remove();
      container = null;
      root = null;
    }
  });
});
