// Unit tests for the v2 question parser (api/src/parse): one small graph and lexicon, one rule per test.
// Last edited: 2026-12-03: rules found on a second unseen question set (words of a name stand together, generic
// phrases, a surname after another capitalised word, one-character titles, comparison, anchored requests).
// 2026-11-27: first version.

import assert from "node:assert/strict";
import { test } from "node:test";
import { KnowledgeGraph } from "../src/graph/KnowledgeGraph.js";
import { FileGraphSource } from "../src/io/graphSource.js";
import { GRAPH_JSON } from "../src/io/paths.js";
import type { LexiconJson } from "../src/parse/Lexicon.js";
import { editDistance } from "../src/parse/MentionFinder.js";
import { QuestionParser, type Parse } from "../src/parse/QuestionParser.js";
import { TextView } from "../src/parse/TextView.js";
import { QueryEngineV2 } from "../src/query/QueryEngineV2.js";
import { soundKey, soundKeys } from "../src/text/pinyin.js";

const NODES = [
  { id: "sontag", type: "person", name_zh: "蘇珊·桑塔格", name_en: "Susan Sontag" },
  { id: "barthes", type: "person", name_zh: "羅蘭·巴特", name_en: "Roland Barthes" },
  { id: "wall_jeff", type: "person", name_zh: "傑夫·沃爾", name_en: "Jeff Wall" },
  { id: "becher", type: "person", name_zh: "貝歇夫婦", name_en: "Bernd and Hilla Becher" },
  { id: "weegee", type: "person", name_zh: "維吉", name_en: "Weegee" },
  { id: "on_photography", type: "work", name_zh: "論攝影", name_en: "On Photography" },
  { id: "family_w", type: "work", name_zh: "家族", name_en: "Family (1991)" },
  { id: "rephotography", type: "concept", name_zh: "再攝影", name_en: "rephotography" },
  { id: "decisive", type: "concept", name_zh: "決定性瞬間", name_en: "the decisive moment" },
  { id: "vernacular", type: "concept", name_zh: "日常庶民", name_en: "vernacular" },
  { id: "new_museum", type: "institution", name_zh: "新當代美術館(紐約)", name_en: "New Museum" },
  { id: "documenta", type: "institution", name_zh: "文件展", name_en: "documenta" },
  { id: "fom_1955", type: "event", name_zh: "人類一家 展 1955", name_en: "The Family of Man 1955" },
  { id: "ravens", type: "work", name_zh: "鴉", name_en: "Ravens" },
  { id: "modern_exh", type: "event", name_zh: "現代攝影女性展 1971", name_en: "Modern Photography: Women (1971)" },
  { id: "evans_moma", type: "event", name_zh: "伊凡斯美國照片展", name_en: "Walker Evans: American Photographs" },
];

const LEXICON: LexiconJson = {
  aliases: [["家庭相簿", "vernacular", "topic"]],
  stop_terms: ["攝影", "攝影理論", "理論", "美術館", "當代美術館"],
  generic_english: ["modern", "photography", "american", "photographs"],
  negation_before: ["不要", "除了"],
  negation_after: ["之外", "以外"],
  negation_not: ["要不要"],
  intent_cues: {
    curriculum: ["讀書會", "/(?<!第)([2-9]|[二三四五六七八九十兩])(週|周)/"],
    authority: ["來源層級"],
    provenance_strong: ["誰說的", "誰提出"],
    next_reading: ["讀完", "下一本"],
    starter: ["入門", "哪本"],
    provenance_weak: ["出處"],
    lineage: ["影響", "怎麼接"],
    comparison: ["差在哪"],
    relation: ["比較", "關係"],
  },
  cue_ignore: ["要有出處"],
  starter_path: [{ week: "第1週", node: "on_photography", label: "桑塔格《論攝影》", why: "起點" }],
  guards: { english: ["family", "wall", "documentary", "photography"], english_frequent: ["family", "wall"], chinese: ["維基"] },
};

const graph = KnowledgeGraph.fromNodeLink({ directed: true, multigraph: true, nodes: NODES, links: [], lexicon: LEXICON } as never);
const parser = new QuestionParser(graph, graph.lexicon);
const ids = (q: string) => parser.parse(q).ids;
const how = (q: string) => parser.parse(q).mentions.map((m) => `${m.id}:${m.method}`);

