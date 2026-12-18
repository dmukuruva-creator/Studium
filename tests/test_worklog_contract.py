#!/usr/bin/env python3
"""C20-T2: the Worklog export contract with System.

Studium appends rows to System/metrics/worklog.jsonl; System's cockpit
(System/cockpit/derive.py) renders the week by calling
worklog_week.write_weekly_metrics on a week file that already holds its own
DERIVED block. This pins both halves inside Studium, on temporary paths:

1. Every lane System's task store uses is accepted by every Studium lane list
   (server, weekly rollup, browser), including `wellbeing` (added 2026-12-18).
2. A row written by the server is read back by the weekly rollup into a week
   file carrying derive.py's markers, and both blocks survive a second run.
"""

import importlib.util
import json
import pathlib
import re
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
spec = importlib.util.spec_from_file_location("studium_server_contract", ROOT / "studium_server.py")
ss = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ss)
import worklog_week as ww  # noqa: E402

# System's lanes, as taskctl.py LANE_ORDER defines them on 2026-12-18. Kept literal so this test
# does not read outside the repository; update it when System adds a lane.
SYSTEM_LANES = {"human", "recruiting", "research", "math", "gate", "build", "errand", "wellbeing"}

html = (ROOT / "studium.html").read_text(encoding="utf-8")
match = re.search(r"var WORK_LANES = \[([^\]]*)\];", html)
assert match, "browser WORK_LANES not found"
browser_lanes = set(re.findall(r"'([a-z]+)'", match.group(1)))

for name, lanes in (("server", set(ss.WORK_LANES)), ("rollup", set(ww.LANES)), ("browser", browser_lanes)):
    missing = SYSTEM_LANES - lanes
    assert not missing, f"{name} lane list rejects System lanes {sorted(missing)}"

record = {
    "id": "wl_contract1", "kind": "pomodoro", "status": "completed",
    "ts_start": "2026-12-15T15:00:00-05:00", "ts_end": "2026-12-15T15:25:00-05:00",
    "planned_min": 25, "actual_min": 25, "pauses": 0,
    "task_id": "T-0001", "task": "Evening walk", "lane": "wellbeing",
    "project": "Body", "src": "TODAY.md", "focus": 4, "est_min": 25,
    "output": {"problems": 0, "correct": 0, "proofs": 0, "pages": 0,
               "cards_reviewed": 0, "note": "", "drill_topic": "",
               "quant_session_ids": []},
}

DERIVED = "<!-- DERIVED:START -->\n## Week — derived\n\n| Lane | Hours |\n|---|---:|\n<!-- DERIVED:END -->"

with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    log = tmp / "worklog.jsonl"
    week = tmp / "week-2026-W51.md"
    week.write_text("# Week 2026-W51\n\n" + DERIVED + "\n\n## Reflection\n\nWritten by hand.\n", encoding="utf-8")

    assert ss.append_worklog_record(log, record) is True
    rows = [json.loads(line) for line in log.read_text(encoding="utf-8").splitlines() if line.strip()]
    assert [r["id"] for r in rows] == ["wl_contract1"]

    for _ in range(2):  # derive.py re-runs every time the cockpit refreshes
        result = ww.write_weekly_metrics(log, week, "2026-12-14", None)
    text = week.read_text(encoding="utf-8")
    assert text.count("<!-- DERIVED:START -->") == 1 and text.count("<!-- DERIVED:END -->") == 1, text
    assert text.count("<!-- STUDIUM-WORKLOG:START -->") == 1, text
    assert "Written by hand." in text
    assert "| wellbeing |" in text, text
    assert "`wl_contract1`" in text
    assert result["rollup"]["total_minutes"] == 25, result["rollup"]

print("Worklog contract: System lanes accepted everywhere; server row → weekly rollup beside DERIVED block, idempotent")
