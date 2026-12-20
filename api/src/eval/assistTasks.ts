// Writes what an assisting model would be asked for each question of a set: the system prompt once, then one
// user message (question plus program-retrieved candidates) per question the assist policy selects.
// Last edited: 2026-11-27: first version. Used to measure model assistance offline: a model answers the tasks,
// the replies go back through runQuestions.js --assist-replies, which applies the Worker's validation.
// Usage: node dist/src/eval/assistTasks.js <out.json> [--questions file.csv] [--assist fallback|always]

import { readFile, writeFile } from "node:fs/promises";
import { FileGraphSource } from "../io/graphSource.js";
import { parseCsv } from "../io/csv.js";
import { GRAPH_JSON, QUESTIONS_CSV } from "../io/paths.js";
import { AssistParser, SYSTEM_PROMPT, type AssistMode, type LanguageModel } from "../parse/AssistParser.js";
import { QueryEngineV2 } from "../query/QueryEngineV2.js";

const NO_MODEL: LanguageModel = { name: "none", complete: async () => { throw new Error("not used"); } };

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const value = (name: string, fallback: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const out = args[0];
  const graph = await new FileGraphSource(GRAPH_JSON).load();
  const engine = new QueryEngineV2(graph);
  const assist = new AssistParser(graph, engine.parser, NO_MODEL, value("--assist", "fallback") as AssistMode);
  const questions = parseCsv(await readFile(value("--questions", QUESTIONS_CSV), "utf-8"));
  const tasks = [];
  for (const q of questions) {
    const rules = engine.parser.parse(q["問句"]);
    if (!assist.wants(rules)) continue;
    tasks.push({ id: q["編號"], user: assist.userMessage(q["問句"], assist.candidates(q["問句"], rules)) });
  }
  await writeFile(out, JSON.stringify({ system: SYSTEM_PROMPT, tasks }, null, 1), "utf-8");
  console.log(`${tasks.length} / ${questions.length} 題需要模型協助 → ${out}`);
}

main();
