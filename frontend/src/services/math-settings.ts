import { settingsStore } from "./settings-store";

/** Math settings snapshot: the preview pipeline reads the single-dollar switch from here. */

/** Whether `$...$` single-dollar inline math is parsed. */
export function singleDollarEnabled(): boolean {
  return settingsStore.getState().math.singleDollar;
}

/** Math settings signature; preview/parse pipelines rebuild handlers from this. */
export function mathOptionsSignature(): string {
  return singleDollarEnabled() ? "1" : "0";
}