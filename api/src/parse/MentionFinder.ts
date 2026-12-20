// Finds the nodes a question mentions (v2 resolver): exact forms first, then homophone typos, one-character
// substitutions and one-letter Latin typos, all on text no exact form has claimed. Generic words never match.
// Last edited: 2026-11-27: first version; same day, after reading the failures on the evaluation set: an approximate
// match must rest on more than a generic word (在攝影 is not 再攝影), two-character and edge matches need a word
// boundary, dictionary words are never typos (維基 is not 維吉), a one-word English form that is also an ordinary word
// counts only when written as a name (Wall, 《Family》), plurals of a name match it, and a negation carries over
// a conjunction (不要班雅明和桑塔格). Later the same day, from a held-out question set: a near spelling may sit
// inside running text when it does not straddle a neighbouring word (卡怕說 is 卡帕; 把特寫 is not 巴特), characters
// with two readings match either way (沈伯逸 for 沈柏逸), a two-character title that is an ordinary word needs title
// marks (他們, 人間), and capital-letter names match only in capitals (FSA, V-10).
// 2026-12-03, from a second unseen question set: the words of an English form must stand together (Walker Evans,
// ...《American Photographs》 is two mentions, not one exhibition title); a derived form made of generic words
// names its node only when written as a name (modern photography is a description); a surname that follows
// another capitalised word is someone or something else (New Deal is not Joe Deal); and a one-character title
// is read inside title marks (《鴉》).

import { soundKeys } from "../text/pinyin.js";
import { isCommonWord } from "../text/words.js";
import type { AliasEntry, AliasIndex } from "./AliasIndex.js";
import type { LexiconJson } from "./Lexicon.js";
import { isCjk, type TextView } from "./TextView.js";

export type MatchMethod = "exact" | "homophone" | "substitution" | "latin-typo";

export interface Mention {
  id: string;
  /** Span in TextView.chars. */
  start: number;
  end: number;
  surface: string;
  form: string;
  method: MatchMethod;
  kind: string;
  negated: boolean;
  segment: number;
}

interface Candidate extends Omit<Mention, "negated" | "segment"> {
  size: number;      // content characters covered
  rank: number;      // 0 exact, 1 homophone, 2 substitution, 3 latin typo
}

const NEGATION_REACH = 4;
const MIN_LATIN_TYPO = 5;
const MIN_SUBSTITUTION = 5;
const MIN_PLURAL_STEM = 5;
/** Node types whose one-word English names are titles: an ordinary word names them only inside title marks. */
const TITLED = new Set(["work", "event"]);
const CONJUNCTION = /^(和|跟|與|及|或|以及|還有|、|and|or|&)$/;

export class MentionFinder {
  constructor(private readonly index: AliasIndex, private readonly lexicon: LexiconJson) {}

  /** Mentions in reading order, negated ones flagged, overlaps resolved in favour of exact and longer forms. */
  find(view: TextView): Mention[] {
    const claimed = new Array<boolean>(view.chars.length).fill(false);
    const exact = this.claim([...this.exactCjk(view), ...this.singleTitles(view), ...this.exactLatin(view)], claimed);
    const fuzzy = this.claim([...this.fuzzyCjk(view, claimed), ...this.fuzzyLatin(view, claimed)], claimed);
    const mentions = [...exact, ...fuzzy].sort((a, b) => a.start - b.start).map((c) => this.toMention(c, view));
    return this.carryNegation(mentions, view);
  }

