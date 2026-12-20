// Every surface form that names a node: stored names, forms derived from them by rule, and curated aliases.
// Last edited: 2026-12-03: a curated alias may be short (f/64); one-character titles (《鴉》) are indexed apart and
// match only inside title marks; the index knows each node's own name words and which derived English forms are
// made of generic words only. 2026-11-27: first version; same day: entries carry the node type and the index holds the word
// guards, so a one-word English form that is also an ordinary word can be told from a name.
//
// Priority when two nodes claim the same form: curated alias > full stored name > derived form; within a tier the
// node that comes first in the graph wins (the order v1 used). Generic words (lexicon.stop_terms) are never forms.

import type { GraphNode } from "../domain/types.js";
import type { KnowledgeGraph } from "../graph/KnowledgeGraph.js";
import { soundKeys } from "../text/pinyin.js";
import type { LexiconJson } from "./Lexicon.js";
import { isCjk, latinTokens, squeeze } from "./TextView.js";

export interface AliasEntry {
  id: string;
  /** Squeezed form (CJK forms) or tokens joined by one space (Latin forms). */
  form: string;
  tier: 0 | 1 | 2;          // 0 curated, 1 full name, 2 derived
  kind: string;             // "name" or "topic"
  nodeType: string;         // person, work, event, institution, concept, group
  /** A short capital-letter name (FSA, V-10): it names the node only when written in capitals. */
  acronym?: boolean;
}

