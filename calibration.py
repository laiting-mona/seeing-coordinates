"""Empirical confidence: how often relations like this one held up when someone re-read the cited page.

Last edited: 2026-12-03: first version (written 2026-11-27, rebuilt with the 2026-12-03 blind round and re-check). Until now a relation's confidence was a constant set by its source tier
(critic 0.6, institution 0.75, primary 0.85), so it said nothing the tier did not already say. From this version the
number is measured: relations are grouped by evidence state, and the confidence of a group is the lower limit of the
one-sided 95% Wilson interval for the share of blind-tested relations in that group whose cited page supported them
(data/blind_tests.jsonl). A group with few tests gets a low number because little is known, not because it failed.

Evidence states (from the latest check of each relation in data/evidence_checks.jsonl):
  verified   the stored quote is on the cited page, word for word
  near       most of the quote is on the page (trimmed or lightly edited)
  unread     the page could not be read at the last check (blocked, gone, bot check), or was never checked
  book       the relation rests on the book itself and cites no URL (no test is possible; scored like unread)

A relation whose page has not been read went through the same approval steps as the ones that were read, so its
confidence is the mix it would most likely fall into: the lower limits of verified, near and missing, weighted by
how often comparable relations landed in each state at their first check (missing: the quote was not on the page;
those relations have since been corrected or sent back to review, so no formal relation is in that state now).

Source tier, relation kind and the month a relation was added are each tested inside every state (Fisher's exact
test, one level against the rest). A state is split by a factor only when a level with at least MIN_LEVEL tests
differs at p < ALPHA; otherwise the factor is pooled. `python calibration.py` prints the tables and writes
docs/calibration.md; graph_build.py attaches the result to every formal edge.
"""
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import data_io

ROOT = Path(__file__).resolve().parent
BLIND_JSONL = "data/blind_tests.jsonl"
CHECKS_JSONL = "data/evidence_checks.jsonl"
REPORT_MD = "docs/calibration.md"
Z_ONE_SIDED_95 = 1.645
ALPHA = 0.05
MIN_LEVEL = 20                    # tests a factor level needs before it can split a state
HOLDS = ("supported", "detail_exceeds")
READABLE = ("supported", "detail_exceeds", "not_supported")
STATE_OF_QUOTE = {"found": "verified", "near": "near", "partial": "near", "missing": "missing",
                  "unverifiable": "unread", "unchecked": "unread"}
STATE_OF_STRATUM = {"found": "verified", "partial": "near", "missing": "missing", "unreadable": "unread"}
STATE_ZH = {"verified": "引句已核對", "near": "引句大致相符", "unread": "來源頁待重讀", "book": "依書本身", "missing": "引句未找到"}
KIND_GROUP = {"belongs_to": "歸屬", "exhibit": "展出"}          # every other kind is a statement about ideas
MIX_STATES = ("verified", "near", "missing")      # states a relation can be in once its page has been read
FACTORS = ("source_tier", "kind_group", "period")
FACTOR_ZH = {"source_tier": "來源層級", "kind_group": "關係類型", "period": "加入時間"}


def load_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()] if path.exists() else []


def relation_id(relation: dict) -> str:
    return "|".join(data_io.relation_key(relation))


def kind_group(kind: str) -> str:
    return KIND_GROUP.get(kind, "論述")


def period_of(relation: dict) -> str:
    """Month of the first dated note in the evidence trail (2026-10, 2026-11), or 未註日期."""
    dates = data_io.EVIDENCE_DATE.findall(relation.get("evidence") or "")
    return min(dates)[:7] if dates else "未註日期"


def features(relation: dict) -> dict:
    return {"source_tier": relation["source_tier"], "kind_group": kind_group(relation["kind"]), "period": period_of(relation)}


def evidence_state(relation: dict, check: dict | None) -> str:
    """Current evidence state of a relation; a relation without a URL rests on the book itself."""
    if check is None:
        return "book" if not data_io.parse_evidence(relation.get("evidence") or "")["evidence_url"] else "unread"
    return STATE_OF_QUOTE[check["quote"]]


