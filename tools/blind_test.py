"""Blind re-reading of formal relations: draw a stratified sample, record a checker's verdicts, report rates.

Last edited: 2026-11-27: first version. Earlier blind rounds kept only totals (docs/verification-sources.md);
from this round on every sampled relation and its verdict is one line of data/blind_tests.jsonl, so verdicts can be
compared with confidence, source tier and evidence state (calibration).

A blind checker sees the claim, the stored quote and the URL, never the earlier decision, and answers one of
VERDICTS. Strata are source tier x evidence state (data/evidence_checks.jsonl).

Usage (repository root):
    python tools/blind_test.py sample --round B8 --seed 2711 --out build/blind/B8_tasks.json
    python tools/blind_test.py record --round B8 --checker "name" build/blind/B8_verdicts_*.json
    python tools/blind_test.py report
"""
import argparse
import json
import math
import random
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import data_io  # noqa: E402  (after sys.path)
from schema import KIND_VERB_ZH  # noqa: E402

BLIND_JSONL = "data/blind_tests.jsonl"
CHECKS_JSONL = "data/evidence_checks.jsonl"
VERDICTS = ("supported", "detail_exceeds", "not_supported", "unreadable")
HOLDS = ("supported", "detail_exceeds")          # the link itself stands; detail_exceeds needs the claim narrowed
STATE_GROUP = {"found": "found", "near": "found", "partial": "partial", "missing": "missing",
               "unverifiable": "unreadable", "unchecked": "unreadable"}
DEFAULT_QUOTA = {"institution/found": 40, "critic/found": 35, "primary/found": 15, "institution/partial": 15,
                 "critic/partial": 10, "institution/unreadable": 20, "critic/unreadable": 15}


def load_checks(root: Path = ROOT) -> dict[str, dict]:
    """Latest evidence check per relation key; empty when the file is absent."""
    path = root / CHECKS_JSONL
    if not path.exists():
        return {}
    return {row["relation"]: row for row in map(json.loads, path.read_text(encoding="utf-8").splitlines()) if row}


def load_blind(root: Path = ROOT) -> list[dict]:
    """All recorded blind verdicts, oldest first."""
    path = root / BLIND_JSONL
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line] if path.exists() else []


def stratum_of(relation: dict, checks: dict[str, dict]) -> str | None:
    """'<tier>/<state group>' for a formal relation that cites a URL; None otherwise.
    The state is the one of the relation's first check, so a later correction does not move it to another stratum."""
    check = checks.get("|".join(data_io.relation_key(relation)))
    if relation.get("status") not in data_io.IN_GRAPH_STATUSES or not check:
        return None
    return f"{relation['source_tier']}/{STATE_GROUP[check.get('first_quote', check['quote'])]}"


def draw_sample(relations: list[dict], checks: dict[str, dict], quota: dict[str, int], seed: int) -> list[dict]:
    """Up to quota[stratum] relations per stratum, chosen with a seeded shuffle of the sorted keys."""
    pools: dict[str, list[dict]] = defaultdict(list)
    for relation in relations:
        stratum = stratum_of(relation, checks)
        if stratum in quota:
            pools[stratum].append(relation)
    rng = random.Random(seed)
    chosen = []
    for stratum in sorted(quota):
        pool = sorted(pools[stratum], key=data_io.relation_key)
        rng.shuffle(pool)
        chosen += [(stratum, relation) for relation in pool[:quota[stratum]]]
    return chosen


def task_row(index: int, stratum: str, relation: dict, names: dict[str, str], checks: dict[str, dict]) -> dict:
    """What the checker is given: no status, no confidence, no earlier decision."""
    key = "|".join(data_io.relation_key(relation))
    return {"n": index, "key": key, "stratum": stratum,
            "source": names.get(relation["source_id"], relation["source_id"]),
            "target": names.get(relation["target_id"], relation["target_id"]),
            "relation": KIND_VERB_ZH.get(relation["kind"], relation["kind"]), "claim": relation["claim"],
            "quote": data_io.parse_evidence(relation.get("evidence", ""))["quote"], "url": checks[key]["url"]}


def cmd_sample(args: argparse.Namespace) -> None:
    relations, checks = data_io.load_relation_dicts(ROOT), load_checks()
    quota = json.loads(args.quota) if args.quota else DEFAULT_QUOTA
    names = data_io.load_entity_names(ROOT)
    tasks = [task_row(i + 1, s, r, names, checks) for i, (s, r) in enumerate(draw_sample(relations, checks, quota, args.seed))]
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"round": args.round, "seed": args.seed, "quota": quota, "tasks": tasks},
                              ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{args.round}: {len(tasks)} 條 → {out}；各層：{dict(Counter(t['stratum'] for t in tasks))}")


