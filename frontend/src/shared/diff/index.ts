/**
 * Renderer-side line and word diff. The backend only supplies the baseline
 * text; the editor buffer stays in this process so unsaved changes participate.
 * Ported from panda-live's diff core with an added aligned-row model shared by
 * the unified and split views.
 */
import { diffLines, diffWordsWithSpace } from "diff";

export interface DiffFlags {
  ignoreWhitespace: boolean;
  ignoreBlankLines: boolean;
  ignoreCrAtEol: boolean;
}

export type WordKind = "same" | "ins" | "del";

export interface WordSegment {
  kind: WordKind;
  text: string;
}

/** Character range inside one line that belongs to an inserted or removed word. */
export interface WordMark {
  from: number;
  to: number;
  kind: "add" | "del";
}

/** Word marks for both sides of one changed line, keyed by side's column offsets. */
export interface LineWordMarks {
  old: WordMark[];
  new: WordMark[];
}

const WORD_MARK_CHAR_LIMIT = 20_000;

/**
 * Compute word-level marks for a single changed line. Both sides keep their own
 * column offsets so the marks can be applied to tokenized or rendered text.
 */
export function wordMarksForLine(oldLine: string, newLine: string): LineWordMarks {
  const result: LineWordMarks = { old: [], new: [] };
  if (oldLine.length + newLine.length > WORD_MARK_CHAR_LIMIT) return result;
  const parts = diffWordsWithSpace(oldLine, newLine);
  let oldColumn = 0;
  let newColumn = 0;
  for (const part of parts) {
    const length = part.value.length;
    if (part.removed) {
      result.old.push({ from: oldColumn, to: oldColumn + length, kind: "del" });
      oldColumn += length;
    } else if (part.added) {
      result.new.push({ from: newColumn, to: newColumn + length, kind: "add" });
      newColumn += length;
    } else {
      oldColumn += length;
      newColumn += length;
    }
  }
  return result;
}

/**
 * Ordered inline segments that keep both removed and added text, for review
 * views that render deletions and insertions in the same flow.
 */
export function inlineWordSegments(oldText: string, newText: string): WordSegment[] {
  if (oldText === newText) return [{ kind: "same", text: newText }];
  if (oldText.length + newText.length > WORD_MARK_CHAR_LIMIT) {
    return [{ kind: "same", text: newText }];
  }
  return toWordSegments(diffWordsWithSpace(oldText, newText));
}

export type HunkKind = "add" | "change" | "delete";

export interface DiffHunk {
  kind: HunkKind;
  /** 1-based old line start and count. */
  oldStart: number;
  oldCount: number;
  /** 1-based new line start and count. Delete hunks have newCount 0. */
  newStart: number;
  newCount: number;
  oldText: string;
  newText: string;
  /** Only for change hunks when word diff was not skipped. */
  words?: WordSegment[];
}

export interface DiffStats {
  added: number;
  removed: number;
  changed: number;
}

export interface LineDiff {
  hunks: DiffHunk[];
  newLineKinds: Map<number, "add" | "change">;
  deletionsAt: Map<number, number>;
  stats: DiffStats;
  wordDiffSkipped: boolean;
}

/** One visual row in unified or split diff. Null line means no counterpart. */
export interface AlignedRow {
  kind: "context" | "add" | "delete" | "change";
  oldLine: number | null;
  newLine: number | null;
  oldText: string;
  newText: string;
  words?: WordSegment[];
}

const WORD_DIFF_CHAR_LIMIT = 400_000;

/** Normalize BOM, EOL and trailing newlines so CRLF files do not diff wholesale. */
export function normalizeDiffText(
  text: string,
  options: { ignoreCrAtEol?: boolean } = {},
): string {
  const source = text.replace(/^\uFEFF/, "");
  const unified =
    options.ignoreCrAtEol === false
      ? source.replace(/\r(?!\n)/g, "\n")
      : source.replace(/\r\n?/g, "\n");
  const trimmed = unified.replace(/\n+$/, "");
  return trimmed.length === 0 ? "" : `${trimmed}\n`;
}

function countLines(value: string): number {
  if (value.length === 0) return 0;
  const lines = value.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines.length;
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const lines = text.replace(/\n$/, "").split("\n");
  return lines;
}

function sliceLines(lines: string[], start: number, count: number): string {
  if (count <= 0) return "";
  return `${lines.slice(start - 1, start - 1 + count).join("\n")}\n`;
}

function isBlankText(text: string): boolean {
  return text.trim().length === 0;
}

/**
 * Cheap pre-check for "no visible change" under the current diff flags.
 * Avoids running the full line/word diff before an auto baseline fallback.
 */