test("text view: folded characters keep capitals and title marks of the raw text", () => {
  const view = new TextView("讀《Family》和 wall text");
  assert.equal(view.tokens.map((t) => t.text).join(","), "family,wall,text");
  assert.ok(view.capitalised(view.tokens[0].start));
  assert.ok(!view.capitalised(view.tokens[1].start));
  assert.ok(view.marked(view.tokens[0].start, view.tokens[0].end));
  assert.ok(!view.marked(view.tokens[1].start, view.tokens[1].end));
  assert.equal(new TextView("除了 the Bechers 之外").before(6, 4), "除了");
});

test("names: full names, surnames, titles and the longest form win; generic words name nothing", () => {
  assert.deepEqual(ids("桑塔格和 Roland Barthes 的關係"), ["sontag", "barthes"]);
  assert.deepEqual(ids("蘇珊·桑塔格《論攝影》"), ["sontag", "on_photography"]);
  assert.deepEqual(ids("攝影理論和美術館"), []);
  assert.deepEqual(ids("人類一家和 Family of Man"), ["fom_1955"]);        // an exhibition is named without its year
});

test("homophone typos match inside running text when three or more characters long", () => {
  assert.deepEqual(how("桑塔各的《論社影》"), ["sontag:homophone", "on_photography:homophone"]);
  assert.equal(soundKey([..."桑塔各"]), soundKey([..."桑塔格"]));
});

test("an approximate match must rest on more than a generic word", () => {
  assert.deepEqual(ids("理論在攝影理論裡的位置"), []);                    // 在攝影 sounds like 再攝影; what they share is 攝影
  assert.deepEqual(ids("我是當代美術館的志工"), []);
});

test("a near spelling inside running text must not straddle a neighbouring word; a dictionary word is never a typo", () => {
  assert.deepEqual(ids("別給我維基"), []);                                // 維基 is a word, not 維吉
  assert.deepEqual(how("我要找維及的照片"), ["weegee:homophone"]);        // neither 找維 nor 及的 is a word
  assert.deepEqual(how("作者引巴忒的話"), ["barthes:homophone"]);
  assert.deepEqual(ids("把特寫放大來看"), []);                            // 把特 sounds like 巴特, but 特 belongs to 特寫
  assert.deepEqual(how("維及 街頭"), ["weegee:homophone"]);
});

test("characters with two readings match either way", () => {
  assert.ok(soundKeys([..."柏"]).includes("bo") && soundKeys([..."柏"]).includes("bai"));
  assert.deepEqual(soundKeys([..."斯"]), ["si"]);                         // a reading no dictionary phrase uses is not kept
});

test("capital-letter names and romanised names", () => {
  const g2 = KnowledgeGraph.fromNodeLink({ directed: true, multigraph: true, links: [], lexicon: LEXICON, nodes: [
    { id: "fsa", type: "institution", name_zh: "農業安全管理局攝影部", name_en: "Farm Security Administration" },
    { id: "moma", type: "institution", name_zh: "紐約現代美術館", name_en: "Museum of Modern Art" },
    { id: "v10", type: "group", name_zh: "V-10視覺藝術群", name_en: "V-10 Visual Art Group (1971–1986)" },
    { id: "shinko", type: "concept", name_zh: "新興寫真", name_en: "New Photography (Shinko Shashin, Japan, c. 1930)" },
    { id: "they_w", type: "work", name_zh: "他們", name_en: "They" },
    { id: "reader_w", type: "work", name_zh: "攝影讀本:歷史與理論", name_en: "The Photography Reader: History and Theory" }] } as never);
  const p2 = new QuestionParser(g2, g2.lexicon);
  assert.deepEqual(p2.parse("FSA 和 MoMA 的關係").ids, ["fsa", "moma"]);
  assert.deepEqual(p2.parse("fsa 和 Moma").ids, []);                       // not written as acronyms
  assert.deepEqual(p2.parse("V-10 當年有哪些人").ids, ["v10"]);
  assert.deepEqual(p2.parse("Shinko Shashin 是怎麼來的").ids, ["shinko"]);
  assert.deepEqual(p2.parse("他們跟後來的攝影家有什麼關係").ids, []);       // an ordinary word, not the work 他們
  assert.deepEqual(p2.parse("海波的《他們》").ids, ["they_w"]);
  assert.deepEqual(p2.parse("攝影讀本 四週").ids, ["reader_w"]);            // a title without its subtitle
});

