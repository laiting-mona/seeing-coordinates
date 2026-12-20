// Optional help from a language model for questions the rules cannot place (v2 parser).
// Last edited: 2026-11-27: first version.
//
// The model does one thing: map the question to node ids and an intent. It chooses only from a candidate list the
// program retrieved, its reply is checked against that list and the intent names, and anything else is discarded.
// Retrieval and the answer stay in code (QueryEngineV2.answerParse), so a model cannot add a relation or a source.
// A reply that fails the check, or a model that is not configured, leaves the rule-based parse in place.

import type { KnowledgeGraph } from "../graph/KnowledgeGraph.js";
import type { Intent } from "../query/IntentClassifier.js";
import { CandidateFinder, type Candidate } from "./CandidateFinder.js";
import type { Parse, QuestionParser } from "./QuestionParser.js";

export const PROMPT_VERSION = "2026-11-27";
export const ASSIST_INTENTS: Intent[] = ["recommend", "path", "lineage", "relation", "provenance", "authority", "default"];
const MAX_IDS = 4;
const READING: Intent[] = ["recommend", "path"];

/** Anything that turns a system prompt and a user message into text (Workers AI, a test double, a recorded run). */
export interface LanguageModel {
  readonly name: string;
  complete(system: string, user: string): Promise<string>;
}

/** Stores raw model replies so the same question gets the same parse; replies are checked again on every read. */
export interface ReplyCache {
  get(key: string): Promise<string | null>;
  put(key: string, reply: string, model: string): Promise<void>;
}

export type AssistMode = "off" | "fallback" | "always";

export interface AssistedParse {
  parse: Parse;
  source: "rules" | "assist" | "cache";
}

export const SYSTEM_PROMPT = [
  "You map one user question about photography theory and history to entries of a fixed list. You never answer the question.",
  "Reply with one JSON object and nothing else: {\"ids\": [...], \"excluded\": [...], \"intent\": \"...\"}.",
  "ids: the ids of the candidates the question is about, most central first, at most 4. Use only ids from the candidate list.",
  "The question may hold typos (homophones), partial names, or English and Chinese mixed; match them to the candidate they mean.",
  "If no candidate is what the question is about, return an empty list. Never invent an id.",
  "excluded: ids of candidates the asker says to leave out (不要, 除了…之外).",
  "intent, exactly one of:",
  "  recommend  what to read next, where to start, or what exists on a topic",
  "  path       a reading plan over several weeks or sessions",
  "  lineage    who influenced whom, how something developed, who came after",
  "  relation   how two things relate, or what is connected to one thing",
  "  provenance who said it, where a claim or term comes from, whether it is sourced",
  "  authority  which kind of source backs a claim",
  "  default    none of the above, or not about photography",
  "When the text holds several questions, map the first one only.",
].join("\n");

export class AssistParser {
  private readonly finder: CandidateFinder;

  constructor(private readonly graph: KnowledgeGraph, private readonly parser: QuestionParser,
              private readonly model: LanguageModel | null, private readonly mode: AssistMode = "fallback",
              private readonly cache: ReplyCache | null = null) {
    this.finder = new CandidateFinder(graph, parser.index);
  }

  /** Whether to ask the model about this question. */
  wants(parse: Parse): boolean {
    if (this.mode === "off" || !this.model) return false;
    return this.mode === "always" || unplaced(parse);
  }

  /** Candidates for a question: what the rules found first, then nodes with overlapping names. */
  candidates(question: string, rules: Parse): Candidate[] {
    const found = this.finder.find(question);
    const named = [...rules.ids.filter(() => !rules.starter), ...rules.excluded].filter((id) => !found.some((c) => c.id === id) && this.graph.has(id));
    return [...named.map((id) => ({ id, name_zh: this.graph.node(id).name_zh ?? "", name_en: this.graph.node(id).name_en ?? "",
                                    type: this.graph.node(id).type, score: 1 })), ...found];
  }

