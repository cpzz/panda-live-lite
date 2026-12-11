import { diffWordsWithSpace } from "diff";
import { useEffect, useRef } from "react";
import { t } from "../i18n";
import type { DiffHunk, LineDiff } from "../shared/diff";
import {
  SourceEditor,
  type DiffInlineMark,
  type DiffLineMarker,
  type DiffSpacer,
} from "../source/codemirror";

const INLINE_LINE_CHAR_LIMIT = 100_000;

function lineMarkers(hunks: readonly DiffHunk[], side: "old" | "new"): DiffLineMarker[] {
  const markers: DiffLineMarker[] = [];
  for (const hunk of hunks) {
    if (side === "old") {
      if (hunk.kind === "change" || hunk.kind === "delete") {
        for (let line = 0; line < hunk.oldCount; line += 1) {
          markers.push({ line: hunk.oldStart + line, kind: hunk.kind });
        }
      }
      continue;
    }
    if (hunk.kind === "delete") continue;
    for (let line = 0; line < hunk.newCount; line += 1) {
      markers.push({
        line: hunk.newStart + line,
        kind: hunk.kind === "change" ? "change" : "add",
      });
    }
  }
  return markers;
}

/** Spacers fill the side with fewer lines so both editors stay aligned. */
function spacers(hunks: readonly DiffHunk[], side: "old" | "new"): Omit<DiffSpacer, "height">[] {
  const result: Omit<DiffSpacer, "height">[] = [];
  for (const hunk of hunks) {
    if (side === "old") {
      if (hunk.kind === "add") {
        result.push({ line: hunk.oldStart, count: hunk.newCount, kind: "add" });
      } else if (hunk.kind === "change" && hunk.newCount > hunk.oldCount) {
        result.push({
          line: hunk.oldStart + hunk.oldCount,
          count: hunk.newCount - hunk.oldCount,
          kind: "add",
        });
      }
    } else if (hunk.kind === "delete") {
      result.push({ line: hunk.newStart, count: hunk.oldCount, kind: "delete" });
    } else if (hunk.kind === "change" && hunk.oldCount > hunk.newCount) {
      result.push({
        line: hunk.newStart + hunk.newCount,
        count: hunk.oldCount - hunk.newCount,
        kind: "delete",
      });
    }
  }
  return result;
}

function inlineMarks(hunks: readonly DiffHunk[], side: "old" | "new"): DiffInlineMark[] {
  const marks: DiffInlineMark[] = [];
  for (const hunk of hunks) {
    if (hunk.kind !== "change") continue;
    const oldLines = hunk.oldText.split("\n");
    const newLines = hunk.newText.split("\n");
    const pairs = Math.min(hunk.oldCount, hunk.newCount);
    for (let index = 0; index < pairs; index += 1) {
      const oldLine = oldLines[index] ?? "";
      const newLine = newLines[index] ?? "";
      if (oldLine.length + newLine.length > INLINE_LINE_CHAR_LIMIT) continue;
      const parts = diffWordsWithSpace(oldLine, newLine);
      const line = side === "old" ? hunk.oldStart + index : hunk.newStart + index;
      let column = 0;
      for (const part of parts) {
        const length = part.value.length;
        if (side === "old" && part.removed && length > 0) {
          marks.push({ line, from: column, to: column + length, kind: "del" });
        }
        if (side === "new" && part.added && length > 0) {
          marks.push({ line, from: column, to: column + length, kind: "add" });
        }
        if ((side === "old" && !part.added) || (side === "new" && !part.removed)) {
          column += length;
        }
      }
    }
  }
  return marks;
}

/** Two read-only, line-aligned editors with synchronized scrolling. */
export function SourceDiffPane({
  oldText,
  newText,
  diff,
  language,
  oldLabel,
  newLabel,
  reveal = null,
}: {
  oldText: string;
  newText: string;
  diff: LineDiff | null;
  language: string | null;
  oldLabel: string;
  newLabel: string;
  reveal?: { line: number; token: number } | null;
}) {
  const oldHostRef = useRef<HTMLDivElement>(null);
  const newHostRef = useRef<HTMLDivElement>(null);
  const oldEditorRef = useRef<SourceEditor | null>(null);
  const newEditorRef = useRef<SourceEditor | null>(null);

  useEffect(() => {
    const editors: SourceEditor[] = [];
    const create = (host: HTMLDivElement | null, doc: string): SourceEditor | null => {
      if (!host) return null;
      const editor = new SourceEditor({
        parent: host,
        doc,
        language,
        readOnly: true,
        tabSize: 2,
        showLineNumbers: true,
        lineWrapping: false,
        onChange: () => undefined,
        onSelection: () => undefined,
      });
      editors.push(editor);
      return editor;
    };

    const oldEditor = create(oldHostRef.current, oldText);
    const newEditor = create(newHostRef.current, newText);
    oldEditorRef.current = oldEditor;
    newEditorRef.current = newEditor;

    const hunks = diff?.hunks ?? [];
    oldEditor?.setDiffMarkers(lineMarkers(hunks, "old"));
    newEditor?.setDiffMarkers(lineMarkers(hunks, "new"));
    oldEditor?.setDiffInlineMarks(inlineMarks(hunks, "old"));
    newEditor?.setDiffInlineMarks(inlineMarks(hunks, "new"));
    oldEditor?.setDiffSpacers(spacers(hunks, "old"));
    newEditor?.setDiffSpacers(spacers(hunks, "new"));

    return () => {
      for (const editor of editors) editor.destroy();
      oldEditorRef.current = null;
      newEditorRef.current = null;
    };
  }, [diff, language, newText, oldText]);

  useEffect(() => {
    const oldScroller = oldEditorRef.current?.scroller;
    const newScroller = newEditorRef.current?.scroller;
    if (!oldScroller || !newScroller) return;
    const apply = (from: HTMLElement, to: HTMLElement): void => {
      const top = Math.max(0, Math.min(from.scrollTop, Math.max(0, to.scrollHeight - to.clientHeight)));
      if (Math.abs(to.scrollTop - top) >= 1) to.scrollTop = top;
      const left = Math.max(0, Math.min(from.scrollLeft, Math.max(0, to.scrollWidth - to.clientWidth)));
      if (Math.abs(to.scrollLeft - left) >= 1) to.scrollLeft = left;
    };
    const onOld = (): void => apply(oldScroller, newScroller);
    const onNew = (): void => apply(newScroller, oldScroller);
    oldScroller.addEventListener("scroll", onOld, { passive: true });
    newScroller.addEventListener("scroll", onNew, { passive: true });
    return () => {
      oldScroller.removeEventListener("scroll", onOld);
      newScroller.removeEventListener("scroll", onNew);
    };
  }, [diff, language, newText, oldText]);

  useEffect(() => {
    if (reveal) newEditorRef.current?.revealLineAtRatio(reveal.line, 1 / 3);
  }, [reveal]);

  return (
    <div className="git-split">
      <section className="git-split-side" aria-label={t("改动前")}>
        <div className="git-split-label">{oldLabel}</div>
        <div className="git-split-editor" ref={oldHostRef} />
      </section>
      <section className="git-split-side" aria-label={t("改动后")}>
        <div className="git-split-label">{newLabel}</div>
        <div className="git-split-editor" ref={newHostRef} />
      </section>
    </div>
  );
}
