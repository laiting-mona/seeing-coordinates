// Answers a question from the graph only, using the v2 parser (aliases, typo tolerance, cue-based intents).
// Last edited: 2026-11-27: first version. Handlers shared with v1 live in QueryEngine; this class adds the
// starter list, a reading list grown from named nodes, and provenance for a single node.

import type { Answer, EdgeRecord, HandlerResult } from "../domain/types.js";
import type { KnowledgeGraph } from "../graph/KnowledgeGraph.js";
import { QuestionParser, type Parse, type ParserOptions } from "../parse/QuestionParser.js";
import { Recommender } from "../recommend/Recommender.js";
import { renderAnswer } from "../render/renderers.js";
import { QueryEngine } from "./QueryEngine.js";

const READING_LIST_SIZE = 5;
const SINGLE_PROVENANCE_EDGES = 5;

export class QueryEngineV2 {
  readonly parser: QuestionParser;
  private readonly base: QueryEngine;
  private readonly recommender: Recommender;

  constructor(private readonly graph: KnowledgeGraph, options: ParserOptions = {}) {
    this.parser = new QuestionParser(graph, graph.lexicon, options);
    this.base = new QueryEngine(graph);
    this.recommender = new Recommender(graph);
  }

  display(id: string): string {
    return this.graph.label(id);
  }

  answer(question: string): Answer {
    return this.answerParse(this.parser.parse(question));
  }

  /** Answer from a parse; ids that are not graph nodes are dropped, so an outside parse cannot add anything. */
  answerParse(parse: Parse): Answer {
    const ids = parse.ids.filter((id) => this.graph.has(id));
    const result = this.handle({ ...parse, ids });
    if (parse.laterSegments > 0) result.later_questions = parse.laterSegments;
    return { intent: parse.intent, ids, result, text: renderAnswer(result), parse: { ...parse, ids } };
  }

  private handle(parse: Parse): HandlerResult {
    if (parse.starter && parse.intent === "recommend") return this.starterList(parse);
    if (parse.intent === "path" && !parse.starter && parse.ids.length) return this.readingList(parse);
    if (parse.intent === "recommend" && parse.ids.length) return this.recommend(parse);
    if (parse.intent === "provenance" && parse.ids.length === 1) return this.singleProvenance(parse.ids[0]);
    return this.base.handle(parse.intent, parse.ids);
  }

  /** The first steps of the starter path, each with one sourced relation of that work. */
  private starterList(parse: Parse): HandlerResult {
    const steps = this.graph.lexicon.starter_path.filter((s) => parse.ids.includes(s.node))
      .map((s) => ({ ...s, evidence: this.firstEdge(s.node) }));
    return { type: "starter", steps };
  }

  private readingList(parse: Parse): HandlerResult {
    const items = this.recommender.recommend(parse.ids, READING_LIST_SIZE, parse.excluded);
    return { type: "reading_list", seeds: parse.ids.map((id) => this.display(id)),
             items: items.map((i) => ({ target: i.target, reason: i.reason, source: i.source })) };
  }

  private recommend(parse: Parse): HandlerResult {
    const items = this.recommender.recommend(parse.ids, 3, parse.excluded);
    return { type: "recommend", resolved: true, seed: this.display(parse.ids[0]),
             items: items.map((i) => ({ target: i.target, reason: i.reason, source: i.source })) };
  }

  /** Sourced relations of one node, those with a verbatim quote first. */
  private singleProvenance(id: string): HandlerResult {
    const edges: EdgeRecord[] = [
      ...this.graph.outEdges(id).map(([u, v, d]) => this.base.edgeRecord(u, v, d)),
      ...this.graph.inEdges(id).map(([u, v, d]) => this.base.edgeRecord(u, v, d)),
    ];
    const quoted = edges.filter((e) => e.quote);
    return { type: "provenance_single", node: this.display(id),
             edges: (quoted.length ? quoted : edges).slice(0, SINGLE_PROVENANCE_EDGES), total: edges.length };
  }

  private firstEdge(id: string): EdgeRecord | null {
    const out = this.graph.outEdges(id)[0] ?? this.graph.inEdges(id)[0];
    return out ? this.base.edgeRecord(out[0], out[1], out[2]) : null;
  }
}
