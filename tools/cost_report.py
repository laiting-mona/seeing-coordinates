"""Cost per approved relation: what each batch of candidates yielded and what the logged work cost.

Last edited: 2026-12-03: first version. Two sources:
  data/raw_relations.jsonl   the dated notes in each relation's evidence trail give the batch a candidate entered
                             with and every check it went through since
  data/cost_log.jsonl        one line per piece of logged work: tokens and seconds reported by the agent runs,
                             minutes a person spent, relations handled and kept
Tokens and minutes were not logged before 2026-11-27, so the report states the cost of the logged work only and
says which part of the build is not covered. Log new work with `add`; rerun `report` to update docs/cost-per-relation.md.

Usage (repository root):
    python tools/cost_report.py report
    python tools/cost_report.py add --date 2026-12-10 --activity expansion --round R24 --what "第 24 輪擴充" \\
        --relations 120 --kept 96 --tokens 1500000 --agent-seconds 5400 --human-minutes 45 --source "代理執行回報"
"""
import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import data_io  # noqa: E402

COST_LOG = "data/cost_log.jsonl"
REPORT_MD = "docs/cost-per-relation.md"
NOTE = re.compile(r"［(\d{4}-\d{2}-\d{2}) ([^:：］]+)")
UNDATED = "未註日期"
ACTIVITY_ZH = {"blind_test": "盲測", "quote_recheck": "引句重查", "question_writing": "撰寫題組", "expansion": "擴充", "review": "人工審核"}
RELATION_WORK = ("blind_test", "quote_recheck", "expansion", "review")     # activities whose unit is a relation


def load_log(root: Path = ROOT) -> list[dict]:
    path = root / COST_LOG
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()] if path.exists() else []


def notes_of(relation: dict) -> list[tuple[str, str]]:
    """(date, label) of every dated note in a relation's evidence trail; digits in labels become N (第 N 輪擴充)."""
    return [(day, re.sub(r"\d+", "N", label).strip()) for day, label in NOTE.findall(relation.get("evidence") or "")]


def batches(relations: list[dict]) -> dict[str, Counter]:
    """Day a candidate entered (its first dated note) -> current status counts."""
    out: dict[str, Counter] = defaultdict(Counter)
    for relation in relations:
        notes = notes_of(relation)
        out[min(day for day, _ in notes) if notes else UNDATED][relation["status"]] += 1
    return out


def check_events(relations: list[dict]) -> Counter:
    """Label -> number of dated notes on formal relations (how often each kind of check was recorded)."""
    counts: Counter = Counter()
    for relation in relations:
        if relation["status"] in data_io.IN_GRAPH_STATUSES:
            counts.update(label for _, label in notes_of(relation))
    return counts


def per_unit(entry: dict, field: str, by: str = "relations") -> float | None:
    """entry[field] divided by entry[by]; None when either is missing or zero."""
    return entry[field] / entry[by] if entry.get(field) and entry.get(by) else None


def batch_table(relations: list[dict]) -> list[str]:
    lines = ["| 進入日期 | 候選關係 | 正式入圖 | 待查證 | 已剔除 | 入圖比例 |", "|---|---|---|---|---|---|"]
    total: Counter = Counter()
    for day, counts in sorted(batches(relations).items()):
        formal = counts["approved"] + counts["auto"]
        n = sum(counts.values())
        total.update(counts)
        lines.append(f"| {day} | {n} | {formal} | {counts['review']} | {counts['rejected']} | {formal / n:.1%} |")
    formal, n = total["approved"] + total["auto"], sum(total.values())
    lines.append(f"| 合計 | {n} | {formal} | {total['review']} | {total['rejected']} | {formal / n:.1%} |")
    return lines


def event_table(relations: list[dict], top: int = 12) -> list[str]:
    events = check_events(relations)
    formal = sum(1 for r in relations if r["status"] in data_io.IN_GRAPH_STATUSES)
    lines = [f"正式關係 {formal} 條，證據欄共有 {sum(events.values())} 筆註記日期的紀錄，平均每條 {sum(events.values()) / formal:.1f} 筆", "",
             "| 紀錄類型 | 筆數 |", "|---|---|"]
    lines += [f"| {label} | {count} |" for label, count in events.most_common(top)]
    return lines


def fmt(value: float | None, digits: int = 0) -> str:
    return "未記錄" if value is None else f"{value:,.{digits}f}"


