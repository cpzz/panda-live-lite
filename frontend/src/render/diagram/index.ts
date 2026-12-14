import { IframeSandboxPool } from "./pool";
import { DiagramRenderService } from "./service";
import type { DiagramTheme } from "./types";
import { onThemeChange, resolveTheme } from "../../services/theme";

let service: DiagramRenderService | null = null;
let pool: IframeSandboxPool | null = null;

/** Sandbox page URL: same-origin under both Vite dev server and Wails asset server. */
function sandboxUrl(): string {
  return new URL("src/render-sandbox/sandbox.html", window.location.href).href;
}

/** Shared diagram render service in the renderer process (singleton). */
export function getDiagramService(): DiagramRenderService {
  if (!service) {
    pool = new IframeSandboxPool({ sandboxUrl: sandboxUrl(), size: 2 });
    service = new DiagramRenderService({ renderer: pool });
  }
  return service;
}

/** Diagram theme follows the application theme. */
export function currentDiagramTheme(): DiagramTheme {
  return resolveTheme();
}

/** Notify subscribers when the application theme changes so diagrams re-render. */
export function onDiagramThemeChange(listener: (theme: DiagramTheme) => void): () => void {
  return onThemeChange(listener);
}

/** Release sandbox iframes on app teardown. */
export function disposeDiagramSandbox(): void {
  pool?.dispose();
  pool = null;
  service = null;
}
