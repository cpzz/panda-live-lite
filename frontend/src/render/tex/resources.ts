import { installBridge } from "../../shared/bridge";
import { isUntitledPath } from "../../shared/untitled";
import { resolveRelativePath } from "../../utils/paths";
import type { TexRenderOptions } from "./tex-document";

/**
 * Local resource access for TeX standalone previews. Every path is resolved
 * against the current document directory; absolute paths and protocol URLs are
 * rejected by the shared path resolver before reaching the bridge.
 */
export function createTexRenderOptions(documentPath: string): TexRenderOptions {
  const bridge = installBridge();
  const localPath = (name: string): string => {
    if (!documentPath || isUntitledPath(documentPath)) return "";
    return resolveRelativePath(documentPath, name.trim()) ?? "";
  };

  return {
    async resolveInclude(name) {
      const path = localPath(/\.[A-Za-z0-9]+$/.test(name) ? name : `${name}.tex`);
      if (!path) return null;
      try {
        return { path, content: await bridge.fs.readText(path) };
      } catch {
        return null;
      }
    },
    async resolveImage(name) {
      const path = localPath(name);
      if (!path) return null;
      try {
        const file = await bridge.fs.readImage(path);
        return `data:${file.mime};base64,${file.data}`;
      } catch {
        return null;
      }
    },
  };
}