  /** A mention joined to a ruled-out one by a conjunction is ruled out too (不要 A 和 B). */
  private carryNegation(mentions: Mention[], view: TextView): Mention[] {
    for (let i = 1; i < mentions.length; i++) {
      const between = view.chars.slice(mentions[i - 1].end, mentions[i].start).join("").replace(/[\s《》〈〉「」『』“”"']/g, "");
      if (mentions[i - 1].negated && CONJUNCTION.test(between)) mentions[i].negated = true;
    }
    return mentions;
  }

  // ---------- exact ----------
  private exactCjk(view: TextView): Candidate[] {
    const text = view.content.join("");
    const out: Candidate[] = [];
    for (const [form, entry] of this.index.cjk) {
      for (let at = text.indexOf(form); at >= 0; at = text.indexOf(form, at + 1)) {
        const candidate = this.candidate(view, entry, this.contentIndex(text, at), [...form].length, "exact", 0);
        if (this.titleInUse(entry, form, view, candidate.start, candidate.end)) out.push(candidate);
      }
    }
    return out;
  }

  /** One-character titles written inside title marks (《鴉》, 〈射〉). */
  private singleTitles(view: TextView): Candidate[] {
    const out: Candidate[] = [];
    view.contentPos.forEach((pos, i) => {
      const entry = this.index.singleTitle.get(view.markedSingle(pos) ?? "");
      if (entry) out.push(this.candidate(view, entry, i, 1, "exact", 0));
    });
    return out;
  }

  /** A two-character work or exhibition title that is an ordinary word (他們, 人間) names it only inside title marks. */
  private titleInUse(entry: AliasEntry, form: string, view: TextView, start: number, end: number): boolean {
    if (entry.tier === 0 || !TITLED.has(entry.nodeType) || !isCommonWord(form)) return true;
    return view.marked(start, end);
  }

  /** Content index of a UTF-16 offset (differs only when the text holds astral characters). */
  private contentIndex(text: string, offset: number): number {
    return [...text.slice(0, offset)].length;
  }

  private exactLatin(view: TextView): Candidate[] {
    const out: Candidate[] = [];
    view.tokens.forEach((token, i) => {
      for (const form of this.index.latinByFirst.get(token.text) ?? []) {
        const words = form.split(" ");
        if (!words.every((w, k) => view.tokens[i + k]?.text === w)) continue;
        if (!words.every((_, k) => k === 0 || view.joinedAsName(view.tokens[i + k - 1].end, view.tokens[i + k].start))) continue;
        const last = view.tokens[i + words.length - 1];
        const entry = this.index.latin.get(form)!;
        const phrase = words.length > 1 && !entry.acronym;
        if (phrase ? this.phraseInUse(entry, view, token.start, last.end) : this.writtenAsName(entry, form, view, token.start, last.end)) {
          out.push({ ...this.latinCandidate(entry, token.start, last.end, view, "exact", 0), size: form.replace(/ /g, "").length });
        }
      }
      const plural = this.pluralOf(token.text);
      if (plural && this.writtenAsName(plural, plural.form, view, token.start, token.end)) {
        out.push({ ...this.latinCandidate(plural, token.start, token.end, view, "exact", 0), size: plural.form.length });
      }
    });
    return out;
  }

  /** A derived form made of generic words only (modern photography) names its node when capitalised or in title marks. */
  private phraseInUse(entry: AliasEntry, view: TextView, start: number, end: number): boolean {
    return !this.index.describesOnly(entry) || view.capitalised(start) || view.marked(start, end);
  }

  /** The one-word form a plural token stands for (Bechers -> becher); null when the token is itself a form. */
  private pluralOf(token: string): AliasEntry | null {
    if (!token.endsWith("s") || this.index.latin.has(token) || token.length <= MIN_PLURAL_STEM) return null;
    return this.index.latin.get(token.slice(0, -1)) ?? null;
  }

  /**
   * Whether a one-word English form names its node here. Curated aliases and words that are not ordinary English
   * always do. An ordinary word names a work or exhibition only inside title marks or quotes (《Family》), and a
   * frequent word names a person only when capitalised (Wall, not "wall text").
   */
  private writtenAsName(entry: AliasEntry, form: string, view: TextView, start: number, end: number): boolean {
    if (entry.acronym) return view.acronymShaped(start, end);
    if (entry.tier === 0) return true;
    if (entry.nodeType === "person" && this.followsAnotherName(entry, view, start)) return false;
    if (TITLED.has(entry.nodeType) && this.index.englishWords.has(form)) return view.marked(start, end);
    if (entry.nodeType === "person" && this.index.englishFrequent.has(form)) return view.capitalised(start);
    return true;
  }

  /** True when a capitalised word that is not part of this person's name stands right before the surname (New Deal, Robert Adams). */
  private followsAnotherName(entry: AliasEntry, view: TextView, start: number): boolean {
    const before = view.tokenBefore(start);
    return before !== null && view.capitalised(before.start) && view.capitalised(start) && !this.index.isNameWord(entry.id, before.text);
  }

  // ---------- approximate ----------
  /** Unclaimed runs of hanzi, as [first content index, characters]; anything but a name separator ends a run. */
  private freeRuns(view: TextView, claimed: boolean[]): Array<[number, string[]]> {
    const runs: Array<[number, string[]]> = [];
    let current: string[] = [];
    let begin = 0;
    let lastPos = -2;
    view.content.forEach((ch, i) => {
      const pos = view.contentPos[i];
      const free = isCjk(ch) && !claimed[pos];
      if (free && current.length > 0 && !this.breaksBetween(view, lastPos, pos)) current.push(ch);
      else {
        if (current.length) runs.push([begin, current]);
        current = free ? [ch] : [];
        begin = i;
      }
      lastPos = pos;
    });
    if (current.length) runs.push([begin, current]);
    return runs;
  }

  /** True when something other than a name separator lies between two content characters. */
  private breaksBetween(view: TextView, from: number, to: number): boolean {
    return view.chars.slice(from + 1, to).some((ch) => !/[·・‧•\-]/.test(ch));
  }

  private fuzzyCjk(view: TextView, claimed: boolean[]): Candidate[] {
    const out: Candidate[] = [];
    for (const [begin, run] of this.freeRuns(view, claimed)) {
      for (const length of this.index.cjkLengths) {
        for (let i = 0; i + length <= run.length; i++) {
          const window = run.slice(i, i + length);
          const text = window.join("");
          if (this.index.stop.has(text) || this.index.cjk.has(text) || this.index.chineseWords.has(text) || isCommonWord(text)) continue;
          const start = view.contentPos[begin + i];
          const end = view.contentPos[begin + i + length - 1] + 1;
          const hit = this.homophone(window) ?? this.substitution(window);
          if (hit && this.plausible(window, [...hit[0].form], hit[1], view, start, end)) {
            out.push(this.candidate(view, hit[0], begin + i, length, hit[1], hit[1] === "homophone" ? 1 : 2));
          }
        }
      }
    }
    return out;
  }

  /**
   * Guards on an approximate match. What the window shares with the form must be more than a generic word
   * (在攝影 is not 再攝影). The window must not straddle a neighbouring word: 把特寫 holds 把特, which sounds like
   * 巴特, but 特 belongs to 特寫. A substituted character at either end must sit at a word boundary
   * (是美術館 is not 新美術館); a homophone there is evidence enough (桑塔各的).
   */
  private plausible(window: string[], form: string[], method: MatchMethod, view: TextView, start: number, end: number): boolean {
    const shared = window.filter((c, i) => c === form[i]).join("");
    if (this.index.stop.has(shared) || this.straddles(window, view, start, end)) return false;
    const last = window.length - 1;
    const edges = method === "substitution";
    if (edges && window[0] !== form[0] && !view.openBefore(start)) return false;
    if (edges && window[last] !== form[last] && !view.openAfter(end)) return false;
    return true;
  }

  /** True when the window's first or last character forms a common word with the character next to it. */
  private straddles(window: string[], view: TextView, start: number, end: number): boolean {
    const before = view.chars[start - 1] ?? "";
    const after = view.chars[end] ?? "";
    return (isCjk(before) && isCommonWord(before + window[0])) || (isCjk(after) && isCommonWord(window[window.length - 1] + after));
  }

  /** A form that can be read with the same syllables and shares enough characters: 1 of 2, 2 of 3, all but 2 beyond that. */
  private homophone(window: string[]): [AliasEntry, MatchMethod] | null {
    const need = window.length <= 3 ? window.length - 1 : window.length - 2;
    let best: string | null = null;
    let bestShared = 0;
    for (const key of soundKeys(window)) {
      for (const form of this.index.bySound.get(key) ?? []) {
        const shared = [...form].filter((c, i) => c === window[i]).length;
        if (shared >= need && shared > bestShared) { best = form; bestShared = shared; }
      }
    }
    return best ? [this.index.cjk.get(best)!, "homophone"] : null;
  }

  /** A form of five or more characters that differs in exactly one; ambiguous windows match nothing. */
  private substitution(window: string[]): [AliasEntry, MatchMethod] | null {
    if (window.length < MIN_SUBSTITUTION) return null;
    const forms = new Set<string>();
    window.forEach((_, i) => {
      for (const form of this.index.byWildcard.get(window.map((c, j) => (j === i ? "?" : c)).join("")) ?? []) forms.add(form);
    });
    const ids = new Set([...forms].map((f) => this.index.cjk.get(f)!.id));
    return ids.size === 1 ? [this.index.cjk.get([...forms][0])!, "substitution"] : null;
  }

  private fuzzyLatin(view: TextView, claimed: boolean[]): Candidate[] {
    const out: Candidate[] = [];
    for (const token of view.tokens) {
      if (token.text.length < MIN_LATIN_TYPO || claimed[token.start] || this.index.stop.has(token.text) || /^\d+$/.test(token.text)) continue;
      if (this.index.englishWords.has(token.text)) continue;   // an ordinary word is not a misspelt name
      const limit = token.text.length >= 9 ? 2 : 1;
      let best: AliasEntry | null = null;
      let bestDistance = limit + 1;
      let ambiguous = false;
      for (const [form, entry] of this.index.latin) {
        if (form.includes(" ") || Math.abs(form.length - token.text.length) > limit || form.length < MIN_LATIN_TYPO) continue;
        const d = editDistance(form, token.text, limit);
        if (d < bestDistance) { best = entry; bestDistance = d; ambiguous = false; }
        else if (d === bestDistance && best && entry.id !== best.id) ambiguous = true;
      }
      if (best && !ambiguous && this.writtenAsName(best, best.form, view, token.start, token.end)) {
        out.push({ ...this.latinCandidate(best, token.start, token.end, view, "latin-typo", 3), size: token.text.length });
      }
    }
    return out;
  }

  // ---------- shared ----------
  private candidate(view: TextView, entry: AliasEntry, contentStart: number, length: number, method: MatchMethod, rank: number): Candidate {
    const start = view.contentPos[contentStart];
    const end = view.contentPos[contentStart + length - 1] + 1;
    return { id: entry.id, start, end, surface: view.chars.slice(start, end).join(""), form: entry.form, method, kind: entry.kind, size: length, rank };
  }

  private latinCandidate(entry: AliasEntry, start: number, end: number, view: TextView, method: MatchMethod, rank: number): Omit<Candidate, "size"> {
    return { id: entry.id, start, end, surface: view.chars.slice(start, end).join(""), form: entry.form, method, kind: entry.kind, rank };
  }

  /** Keep candidates that do not overlap an already claimed span: better method first, then longer, then earlier. */
  private claim(candidates: Candidate[], claimed: boolean[]): Candidate[] {
    const kept: Candidate[] = [];
    for (const c of [...candidates].sort((a, b) => a.rank - b.rank || b.size - a.size || a.start - b.start)) {
      if (claimed.slice(c.start, c.end).some(Boolean)) continue;
      claimed.fill(true, c.start, c.end);
      kept.push(c);
    }
    return kept;
  }

  private toMention(c: Candidate, view: TextView): Mention {
    const before = view.before(c.start, NEGATION_REACH);
    const after = view.after(c.end, NEGATION_REACH);
    const asking = (this.lexicon.negation_not ?? []).some((phrase) => before.endsWith(phrase));
    const negated = (!asking && this.lexicon.negation_before.some((cue) => before.endsWith(cue)))
      || this.lexicon.negation_after.some((cue) => after.startsWith(cue));
    const { size: _size, rank: _rank, ...rest } = c;
    return { ...rest, negated, segment: view.segmentOf(c.start) };
  }
}

/** Optimal string alignment distance (insert, delete, substitute, swap neighbours), cut off above `limit`. */
export function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, prev2[j - 2] + 1);
      row.push(value);
    }
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}
