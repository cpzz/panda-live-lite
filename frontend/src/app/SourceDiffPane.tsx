import { diffWordsWithSpace } from "diff";
import { useEffect, useRef, type ReactNode } from "react";
import { t } from "../i18n";
import { tokenizeCode } from "../render/code-highlight";
import { onThemeChange, resolveTheme } from "../services/theme";
import { hunkChangeHint, type DiffHunk, type LineDiff } from "../shared/diff";
import {
  SourceEditor,
  type DiffInlineMark,
  type DiffLineMarker,
  type DiffSpacer,
} from "../source/codemirror";
import { buildShikiDecorations } from "../source/shiki-highlight";

const INLINE_LINE_CHAR_LIMIT = 100_000;

function lineMarkers(hunks: readonly DiffHunk[], side: "old" | "new"): DiffLineMarker[] {
  const markers: DiffLineMarker[] = [];
  for (const hunk of hunks) {
    if (side === "old") {
      if (hunk.kind === "change" || hunk.kind === "delete") {
        for (let line = 0; line < hunk.oldCount; line += 1) {
          markers.push({
            line: hunk.oldStart + line,
            kind: hunk.kind,
            hint: hunkChangeHint(hunk, "old", line),
          });
        }
      }
      continue;
    }
    if (hunk.kind === "delete") continue;
    for (let line = 0; line < hunk.newCount; line += 1) {
      markers.push({
        line: hunk.newStart + line,
        kind: hunk.kind === "change" ? "change" : "add",
        hint: hunkChangeHint(hunk, "new", line),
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
  activeLines = null,
  active,
}: {
  oldText: string;
  newText: string;
  diff: LineDiff | null;
  language: string | null;
  oldLabel: ReactNode;
  newLabel: ReactNode;
  reveal?: { oldLine: number | null; newLine: number | null; token: number } | null;
  activeLines?: { old: number | null; new: number | null } | null;
  active: boolean;
}) {
  const oldHostRef = useRef<HTMLDivElement>(null);
  const newHostRef = useRef<HTMLDivElement>(null);
  const oldEditorRef = useRef<SourceEditor | null>(null);
  const newEditorRef = useRef<SourceEditor | null>(null);

  // Editors are created once and reused across tab switches; recreating two
  // EditorViews per switch was the dominant cost of entering split diff.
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
        externalHighlight: true,
        onChange: () => undefined,
        onSelection: () => undefined,
      });
      editors.push(editor);
      return editor;
    };

    oldEditorRef.current = create(oldHostRef.current, oldText);
    newEditorRef.current = create(newHostRef.current, newText);

    return () => {
      for (const editor of editors) editor.destroy();
      oldEditorRef.current = null;
      newEditorRef.current = null;
    };
    // Mount-only setup: docs, language and markers are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    oldEditorRef.current?.reset(oldText, true, language);
    newEditorRef.current?.reset(newText, true, language);
  }, [language, newText, oldText]);

  // Tokenize both sides once and inject decorations through the shared field.
  // Markdown keeps its CodeMirror parser; Shiki is only needed for code panes.
  useEffect(() => {
    if (!language || language === "markdown") return;
    let disposed = false;
    const apply = (theme: "light" | "dark"): void => {
      void Promise.all([tokenizeCode(oldText, language), tokenizeCode(newText, language)])
        .then(([oldTokens, newTokens]) => {
          if (disposed) return;
          oldEditorRef.current?.setShikiDecorations(
            oldTokens ? buildShikiDecorations(oldTokens, oldText.length, theme) : null,
          );
          newEditorRef.current?.setShikiDecorations(
            newTokens ? buildShikiDecorations(newTokens, newText.length, theme) : null,
          );
        })
        .catch(() => {
          if (disposed) return;
          oldEditorRef.current?.setShikiDecorations(null);
          newEditorRef.current?.setShikiDecorations(null);
        });
    };
    apply(resolveTheme());
    const stopThemeWatch = onThemeChange(apply);
    return () => {
      disposed = true;
      stopThemeWatch();
    };
  }, [language, newText, oldText]);

  useEffect(() => {
    const hunks = diff?.hunks ?? [];
    oldEditorRef.current?.setDiffMarkers(lineMarkers(hunks, "old"));
    newEditorRef.current?.setDiffMarkers(lineMarkers(hunks, "new"));
    oldEditorRef.current?.setDiffInlineMarks(inlineMarks(hunks, "old"));
    newEditorRef.current?.setDiffInlineMarks(inlineMarks(hunks, "new"));
    oldEditorRef.current?.setDiffSpacers(spacers(hunks, "old"));
    newEditorRef.current?.setDiffSpacers(spacers(hunks, "new"));
  }, [diff]);

  useEffect(() => {
    oldEditorRef.current?.setActiveDiffLine(activeLines?.old ?? null);
    newEditorRef.current?.setActiveDiffLine(activeLines?.new ?? null);
  }, [activeLines?.old, activeLines?.new]);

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
    // Scrollers are stable for the lifetime of this pane.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!active || !reveal) return;
    // Deleted changes have no new line; reveal on the old side and let the
    // synchronized scroller bring the new side to the same position.
    if (reveal.newLine !== null) {
      newEditorRef.current?.revealLineAtRatio(reveal.newLine, 1 / 3);
    } else if (reveal.oldLine !== null) {
      oldEditorRef.current?.revealLineAtRatio(reveal.oldLine, 1 / 3);
    }
  }, [active, reveal?.newLine, reveal?.oldLine, reveal?.token]);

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
