"""Assemble the static files the Cloudflare Worker serves (api/public/) from the current build outputs.

Last edited: 2026-12-20: intros.js (node introductions written ahead of time); --static for hosts without the Worker.
2026-11-18: first version.
Run after graph_build.py and build_viewer.py, from the repo root:
    python tools/build_cloudflare.py
then build the browser engine with `npm run site` inside api/ (esbuild writes api/public/engine.js).
For GitHub Pages run `python tools/build_cloudflare.py --static` after that: usage logging is switched off.
Writes: index.html, config.js, log.js (copied from site/), data.js (question list and source labels for the page),
intros.js (introductions of the nodes that appear most often in answers, from data/node_intros.jsonl),
graph.json (the snapshot the browser and /api/answer both read), map.html (the graph viewer).
"""
import csv
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "api" / "public"
SITE_FILES = ("index.html", "config.js", "log.js")


def copy_site() -> None:
    """Hand-written page files, unchanged."""
    for name in SITE_FILES:
        shutil.copy(ROOT / "site" / name, OUT / name)


def write_data_js() -> None:
    """Question bank (for the sidebar and search) and source labels (for 出處 links), as two globals."""
    qs = [[r["編號"], r["問句"], r["角色"], r["需求面向"]]
          for r in csv.DictReader(open(ROOT / "data" / "eval_questions.csv", encoding="utf-8"))]
    src = {r["id"]: [r["name_zh"], r["author"], r["year"], r["tier"], r["ref"]]
           for r in csv.DictReader(open(ROOT / "data" / "sources.csv", encoding="utf-8"))}
    body = "window.QS=" + json.dumps(qs, ensure_ascii=False, separators=(",", ":")) + ";\n"
    body += "window.SRC=" + json.dumps(src, ensure_ascii=False, separators=(",", ":")) + ";\n"
    (OUT / "data.js").write_text(body, encoding="utf-8")


def write_intros_js() -> None:
    """Node introductions by node id, and the graph label of each introduced node so the page can match names in an answer."""
    graph = json.loads((ROOT / "build" / "graph.json").read_text(encoding="utf-8"))
    labels = {n["id"]: n["label"] for n in graph["nodes"]}
    path = ROOT / "data" / "node_intros.jsonl"
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()] if path.exists() else []
    unknown = sorted(r["id"] for r in rows if r["id"] not in labels)
    if unknown:
        raise SystemExit(f"data/node_intros.jsonl names nodes that are not in the graph: {unknown}")
    intro = {r["id"]: r["intro"] for r in rows}
    by_label = {labels[node]: node for node in intro}
    body = "window.INTRO=" + json.dumps(intro, ensure_ascii=False, separators=(",", ":")) + ";\n"
    body += "window.INTRO_LABEL=" + json.dumps(by_label, ensure_ascii=False, separators=(",", ":")) + ";\n"
    (OUT / "intros.js").write_text(body, encoding="utf-8")


def write_graph() -> None:
    """The engine's snapshot, re-serialised without whitespace."""
    graph = json.loads((ROOT / "build" / "graph.json").read_text(encoding="utf-8"))
    (OUT / "graph.json").write_text(json.dumps(graph, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def write_map() -> None:
    """build_viewer.py output as a full document, with the project's current name."""
    viewer = (ROOT / "build" / "viewer.html").read_text(encoding="utf-8")
    head = '<!doctype html>\n<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n'
    (OUT / "map.html").write_text(head + viewer, encoding="utf-8")


def make_static(static: bool) -> None:
    """A host without the Worker (GitHub Pages) cannot take logs: empty the endpoint and tell the host not to run Jekyll."""
    marker = OUT / ".nojekyll"
    if not static:
        marker.unlink(missing_ok=True)
        return
    path = OUT / "config.js"
    text = path.read_text(encoding="utf-8")
    if "endpoint: '/'," not in text:
        raise SystemExit("site/config.js: the endpoint line is not in the expected form")
    path.write_text(text.replace("endpoint: '/',", "endpoint: '', ", 1), encoding="utf-8")
    marker.write_text("", encoding="utf-8")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    copy_site()
    make_static("--static" in sys.argv[1:])
    write_data_js()
    write_intros_js()
    write_graph()
    write_map()
    for path in sorted(OUT.iterdir()):
        print(f"{path.name:12} {path.stat().st_size:>10,}")


if __name__ == "__main__":
    main()
