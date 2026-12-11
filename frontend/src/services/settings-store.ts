import { resolveLocale, setLocale } from "../i18n";
import { DEFAULT_SETTINGS, patchSettings, type Settings } from "../shared/settings";

/**
 * Renderer settings store: loads from the Go backend at startup, applies CSS
 * variables and UI locale immediately after changes, and broadcasts to subscribers.
 * All runtime effects go through apply() so load, update and reset stay in sync.
 * Ported from panda-live; the title-bar sync is skipped (Wails owns the frame).
 */
export class SettingsStore {
  private state: Settings = DEFAULT_SETTINGS;
  private readonly listeners = new Set<() => void>();
  private loaded = false;

  readonly getState = (): Settings => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  async load(bridge: {
    settings: { get(): Promise<unknown>; update(settings: unknown): Promise<unknown> };
  }): Promise<Settings> {
    if (this.loaded) return this.state;
    try {
      const raw = await bridge.settings.get();
      this.state = raw ? patchSettings(DEFAULT_SETTINGS, raw) : DEFAULT_SETTINGS;
    } catch {
      this.state = DEFAULT_SETTINGS;
    }
    this.loaded = true;
    this.apply();
    this.emit();
    return this.state;
  }

  async update(
    patch: unknown,
    bridge: {
      settings: { get(): Promise<unknown>; update(settings: unknown): Promise<unknown> };
    },
  ): Promise<Settings> {
    const merged = patchSettings(this.state, patch);
    // Apply locally before awaiting persistence so controlled inputs never lag.
    this.state = merged;
    this.apply();
    this.emit();
    try {
      await bridge.settings.update(merged);
    } catch {
      // Persistence failure still applies local values; next launch re-reads disk.
    }
    return this.state;
  }

  private apply(): void {
    const { theme, fontSize, markdownImageMaxWidth, language } = this.state.appearance;
    const { tabSize } = this.state.editor;
    const systemLanguage = typeof navigator === "undefined" ? "zh" : navigator.language;
    setLocale(resolveLocale(language, systemLanguage));
    // Node environments (unit tests) have no DOM; skip CSS application.
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset["theme"] = theme;
    root.style.setProperty("--markdown-image-max-width", `${markdownImageMaxWidth}%`);
    root.style.setProperty("--prose-font-size", `${fontSize}px`);
    root.style.setProperty("--editor-font-size", `${fontSize}px`);
    root.style.setProperty("--cm-tab-size", String(tabSize));
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

export const settingsStore = new SettingsStore();