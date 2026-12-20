"""Score recorded agent runs against the evaluation set: node hits, intent, robustness consistency.

Last edited: 2026-11-27: first version (these numbers were computed ad hoc before; the definitions follow
docs/eval-design.md); --questions scores another question file with the same columns (the held-out set).
Reads data/eval_questions.csv and one runs file (JSON lines with id, run, intent, resolved, urls), uses run 1 of
each question.

Main set (S1, S2, K1, K2; 400 questions)
  node hit   one of the first two resolved nodes is among the question's expected nodes
  intent ok  the intent is one of the expected intents (the cell may list several, separated by "/")
Robustness set (600 questions): a variant is consistent when its intent and its first two resolved nodes equal
those of its source question in the same cell (S3, S4, S6, S7 from S1; S5 from S2; K3 from K1).

Usage: python tools/eval_score.py build/eval/agent_runs_ts.jsonl [--json out.json] [--questions data/eval_heldout.csv]
"""
import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QUESTIONS_CSV = ROOT / "data/eval_questions.csv"
SOURCE_OF = {"S3": "S1", "S4": "S1", "S6": "S1", "S7": "S1", "S5": "S2", "K3": "K1"}
MAIN = ("S1", "S2", "K1", "K2")
TOP_N = 2


def load_questions(path: Path = QUESTIONS_CSV) -> list[dict]:
    with open(path, encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def load_first_runs(path: Path) -> dict[str, dict]:
    """Run 1 of every question id."""
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    return {r["id"]: r for r in rows if r.get("run", 1) == 1}


def expected_nodes(question: dict) -> set[str]:
    return {n.strip() for n in question["涉及節點"].split(",") if n.strip()}


def expected_intents(question: dict) -> set[str]:
    return {i.strip() for i in question["預期意圖"].split("/") if i.strip()}


def score_main(questions: list[dict], runs: dict[str, dict]) -> dict:
    """Counts over the main set, overall and by need."""
    total, by_need = Counter(), defaultdict(Counter)
    for q in questions:
        if q["變體"] not in MAIN:
            continue
        run = runs[q["編號"]]
        flags = {"n": 1, "node_hit": bool(set(run["resolved"][:TOP_N]) & expected_nodes(q)),
                 "intent_ok": run["intent"] in expected_intents(q), "default_intent": run["intent"] == "default",
                 "unresolved": not run["resolved"], "with_url": bool(run.get("urls"))}
        for name, value in flags.items():
            total[name] += int(value)
            by_need[q.get("需求面向", "")][name] += int(value)
    return {"total": dict(total), "by_need": {k: dict(v) for k, v in sorted(by_need.items())}}


def score_robustness(questions: list[dict], runs: dict[str, dict]) -> dict:
    """Consistent / total per variant, plus which part differed."""
    by_cell = {(q["格"], q["變體"]): q["編號"] for q in questions}
    out: dict[str, Counter] = defaultdict(Counter)
    for q in questions:
        source_variant = SOURCE_OF.get(q["變體"])
        if not source_variant:
            continue
        run, source = runs[q["編號"]], runs[by_cell[(q["格"], source_variant)]]
        same_intent = run["intent"] == source["intent"]
        same_nodes = run["resolved"][:TOP_N] == source["resolved"][:TOP_N]
        c = out[f"{q['變體']} {q['句型']}"]
        c["n"] += 1
        c["consistent"] += int(same_intent and same_nodes)
        c["intent_differs"] += int(not same_intent)
        c["nodes_differ"] += int(not same_nodes)
    return {k: dict(v) for k, v in sorted(out.items())}


def score(path: Path, questions_csv: Path = QUESTIONS_CSV) -> dict:
    questions, runs = load_questions(questions_csv), load_first_runs(path)
    return {"runs_file": path.name, "questions": len(runs), "with_url": sum(1 for r in runs.values() if r.get("urls")),
            "unresolved": sum(1 for r in runs.values() if not r["resolved"]),
            "intents": dict(Counter(r["intent"] for r in runs.values()).most_common()),
            "main": score_main(questions, runs), "robustness": score_robustness(questions, runs)}


def print_summary(result: dict) -> None:
    m = result["main"]["total"]
    print(f"{result['runs_file']}：{result['questions']} 題，附網址 {result['with_url']}，解析不到節點 {result['unresolved']}")
    print(f"主評估 {m['n']} 題：節點命中 {m['node_hit']}，意圖符合 {m['intent_ok']}，落入 default {m['default_intent']}")
    for name, c in result["robustness"].items():
        print(f"  {name:16} 一致 {c['consistent']:3}/{c['n']}（意圖不同 {c['intent_differs']}，節點不同 {c['nodes_differ']}）")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("runs")
    parser.add_argument("--json")
    parser.add_argument("--questions", default=str(QUESTIONS_CSV))
    args = parser.parse_args()
    result = score(Path(args.runs), Path(args.questions))
    print_summary(result)
    if args.json:
        Path(args.json).write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
