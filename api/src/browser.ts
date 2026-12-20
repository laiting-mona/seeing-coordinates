// Browser entry for the trial site: the same query engine the Worker uses, bundled into public/engine.js by esbuild.
// Last edited: 2026-11-27: v2 parser; the answer carries how the question was read (rule, matched names), and
// answerFrom() answers from a parse the Worker returned (/api/parse) when the site has model assistance turned on.
// 2026-11-18: first version. Exposes window.SC = { boot(graphJson), answer(question), answerFrom(question, parse), ready() }.

import type { Answer, HandlerResult, NodeLinkJson } from "./domain/types.js";
import { KnowledgeGraph } from "./graph/KnowledgeGraph.js";
import { ASSIST_INTENTS, unplaced } from "./parse/AssistParser.js";
import type { Intent } from "./query/IntentClassifier.js";
import { QueryEngineV2 } from "./query/QueryEngineV2.js";

let engine: QueryEngineV2 | null = null;

/** The fields of /api/parse this page uses. */
interface RemoteParse {
  intent: string;
  all_ids: string[];
  excluded: string[];
  starter: boolean;
  method: string;
}

/** Evidence URLs an answer exposes, in order, without duplicates (same walk as src/eval/answers.ts). */
function citedUrls(result: HandlerResult): string[] {
  const found: string[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") {
      const url = (value as Record<string, unknown>).url;
      if (typeof url === "string" && url.startsWith("http") && !found.includes(url)) found.push(url);
      Object.values(value as Record<string, unknown>).forEach(walk);
    }
  };
  walk(result);
  return found;
}

/** Build the engine from the graph snapshot; returns the build time in milliseconds. */
function boot(graphJson: NodeLinkJson): number {
  const t0 = performance.now();
  engine = new QueryEngineV2(KnowledgeGraph.fromNodeLink(graphJson));
  return Math.round(performance.now() - t0);
}

/** What the page shows for one answer: node labels, cited URLs, timing and how the question was read. */
function pack(a: Answer, t0: number) {
  const parse = a.parse!;
  const labels = a.ids.slice(0, 4).map((id) => ({ id, label: engine!.display(id) }));
  const mentions = parse.mentions.map((m) => ({ surface: m.surface, label: engine!.display(m.id), method: m.method, negated: m.negated }));
  return { intent: a.intent, ids: a.ids.slice(0, 4), labels, result: a.result, text: a.text, urls: citedUrls(a.result),
           ms: Math.round((performance.now() - t0) * 10) / 10,
           parse: { rule: parse.rule, cues: parse.cues, method: parse.method, starter: parse.starter, later: parse.laterSegments,
                    excluded: parse.excluded.map((id) => engine!.display(id)), mentions, unplaced: unplaced(parse) } };
}

/** Answer one question by rules alone. */
function answer(question: string) {
  if (!engine) throw new Error("engine not booted");
  const t0 = performance.now();
  return pack(engine.answer(question), t0);
}

/** Answer from a parse the Worker returned; ids the graph does not hold are dropped by the engine. */
function answerFrom(question: string, remote: RemoteParse) {
  if (!engine) throw new Error("engine not booted");
  if (remote.method !== "assist" || !ASSIST_INTENTS.includes(remote.intent as Intent)) return answer(question);
  const t0 = performance.now();
  const rules = engine.parser.parse(question);
  const ids = Array.isArray(remote.all_ids) ? remote.all_ids.filter((id) => typeof id === "string") : [];
  const excluded = Array.isArray(remote.excluded) ? remote.excluded.filter((id) => typeof id === "string") : [];
  return pack(engine.answerParse({ ...rules, intent: remote.intent as Intent, ids, excluded, starter: remote.starter === true,
                                   rule: "assist", cues: [], method: "assist" }), t0);
}

(globalThis as unknown as { SC: unknown }).SC = { boot, answer, answerFrom, ready: () => engine !== null };
