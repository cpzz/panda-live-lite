import { describe, expect, it } from "vitest";
import { resolveInitialZoom } from "../../src/shared/viewer-zoom";

describe("standalone preview initial zoom", () => {
  it("uses natural size when it fits the page width", () => {
    expect(resolveInitialZoom(400, 800)).toEqual({ zoom: 100, mode: "default" });
    expect(resolveInitialZoom(800, 800)).toEqual({ zoom: 100, mode: "default" });
  });

  it("fits to width when natural size exceeds the page", () => {
    expect(resolveInitialZoom(1200, 800)).toEqual({ zoom: 67, mode: "fit-width" });
  });

  it("waits for measurements before choosing a mode", () => {
    expect(resolveInitialZoom(0, 800)).toEqual({ zoom: 100, mode: "default" });
    expect(resolveInitialZoom(800, 0)).toEqual({ zoom: 100, mode: "default" });
  });
});
