// Toneless Mandarin syllables for hanzi, used to recognise homophone typos (社影 for 攝影, 沈伯逸 for 沈柏逸).
// Last edited: 2026-11-27: first version; same day: a character keeps up to three readings (柏 is bai and bo).

import { PINYIN_GROUPS } from "./pinyinData.js";

const MAX_READINGS = 3;
const MAX_KEYS = 16;
let table: Map<string, string[]> | null = null;

/** character -> readings, the main one first; built once from the packed table. */
function readings(): Map<string, string[]> {
  if (table) return table;
  const main = new Map<string, string>();
  const others = new Map<string, string[]>();
  for (const group of PINYIN_GROUPS.split(";")) {
    const cut = group.indexOf(":");
    const syllable = group.slice(0, cut);
    const members = [...group.slice(cut + 1)];
    members.forEach((ch, i) => {
      if (ch === "*") return;
      if (members[i + 1] === "*") others.set(ch, [...(others.get(ch) ?? []), syllable]);
      else main.set(ch, syllable);
    });
  }
  table = new Map();
  for (const [ch, syllable] of main) table.set(ch, [syllable, ...(others.get(ch) ?? [])].slice(0, MAX_READINGS));
  return table;
}

/** Main syllable of one hanzi; the character itself when it has no reading in the table. */
export function syllableOf(ch: string): string {
  return readings().get(ch)?.[0] ?? ch;
}

/** Every reading kept for one hanzi (the character itself when the table has none). */
export function syllablesOf(ch: string): string[] {
  return readings().get(ch) ?? [ch];
}

/** Sound key of a run of characters by their main readings: syllables joined by an apostrophe. */
export function soundKey(chars: string[]): string {
  return chars.map(syllableOf).join("'");
}

/** Every sound key the run can be read as (main readings first), at most 16. */
export function soundKeys(chars: string[]): string[] {
  let keys = [""];
  for (const ch of chars) {
    const next: string[] = [];
    for (const key of keys) for (const syllable of syllablesOf(ch)) if (next.length < MAX_KEYS) next.push(key ? `${key}'${syllable}` : syllable);
    keys = next;
  }
  return keys;
}