test("a substituted character at the end needs a word boundary", () => {
  assert.deepEqual(how("「決定性瞬問」是誰提出"), ["decisive:substitution"]);
  assert.deepEqual(ids("決定性瞬問題是誰提出"), []);
});

test("a one-word English form that is an ordinary word counts only when written as a name", () => {
  assert.deepEqual(ids("wall text 明天送印"), []);
  assert.deepEqual(ids("Wall 的燈箱作品"), ["wall_jeff"]);
  assert.deepEqual(ids("jeff wall 燈箱"), ["wall_jeff"]);                 // a full name needs no capital
  assert.deepEqual(ids("跟 family album 有關的"), []);
  assert.deepEqual(ids("深瀨的《Family》"), ["family_w"]);
});

test("English plurals and typos: Bechers, Sontga; an ordinary word is not a misspelt name", () => {
  assert.deepEqual(how("除了 the Bechers 還有誰"), ["becher:exact"]);
  assert.deepEqual(how("Sontga 的書"), ["sontag:latin-typo"]);
  assert.deepEqual(ids("documentary 和 staged 的差別"), []);
  assert.equal(editDistance("sontag", "sontga", 1), 1);
});

test("negation: before and after the name, across spaces, carried over a conjunction, not in 要不要", () => {
  assert.deepEqual(parser.parse("入門書,不要 Sontag").excluded, ["sontag"]);
  assert.deepEqual(parser.parse("除了巴特之外還有誰談刺點").excluded, ["barthes"]);
  assert.deepEqual(parser.parse("不要桑塔格和巴特,還有哪本").excluded, ["sontag", "barthes"]);
  const asking = parser.parse("要不要讀桑塔格");
  assert.deepEqual([asking.ids, asking.excluded], [["sontag"], []]);
});

test("intent: cue groups in fixed order, requirements on the answer are not the question", () => {
  const intent = (q: string): [string, string] => { const p: Parse = parser.parse(q); return [p.intent, p.rule]; };
  assert.deepEqual(intent("桑塔格這句話誰說的,出處?"), ["provenance", "provenance_strong"]);
  assert.deepEqual(intent("讀完論攝影,下一本?"), ["recommend", "next_reading"]);
  assert.deepEqual(intent("桑塔格對巴特的影響,要有出處"), ["lineage", "lineage"]);
  assert.deepEqual(intent("八週讀書會怎麼排"), ["path", "curriculum"]);
  assert.deepEqual(intent("第一週讀哪本"), ["recommend", "starter"]);      // "the first week" is not a plan
  assert.deepEqual(intent("桑塔格 巴特"), ["relation", "nodes-named"]);
  assert.deepEqual(intent("家庭相簿 記憶"), ["recommend", "topic-named"]);
  assert.deepEqual(intent("今天天氣如何"), ["default", "none"]);
});

test("the words of an English form stand together; a generic phrase names its node only when written as a name", () => {
  const surfaces = (q: string) => parser.parse(q).mentions.map((m) => m.surface);
  assert.deepEqual(surfaces("Walker Evans: American Photographs 那檔展"), ["walker evans: american photographs"]);
  assert.deepEqual(surfaces("想認識 Walker Evans,先看《American Photographs》嗎"), ["walker evans"]);   // not one title
  assert.deepEqual(ids("台灣的 modern photography 團體"), []);                                          // a description
  assert.deepEqual(ids("Modern Photography 那檔展"), ["modern_exh"]);
  assert.deepEqual(ids("《modern photography》那檔展"), ["modern_exh"]);
});

test("a surname after another capitalised word is someone else; a one-character title is read inside title marks", () => {
  assert.deepEqual(ids("Jeff Wall 的燈箱"), ["wall_jeff"]);
  assert.deepEqual(ids("Berlin Wall 的照片"), []);
  assert.deepEqual(ids("看完《鴉》之後"), ["ravens"]);
  assert.deepEqual(ids("拍烏鴉的照片"), []);
});

