/**
 * Per-document scroll memory shared by all editor panes.
 *
 * Panes are reused or remounted when a tab changes, so their local refs are not
 * enough. Keeping offsets in module scope lets a remounted pane restore the
 * exact position before its first visible paint.
 */
export type ScrollScope = "source" | "preview" | "wysiwyg";

const stores = new Map<ScrollScope, Map<string, number>>();

function storeFor(scope: ScrollScope): Map<string, number> {
  let store = stores.get(scope);
  if (!store) {
    store = new Map<string, number>();
    stores.set(scope, store);
  }
  return store;
}

export function rememberDocumentScroll(scope: ScrollScope, path: string, top: number): void {
  if (!path || !Number.isFinite(top) || top < 0) return;
  storeFor(scope).set(path, top);
}

export function readDocumentScroll(scope: ScrollScope, path: string): number | undefined {
  return storeFor(scope).get(path);
}

export function forgetDocumentScroll(scope: ScrollScope, path: string): void {
  storeFor(scope).delete(path);
}

/** Drop offsets for closed tabs across every pane. */
export function pruneDocumentScrolls(openPaths: readonly string[]): void {
  const open = new Set(openPaths);
  for (const store of stores.values()) {
    for (const path of store.keys()) {
      if (!open.has(path)) store.delete(path);
    }
  }
}