def verdict_rows(args: argparse.Namespace, tasks: dict[str, dict], verdicts: list[dict], relations: dict[str, dict]) -> list[dict]:
    """Validated rows ready to append; raises on an unknown key or verdict."""
    rows = []
    for v in verdicts:
        task = tasks[v["key"]]
        if v["verdict"] not in VERDICTS:
            raise ValueError(f"unknown verdict {v['verdict']!r} for {v['key']}")
        relation = relations[v["key"]]
        rows.append({"round": args.round, "date": args.date, "checker": args.checker, "protocol": args.protocol,
                     "relation": v["key"], "stratum": task["stratum"], "source_tier": relation["source_tier"],
                     "confidence_at_test": relation.get("confidence"), "url": task["url"], "claim_at_test": task["claim"],
                     "verdict": v["verdict"], "checker_quote": v.get("quote", ""), "note": v.get("note", "")})
    return rows


def cmd_record(args: argparse.Namespace) -> None:
    tasks = {t["key"]: t for t in json.loads(Path(args.tasks).read_text(encoding="utf-8"))["tasks"]}
    relations = {"|".join(data_io.relation_key(r)): r for r in data_io.load_relation_dicts(ROOT)}
    done = {(row["round"], row["relation"]) for row in load_blind()}
    verdicts = [v for path in args.verdicts for v in json.loads(Path(path).read_text(encoding="utf-8"))]
    rows = [row for row in verdict_rows(args, tasks, verdicts, relations) if (row["round"], row["relation"]) not in done]
    with open(ROOT / BLIND_JSONL, "a", encoding="utf-8", newline="\n") as fh:
        fh.writelines(json.dumps(row, ensure_ascii=False) + "\n" for row in rows)
    print(f"{args.round}: 新增 {len(rows)} 筆，檔案共 {len(done) + len(rows)} 筆；未回報 {len(set(tasks) - {v['key'] for v in verdicts})} 條")


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% Wilson interval for k successes out of n."""
    if n == 0:
        return (0.0, 1.0)
    p, d = k / n, 1 + z * z / n
    centre, half = p + z * z / (2 * n), z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return ((centre - half) / d, (centre + half) / d)


def rates(rows: list[dict], field: str) -> list[dict]:
    """Per value of `field`: sampled, readable, link holds, with a Wilson interval on holds / readable."""
    groups: dict[str, Counter] = defaultdict(Counter)
    for row in rows:
        groups[str(row[field])][row["verdict"]] += 1
    out = []
    for value, c in sorted(groups.items()):
        readable = sum(c[v] for v in VERDICTS if v != "unreadable")
        holds = sum(c[v] for v in HOLDS)
        lo, hi = wilson(holds, readable)
        out.append({field: value, "sampled": sum(c.values()), "readable": readable, "holds": holds,
                    "detail_exceeds": c["detail_exceeds"], "not_supported": c["not_supported"],
                    "rate": holds / readable if readable else None, "low": lo, "high": hi})
    return out


def cmd_report(args: argparse.Namespace) -> None:
    rows = [row for row in load_blind() if not args.round or row["round"] == args.round]
    for field in ("round", "stratum", "source_tier"):
        print(f"\n依 {field}")
        for r in rates(rows, field):
            rate = "無可讀樣本" if r["rate"] is None else f"{r['rate']:.1%}（{r['low']:.1%}–{r['high']:.1%}）"
            print(f"  {r[field]:24} 抽 {r['sampled']:3}　可讀 {r['readable']:3}　成立 {r['holds']:3}"
                  f"（細節超出 {r['detail_exceeds']}）　不支持 {r['not_supported']:2}　成立率 {rate}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    s = sub.add_parser("sample")
    s.add_argument("--round", required=True)
    s.add_argument("--seed", type=int, required=True)
    s.add_argument("--out", required=True)
    s.add_argument("--quota", help='JSON, e.g. {"institution/found": 40}')
    s.set_defaults(run=cmd_sample)
    r = sub.add_parser("record")
    r.add_argument("--round", required=True)
    r.add_argument("--checker", required=True)
    r.add_argument("--protocol", default="url-only: the checker fetches the cited URL, no search, no earlier decision")
    r.add_argument("--tasks", required=True)
    r.add_argument("--date", default=date.today().isoformat())
    r.add_argument("verdicts", nargs="+")
    r.set_defaults(run=cmd_record)
    p = sub.add_parser("report")
    p.add_argument("--round")
    p.set_defaults(run=cmd_report)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