test("a comparison cue decides when two nodes are named; a request for more starts from the nodes it rules out", () => {
  const intent = (q: string): [string, string] => { const p: Parse = parser.parse(q); return [p.intent, p.rule]; };
  assert.deepEqual(intent("讀完桑塔格和巴特,兩個人差在哪"), ["relation", "comparison"]);
  assert.deepEqual(intent("讀完桑塔格,差在哪"), ["recommend", "next_reading"]);
  const more = parser.parse("除了桑塔格之外,下一本?");
  assert.deepEqual([more.ids, more.excluded, more.starter], [["sontag"], ["sontag"], false]);
});

test("a cue typed with a homophone counts unless it straddles a neighbouring word", () => {
  assert.equal(parser.parse("桑塔格 論攝影 出楚").rule, "provenance_weak");
  assert.deepEqual(parser.parse("桑塔格 論攝影 出楚").cues, ["出處~出楚"]);
  assert.equal(parser.parse("桑塔格這個概念怎麼解釋").rule, "nodes-named");   // 怎麼解 sounds like 怎麼接, but 解 belongs to 解釋
  assert.equal(parser.parse("桑塔格的書有出楚嗎").rule, "provenance_weak");     // inside a sentence
});

test("several questions: the parse covers the first one that says something and counts the rest", () => {
  const p = parser.parse("我是學生。桑塔格的出處?巴特呢?");
  assert.deepEqual([p.ids, p.intent, p.laterSegments], [["sontag"], "provenance", 1]);
  assert.deepEqual(new QuestionParser(graph, graph.lexicon, { firstQuestionOnly: false }).parse("桑塔格的出處?巴特呢?").ids, ["sontag", "barthes"]);
});

test("a reading request that names no node starts from the starter path, minus what is ruled out", () => {
  const p = parser.parse("完全沒讀過,入門哪本?");
  assert.deepEqual([p.starter, p.ids], [true, ["on_photography"]]);
  assert.deepEqual(parser.parse("入門哪本?不要論攝影").ids, []);
});

test("v2 engine on the real graph: answers carry a source and outside ids are dropped", async () => {
  const engine = new QueryEngineV2(await new FileGraphSource(GRAPH_JSON).load());
  const typo = engine.answer("桑塔各的《論社影》剛看完,下一本該讀什麼?");
  assert.deepEqual(typo.ids.slice(0, 2), ["sontag", "on_photography"]);
  assert.equal(typo.intent, "recommend");
  assert.match(typo.text, /出處/);
  const outside = engine.answerParse({ ...engine.parser.parse("靈光的出處"), ids: ["aura", "not_a_node"] });
  assert.deepEqual(outside.ids, ["aura"]);
});

// ---------- model assistance: the model only chooses from candidates; everything it says is checked ----------
import { AssistParser, cacheKey, type LanguageModel, type ReplyCache } from "../src/parse/AssistParser.js";
import { CandidateFinder } from "../src/parse/CandidateFinder.js";

/** A model that returns a fixed reply and counts its calls. */
function fakeModel(reply: string | Error): LanguageModel & { calls: number; lastUser: string } {
  const model = { name: "fake-model", calls: 0, lastUser: "",
    complete: async (_system: string, user: string) => { model.calls++; model.lastUser = user; if (reply instanceof Error) throw reply; return reply; } };
  return model;
}

function memoryCache(): ReplyCache & { rows: Map<string, string> } {
  const rows = new Map<string, string>();
  return { rows, get: async (k) => rows.get(k) ?? null, put: async (k, reply) => { rows.set(k, reply); } };
}

test("candidates: nodes whose names overlap the question by characters, sounds or words", () => {
  const found = new CandidateFinder(graph, parser.index).find("巴持的書和 Sontag 那本談旁觀的").map((c) => c.id);
  assert.ok(found.includes("sontag"));
  const sounds = new CandidateFinder(graph, parser.index).find("絕定性順間").map((c) => c.id);
  assert.deepEqual(sounds, ["decisive"]);
});

