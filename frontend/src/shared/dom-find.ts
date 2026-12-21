import { findMatches, type SearchOptions } from "../services/search";

/** 文本节点聚合的块级容器；跨行内元素（如 strong/em）的匹配在此范围内拼接。 */
const BLOCK_SELECTOR = [
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "td",
  "th",
  "blockquote",
  "pre",
  "figcaption",
  "dt",
  "dd",
].join(",");

/**
 * 在渲染后的 DOM 中查找文本，支持跨相邻文本节点（如 `<strong>foo</strong>bar`）匹配。
 * 每个块级容器内的文本节点按顺序拼接，匹配再映射回精确的 DOM Range。
 * 返回顺序与文档顺序一致。
 */
export function findTextRanges(root: HTMLElement, term: string, options: SearchOptions): Range[] {
  const ranges: Range[] = [];
  if (!term) return ranges;

  const blocks = new Map<Element, Text[]>();
  const treeWalker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = treeWalker.nextNode(); node; node = treeWalker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest("script, style, .preview-copy")) continue;
    const block = parent.closest(BLOCK_SELECTOR) ?? root;
    const nodes = blocks.get(block) ?? [];
    nodes.push(node as Text);
    blocks.set(block, nodes);
  }

  for (const textNodes of blocks.values()) {
    let text = "";
    const positions: Array<{ node: Text; offset: number }> = [];
    for (const textNode of textNodes) {
      const value = textNode.nodeValue ?? "";
      for (let i = 0; i < value.length; i += 1) {
        text += value[i];
        positions.push({ node: textNode, offset: i });
      }
    }
    for (const match of findMatches(text, term, options)) {
      const start = positions[match.start];
      const end = positions[match.end - 1];
      if (!start || !end) continue;
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset + 1);
      ranges.push(range);
    }
  }
  return ranges;
}
