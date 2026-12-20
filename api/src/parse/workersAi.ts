// Adapters that connect the assist parser to Cloudflare: a Workers AI model and a D1 table for cached replies.
// Last edited: 2026-11-27: first version. Both are optional bindings; without them the Worker answers by rules alone.
// A daily ceiling on model calls keeps the cost bounded; past it the Worker falls back to rules for the rest of the day.

import { bump, type D1Like } from "../log/usageLog.js";
import { ASSIST_INTENTS, type LanguageModel, type ReplyCache } from "./AssistParser.js";

/** Minimal shape of the Workers AI binding. */
export interface AiLike {
  run(model: string, input: unknown): Promise<unknown>;
}

export const DEFAULT_PARSE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const REPLY_SCHEMA = {
  type: "object",
  properties: {
    ids: { type: "array", items: { type: "string" } },
    excluded: { type: "array", items: { type: "string" } },
    intent: { type: "string", enum: ASSIST_INTENTS },
  },
  required: ["ids", "excluded", "intent"],
};

export class WorkersAiModel implements LanguageModel {
  constructor(private readonly ai: AiLike, readonly name: string = DEFAULT_PARSE_MODEL) {}

  /** One completion at temperature 0 with the reply schema; returns the reply as text whatever shape it arrives in. */
  async complete(system: string, user: string): Promise<string> {
    const out = await this.ai.run(this.name, {
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      response_format: { type: "json_schema", json_schema: REPLY_SCHEMA },
      temperature: 0, max_tokens: 200,
    }) as { response?: unknown };
    const reply = out?.response ?? out;
    return typeof reply === "string" ? reply : JSON.stringify(reply);
  }
}

/** Cached replies in D1 (table parse_cache, migration 0002). */
export class D1ReplyCache implements ReplyCache {
  constructor(private readonly db: D1Like) {}

  async get(key: string): Promise<string | null> {
    return await this.db.prepare("SELECT reply FROM parse_cache WHERE k = ?").bind(key).first<string>("reply");
  }

  async put(key: string, reply: string, model: string): Promise<void> {
    await this.db.prepare("INSERT OR IGNORE INTO parse_cache (k, reply, model, created) VALUES (?, ?, ?, ?)")
      .bind(key, reply.slice(0, 2000), model, new Date().toISOString()).run();
  }
}

/** A model that stops being called after `limit` calls in one UTC day (counter in the rate table, cleared nightly). */
export class BudgetedModel implements LanguageModel {
  readonly name: string;

  constructor(private readonly inner: LanguageModel, private readonly db: D1Like, private readonly limit: number) {
    this.name = inner.name;
  }

  async complete(system: string, user: string): Promise<string> {
    const used = await bump(this.db, "assist-calls", new Date().toISOString().slice(0, 10));
    if (used > this.limit) throw new Error("daily assist budget used up");
    return this.inner.complete(system, user);
  }
}