test("assist: asked only when the rules leave a question unplaced, and only about candidates", async () => {
  const model = fakeModel('{"ids": ["decisive"], "excluded": [], "intent": "provenance"}');
  const assist = new AssistParser(graph, parser, model, "fallback");
  const placed = await assist.parse("桑塔格的出處?");
  assert.deepEqual([placed.source, model.calls], ["rules", 0]);
  const helped = await assist.parse("絕定性順間");
  assert.deepEqual([helped.source, helped.parse.ids, helped.parse.intent, helped.parse.method], ["assist", ["decisive"], "provenance", "assist"]);
  assert.match(model.lastUser, /decisive\tconcept\t決定性瞬間/);
});

test("assist: ids outside the candidate list are dropped; a broken reply or a failing model leaves the rules in place", async () => {
  const invented = new AssistParser(graph, parser, fakeModel('{"ids": ["benjamin", "sontag", "decisive"], "excluded": [], "intent": "relation"}'), "always");
  assert.deepEqual((await invented.parse("絕定性順間")).parse.ids, ["decisive"]);        // sontag is a node but was not a candidate
  for (const reply of ["我覺得是桑塔格", '{"ids": ["decisive"], "intent": "summarise"}', '{"ids": [], "excluded": [], "intent": "default"}', new Error("model down")]) {
    const result = await new AssistParser(graph, parser, fakeModel(reply), "always").parse("桑塔格 巴特");
    assert.deepEqual([result.source, result.parse.method, result.parse.ids], ["rules", "rules", ["sontag", "barthes"]]);
  }
});

test("assist: off without a model; a cached reply is reused and checked again", async () => {
  assert.deepEqual(parser.parse("抓住瞬間的那個講法").ids, []);                         // the rules find no node here
  assert.equal((await new AssistParser(graph, parser, null, "always").parse("抓住瞬間的那個講法")).source, "rules");
  const cache = memoryCache();
  const model = fakeModel('```json\n{"ids": ["decisive"], "excluded": [], "intent": "relation"}\n```');
  const assist = new AssistParser(graph, parser, model, "fallback", cache);
  assert.equal((await assist.parse("抓住瞬間的那個講法")).source, "assist");
  assert.equal((await assist.parse("抓住瞬間的那個講法")).source, "cache");
  assert.equal(model.calls, 1);
  cache.rows.set(await cacheKey("fake-model", "抓住瞬間的那個講法"), '{"ids": ["not_a_node"], "excluded": [], "intent": "default"}');
  assert.equal((await assist.parse("抓住瞬間的那個講法")).source, "rules");                     // a stale cached reply cannot add anything
});

test("assist: the rules keep the nodes and order they found; the model adds what they missed and never downgrades", async () => {
  const model = fakeModel('{"ids": ["decisive", "sontag"], "excluded": [], "intent": "lineage"}');
  const merged = await new AssistParser(graph, parser, model, "always").parse("桑塔格怎麼看那個瞬間的出處");
  assert.deepEqual([merged.source, merged.parse.ids, merged.parse.intent, merged.parse.rule],
                   ["assist", ["sontag", "decisive"], "provenance", "provenance_weak"]);          // a cue decided the intent
  const same = await new AssistParser(graph, parser, fakeModel('{"ids": ["sontag"], "excluded": [], "intent": "default"}'), "always").parse("桑塔格 巴特");
  assert.deepEqual([same.source, same.parse.intent], ["rules", "relation"]);                      // nothing added
});

test("assist: a reading request with no node named starts from the starter path", async () => {
  const assist = new AssistParser(graph, parser, fakeModel('{"ids": [], "excluded": ["on_photography"], "intent": "recommend"}'), "always");
  const result = await assist.parse("想找東西看,論攝影就免了");
  assert.deepEqual([result.parse.starter, result.parse.ids, result.parse.excluded], [true, [], ["on_photography"]]);
  const open = await new AssistParser(graph, parser, fakeModel('{"ids": [], "excluded": [], "intent": "recommend"}'), "always").parse("想找東西看");
  assert.deepEqual([open.parse.starter, open.parse.ids], [true, ["on_photography"]]);
});
