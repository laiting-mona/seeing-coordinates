// Cloudflare Worker for 觀看的坐標: serves the trial site from static assets and four small routes.
//   GET  /api/answer?q=問句  → JSON {intent, ids, result, text, parse}, answered from the graph snapshot only
//   GET  /api/parse?q=問句   → JSON parse only (nodes, intent, how they were found), for the site's own engine
//   GET  /api/health         → graph snapshot size and row counts of the D1 data copy
//   POST /log                → write-only usage log (consent-based; see src/log/usageLog.ts)
// Last edited: 2026-11-27: v2 question parser; optional help from a Workers AI model (binding AI, ASSIST = fallback)
// for questions the rules cannot place. The model only picks node ids and an intent from a list the program
// retrieved; its reply is validated and cached, and the answer is still built from the graph by code.
// 2026-11-18: one Worker for site + API + log (replaces the R2 query Worker and the separate log Worker);
// the snapshot is read from static assets once per isolate. No account is configured here: bindings are declared in
// wrangler.toml and the account owner fills in the D1 ids after `wrangler d1 create`.

import type { KnowledgeGraph } from "./graph/KnowledgeGraph.js";
import { AssetsGraphSource, type AssetsLike } from "./io/graphSource.js";
import { handleLog, purgeCounters, reply, corsHeaders, type D1Like } from "./log/usageLog.js";
import { AssistParser, type AssistedParse, type AssistMode } from "./parse/AssistParser.js";
import { BudgetedModel, D1ReplyCache, WorkersAiModel, type AiLike } from "./parse/workersAi.js";
import { QueryEngineV2 } from "./query/QueryEngineV2.js";

export interface Env {
  ASSETS: AssetsLike;
  DB: D1Like;            // usage log (events, rate)
  DATA?: D1Like;         // v2 data copy (entity, assertion, evidence, ...)
  AI?: AiLike;           // Workers AI, used only when ASSIST is "fallback" or "always"
  ASSIST?: string;       // "off" (default) | "fallback" | "always"
  PARSE_MODEL?: string;
  ASSIST_DAILY_LIMIT?: string;
  ALLOWED_ORIGINS?: string;
  RATE_SALT?: string;
}

interface Runtime {
  engine: QueryEngineV2;
  assist: AssistParser;
}

const DATA_TABLES = ["entity", "assertion", "evidence", "source", "review_event"];
const DEFAULT_ASSIST_DAILY_LIMIT = 500;
let runtimePromise: Promise<Runtime> | null = null;

/** The assist mode this deploy asks for; anything unrecognised, or a missing AI binding, means rules only. */
function assistMode(env: Env): AssistMode {
  return env.AI && (env.ASSIST === "fallback" || env.ASSIST === "always") ? env.ASSIST : "off";
}

function buildRuntime(graph: KnowledgeGraph, env: Env): Runtime {
  const engine = new QueryEngineV2(graph);
  const mode = assistMode(env);
  const limit = Number(env.ASSIST_DAILY_LIMIT) || DEFAULT_ASSIST_DAILY_LIMIT;
  const model = mode === "off" ? null : new BudgetedModel(new WorkersAiModel(env.AI!, env.PARSE_MODEL || undefined), env.DB, limit);
  return { engine, assist: new AssistParser(graph, engine.parser, model, mode, mode === "off" ? null : new D1ReplyCache(env.DB)) };
}

/** The query engine and parser for this isolate, built once from the static graph snapshot. */
function runtimeFor(env: Env): Promise<Runtime> {
  if (!runtimePromise) {
    runtimePromise = new AssetsGraphSource(env.ASSETS).load().then((g) => buildRuntime(g, env));
    runtimePromise.catch(() => { runtimePromise = null; });   // retry on the next request after a failed load
  }
  return runtimePromise;
}

/** Tests build several environments in one process; this drops the cached runtime between them. */
export function __resetRuntimeForTests(): void {
  runtimePromise = null;
}

/** What the page shows about a parse: nodes, intent, the rule or model that decided, and how each name was matched. */
function parseSummary({ parse, source }: AssistedParse) {
  return { intent: parse.intent, ids: parse.ids.slice(0, 4), excluded: parse.excluded, rule: parse.rule, method: parse.method,
           source, starter: parse.starter, later: parse.laterSegments,
           mentions: parse.mentions.map((m) => ({ id: m.id, surface: m.surface, method: m.method, negated: m.negated })) };
}

/** JSON response readable from any origin (the API is public, read-only data). */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "no-store" },
  });
}

/** GET /api/answer: one question in, the engine's answer out. */
async function handleAnswer(url: URL, env: Env): Promise<Response> {
  const question = (url.searchParams.get("q") ?? "").trim().slice(0, 500);
  if (!question) return json({ error: "missing q" }, 400);
  const { engine, assist } = await runtimeFor(env);
  const parsed = await assist.parse(question);
  const answer = engine.answerParse(parsed.parse);
  return json({ intent: answer.intent, ids: answer.ids.slice(0, 4), result: answer.result, text: answer.text, parse: parseSummary(parsed) });
}

/** GET /api/parse: the parse alone; the trial site answers from it with the engine it already holds. */
async function handleParse(url: URL, env: Env): Promise<Response> {
  const question = (url.searchParams.get("q") ?? "").trim().slice(0, 500);
  if (!question) return json({ error: "missing q" }, 400);
  const parsed = await (await runtimeFor(env)).assist.parse(question);
  return json({ ...parseSummary(parsed), all_ids: parsed.parse.ids, assist: assistMode(env) });
}

/** Row counts of the D1 data copy; null when the binding is missing or the tables are not loaded yet. */
async function dataCounts(env: Env): Promise<Record<string, number> | null> {
  if (!env.DATA) return null;
  try {
    const counts: Record<string, number> = {};
    for (const table of DATA_TABLES) counts[table] = Number(await env.DATA.prepare(`SELECT COUNT(*) AS n FROM ${table}`).bind().first("n"));
    return counts;
  } catch {
    return null;
  }
}

/** GET /api/health: confirms the deploy has the snapshot and, if loaded, the D1 data copy. */
async function handleHealth(env: Env): Promise<Response> {
  const snapshot = await env.ASSETS.fetch(new Request("https://assets.local/graph.json"));
  return json({ ok: snapshot.ok, data: await dataCounts(env) });
}

/** /log accepts POST (and the CORS preflight) only. */
async function routeLog(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return reply(204, null, corsHeaders(request.headers.get("Origin"), env, new URL(request.url).origin));
  if (request.method !== "POST") return reply(405, "method not allowed", { Allow: "POST, OPTIONS" });
  return handleLog(request, env);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/log") return routeLog(request, env);
    if (url.pathname === "/api/answer" && request.method === "GET") return handleAnswer(url, env);
    if (url.pathname === "/api/parse" && request.method === "GET") return handleParse(url, env);
    if (url.pathname === "/api/health" && request.method === "GET") return handleHealth(env);
    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
    return env.ASSETS.fetch(request);
  },
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    await purgeCounters(env.DB, new Date().toISOString().slice(0, 10));
  },
};
