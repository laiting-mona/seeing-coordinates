"""Turn the source monitor's differences (--changes-json) into the text of the monthly pull request.

Last edited: 2026-12-03: first version.
Usage: python tools/monitor_summary.py build/monitor/changes.json docs/monitor/2026-12.md > build/monitor/pr_body.md
"""
import json
import sys
from pathlib import Path

MAX_LISTED = 40
TYPE_ZH = {"page_state": "頁面狀態改變", "quote_lost": "引句不再出現在頁面上", "quote_back": "引句重新出現",
           "text_changed": "頁面文字有變動", "new_url": "新增的查證網址"}
ACT_FIRST = ("quote_lost", "page_state")       # what a person should look at before merging


def count_lines(payload: dict) -> list[str]:
    """One bullet per kind of difference, the ones needing a decision first."""
    counts = payload["change_counts"]
    order = [k for k in ACT_FIRST if k in counts] + sorted(k for k in counts if k not in ACT_FIRST)
    return [f"- {TYPE_ZH.get(kind, kind)}：{counts[kind]}" for kind in order] or ["- 無變動"]


def listed_changes(payload: dict) -> list[str]:
    """The differences a person should open first, as bullets (at most MAX_LISTED)."""
    urgent = [c for c in payload["changes"] if c["type"] in ACT_FIRST]
    lines = [f"- {TYPE_ZH[c['type']]}：{c.get('relation', '')} {c.get('before', '')} → {c.get('after', '')} {c['url']}".replace("  ", " ")
             for c in urgent[:MAX_LISTED]]
    if len(urgent) > MAX_LISTED:
        lines.append(f"- 其餘 {len(urgent) - MAX_LISTED} 項見完整報告")
    return lines


def summary(payload: dict, report_path: str) -> str:
    head = [f"來源監測 {payload['checked_at']}（UTC）", "",
            f"檢查 {payload['urls_checked']} 個網址（正式關係引用 {payload['urls_cited']} 個），需要人工確認 {payload['attention']} 項",
            f"完整報告：`{report_path}`", ""]
    if payload["first_run"]:
        return "\n".join(head + ["首次執行，這份快照是之後每月比較的基準"]) + "\n"
    body = ["與上月快照的差異", ""] + count_lines(payload)
    urgent = listed_changes(payload)
    if urgent:
        body += ["", "合併前請先確認", ""] + urgent
    tail = ["", "監測只回報，不改 data/。確認引句真的消失後，再由人把關係退回待查證"]
    return "\n".join(head + body + tail) + "\n"


def main() -> None:
    payload = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    sys.stdout.write(summary(payload, sys.argv[2]))


if __name__ == "__main__":
    main()
