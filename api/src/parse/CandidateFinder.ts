// Picks the graph nodes a question may be about, by overlap of characters, sounds and words (no model).
// Last edited: 2026-11-27: first version; same day: rare pieces of a name count for more than common ones, so a
// partial or alternative name still brings its node in (哈蘇獎 for 哈蘇國際攝影獎, 觀看之道 for 觀看的方式).
// The list is what an assisting language model is allowed to choose from: the model never sees or names a node
// outside it, so it cannot add anything the graph does not hold.

import type { KnowledgeGraph } from "../graph/KnowledgeGraph.js";
import { syllableOf } from "../text/pinyin.js";
import type { AliasIndex } from "./AliasIndex.js";
import { editDistance } from "./MentionFinder.js";
import { isCjk, TextView } from "./TextView.js";

export interface Candidate {
  id: string;
  name_zh: string;
  name_en: string;
  type: string;
  /** Summed rarity of the name pieces the question shares with the node. */
  score: number;
}

/** A node needs about one piece that no more than this many nodes share, or several commoner ones. */
const COMMON_PIECE_OWNERS = 12;
const SOUND_WEIGHT = 0.7;          // a piece that only sounds the same counts for less
const TYPO_WEIGHT = 0.7;
const MIN_WORD = 3;
const SMALL_WORDS = new Set(["the", "and", "for", "from", "with", "of", "in", "on", "to", "an", "de", "la", "le", "der", "die", "das", "und", "new"]);

/** Inverted index from a piece of a name (a character pair, a syllable pair or a word) to the nodes that have it. */
class PieceIndex {
  private readonly nodes = new Map<string, Set<string>>();

  add(piece: string, id: string): void {
    const owners = this.nodes.get(piece);
    if (owners) owners.add(id); else this.nodes.set(piece, new Set([id]));
  }

  owners(piece: string): Set<string> | undefined {
    return this.nodes.get(piece);
  }

  pieces(): Iterable<string> {
    return this.nodes.keys();
  }

  /** Rarity of a piece: the fewer nodes share it, the more it says (natural log of total / owners). */
  rarity(piece: string, total: number): number {
    const owners = this.nodes.get(piece)?.size ?? 0;
    return owners ? Math.log(1 + total / owners) : 0;
  }
}

export class CandidateFinder {
  private readonly pairs = new PieceIndex();
  private readonly sounds = new PieceIndex();
  private readonly words = new PieceIndex();
  private readonly total: number;
  /** Lowest score that makes a node a candidate: the rarity of a piece a dozen nodes share (about 5 in the full graph). */
  private readonly minScore: number;

  constructor(private readonly graph: KnowledgeGraph, private readonly index: AliasIndex) {
    this.total = graph.nodeIds().length;
    this.minScore = Math.log(1 + this.total / COMMON_PIECE_OWNERS);
    for (const [form, entry] of index.cjk) {
      const chars = [...form].filter(isCjk);
      for (let i = 0; i + 1 < chars.length; i++) {
        if (index.stop.has(chars[i] + chars[i + 1])) continue;       // a generic pair (攝影) says nothing about which node
        this.pairs.add(chars[i] + chars[i + 1], entry.id);
        this.sounds.add(soundPair(chars[i], chars[i + 1]), entry.id);
      }
    }
    for (const [form, entry] of index.latin) {
      for (const word of form.split(" ")) if (word.length >= MIN_WORD && !SMALL_WORDS.has(word) && !index.stop.has(word)) this.words.add(word, entry.id);
    }
  }

  /** Up to `limit` nodes, strongest overlap first; ties go to the node with more relations around it. */
  find(question: string, limit = 30): Candidate[] {
    const view = new TextView(question);
    const score = new Map<string, number>();
    const credit = (owners: Set<string> | undefined, amount: number, skip?: Set<string>) => {
      for (const id of owners ?? []) if (!skip?.has(id)) score.set(id, (score.get(id) ?? 0) + amount);
    };
    this.creditPairs(view.content.filter(isCjk), credit);
    this.creditWords([...new Set(view.tokens.map((t) => t.text))], credit);
    return [...score].filter(([, s]) => s >= this.minScore).map(([id, s]) => this.describe(id, s))
      .sort((a, b) => b.score - a.score || this.weight(b.id) - this.weight(a.id) || (a.id < b.id ? -1 : 1)).slice(0, limit);
  }

  /** Each distinct character pair of the question credits the nodes that have it; a same-sound pair credits the rest for less. */
  private creditPairs(chars: string[], credit: (owners: Set<string> | undefined, amount: number, skip?: Set<string>) => void): void {
    const seen = new Set<string>();
    for (let i = 0; i + 1 < chars.length; i++) {
      const pair = chars[i] + chars[i + 1];
      if (seen.has(pair)) continue;
      seen.add(pair);
      const exact = this.pairs.owners(pair);
      credit(exact, this.pairs.rarity(pair, this.total));
      const sound = soundPair(chars[i], chars[i + 1]);
      credit(this.sounds.owners(sound), SOUND_WEIGHT * this.sounds.rarity(sound, this.total), exact);
    }
  }

  /** Each word of the question credits the nodes that have it; a word one letter off credits them for less. */
  private creditWords(tokens: string[], credit: (owners: Set<string> | undefined, amount: number) => void): void {
    for (const token of tokens) {
      if (token.length < MIN_WORD || SMALL_WORDS.has(token)) continue;
      if (this.words.owners(token)) { credit(this.words.owners(token), this.words.rarity(token, this.total)); continue; }
      if (token.length < 5) continue;
      for (const word of this.words.pieces()) {
        if (word.length >= 5 && Math.abs(word.length - token.length) <= 1 && editDistance(word, token, 1) <= 1) {
          credit(this.words.owners(word), TYPO_WEIGHT * this.words.rarity(word, this.total));
        }
      }
    }
  }

  private describe(id: string, score: number): Candidate {
    const node = this.graph.node(id);
    return { id, name_zh: node.name_zh ?? "", name_en: node.name_en ?? "", type: node.type, score: Math.round(score * 10) / 10 };
  }

  private weight(id: string): number {
    return Number((this.graph.node(id) as { centrality?: number }).centrality ?? 0);
  }
}

function soundPair(a: string, b: string): string {
  return `${syllableOf(a)}'${syllableOf(b)}`;
}
