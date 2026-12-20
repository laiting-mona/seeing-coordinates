// Answer a question set with the TypeScript engine and write one JSON line per question.
// Last edited: 2026-11-27: --parser v1|v2 (default v2), --questions <csv> for another question file, and
// --assist-replies <json> to replay recorded replies of an assisting model ({question id: reply text}) through
// the same validation the Worker applies (--assist fallback|always decides which questions use them).
// 2026-11-17: first version. The engine is deterministic, so one run per question is enough.
// Usage: node dist/src/eval/runQuestions.js [out.jsonl] [--parser v1|v2] [--questions file.csv]
//          [--assist-replies replies.json] [--assist fallback|always]

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Answer } from "../domain/types.js";
import type { KnowledgeGraph } from "../graph/KnowledgeGraph.js";
import { FileGraphSource } from "../io/graphSource.js";
import { parseCsv } from "../io/csv.js";
import { EVAL_DIR, GRAPH_JSON, QUESTIONS_CSV } from "../io/paths.js";
import { AssistParser, type AssistMode, type LanguageModel } from "../parse/AssistParser.js";
import { QueryEngine } from "../query/QueryEngine.js";
import { QueryEngineV2 } from "../query/QueryEngineV2.js";
import { answerAll, type Answerer } from "./answers.js";

const VALUE_FLAGS = ["--parser", "--questions", "--assist-replies", "--assist"];

/** A model that replays recorded replies, found by the question text at the top of the user message. */
class RecordedModel implements LanguageModel {
  readonly name = "recorded";
  constructor(private readonly byQuestion: Map<string, string>) {}

  async complete(_system: string, user: string): Promise<string> {
    const question = user.slice("Question:\n".length, user.indexOf("\n\nCandidates"));
    const reply = this.byQuestion.get(question);
    if (reply === undefined) throw new Error("no recorded reply");
    return reply;
  }
}

/** An answerer that uses recorded model replies where the assist policy asks for the model. */
async function assistedAnswerer(graph: KnowledgeGraph, questions: Array<Record<string, string>>, repliesPath: string, mode: AssistMode): Promise<Answerer & { assisted: number }> {
  const replies = JSON.parse(await readFile(repliesPath, "utf-8")) as Record<string, unknown>;
  const byQuestion = new Map<string, string>();
  for (const q of questions) {
    const reply = replies[q["編號"]];
    if (reply !== undefined) byQuestion.set(q["問句"], typeof reply === "string" ? reply : JSON.stringify(reply));
  }
  const engine = new QueryEngineV2(graph);
  const assist = new AssistParser(graph, engine.parser, new RecordedModel(byQuestion), mode);
  const answers = new Map<string, Answer>();
  let assisted = 0;
  for (const q of questions) {
    const parsed = await assist.parse(q["問句"]);
    if (parsed.source === "assist") assisted++;
    answers.set(q["問句"], engine.answerParse(parsed.parse));
  }
  return { assisted, answer: (question: string) => answers.get(question)! };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.includes(name);
  const value = (name: string, fallback: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const parser = value("--parser", "v2");
  const out = args.find((a, i) => !a.startsWith("--") && !VALUE_FLAGS.includes(args[i - 1])) ?? resolve(EVAL_DIR, "agent_runs_ts.jsonl");
  const t0 = Date.now();
  const graph = await new FileGraphSource(GRAPH_JSON).load();
  const questions = parseCsv(await readFile(value("--questions", QUESTIONS_CSV), "utf-8"));
  const options = { firstQuestionOnly: !flag("--whole"), earliestCueWins: flag("--earliest"), cuesFromWholeText: flag("--cues-whole"), extendForNodes: flag("--extend-nodes") };
  const replies = value("--assist-replies", "");
  const assisted = replies ? await assistedAnswerer(graph, questions, replies, value("--assist", "fallback") as AssistMode) : null;
  const engine: Answerer = assisted ?? (parser === "v1" ? new QueryEngine(graph) : new QueryEngineV2(graph, options));
  const t1 = Date.now();
  const records = answerAll(engine, questions).map((r) => ({ run: 1, ...r }));
  await writeFile(out, records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf-8");
  const intents = new Map<string, number>();
  for (const r of records) intents.set(r.intent, (intents.get(r.intent) ?? 0) + 1);
  console.log(`解析器 ${parser}${assisted ? `，模型協助 ${assisted.assisted} 題` : ""}`);
  console.log(`${records.length} 題，載入 ${t1 - t0} ms，作答 ${Date.now() - t1} ms → ${out}`);
  console.log("意圖分布:", Object.fromEntries(intents));
  console.log("未解析出節點:", records.filter((r) => !r.resolved.length).length);
}

main();
