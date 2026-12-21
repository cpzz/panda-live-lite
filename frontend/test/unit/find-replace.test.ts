import { describe, expect, it } from "vitest";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { markdownSchema } from "../../src/editor/schema";
import {
  collectMatches,
  getSearchState,
  replaceAllMatches,
  replaceCurrentMatch,
  searchPlugin,
  setSearch,
  type SearchQuery,
} from "../../src/editor/search";
import { DEFAULT_SEARCH_OPTIONS } from "../../src/services/search";

function query(term: string, regex = false): SearchQuery {
  return { term, options: { ...DEFAULT_SEARCH_OPTIONS, regex } };
}

function paragraphWithMarks(): ReturnType<typeof markdownSchema.node> {
  // "**foo**bar" -> strong("foo") + text("bar"), a single logical text run.
  const strong = markdownSchema.marks.strong.create();
  return markdownSchema.node("paragraph", null, [
    markdownSchema.text("foo", [strong]),
    markdownSchema.text("bar"),
  ]);
}

function makeView(doc: ReturnType<typeof markdownSchema.node>, editable = true): EditorView {
  const host = document.createElement("div");
  document.body.append(host);
  const state = EditorState.create({ schema: markdownSchema, doc, plugins: [searchPlugin()] });
  return new EditorView(host, { state, editable: () => editable });
}

describe("WYSIWYG find and replace", () => {
  it("matches text spanning adjacent inline nodes", () => {
    const doc = markdownSchema.node("doc", null, [paragraphWithMarks()]);
    const ranges = collectMatches(doc, query("foobar"));
    expect(ranges).toHaveLength(1);
    expect(doc.textBetween(ranges[0]!.start, ranges[0]!.end)).toBe("foobar");
  });

  it("applies search decorations synchronously so find-next can scroll them", () => {
    const doc = markdownSchema.node("doc", null, [
      markdownSchema.node("paragraph", null, [markdownSchema.text("one one one")]),
    ]);
    const view = makeView(doc);
    setSearch(view, "one", DEFAULT_SEARCH_OPTIONS);
    expect(view.dom.querySelectorAll(".search-match")).toHaveLength(3);
    view.destroy();
  });

  it("does not match across a hard break", () => {
    const doc = markdownSchema.node("doc", null, [
      markdownSchema.node("paragraph", null, [
        markdownSchema.text("foo"),
        markdownSchema.node("hard_break"),
        markdownSchema.text("bar"),
      ]),
    ]);
    expect(collectMatches(doc, query("foobar"))).toHaveLength(0);
  });

  it("supports $1 capture groups in replace all", () => {
    const view = makeView(
      markdownSchema.node("doc", null, [
        markdownSchema.node("paragraph", null, [markdownSchema.text("foo1 and foo2")]),
      ]),
    );
    setSearch(view, "(foo)([0-9])", { ...DEFAULT_SEARCH_OPTIONS, regex: true });
    const count = replaceAllMatches(view, "$2-$1");
    expect(count).toBe(2);
    expect(view.state.doc.textContent).toBe("1-foo and 2-foo");
    view.destroy();
  });

  it("advances to the next match after replace current instead of jumping back", () => {
    const view = makeView(
      markdownSchema.node("doc", null, [
        markdownSchema.node("paragraph", null, [markdownSchema.text("one one one")]),
      ]),
    );
    setSearch(view, "one", DEFAULT_SEARCH_OPTIONS);
    expect(getSearchState(view)?.active).toBe(0);
    replaceCurrentMatch(view, "X");
    const after = getSearchState(view);
    // The replaced match is gone; selection advances to the next "one"
    // instead of staying put or jumping back to the first match.
    expect(view.state.doc.textContent).toBe("X one one");
    expect(after?.ranges.map((range) => range.start)).toEqual([3, 7]);
    // The next match is selected (from=3, head=end=6), not the first match.
    expect(view.state.selection.from).toBe(3);
    expect(view.state.selection.head).toBe(6);
    view.destroy();
  });

  it("does not write replacements into a non-editable view", () => {
    const view = makeView(
      markdownSchema.node("doc", null, [
        markdownSchema.node("paragraph", null, [markdownSchema.text("alpha alpha")]),
      ]),
      false,
    );
    setSearch(view, "alpha", DEFAULT_SEARCH_OPTIONS);
    expect(replaceCurrentMatch(view, "beta")).toBe(0);
    expect(replaceAllMatches(view, "beta")).toBe(0);
    expect(view.state.doc.textContent).toBe("alpha alpha");
    view.destroy();
  });
});
