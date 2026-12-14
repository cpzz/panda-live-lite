/**
 * Resolve a relative resource path (image or link) against the markdown file
 * directory. Absolute paths and protocol URLs are rejected. Non-ASCII paths
 * are percent-decoded because the markdown renderer encodes href/src values.
 */
export function resolveRelativePath(baseFilePath: string, src: string): string | null {
  let decoded = src;
  try {
    decoded = decodeURIComponent(src);
  } catch {
    // Keep the raw value for malformed percent sequences.
  }
  const cleaned = decoded.split(/[?#]/)[0] ?? "";
  if (!cleaned || cleaned.startsWith("/") || cleaned.startsWith("\\") || /^[a-z]+:/iu.test(cleaned)) {
    return null;
  }
  const separator = baseFilePath.includes("\\") ? "\\" : "/";
  const stack = baseFilePath.split(/[\\/]/);
  stack.pop();
  for (const segment of cleaned.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(segment);
    }
  }
  return stack.join(separator);
}

/** Whether src is a remote URL or inline data URL (skip local resolution). */
export function isExternalResource(src: string): boolean {
  return /^(?:https?:|data:|blob:)/iu.test(src.trim());
}

/**
 * Canonicalize a local file path: normalize separators, drop empty and "."
 * segments, resolve ".." without crossing the root, and keep the original
 * letter case for display.
 */
export function normalizeDocumentPath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return "";
  if (/^[A-Za-z]:[\\/]/.test(trimmed)) {
    return `${trimmed.slice(0, 2)}\\${normalizePathSegments(trimmed.slice(3), "\\")}`;
  }
  if (trimmed.startsWith("\\\\")) {
    return `\\\\${normalizePathSegments(trimmed.slice(2), "\\")}`;
  }
  if (trimmed.startsWith("/")) {
    return `/${normalizePathSegments(trimmed, "/")}`;
  }
  return normalizePathSegments(trimmed, trimmed.includes("\\") ? "\\" : "/");
}

function normalizePathSegments(value: string, separator: "\\" | "/"): string {
  const stack: string[] = [];
  for (const segment of value.split(/[\\/]/)) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack.join(separator);
}

/** Case-insensitive identity key for two paths to the same Windows file. */
export function documentPathKey(path: string): string {
  return normalizeDocumentPath(path).toLowerCase();
}

/** Join a workspace directory and a file name using the directory's separator style. */
export function joinDocumentPath(directory: string, name: string): string {
  const base = directory.trim().replace(/[\\/]+$/, "");
  if (!base) return name;
  const separator = base.includes("\\") && !base.includes("/") ? "\\" : "/";
  return `${base}${separator}${name}`;
}

/** Whether a path is a workspace root itself or lives beneath it. */
export function isPathUnderRoot(path: string, root: string): boolean {
  const normalizedRoot = documentPathKey(root).replace(/\\/g, "/");
  const rootKey = normalizedRoot === "/" ? "/" : normalizedRoot.replace(/\/+$/, "");
  if (!rootKey) return false;
  const pathKey = documentPathKey(path).replace(/\\/g, "/");
  return pathKey === rootKey || pathKey.startsWith(rootKey === "/" ? "/" : `${rootKey}/`);
}

/**
 * Rebase a path from oldBase to newBase when it is oldBase itself or lives
 * beneath it. Returns null for unrelated paths. Both bases use the original
 * path's separator so Windows and POSIX paths keep their own style.
 */
export function rebasePath(path: string, oldBase: string, newBase: string): string | null {
  const pathKey = documentPathKey(path).replace(/\\/g, "/");
  const baseKey = documentPathKey(oldBase).replace(/\\/g, "/").replace(/\/+$/, "");
  if (pathKey === baseKey) return newBase;
  if (!pathKey.startsWith(`${baseKey}/`)) return null;
  // Slice the original strings to preserve case and separator style.
  const trimmedBase = oldBase.replace(/[\\/]+$/, "");
  const suffix = path.slice(trimmedBase.length);
  return `${newBase.replace(/[\\/]+$/, "")}${suffix}`;
}