const NAME_SEPARATOR = /[·・‧•]/;
const MIN_CJK = 2;
const MIN_LATIN = 4;
const MIN_CURATED_LATIN = 3;       // a curated alias was chosen by a person: f/64
const MIN_WILDCARD = 5;
const MIN_ACRONYM = 2;
const MIN_INITIALS = 3;
const ACRONYM_TYPES = new Set(["institution", "group"]);
/** A capital-letter token that opens a name: V-10, HFBK. */
const LEADING_ACRONYM = /^(?:[A-Z]{2,6}|[A-Z]{1,3}-\d{1,3})(?![A-Za-z])/;
/** A parenthesis in an English name that opens with a romanised name: (Shinko Shashin, Japan, c. 1930). */
const ROMANISED = /\(([A-Za-z][A-Za-z'’ -]{3,40}?)(?:[,;)]|$)/;
const ARTICLE = /^(the|a|an|la|le|les|der|die|das)\s+/;
/** What follows an exhibition's name: 展, 回顧展, a year or a span of years. */
const EVENT_TAIL = /\s*(展|回顧展)?\s*(\d{4}([–-]\d{2,4})?)?\s*$/;

function hasCjk(text: string): boolean {
  return [...text].some(isCjk);
}

export class AliasIndex {
  /** Squeezed CJK form -> entry. */
  readonly cjk = new Map<string, AliasEntry>();
  /** Latin token sequence ("roland barthes") -> entry. */
  readonly latin = new Map<string, AliasEntry>();
  /** Sound key -> CJK forms that can be read that way (homophone lookup; a form is listed under each of its readings). */
  readonly bySound = new Map<string, string[]>();
  /** CJK form with one character replaced by "?" -> forms (one-character substitution lookup, length >= 5). */
  readonly byWildcard = new Map<string, string[]>();
  /** First token -> Latin forms starting with it. */
  readonly latinByFirst = new Map<string, string[]>();
  readonly stop: Set<string>;
  readonly cjkLengths: number[];
  /** Word guards (see Lexicon.WordGuards). */
  readonly englishWords: Set<string>;
  readonly englishFrequent: Set<string>;
  readonly chineseWords: Set<string>;
  /** One-character title -> entry (works and exhibitions; matched only inside title marks). */
  readonly singleTitle = new Map<string, AliasEntry>();
  private readonly generic: Set<string>;
  private readonly typeOf = new Map<string, string>();
  /** Node id -> Latin words of its stored names and curated aliases. */
  private readonly nameWords = new Map<string, Set<string>>();

  constructor(graph: KnowledgeGraph, lexicon: LexiconJson) {
    this.stop = new Set(lexicon.stop_terms.map((t) => (hasCjk(t) ? squeeze(t) : latinTokens(t).join(" "))));
    this.englishWords = new Set(lexicon.guards?.english ?? []);
    this.englishFrequent = new Set(lexicon.guards?.english_frequent ?? []);
    this.chineseWords = new Set(lexicon.guards?.chinese ?? []);
    this.generic = new Set(lexicon.generic_english ?? []);
    const nodes = graph.nodes();
    for (const node of nodes) this.typeOf.set(node.id, node.type);
    for (const [alias, id, kind] of lexicon.aliases) if (graph.has(id)) { this.add(alias, id, 0, kind); this.learnWords(id, alias); }
    for (const node of nodes) for (const form of [node.name_zh, node.name_en]) if (form) { this.add(form, node.id, 1, "name"); this.learnWords(node.id, form); }
    this.addSingleTitles(nodes);
    this.addDerived(nodes);
    this.addAcronyms(nodes);
    this.buildLookups();
    this.cjkLengths = [...new Set([...this.cjk.keys()].map((f) => [...f].length))].sort((a, b) => a - b);
  }

  /** Register one form unless it is generic, too short, or already taken by an equal or better tier. */
  private add(raw: string, id: string, tier: 0 | 1 | 2, kind: string, acronym = false): void {
    const cjkForm = hasCjk(raw);
    const form = cjkForm ? squeeze(raw) : latinTokens(raw).join(" ");
    const size = cjkForm ? [...form].length : form.replace(/ /g, "").length;
    const tooShort = size < (cjkForm ? MIN_CJK : acronym ? MIN_ACRONYM : tier === 0 ? MIN_CURATED_LATIN : MIN_LATIN);
    if (!form || tooShort || (this.stop.has(form) && tier !== 0)) return;
    const map = cjkForm ? this.cjk : this.latin;
    const current = map.get(form);
    if (!current || tier < current.tier) map.set(form, { id, form, tier, kind, nodeType: this.typeOf.get(id) ?? "", ...(acronym ? { acronym } : {}) });
  }

  private learnWords(id: string, text: string): void {
    const words = this.nameWords.get(id) ?? new Set<string>();
    for (const word of latinTokens(text)) words.add(word);
    this.nameWords.set(id, words);
  }

  /** True when `word` is one of the words of the node's own names (Roy for stryker_roy; New is not one for deal_joe). */
  isNameWord(id: string, word: string): boolean {
    return this.nameWords.get(id)?.has(word) === true;
  }

  /** True for a derived English form of several words that are all generic (modern photography, photo criticism). */
  describesOnly(entry: AliasEntry): boolean {
    const words = entry.form.split(" ");
    return entry.tier === 2 && words.length > 1 && words.every((w) => this.generic.has(w));
  }

  /** Works and exhibitions whose Chinese title is a single character, kept when one node owns the character. */
  private addSingleTitles(nodes: GraphNode[]): void {
    const owners = new Map<string, string[]>();
    for (const node of nodes) {
      if (node.type !== "work" && node.type !== "event") continue;
      const bare = squeeze((node.name_zh ?? "").replace(/[(（][^)）]*[)）]/g, ""));
      if ([...bare].length === 1 && isCjk(bare)) owners.set(bare, [...(owners.get(bare) ?? []), node.id]);
    }
    for (const [form, ids] of owners) {
      if (ids.length === 1) this.singleTitle.set(form, { id: ids[0], form, tier: 1, kind: "name", nodeType: this.typeOf.get(ids[0]) ?? "" });
    }
  }

  /**
   * Short capital-letter names of institutions and groups: the initials of the English name (Farm Security
   * Administration -> FSA, Museum of Modern Art -> MoMA) and a leading capital-letter token (V-10 Visual Art Group).
   * Kept only when one node produces the spelling and no other form took it; matched only when written in capitals.
   */
  private addAcronyms(nodes: GraphNode[]): void {
    const owners = new Map<string, Set<string>>();
    for (const node of nodes) {
      if (!ACRONYM_TYPES.has(node.type)) continue;
      for (const text of AliasIndex.acronymsOf(node.name_en ?? "")) owners.set(text, (owners.get(text) ?? new Set()).add(node.id));
    }
    for (const [text, ids] of owners) {
      const form = latinTokens(text).join(" ");
      if (ids.size === 1 && !this.latin.has(form)) this.add(text, [...ids][0], 2, "name", true);
    }
  }

  /** Initials of all words, initials of the capitalised words, and a leading capital-letter token of an English name. */
  static acronymsOf(nameEn: string): string[] {
    const words = nameEn.replace(/\([^)]*\)/g, " ").split(/[\s/]+/).filter((w) => /^[A-Za-z]/.test(w));
    const initials = (list: string[]) => list.map((w) => w[0]).join("");
    const out = [initials(words), initials(words.filter((w) => /^[A-Z]/.test(w)))].filter((a) => a.length >= MIN_INITIALS && a.length <= 6);
    const lead = LEADING_ACRONYM.exec(nameEn.trim())?.[0];
    if (lead && words.length > 1) out.push(lead);
    return [...new Set(out)];
  }

  /** Forms derived by rule; a derived form is kept only when exactly one node produces it. */
  private addDerived(nodes: GraphNode[]): void {
    const owners = new Map<string, Set<string>>();
    const offer = (form: string, id: string) => {
      if (!owners.has(form)) owners.set(form, new Set());
      owners.get(form)!.add(id);
    };
    for (const node of nodes) for (const form of AliasIndex.derivedForms(node)) offer(form, node.id);
    for (const [form, ids] of owners) if (ids.size === 1) this.add(form, [...ids][0], 2, "name");
  }

  /**
   * Surname of a dotted Chinese name, parts of "A / B" and "A(B)" names, English surname, title without article or
   * subtitle, a romanised name that opens a parenthesis (New Photography (Shinko Shashin, Japan) -> shinko shashin),
   * and an exhibition's name without its year (人類一家 展 1955 -> 人類一家; New Documents 1967 -> new documents).
   */
  static derivedForms(node: GraphNode): string[] {
    const out: string[] = [];
    const zh = node.name_zh ?? "";
    if (node.type === "person" && NAME_SEPARATOR.test(zh)) out.push(zh.split(NAME_SEPARATOR).pop()!.trim());
    if (zh.includes("/")) out.push(...zh.split("/").map((p) => p.trim()));
    const bare = zh.replace(/[(（][^)）]*[)）]/g, "").trim();
    if (bare && bare !== zh) out.push(bare);
    if (node.type !== "person" && /[:：]/.test(bare)) out.push(bare.split(/[:：]/)[0].trim());   // a title without its subtitle
    const en = (node.name_en ?? "").trim();
    if (node.type === "person" && en) out.push(en.split(/\s+/).pop()!);
    if (node.type !== "person" && en) {
      const noArticle = en.toLowerCase().replace(ARTICLE, "");
      out.push(noArticle, noArticle.split(/[:(]/)[0], en.toLowerCase().split(/[:(]/)[0]);   // The Map (1965) -> the map
    }
    const romanised = ROMANISED.exec(en)?.[1].trim() ?? "";
    if (romanised.split(/\s+/).length >= 2 && !/\d/.test(romanised)) out.push(romanised.toLowerCase());
    if (node.type === "event") out.push(bare.replace(EVENT_TAIL, ""), en.toLowerCase().replace(ARTICLE, "").split("(")[0].replace(EVENT_TAIL, ""));
    return out.filter((f) => f && f !== zh && f !== en);
  }

  private buildLookups(): void {
    const push = (map: Map<string, string[]>, key: string, form: string) => {
      const list = map.get(key);
      if (list) list.push(form); else map.set(key, [form]);
    };
    for (const form of this.cjk.keys()) {
      const chars = [...form];
      if (!chars.every(isCjk)) continue;
      for (const key of soundKeys(chars)) push(this.bySound, key, form);
      if (chars.length >= MIN_WILDCARD) chars.forEach((_, i) => push(this.byWildcard, chars.map((c, j) => (j === i ? "?" : c)).join(""), form));
    }
    for (const form of this.latin.keys()) push(this.latinByFirst, form.split(" ")[0], form);
  }
}