export function textsEquivalentForDiff(
  oldText: string,
  newText: string,
  options: DiffFlags = { ignoreWhitespace: false, ignoreBlankLines: false, ignoreCrAtEol: true },
): boolean {
  const oldCompare = options.ignoreWhitespace
    ? stripLineWhitespace(normalizeDiffText(oldText, options))
    : normalizeDiffText(oldText, options);
  const newCompare = options.ignoreWhitespace
    ? stripLineWhitespace(normalizeDiffText(newText, options))
    : normalizeDiffText(newText, options);
  if (oldCompare === newCompare) return true;
  if (!options.ignoreBlankLines) return false;
  const meaningful = (text: string): string =>
    splitLines(text)
      .filter((line) => !isBlankText(line))
      .join("\n");
  return meaningful(oldCompare) === meaningful(newCompare);
}

const CHANGE_HINT_MAX_CHARS = 60;

function clipHint(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > CHANGE_HINT_MAX_CHARS
    ? `${trimmed.slice(0, CHANGE_HINT_MAX_CHARS)}…`
    : trimmed;
}

/** Short old → new summary for a single changed line. */
export function changeHint(oldLine: string, newLine: string): string {
  const parts = diffWordsWithSpace(oldLine, newLine);
  const removed = parts
    .filter((part) => part.removed)
    .map((part) => part.value)
    .join("");
  const added = parts
    .filter((part) => part.added)
    .map((part) => part.value)
    .join("");
  return `${clipHint(removed) || "∅"} → ${clipHint(added) || "∅"}`;
}

/** Change hint for one line of a hunk on the requested side. */
export function hunkChangeHint(hunk: DiffHunk, side: "old" | "new", index: number): string {
  if (hunk.kind === "change") {
    const oldLines = hunk.oldText.split("\n");
    const newLines = hunk.newText.split("\n");
    return changeHint(oldLines[index] ?? "", newLines[index] ?? "");
  }
  if (hunk.kind === "add") return changeHint("", hunk.newText.split("\n")[index] ?? "");
  return changeHint(hunk.oldText.split("\n")[index] ?? "", "");
}

function stripLineWhitespace(text: string): string {
  return text.replace(/[^\S\n]+/g, "");
}

function toWordSegments(parts: Array<{ value: string; added?: boolean; removed?: boolean }>): WordSegment[] {
  return parts.map((part) => ({
    kind: part.added ? "ins" : part.removed ? "del" : "same",
    text: part.value,
  }));
}

/** Compute line hunks and, for change hunks, word-level segments. */
export function computeLineDiff(
  oldText: string,
  newText: string,
  options: DiffFlags = { ignoreWhitespace: false, ignoreBlankLines: false, ignoreCrAtEol: true },
): LineDiff {
  const oldNorm = normalizeDiffText(oldText, options);
  const newNorm = normalizeDiffText(newText, options);
  const oldCompare = options.ignoreWhitespace ? stripLineWhitespace(oldNorm) : oldNorm;
  const newCompare = options.ignoreWhitespace ? stripLineWhitespace(newNorm) : newNorm;
  const parts = diffLines(oldCompare, newCompare);
  const oldLines = splitLines(oldNorm);
  const newLines = splitLines(newNorm);
  const hunks: DiffHunk[] = [];
  const allowWords =
    oldNorm.length + newNorm.length <= WORD_DIFF_CHAR_LIMIT;

  let oldLine = 1;
  let newLine = 1;
  let index = 0;
  while (index < parts.length) {
    const part = parts[index]!;
    if (!part.added && !part.removed) {
      const count = countLines(part.value);
      oldLine += count;
      newLine += count;
      index += 1;
      continue;
    }
    if (part.removed) {
      const next = parts[index + 1];
      if (next?.added) {
        const oldCount = countLines(part.value);
        const newCount = countLines(next.value);
        const hunk: DiffHunk = {
          kind: "change",
          oldStart: oldLine,
          oldCount,
          newStart: newLine,
          newCount,
          oldText: sliceLines(oldLines, oldLine, oldCount),
          newText: sliceLines(newLines, newLine, newCount),
        };
        if (allowWords) hunk.words = toWordSegments(diffWordsWithSpace(hunk.oldText, hunk.newText));
        hunks.push(hunk);
        oldLine += oldCount;
        newLine += newCount;
        index += 2;
        continue;
      }
      const oldCount = countLines(part.value);
      if (oldCount > 0) {
        hunks.push({
          kind: "delete",
          oldStart: oldLine,
          oldCount,
          newStart: newLine,
          newCount: 0,
          oldText: sliceLines(oldLines, oldLine, oldCount),
          newText: "",
        });
        oldLine += oldCount;
      }
      index += 1;
      continue;
    }
    const newCount = countLines(part.value);
    if (newCount > 0) {
      hunks.push({
        kind: "add",
        oldStart: oldLine,
        oldCount: 0,
        newStart: newLine,
        newCount,
        oldText: "",
        newText: sliceLines(newLines, newLine, newCount),
      });
      newLine += newCount;
    }
    index += 1;
  }

  const finalHunks = options.ignoreBlankLines
    ? hunks.filter((hunk) => !(isBlankText(hunk.oldText) && isBlankText(hunk.newText)))
    : hunks;
  const newLineKinds = new Map<number, "add" | "change">();
  const deletionsAt = new Map<number, number>();
  for (const hunk of finalHunks) {
    if (hunk.kind === "delete") {
      deletionsAt.set(hunk.newStart, (deletionsAt.get(hunk.newStart) ?? 0) + hunk.oldCount);
      continue;
    }
    for (let line = 0; line < hunk.newCount; line += 1) {
      newLineKinds.set(hunk.newStart + line, hunk.kind === "change" ? "change" : "add");
    }
  }
  const stats: DiffStats = { added: 0, removed: 0, changed: 0 };
  for (const hunk of finalHunks) {
    if (hunk.kind === "add") stats.added += hunk.newCount;
    else if (hunk.kind === "delete") stats.removed += hunk.oldCount;
    else {
      stats.changed += hunk.newCount;
      stats.removed += hunk.oldCount;
    }
  }
  return {
    hunks: finalHunks,
    newLineKinds,
    deletionsAt,
    stats,
    wordDiffSkipped: !allowWords && finalHunks.some((hunk) => hunk.kind === "change"),
  };
}

