import type { ThemedTokenWithVariants } from "@shikijs/types";
import type { DecorationSet } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { buildShikiDecorations } from "../../src/source/shiki-highlight";

function collect(decorations: DecorationSet) {
  const ranges: Array<{ from: number; to: number; spec: Record<string, unknown> }> = [];
  const cursor = decorations.iter();
  while (cursor.value) {
    ranges.push({
      from: cursor.from,
      to: cursor.to,
      spec: cursor.value.spec as Record<string, unknown>,
    });
    cursor.next();
  }
  return ranges;
}

function token(
  content: string,
  offset: number,
  light: string,
  dark: string,
  fontStyle = 0,
): ThemedTokenWithVariants {
  return {
    content,
    offset,
    variants: {
      light: { color: light, fontStyle },
      dark: { color: dark, fontStyle },
    },
  };
}

describe("Shiki CodeMirror decorations", () => {
  const tokens = [
    [
      token("const", 0, "#ff0000", "#00ff00", 2),
      token(" ", 5, "#111111", "#eeeeee"),
      token("value", 6, "#0000ff", "#ffff00", 1),
    ],
  ];

  it("maps token offsets to marks and uses the requested theme", () => {
    const decorations = buildShikiDecorations(tokens, 11, "light");
    const ranges = collect(decorations);

    expect(ranges).toHaveLength(3);
    expect(ranges[0]).toMatchObject({ from: 0, to: 5 });
    expect(ranges[0]?.spec).toMatchObject({
      class: "shiki-token",
      attributes: { style: "color:#ff0000;font-weight:bold" },
    });
    expect(ranges[1]?.spec).toMatchObject({
      attributes: { style: "color:#111111" },
    });
  });

  it("clamps tokens to the document and switches to dark colors", () => {
    const decorations = buildShikiDecorations(tokens, 8, "dark");
    const ranges = collect(decorations);

    expect(ranges.map((range) => [range.from, range.to])).toEqual([
      [0, 5],
      [5, 6],
      [6, 8],
    ]);
    expect(ranges[2]?.spec).toMatchObject({
      attributes: { style: "color:#ffff00;font-style:italic" },
    });
  });
});
