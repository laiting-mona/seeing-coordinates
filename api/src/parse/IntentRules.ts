// Decides what kind of answer a question wants from cue phrases and the number of nodes it mentions (v2).
// Last edited: 2026-11-27: first version. Cue phrases live in data/query_lexicon.json, not in code.
// Same day: a cue typed with a homophone still counts (出楚 for 出處, 誰題出 for 誰提出): same syllables, enough
// identical characters, not a dictionary word, and not straddling a neighbouring word (怎麼解釋 holds 怎麼解,
// which sounds like the cue 怎麼接, but 解 belongs to 解釋).
//
// 2026-12-03: a comparison cue (差在哪, 異同, 有什麼不同) decides the question when two or more nodes are named,
// whatever else the sentence holds (要比較兩本...差在哪 is a comparison, not a request for two books).
//
// Order of the rules (first that applies wins):
//   comparison cue with two or more nodes named           -> relation
//   curriculum cue (書單, 讀書會, N 週, 怎麼排)          -> path
//   authority cue                                         -> authority
//   strong provenance cue (誰說的, 真的嗎, 誰先提, 出自)   -> provenance
//   next-reading cue (讀完, 接著讀, 下一本, 延伸)          -> recommend
//   starter cue (入門, 第一本, 從哪本開始)                 -> recommend (starter list when no node is named)
//   weak provenance cue (出處, 來源, 可信)                 -> provenance
//   lineage cue (系譜, 脈絡, 影響, 傳承)                   -> lineage
//   relation cue (對照, 比較, 關係, 連結)                  -> relation
//   only topic words named (家庭相簿, 自拍)                -> recommend (what the graph holds on that topic)
//   at least one node named                               -> relation (two nodes: how they connect; one: its relations)
//   otherwise                                             -> default
// Phrases in lexicon.cue_ignore are requirements on the answer, not the question (要有出處), and are skipped.

import type { Intent } from "../query/IntentClassifier.js";
import { soundKeys } from "../text/pinyin.js";
import { isCommonWord } from "../text/words.js";
import type { LexiconJson } from "./Lexicon.js";
import { isCjk } from "./TextView.js";

export interface IntentDecision {
  intent: Intent;
  /** Cue group that decided, e.g. "starter". */
  rule: string;
  /** Cues that fired; a misspelt one is written "cue~as typed". */
  cues: string[];
}

const ORDER: Array<[string, Intent]> = [
  ["curriculum", "path"], ["authority", "authority"], ["provenance_strong", "provenance"], ["next_reading", "recommend"],
  ["starter", "recommend"], ["provenance_weak", "provenance"], ["lineage", "lineage"], ["relation", "relation"],
];

interface SoundCue {
  cue: string;
  group: string;
}

export class IntentRules {
  /** Sound key -> plain hanzi cues read that way. */
  private readonly bySound = new Map<string, SoundCue[]>();
  private readonly cueLengths: number[];
  /** Strings that are words in their own right: every cue, every stop term, every guarded dictionary word. */
  private readonly realWords: Set<string>;

  constructor(private readonly lexicon: LexiconJson, private readonly earliestWins = false) {
    this.realWords = new Set([...lexicon.stop_terms, ...(lexicon.guards?.chinese ?? [])]);
    const lengths = new Set<number>();
    for (const [group] of ORDER) {
      for (const cue of lexicon.intent_cues[group] ?? []) {
        const chars = [...cue];
        this.realWords.add(cue);
        if (chars.length < 2 || !chars.every(isCjk)) continue;
        for (const key of soundKeys(chars)) this.bySound.set(key, [...(this.bySound.get(key) ?? []), { cue, group }]);
        lengths.add(chars.length);
      }
    }
    this.cueLengths = [...lengths].sort((a, b) => a - b);
  }

  /**
   * `text` is folded question text without whitespace; `spaced` is the same text with spaces and marks kept
   * (used to find misspelt cues; leave it out to match exact cues only).
   */
  decide(rawText: string, mentionCount: number, spaced = "", topicsOnly = false): IntentDecision {
    const text = this.withoutIgnored(rawText);
    const compared = mentionCount >= 2 ? this.matches("comparison", text) : [];
    if (compared.length) return { intent: "relation", rule: "comparison", cues: compared.map((h) => h[0]) };
    const typos = spaced ? this.soundAlikes(spaced) : new Map<string, Array<[string, number]>>();
    const found = ORDER.map(([group, intent], rank) => ({ group, intent, rank, hits: [...this.matches(group, text), ...(typos.get(group) ?? [])] }))
      .filter((g) => g.hits.length);
    if (!found.length) {
      if (mentionCount >= 1 && topicsOnly) return { intent: "recommend", rule: "topic-named", cues: [] };
      return mentionCount >= 1 ? { intent: "relation", rule: "nodes-named", cues: [] } : { intent: "default", rule: "none", cues: [] };
    }
    const first = (g: (typeof found)[number]) => Math.min(...g.hits.map((h) => h[1]));
    const best = this.earliestWins ? found.sort((a, b) => first(a) - first(b) || a.rank - b.rank)[0] : found[0];
    return { intent: best.intent, rule: best.group, cues: best.hits.map((h) => h[0]) };
  }

  private withoutIgnored(text: string): string {
    return (this.lexicon.cue_ignore ?? []).reduce((t, phrase) => t.split(phrase).join(""), text);
  }

  /** [cue, position] for the cue phrases of one group found in the text; /.../ is a regular expression. */
  private matches(group: string, text: string): Array<[string, number]> {
    const out: Array<[string, number]> = [];
    for (const cue of this.lexicon.intent_cues[group] ?? []) {
      const at = cue.startsWith("/") && cue.endsWith("/") ? text.search(new RegExp(cue.slice(1, -1))) : text.indexOf(cue.toLowerCase());
      if (at >= 0) out.push([cue, at]);
    }
    return out;
  }

  /** group -> ["cue~as typed", position] for homophone spellings of cues in the hanzi runs of the spaced text. */
  private soundAlikes(spaced: string): Map<string, Array<[string, number]>> {
    const out = new Map<string, Array<[string, number]>>();
    const chars = [...spaced];
    let runStart = 0;
    for (let i = 0; i <= chars.length; i++) {
      if (i < chars.length && isCjk(chars[i])) continue;
      this.scanRun(chars.slice(runStart, i), runStart, out);
      runStart = i + 1;
    }
    return out;
  }

  private scanRun(run: string[], offset: number, out: Map<string, Array<[string, number]>>): void {
    for (const length of this.cueLengths) {
      for (let i = 0; i + length <= run.length; i++) {
        const window = run.slice(i, i + length);
        const typed = window.join("");
        if (this.realWords.has(typed) || (length === 2 && isCommonWord(typed)) || this.straddles(run, i, length)) continue;
        const need = length <= 3 ? length - 1 : length - 2;
        const seen = new Set<string>();
        for (const key of soundKeys(window)) {
          for (const { cue, group } of this.bySound.get(key) ?? []) {
            if (seen.has(cue) || [...cue].filter((c, k) => c === window[k]).length < need) continue;
            seen.add(cue);
            out.set(group, [...(out.get(group) ?? []), [`${cue}~${typed}`, offset + i]]);
          }
        }
      }
    }
  }

  /** True when the window's first or last character forms a common word with its neighbour (怎麼解|釋, 攝|影想). */
  private straddles(run: string[], at: number, length: number): boolean {
    const before = run[at - 1];
    const after = run[at + length];
    return (before !== undefined && isCommonWord(before + run[at])) || (after !== undefined && isCommonWord(run[at + length - 1] + after));
  }
}