/**
 * Build rows where both sides stay at the same visual position. Added rows get
 * no old line number; deleted rows get no new line number. Change hunks pair
 * lines by index and emit extra lines as one-sided rows.
 */
export function buildAlignedRows(
  oldText: string,
  newText: string,
  diff: LineDiff,
): AlignedRow[] {
  const oldNorm = normalizeDiffText(oldText, { ignoreCrAtEol: true });
  const newNorm = normalizeDiffText(newText, { ignoreCrAtEol: true });
  const oldLines = splitLines(oldNorm);
  const newLines = splitLines(newNorm);
  const rows: AlignedRow[] = [];
  let oldCursor = 1;
  let newCursor = 1;

  const pushContext = (count: number): void => {
    for (let i = 0; i < count; i += 1) {
      const oldLine = oldCursor;
      const newLine = newCursor;
      const oldValue = oldLines[oldLine - 1] ?? "";
      const newValue = newLines[newLine - 1] ?? "";
      rows.push({ kind: "context", oldLine, newLine, oldText: oldValue, newText: newValue });
      oldCursor += 1;
      newCursor += 1;
    }
  };

  for (const hunk of diff.hunks) {
    pushContext(Math.max(0, Math.min(hunk.oldStart, hunk.newStart) - Math.min(oldCursor, newCursor)));
    if (hunk.kind === "add") {
      for (let i = 0; i < hunk.newCount; i += 1) {
        rows.push({
          kind: "add",
          oldLine: null,
          newLine: newCursor,
          oldText: "",
          newText: newLines[newCursor - 1] ?? "",
        });
        newCursor += 1;
      }
      continue;
    }
    if (hunk.kind === "delete") {
      for (let i = 0; i < hunk.oldCount; i += 1) {
        rows.push({
          kind: "delete",
          oldLine: oldCursor,
          newLine: null,
          oldText: oldLines[oldCursor - 1] ?? "",
          newText: "",
        });
        oldCursor += 1;
      }
      continue;
    }
    const pairs = Math.min(hunk.oldCount, hunk.newCount);
    for (let i = 0; i < pairs; i += 1) {
      rows.push({
        kind: "change",
        oldLine: oldCursor,
        newLine: newCursor,
        oldText: oldLines[oldCursor - 1] ?? "",
        newText: newLines[newCursor - 1] ?? "",
      });
      oldCursor += 1;
      newCursor += 1;
    }
    for (let i = pairs; i < hunk.oldCount; i += 1) {
      rows.push({ kind: "delete", oldLine: oldCursor, newLine: null, oldText: oldLines[oldCursor - 1] ?? "", newText: "" });
      oldCursor += 1;
    }
    for (let i = pairs; i < hunk.newCount; i += 1) {
      rows.push({ kind: "add", oldLine: null, newLine: newCursor, oldText: "", newText: newLines[newCursor - 1] ?? "" });
      newCursor += 1;
    }
  }
  const remaining = Math.max(oldLines.length - oldCursor + 1, newLines.length - newCursor + 1);
  pushContext(Math.max(0, remaining));
  return rows;
}

/** Navigation anchor: delete hunks land on the following new line. */
export function hunkAnchorLine(hunk: DiffHunk, newLineCount: number): number {
  const line = hunk.kind === "delete" ? Math.min(hunk.newStart, Math.max(1, newLineCount)) : hunk.newStart;
  return Math.max(1, line);
}
