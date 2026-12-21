import type { OutlineItem } from "../formats/outline";

/** Minimal PDF.js surface needed to resolve bookmarks to page numbers. */
export interface PdfOutlineSource {
  getOutline(): Promise<PdfOutlineNode[] | null>;
  getDestination(id: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
}

export interface PdfOutlineNode {
  title: string;
  dest?: string | unknown[] | null;
  items?: PdfOutlineNode[];
}

async function resolvePage(
  pdf: PdfOutlineSource,
  dest: string | unknown[] | null | undefined,
): Promise<number | undefined> {
  if (!dest) return undefined;
  const resolved = typeof dest === "string" ? await pdf.getDestination(dest) : dest;
  if (!Array.isArray(resolved) || !resolved[0]) return undefined;
  try {
    const index = await pdf.getPageIndex(resolved[0]);
    return Number.isFinite(index) && index >= 0 ? index + 1 : undefined;
  } catch {
    return undefined;
  }
}

/** Map PDF bookmarks to the sidebar outline, preserving bookmark hierarchy. */
export async function buildPdfOutline(pdf: PdfOutlineSource): Promise<OutlineItem[]> {
  const roots = await pdf.getOutline();
  if (!roots || roots.length === 0) return [];
  const items: OutlineItem[] = [];

  const walk = async (nodes: PdfOutlineNode[], level: number): Promise<void> => {
    for (const node of nodes) {
      const page = await resolvePage(pdf, node.dest);
      if (page !== undefined) {
        items.push({
          index: items.length,
          level,
          text: node.title.trim(),
          line: 0,
          page,
          kind: "heading",
          symbol: "标题",
        });
      }
      if (node.items?.length) await walk(node.items, page === undefined ? level : level + 1);
    }
  };

  await walk(roots, 1);
  return items;
}
