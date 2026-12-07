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