def wilson_lower(holds: int, n: int, z: float = Z_ONE_SIDED_95) -> float:
    """Lower limit of the Wilson score interval for holds out of n (0 when nothing was tested)."""
    if n == 0:
        return 0.0
    p = holds / n
    centre = p + z * z / (2 * n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return (centre - half) / (1 + z * z / n)


def fisher_two_sided(a: int, b: int, c: int, d: int) -> float:
    """Two-sided Fisher exact p for the table [[a, b], [c, d]] (sum of tables no more likely than the observed one)."""
    row1, row2, col1, total = a + b, c + d, a + c, a + b + c + d
    def prob(x: int) -> float:
        return math.comb(row1, x) * math.comb(row2, col1 - x) / math.comb(total, col1)
    observed = prob(a)
    low, high = max(0, col1 - row2), min(row1, col1)
    return min(1.0, sum(prob(x) for x in range(low, high + 1) if prob(x) <= observed * (1 + 1e-9)))


def tested_rows(blind: list[dict], relations: dict[str, dict]) -> list[dict]:
    """One row per readable blind verdict: state at test time, whether the link held, and the relation's features."""
    rows = []
    for row in blind:
        relation = relations.get(row["relation"])
        if row["verdict"] not in READABLE or relation is None:
            continue
        rows.append({"state": STATE_OF_STRATUM[row["stratum"].split("/")[1]], "holds": row["verdict"] in HOLDS,
                     "exact": row["verdict"] == "supported", "round": row["round"], **features(relation)})
    return rows


def tally(rows: list[dict]) -> dict:
    return {"n": len(rows), "holds": sum(r["holds"] for r in rows), "exact": sum(r["exact"] for r in rows)}


def level_tests(rows: list[dict], factor: str) -> list[dict]:
    """Each level of a factor against the rest of the same state: counts and Fisher's p."""
    out = []
    for level in sorted({r[factor] for r in rows}):
        inside = [r for r in rows if r[factor] == level]
        outside = [r for r in rows if r[factor] != level]
        a, c = sum(r["holds"] for r in inside), sum(r["holds"] for r in outside)
        p = fisher_two_sided(a, len(inside) - a, c, len(outside) - c) if inside and outside else 1.0
        out.append({"level": level, **tally(inside), "p": p})
    return out


def splitting_factor(rows: list[dict]) -> str | None:
    """The factor that splits a state: the one with the smallest p among levels with enough tests, if below ALPHA."""
    best = (ALPHA, None)
    for factor in FACTORS:
        for test in level_tests(rows, factor):
            if test["n"] >= MIN_LEVEL and test["p"] < best[0]:
                best = (test["p"], factor)
    return best[1]


class Calibration:
    """Support counts per evidence state (split by one factor where the data call for it) and the scores they give."""

    def __init__(self, root: Path = ROOT):
        self.relations = {relation_id(r): r for r in data_io.load_relation_dicts(root)}
        self.checks = {c["relation"]: c for c in load_jsonl(root / CHECKS_JSONL)}
        self.rows = tested_rows(load_jsonl(root / BLIND_JSONL), self.relations)
        self.by_state: dict[str, list[dict]] = defaultdict(list)
        for row in self.rows:
            self.by_state[row["state"]].append(row)
        self.split = {state: splitting_factor(rows) for state, rows in self.by_state.items()}
        self.first_states = self.first_check_states()

    def first_check_states(self) -> list[dict]:
        """State at the first check of every relation whose page could be read then, with the relation's features."""
        out = []
        for key, check in self.checks.items():
            state = STATE_OF_QUOTE[check.get("first_quote", check["quote"])]
            if state in MIX_STATES and key in self.relations:
                out.append({"state": state, **features(self.relations[key])})
        return out

    def group_rows(self, state: str, relation: dict) -> list[dict]:
        """Blind verdicts that speak for a relation in this state: its factor level when the state is split, else all."""
        rows = self.by_state.get(state, [])
        factor = self.split.get(state)
        if not factor:
            return rows
        level = [r for r in rows if r[factor] == features(relation)[factor]]
        return level if len(level) >= MIN_LEVEL else rows

    def lower(self, state: str, relation: dict) -> float:
        counts = tally(self.group_rows(state, relation))
        return wilson_lower(counts["holds"], counts["n"])

    def mix_weights(self, relation: dict) -> dict[str, float]:
        """Share of comparable relations found in each state at their first check. Comparable means the same level
        of the factor that splits the missing state (all relations when nothing splits it)."""
        factor = self.split.get("missing")
        rows = [r for r in self.first_states if not factor or r[factor] == features(relation)[factor]] or self.first_states
        counts = Counter(r["state"] for r in rows)
        return {state: counts[state] / len(rows) for state in MIX_STATES}

    def unread_lower(self, relation: dict) -> float:
        return sum(weight * self.lower(state, relation) for state, weight in self.mix_weights(relation).items())

    def score(self, relation: dict) -> dict:
        """Edge attributes: empirical confidence, evidence state, date of the last check, and the counts behind it."""
        check = self.checks.get(relation_id(relation))
        state = evidence_state(relation, check)
        read = state in MIX_STATES
        counts = tally(self.group_rows(state, relation)) if read else {"holds": None, "n": None}
        value = self.lower(state, relation) if read else self.unread_lower(relation)
        return {"confidence": round(value, 2), "tier_weight": relation["confidence"], "evidence_state": state,
                "evidence_checked": check["checked"] if check else None,
                "support_holds": counts["holds"], "support_n": counts["n"]}

    def formal_states(self) -> Counter:
        formal = [r for r in self.relations.values() if r["status"] in data_io.IN_GRAPH_STATUSES]
        return Counter(evidence_state(r, self.checks.get(relation_id(r))) for r in formal)

    def formal_scores(self) -> Counter:
        """(state, confidence) -> number of formal relations."""
        formal = [r for r in self.relations.values() if r["status"] in data_io.IN_GRAPH_STATUSES]
        return Counter((self.score(r)["evidence_state"], self.score(r)["confidence"]) for r in formal)


def state_table(cal: Calibration) -> list[str]:
    lines = ["| 證據狀態 | 正式關係數 | 盲測可讀 | 關係成立 | 主張與原文完全一致 | 下限 |", "|---|---|---|---|---|---|"]
    formal = cal.formal_states()
    for state in ("verified", "near", "missing", "unread", "book"):
        if state in MIX_STATES:
            counts = tally(cal.by_state.get(state, []))
            cells = f"{counts['n']} | {counts['holds']} | {counts['exact']} | {wilson_lower(counts['holds'], counts['n']):.2f}"
        else:
            direct = tally(cal.by_state.get("unread", [])) if state == "unread" else {"n": 0, "holds": 0, "exact": 0}
            cells = f"{direct['n']} | {direct['holds']} | {direct['exact']} | 由下表推估"
        lines.append(f"| {STATE_ZH[state]} | {formal.get(state, 0)} | {cells} |")
    return lines


def unread_table(cal: Calibration) -> list[str]:
    """How the confidence of unread relations is put together, per level of the factor that splits the missing state."""
    factor = cal.split.get("missing")
    levels = sorted({r[factor] for r in cal.first_states}) if factor else ["全部"]
    lines = ["| 分組 | 初查可讀關係 | 引句已核對 | 大致相符 | 未找到 | 未找到的下限 | 未重讀關係的可信度 |", "|---|---|---|---|---|---|---|"]
    for level in levels:
        probe = next((cal.relations[k] for k in cal.relations if not factor or features(cal.relations[k])[factor] == level), None)
        weights = cal.mix_weights(probe)
        n = sum(1 for r in cal.first_states if not factor or r[factor] == level)
        lines.append(f"| {level} | {n} | {weights['verified']:.1%} | {weights['near']:.1%} | {weights['missing']:.1%} | "
                     f"{cal.lower('missing', probe):.2f} | {cal.unread_lower(probe):.2f} |")
    return lines


def factor_tables(cal: Calibration) -> list[str]:
    lines = []
    for state in ("verified", "near", "missing", "unread"):
        rows = cal.by_state.get(state, [])
        if not rows:
            continue
        lines += ["", f"### {STATE_ZH[state]}（盲測可讀 {len(rows)} 條）", "",
                  "| 因素 | 分組 | 可讀 | 成立 | 成立率 | 與其餘比較的 p |", "|---|---|---|---|---|---|"]
        for factor in FACTORS:
            for test in level_tests(rows, factor):
                rate = f"{test['holds'] / test['n']:.1%}" if test["n"] else ""
                lines.append(f"| {FACTOR_ZH[factor]} | {test['level']} | {test['n']} | {test['holds']} | {rate} | {test['p']:.2f} |")
        split = cal.split.get(state)
        lines += ["", f"分層結果：{'依' + FACTOR_ZH[split] + '分層' if split else '三個因素都沒有達到分層門檻，合併計算'}"]
    return lines


def report(cal: Calibration) -> str:
    rounds = Counter(r["round"] for r in cal.rows)
    scores = cal.formal_scores()
    head = ["# 可信度校準（由 calibration.py 產生，請勿手改）", "",
            f"資料：`data/blind_tests.jsonl` 可讀判定 {len(cal.rows)} 筆（{'、'.join(f'{k} {v} 筆' for k, v in sorted(rounds.items()))}），"
            "`data/evidence_checks.jsonl` 每條關係的引句檢查（初查與最近一次）", "",
            "可信度的定義：同一證據狀態的關係在盲測中「來源頁支持這條關係」的比例，取單側 95% Wilson 區間的下限。"
            "樣本少的狀態分數低，代表所知有限，不代表有錯。來源層級不再決定可信度，仍作為獨立欄位顯示", "",
            "判定來源有兩種。B 開頭的輪次是分層隨機抽樣的盲測，查核者看不到先前的判定。RC 開頭的輪次是全數重查："
            "初查找不到引句、程式也比對不出逐字原文的關係全部送查，不含重讀後直接找到引句的關係，"
            "所以「引句未找到」的成立率是偏保守的估計", "",
            "## 各證據狀態", ""]
    reread = max((c["checked"] for c in cal.checks.values() if "first_quote" in c), default="尚未")
    mid = ["", f"「引句未找到」是初查時的狀態：這些關係已在 {reread} 全數重讀，改為逐字引句、改寫主張或退回待查證，"
           "所以正式圖譜中沒有關係停在這個狀態。它的成立率用來推估尚未重讀的關係", "",
           "## 尚未重讀的關係如何給分", "",
           "來源頁讀不到的關係和讀得到的關係走過相同的核可流程。它的可信度是三種狀態下限的加權平均，"
           "權重是同組關係在初查時落入各狀態的比例。這個推估假設讀不到的頁面和讀得到的頁面品質相近；"
           "直接抽到且後來讀得到的樣本列在上表「來源頁待重讀」一列，數量少，只作對照", ""]
    spread = ["", "## 正式圖譜目前的分數", "", "| 證據狀態 | 可信度 | 關係數 |", "|---|---|---|"]
    spread += [f"| {STATE_ZH[state]} | {value:.2f} | {n} |" for (state, value), n in sorted(scores.items(), key=lambda kv: (-kv[0][1], kv[0][0]))]
    tail = ["", "## 來源層級、關係類型、加入時間是否造成差異", "",
            f"每個狀態內，逐一檢查三個因素的每個分組與其餘分組的成立率是否不同（Fisher 精確檢定，未做多重比較校正）。"
            f"分組可讀數達 {MIN_LEVEL} 條且 p < {ALPHA} 才依該因素分層，否則合併。盲測累積後重跑本程式，分層會自動更新"]
    return "\n".join(head + state_table(cal) + mid + unread_table(cal) + spread + tail + factor_tables(cal)) + "\n"


def main() -> None:
    cal = Calibration()
    text = report(cal)
    data_io.write_text_lf(ROOT / REPORT_MD, text)
    print(text)


if __name__ == "__main__":
    main()
