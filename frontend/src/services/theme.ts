import { isGlassTheme, themeUsesDarkColors } from "../shared/settings";

/** 内容渲染主题：渐变磨砂按各自色板映射为浅色或深色代码/图表/PDF 配色。 */
export type AppTheme = "light" | "dark";

export function resolveTheme(): AppTheme {
  const explicit = document.documentElement.dataset["theme"];
  if (explicit === "light" || explicit === "dark") return explicit;
  if (explicit && isGlassTheme(explicit)) return themeUsesDarkColors(explicit) ? "dark" : "light";
  if (typeof window.matchMedia !== "function") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** 监听主题变化：系统主题切换或用户显式切换都会触发。 */
export function onThemeChange(listener: (theme: AppTheme) => void): () => void {
  const handler = (): void => listener(resolveTheme());
  const query = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;
  query?.addEventListener("change", handler);
  const observer = new MutationObserver(handler);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => {
    query?.removeEventListener("change", handler);
    observer.disconnect();
  };
}
