// Turns a question into a parse: which nodes it names, which it rules out, and what kind of answer it wants (v2).
// Last edited: 2026-11-27: first version; same day: a reading request that names no node starts from the starter
// path whichever cue asked for it, and cues may be misspelt with a homophone.
//
// 2026-12-03: when every node named is ruled out in a request for more (除了 A 和 B 還有誰), the answer starts
// from those nodes and leaves them out of the list. (Tried and dropped: closing the parse at the first question
// mark after a named node. It made stacked questions steadier but split the same question with and without
// punctuation: 17 fewer consistent answers on the no-punctuation variants against 2 more on the stacked ones.)
//
// A question with several question marks is answered in order: the parse covers the text up to and including the
// first segment that names a node or carries a cue; later segments are counted in `laterSegments`.

import type { KnowledgeGraph } from "../graph/KnowledgeGraph.js";
import type { Intent } from "../query/IntentClassifier.js";
import { AliasIndex } from "./AliasIndex.js";
import { IntentRules } from "./IntentRules.js";
import type { LexiconJson } from "./Lexicon.js";
import { MentionFinder, type Mention } from "./MentionFinder.js";
import { TextView } from "./TextView.js";

export interface Parse {
  intent: Intent;
  /** Nodes the answer starts from, in reading order (starter nodes when the question names none). */
  ids: string[];
  /** Nodes the question asks to leave out (不要班雅明). */
  excluded: string[];
  mentions: Mention[];
  rule: string;
  cues: string[];
  /** True when ids were filled from the starter path. */
  starter: boolean;
  /** Segments after the ones this parse covers. */
  laterSegments: number;
  /** "rules" for this parser; "assist" when a language model proposed the nodes and intent. */
  method: "rules" | "assist";
}

export interface ParserOptions {
  /** Parse only up to the first segment that says something (default true). */
  firstQuestionOnly?: boolean;
  /** Keep reading past a cue until a node is named too (default false). */
  extendForNodes?: boolean;
  /** Intent from the cue that comes first in the text instead of the fixed rule order (default false). */
  earliestCueWins?: boolean;
  /** Read cues from the whole question even when nodes are taken from the first question only (default false). */
  cuesFromWholeText?: boolean;
}

export class QuestionParser {
  readonly index: AliasIndex;
  private readonly finder: MentionFinder;
  private readonly rules: IntentRules;

  constructor(graph: KnowledgeGraph, private readonly lexicon: LexiconJson, private readonly options: ParserOptions = {}) {
    this.index = new AliasIndex(graph, lexicon);
    this.finder = new MentionFinder(this.index, lexicon);
    this.rules = new IntentRules(lexicon, options.earliestCueWins === true);
  }

  parse(question: string): Parse {
    const view = new TextView(question);
    const all = this.finder.find(view);
    const scope = this.scope(view, all);
    const mentions = all.filter((m) => m.segment <= scope);
    const named = unique(mentions.filter((m) => !m.negated).map((m) => m.id));
    // What the asker rules out holds for the whole question, wherever it is said (入門哪本?不要論攝影).
    const excluded = unique(all.filter((m) => m.negated).map((m) => m.id)).filter((id) => !named.includes(id));
    const cueScope = this.options.cuesFromWholeText ? view.segmentCount() - 1 : scope;
    const topicsOnly = mentions.filter((m) => !m.negated).every((m) => m.kind === "topic");
    const decision = this.rules.decide(view.textUpTo(cueScope), named.length, view.spacedUpTo(cueScope), topicsOnly);
    // 除了 A 和 B 還有誰: nothing else is named, so the request for more starts from the nodes it rules out.
    const anchored = named.length === 0 && excluded.length > 0 && decision.intent === "recommend" && decision.rule !== "starter";
    const starter = !anchored && named.length === 0 && (decision.intent === "recommend" || decision.intent === "path");
    const ids = starter ? this.lexicon.starter_path.map((s) => s.node).filter((id) => !excluded.includes(id)) : anchored ? excluded : named;
    return { intent: decision.intent, ids, excluded, mentions, rule: decision.rule, cues: decision.cues, starter,
             laterSegments: view.segmentCount() - 1 - scope, method: "rules" };
  }

  /**
   * Index of the last segment the parse covers: the shortest run of leading segments that both names a node
   * (or carries a cue that needs none) and carries a cue. When no cue follows a named node, the first segment
   * that says anything.
   */
  private scope(view: TextView, mentions: Mention[]): number {
    const last = view.segmentCount() - 1;
    if (this.options.firstQuestionOnly === false) return last;
    let firstContent = -1;
    for (let s = 0; s <= last; s++) {
      const hasMention = mentions.some((m) => m.segment <= s && !m.negated);
      const hasCue = this.rules.decide(view.textUpTo(s), 0, view.spacedUpTo(s)).rule !== "none";
      if (firstContent < 0 && (hasMention || hasCue)) firstContent = s;
      if (hasCue && (hasMention || this.options.extendForNodes !== true)) return s;
    }
    return firstContent < 0 ? last : firstContent;
  }
}

function unique(ids: string[]): string[] {
  return [...new Set(ids)];
}
