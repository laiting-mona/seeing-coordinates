// Shapes of the graph snapshot (build/graph.json, networkx node-link format) and of handler results.
// Last edited: 2026-12-03: edges carry their evidence state and the blind-test counts behind the confidence.
// 2026-11-27: the snapshot may carry the parser lexicon; an answer may carry its parse. 2026-11-17: first version.

import type { LexiconJson } from "../parse/Lexicon.js";
import type { Parse } from "../parse/QuestionParser.js";

export interface GraphNode {
  id: string;
  type: string;
  name_zh?: string;
  name_en?: string | null;
  label_pref?: string;
  label?: string;
  short_label?: string;
  centrality?: number;
  [key: string]: unknown;
}

/** Edge attributes as stored on a link (source/target/key removed by the loader). */
export interface EdgeData {
  kind?: string;
  claim?: string | null;
  evidence?: string | null;
  source_ref?: string | null;
  source_tier?: string | null;
  confidence?: number | null;
  /** The tier constant the measured confidence replaced (graph_build.attach_calibration). */
  tier_weight?: number | null;
  evidence_state?: string | null;
  evidence_checked?: string | null;
  support_holds?: number | null;
  support_n?: number | null;
  status?: string | null;
  role?: string | null;
  year?: number | null;
  evidence_url?: string | null;
  quote?: string | null;
  verified_on?: string | null;
  [key: string]: unknown;
}

export interface NodeLinkJson {
  directed: boolean;
  multigraph: boolean;
  nodes: GraphNode[];
  links: Array<EdgeData & { source: string; target: string; key?: number }>;
  /** Parser vocabulary and aliases (graph_build.py embeds data/query_lexicon.json and data/aliases.csv). */
  lexicon?: LexiconJson;
}

/** (source, target, data) triple, the shape networkx yields for edges(data=True). */
export type EdgeTriple = [string, string, EdgeData];

/** One edge as the handlers expose it (QueryEngine.edge_record). */
export interface EdgeRecord {
  from: string;
  to: string;
  kind: string | null;
  claim: string | null;
  evidence: string;
  source: string | null;
  tier: string | null;
  confidence: number | null;
  status: string | null;
  evidence_state: string | null;
  evidence_checked: string | null;
  support_holds: number | null;
  support_n: number | null;
  role: string | null;
  year: number | null;
  url: string | null;
  quote: string | null;
  verified_on: string | null;
}

export type HandlerResult = Record<string, unknown> & { type: string };

export interface Answer {
  intent: string;
  ids: string[];
  result: HandlerResult;
  text: string;
  /** Present when the v2 parser produced the answer. */
  parse?: Parse;
}
