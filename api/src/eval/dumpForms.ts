// Writes every surface form the alias index holds, for tools/build_word_guards.py (which looks up real words that
// collide with them). Last edited: 2026-11-27: first version.
// Usage: node dist/src/eval/dumpForms.js [out.json]   (default build/alias_forms.json)

import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { FileGraphSource } from "../io/graphSource.js";
import { GRAPH_JSON, REPO_ROOT } from "../io/paths.js";
import { AliasIndex } from "../parse/AliasIndex.js";

async function main(): Promise<void> {
  const out = process.argv[2] ?? resolve(REPO_ROOT, "build", "alias_forms.json");
  const graph = await new FileGraphSource(GRAPH_JSON).load();
  const index = new AliasIndex(graph, { ...graph.lexicon, guards: undefined });
  const rows = (map: Map<string, { id: string; tier: number; nodeType: string }>) =>
    [...map].map(([form, e]) => [form, e.id, e.tier, e.nodeType]);
  await writeFile(out, JSON.stringify({ cjk: rows(index.cjk), latin: rows(index.latin) }), "utf-8");
  console.log(`${index.cjk.size} CJK forms, ${index.latin.size} Latin forms → ${out}`);
}

main();
