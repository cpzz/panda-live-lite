import { parseKatexMacros } from "../render/math/katex";
import { settingsStore } from "./settings-store";

/**
 * Math settings snapshot: the preview pipeline reads macros and the single-dollar
 * switch from here, always through the settings store (defaults as fallback).
 */

/** Current KaTeX macro table (settings `math.macros`, one `\command = definition` per line). */
export function katexMacros(): Record<string, string> {
  return parseKatexMacros(settingsStore.getState().math.macros);
}

/** Whether `$...$` single-dollar inline math is parsed. */
export function singleDollarEnabled(): boolean {
  return settingsStore.getState().math.singleDollar;
}

/** Math settings signature; preview/parse pipelines rebuild handlers from this. */
export function mathOptionsSignature(): string {
  const { macros, singleDollar } = settingsStore.getState().math;
  return `${singleDollar ? "1" : "0"}\u0000${macros}`;
}