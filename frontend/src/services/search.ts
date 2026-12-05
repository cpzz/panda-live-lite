/**
 * Read-only preview find logic, trimmed from panda-live's search service.
 * The Lite viewer has no replace capability, so only matching helpers live here.
 */

export interface SearchOptions {
  caseSensitive: boolean;
  regex: boolean;
  wholeWord: boolean;
}

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  caseSensitive: false,
  regex: false,
  wholeWord: false,
};

export interface MatchRange {
  start: number;
  end: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Build a global matcher; returns null for an invalid regular expression. */
export function buildSearchRegex(query: string, options: SearchOptions): RegExp | null {
  if (!query) return null;
  const body = options.regex ? query : escapeRegExp(query);
  const wrapped = options.wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${body})(?![\\p{L}\\p{N}_])` : body;
  try {
    return new RegExp(wrapped, options.caseSensitive ? "gu" : "giu");
  } catch {
    return null;
  }
}

export function findMatches(text: string, query: string, options: SearchOptions): MatchRange[] {
  const regex = buildSearchRegex(query, options);
  if (!regex) return [];
  const matches: MatchRange[] = [];
  for (const match of text.matchAll(regex)) {
    const value = match[0];
    if (value.length === 0) {
      // Zero-width match: advance to avoid an infinite loop.
      regex.lastIndex += 1;
      continue;
    }
    matches.push({ start: match.index ?? 0, end: (match.index ?? 0) + value.length });
  }
  return matches;
}
