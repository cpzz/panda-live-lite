/**
 * Structural subset of mdast used by the Markdown preview pipeline.
 * Extracted from panda-live formats/markdown/mapping.ts without the WYSIWYG
 * mapping layer; only the fields the preview/MyST modules actually read.
 */
export interface MdNode {
  type: string;
  value?: string | null;
  children?: MdNode[];
  depth?: number | null;
  ordered?: boolean | null;
  start?: number | null;
  spread?: boolean | null;
  checked?: boolean | null;
  align?: Array<string | null> | null;
  lang?: string | null;
  meta?: string | null;
  url?: string | null;
  title?: string | null;
  alt?: string | null;
  identifier?: string | null;
  /** Reference-style link/image form (full / collapsed / shortcut). */
  referenceType?: string | null;
  /** Raw slice recorded during MyST directive parsing (offset within the fragment). */
  rawSource?: string | null;
  /** `tab-item` label. */
  label?: string | null;
  /** `grid` column count. */
  columns?: number | null;
  /** `grid` outline flag. */
  outline?: boolean | null;
  position?: {
    start?: { offset?: number | null } | null;
    end?: { offset?: number | null } | null;
  } | null;
}