interface TabLike {
  path: string;
}

/**
 * Pick the tab to focus after closing the tab at `closedIndex` in the original
 * tab list. The left neighbour is preferred; when it does not exist, the first
 * tab on the right is used.
 */
export function activePathAfterClose<T extends TabLike>(
  remaining: readonly T[],
  closedIndex: number,
): string {
  return remaining[closedIndex - 1]?.path ?? remaining[closedIndex]?.path ?? "";
}
