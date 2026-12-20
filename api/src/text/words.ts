// Common two-character Chinese words, used to tell where words begin and end without a word segmenter.
// Last edited: 2026-11-27: first version.

import { TWO_CHAR_WORDS } from "./wordData.js";

let table: Set<string> | null = null;

function words(): Set<string> {
  if (table) return table;
  table = new Set();
  const chars = [...TWO_CHAR_WORDS];
  for (let i = 0; i + 1 < chars.length; i += 2) table.add(chars[i] + chars[i + 1]);
  return table;
}

/** True when the two characters form a common word (特寫, 人物). */
export function isCommonWord(pair: string): boolean {
  return words().has(pair);
}
