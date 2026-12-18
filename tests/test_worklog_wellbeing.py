#!/usr/bin/env python3
"""C20 audit F4: wellbeing hours are not intellectual output.

A week with one 60-minute math session (10 problems) and two 60-minute wellbeing rows must
report 10.00 problems per focused hour. System assigns wellbeing a non-intellect domain, so its
minutes leave the output-per-focused-hour denominator. Those hours still appear in the per-lane
table. Plain assertion script, temporary paths only.
"""

import json
import pathlib
import re
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import worklog_week as ww  # noqa: E402


def record(i, lane, task, problems, ts_start):
    return {
        "id": f"wl_{i}", "kind": "pomodoro", "status": "completed",
        "ts_start": ts_start, "ts_end": ts_start, "planned_min": 60, "actual_min": 60,
        "pauses": 0, "task_id": f"T-000{i}", "task": task, "lane": lane, "project": "P",
        "src": "TODAY.md", "focus": 4, "est_min": 60,
        "output": {"problems": problems, "correct": problems, "proofs": 0, "pages": 0,
                   "cards_reviewed": 0, "note": "", "drill_topic": "", "quant_session_ids": []},
    }


with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    log = tmp / "worklog.jsonl"
    week = tmp / "week.md"
    week.write_text("# Week\n", encoding="utf-8")
    rows = [
        record(1, "math", "PS3", 10, "2026-12-15T15:00:00-05:00"),
        record(2, "wellbeing", "Sleep at least seven hours", 0, "2026-12-15T23:00:00-05:00"),
        record(3, "wellbeing", "Move for 30 minutes", 0, "2026-12-16T07:00:00-05:00"),
    ]
    log.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    result = ww.write_weekly_metrics(log, week, "2026-12-14", None)
    rollup = result["rollup"]
    rendered = week.read_text(encoding="utf-8")

    assert rollup["lanes"]["wellbeing"]["hours"] == 2.0, rollup["lanes"].get("wellbeing")
    assert rollup["rates"]["problems"] == 10.0, (
        "headline problems/hour is %r; expected 10.0 (wellbeing hours must not be in the "
        "intellectual-output denominator)" % rollup["rates"]["problems"])

    headline = [line for line in rendered.splitlines() if line.startswith("**Output per focused hour:**")]
    assert headline and "10.00 problems/hour" in headline[0], headline
    assert re.search(r"^\| wellbeing \| 2\.00 \|", rendered, re.M), "wellbeing lane hours missing from lane table"
    assert re.search(r"^\| math \| 1\.00 \| 10\.00 problems/hour", rendered, re.M), "math lane row wrong"

print("test_worklog_wellbeing.py: 1 passed, 0 failed")