def log_table(log: list[dict]) -> list[str]:
    lines = ["| 日期 | 工作 | 輪次 | 處理數 | 保留數 | 代理 token | 每筆 token | 每筆秒數 | 每筆保留的 token | 人工分鐘 | 備註 |", "|---|---|---|---|---|---|---|---|---|---|---|"]
    for e in log:
        lines.append(f"| {e['date']} | {ACTIVITY_ZH.get(e['activity'], e['activity'])} | {e.get('round') or ''} | {e['relations']} | "
                     f"{'' if e.get('kept') is None else e['kept']} | {fmt(e.get('tokens'))} | {fmt(per_unit(e, 'tokens'))} | "
                     f"{fmt(per_unit(e, 'agent_seconds'), 1)} | {fmt(per_unit(e, 'tokens', 'kept'))} | "
                     f"{'未記錄' if e.get('human_minutes') is None else e['human_minutes']} | {e.get('note', '')} |")
    return lines


def totals(log: list[dict]) -> dict:
    """Sums over the logged work on relations whose results are in the repository."""
    rows = [e for e in log if e["activity"] in RELATION_WORK and e.get("outcome") != "lost"]
    return {"tokens": sum(e.get("tokens") or 0 for e in rows), "seconds": sum(e.get("agent_seconds") or 0 for e in rows),
            "relations": sum(e["relations"] for e in rows), "kept": sum(e.get("kept") or 0 for e in rows),
            "human": sum(e.get("human_minutes") or 0 for e in rows), "lost_tokens": sum(e.get("tokens") or 0 for e in log if e.get("outcome") == "lost")}


def report(relations: list[dict], log: list[dict]) -> str:
    t = totals(log)
    head = ["# 每條核可關係的成本（由 tools/cost_report.py 產生，請勿手改）", "",
            "這份報告回答兩件事：每一批候選關係最後有多少進入正式圖譜，以及有紀錄的工作花了多少 token 與時間",
            "", "## 涵蓋範圍", "",
            "- 有紀錄：2026-11-27 之後由查核代理執行的盲測、引句重查與題組撰寫，token 與秒數取自代理執行結束時的回報",
            "- 沒有紀錄：2026-10-25 到 2026-11-17 建構期的抽取、上網查證與人工審核，當時沒有留下 token 用量與審核分鐘數，這份報告不估算",
            "- 代理回報的是單一 token 總數，沒有分輸入與輸出，所以不換算金額",
            "- 之後每一輪工作用 `python tools/cost_report.py add ...` 記一筆，報告會自動更新", "",
            "## 各批候選關係的產出", "", "批次以每條關係證據欄第一筆註記的日期為準，狀態是目前的狀態", ""]
    mid = ["", "## 正式關係經過的查核", ""]
    cost = ["", "## 有紀錄的工作", ""]
    tail = ["", "## 換算", "",
            f"- 有紀錄且結果已入庫的關係查核工作：處理 {t['relations']} 條，保留 {t['kept']} 條，代理 token {t['tokens']:,}，代理執行 {t['seconds'] / 60:.0f} 分鐘，人工 {t['human']} 分鐘",
            f"- 每處理一條 {t['tokens'] / t['relations']:,.0f} token、{t['seconds'] / t['relations']:.1f} 秒；每保留一條 {t['tokens'] / t['kept']:,.0f} token" if t["relations"] and t["kept"] else "- 尚無可換算的紀錄",
            f"- 重做的成本：{t['lost_tokens']:,} token 的結果因工作區回收而遺失，另行重做",
            "- 這些數字是「讀一頁存檔文字並判定一條關係」的成本，不含抓取頁面、抽取候選關係與人工審核；完整的每條核可成本要等建構工作也記入紀錄後才能算",
            "- 人工分鐘為 0 表示這幾輪由代理執行，結果尚未經人工複核"]
    return "\n".join(head + batch_table(relations) + mid + event_table(relations) + cost + log_table(log) + tail) + "\n"


def cmd_report(_: argparse.Namespace) -> None:
    text = report(data_io.load_relation_dicts(ROOT), load_log())
    data_io.write_text_lf(ROOT / REPORT_MD, text)
    print(text)


def cmd_add(args: argparse.Namespace) -> None:
    entry = {"date": args.date, "activity": args.activity, "round": args.round, "what": args.what, "relations": args.relations,
             "tokens": args.tokens, "agent_seconds": args.agent_seconds, "human_minutes": args.human_minutes,
             "outcome": "recorded", "kept": args.kept, "note": args.note, "source": args.source}
    with open(ROOT / COST_LOG, "a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
    print(f"已記錄：{entry['date']} {entry['activity']} {entry['relations']} 筆")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("report").set_defaults(run=cmd_report)
    add = sub.add_parser("add")
    for name, kind in (("date", str), ("activity", str), ("what", str), ("relations", int), ("source", str)):
        add.add_argument(f"--{name}", type=kind, required=True)
    for name, kind in (("round", str), ("kept", int), ("tokens", int), ("agent-seconds", int), ("human-minutes", int)):
        add.add_argument(f"--{name}", type=kind)
    add.add_argument("--note", default="")
    add.set_defaults(run=cmd_add)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