  userMessage(question: string, candidates: Candidate[]): string {
    const lines = candidates.map((c) => `${c.id}\t${c.type}\t${c.name_zh}\t${c.name_en}`);
    return `Question:\n${question}\n\nCandidates (id, type, Chinese name, English name):\n${lines.join("\n")}`;
  }

  /** The rule-based parse, replaced by a checked model reply when the rules left the question unplaced. */
  async parse(question: string): Promise<AssistedParse> {
    const rules = this.parser.parse(question);
    if (!this.wants(rules)) return { parse: rules, source: "rules" };
    const candidates = this.candidates(question, rules);
    const key = await cacheKey(this.model!.name, question);
    const cached = this.cache ? await this.cache.get(key) : null;
    const reply = cached ?? await this.ask(question, candidates);
    const accepted = reply === null ? null : this.accept(reply, candidates, rules);
    if (!accepted) return { parse: rules, source: "rules" };
    if (cached === null && this.cache) await this.cache.put(key, reply!, this.model!.name);
    return { parse: accepted, source: cached === null ? "assist" : "cache" };
  }

  private async ask(question: string, candidates: Candidate[]): Promise<string | null> {
    try {
      return await this.model!.complete(SYSTEM_PROMPT, this.userMessage(question, candidates));
    } catch {
      return null;                                   // an unavailable model never blocks an answer
    }
  }

  /**
   * A model reply merged into the rule-based parse, or null when it breaks the contract: not JSON, an unknown
   * intent, or nothing usable. Ids outside the candidate list or the graph are dropped, never trusted.
   * The rules stay the backbone: the nodes they found keep their place and order, the model only adds nodes they
   * missed, and the model decides the intent only when no cue did. (Measured on a held-out set: letting the model
   * replace the parse made single answers slightly better and answers to reworded questions much less alike.)
   */
  accept(reply: string, candidates: Candidate[], rules: Parse): Parse | null {
    const data = readJson(reply);
    if (!data || !ASSIST_INTENTS.includes(data.intent as Intent)) return null;
    const allowed = new Set(candidates.map((c) => c.id));
    const clean = (value: unknown) => [...new Set(Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [])]
      .filter((id) => allowed.has(id) && this.graph.has(id));
    const excluded = [...new Set([...rules.excluded, ...clean(data.excluded)])];
    const named = rules.starter ? [] : rules.ids;
    const ids = [...new Set([...named, ...clean(data.ids)])].filter((id) => !excluded.includes(id)).slice(0, MAX_IDS);
    const intent = cueDecided(rules) || data.intent === "default" ? rules.intent : data.intent as Intent;
    const added = ids.length > named.length || excluded.length > rules.excluded.length || intent !== rules.intent;
    if (!added || (!ids.length && intent === "default")) return null;
    const starter = !ids.length && READING.includes(intent);
    const starterIds = this.graph.lexicon.starter_path.map((s) => s.node).filter((id) => !excluded.includes(id));
    return { ...rules, intent, ids: starter ? starterIds : ids, excluded, rule: cueDecided(rules) ? rules.rule : "assist",
             cues: cueDecided(rules) ? rules.cues : [], starter, method: "assist" };
  }
}

/** True when a cue phrase, not a fallback, decided the intent of a rule-based parse. */
function cueDecided(parse: Parse): boolean {
  return !["none", "nodes-named", "topic-named"].includes(parse.rule);
}

/** True when the rules left a question unplaced: no cue decided the intent, or a non-reading question names no node. */
export function unplaced(parse: Parse): boolean {
  const noNode = parse.mentions.every((m) => m.negated) && !READING.includes(parse.intent);
  return !cueDecided(parse) || noNode;
}

/** The first JSON object in a reply (models sometimes wrap it in a code fence or a sentence). */
function readJson(reply: string): Record<string, unknown> | null {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(reply.slice(start, end + 1));
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** Cache key: model, prompt version and the question with whitespace collapsed (SHA-256, hex). */
export async function cacheKey(model: string, question: string): Promise<string> {
  const text = `${model}\n${PROMPT_VERSION}\n${question.normalize("NFKC").replace(/\s+/g, " ").trim()}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
