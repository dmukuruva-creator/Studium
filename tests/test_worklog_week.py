#!/usr/bin/env python3
"""Cycle 05 weekly Worklog consumer contracts; all files are temporary."""

import importlib
import io
import json
import pathlib
import sys
import tempfile
from datetime import datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

worklog_week = importlib.import_module("worklog_week")
aggregate_worklog = worklog_week.aggregate_worklog
activitywatch_reconciliation = worklog_week.activitywatch_reconciliation
load_worklog_jsonl = worklog_week.load_worklog_jsonl
render_worklog_section = worklog_week.render_worklog_section
replace_worklog_section = worklog_week.replace_worklog_section
write_weekly_metrics = worklog_week.write_weekly_metrics
query_activitywatch_active_seconds = worklog_week.query_activitywatch_active_seconds

BASE = {
    "kind": "pomodoro", "status": "completed", "planned_min": 60, "pauses": 0,
    "task_id": "", "task": "work", "project": "P", "src": "adhoc", "focus": 4,
    "output": {"problems": 0, "correct": 0, "proofs": 0, "pages": 0,
               "cards_reviewed": 0, "note": ""},
}
ROWS = [
    {**BASE, "id": "wl_math", "ts_start": "2026-08-24T08:00:00-04:00",
     "ts_end": "2026-08-24T09:00:00-04:00", "actual_min": 60, "lane": "math",
     "est_min": 90, "pauses": 1,
     "output": {**BASE["output"], "problems": 10, "correct": 8}},
    {**BASE, "id": "wl_research", "ts_start": "2026-08-25T15:00:00-04:00",
     "ts_end": "2026-08-25T17:00:00-04:00", "actual_min": 120, "lane": "research",
     "est_min": 120, "focus": 5,
     "output": {**BASE["output"], "proofs": 2, "pages": 20}},
    {**BASE, "id": "wl_partial", "status": "abandoned",
     "ts_start": "2026-08-26T11:00:00-04:00", "ts_end": "2026-08-26T11:20:00-04:00",
     "actual_min": 20, "lane": "math", "est_min": 25, "focus": 3, "pauses": 1},
]

rollup = aggregate_worklog(ROWS, "2026-08-24", "2026-08-31")
assert rollup["completed"] == 2 and rollup["abandoned"] == 1
assert rollup["lanes"]["math"]["hours"] == 1.0
assert rollup["lanes"]["research"]["rates"]["pages"] == 10.0
assert rollup["calibration"]["mean_abs_pct"] == 16.67
assert rollup["contributing_ids"] == ["wl_math", "wl_research"]

section = render_worklog_section(rollup, activitywatch_reconciliation(180, 14400))
assert "<!-- STUDIUM-WORKLOG:START -->" in section
assert "wl_math" in section and "problems/hour" in section
assert "4.00 h" in section and "75.0%" in section
assert "window titles: omitted" in section

original = "# Week 35\n\nUnrelated human notes.\n"
first = replace_worklog_section(original, section)
second = replace_worklog_section(first, section)
assert first == second and "Unrelated human notes." in first

with tempfile.TemporaryDirectory() as directory:
    root = pathlib.Path(directory)
    worklog = root / "worklog.jsonl"
    week = root / "week-35.md"
    worklog.write_text("".join(json.dumps(row) + "\n" for row in ROWS), encoding="utf-8")
    week.write_text(original, encoding="utf-8")
    loaded = load_worklog_jsonl(worklog)
    assert [row["id"] for row in loaded] == ["wl_math", "wl_research", "wl_partial"]
    write_weekly_metrics(worklog, week, "2026-08-24", activity_seconds=None)
    written = week.read_text(encoding="utf-8")
    assert "ActivityWatch unavailable" in written and "Unrelated human notes." in written

    prior = written
    worklog.write_text(json.dumps(ROWS[0]) + "\nnot-json\n", encoding="utf-8")
    try:
        write_weekly_metrics(worklog, week, "2026-08-24", activity_seconds=None)
        raise AssertionError("corrupt JSONL was accepted")
    except ValueError:
        assert week.read_text(encoding="utf-8") == prior

    worklog.write_text(json.dumps(ROWS[0]) + "\n" + json.dumps(ROWS[0]) + "\n", encoding="utf-8")
    try:
        load_worklog_jsonl(worklog)
        raise AssertionError("duplicate Worklog id was accepted")
    except ValueError:
        pass


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *_args):
        self.close()


activity_calls = []


def fake_urlopen(request, timeout=0):
    activity_calls.append((request, timeout))
    if isinstance(request, str):
        return FakeResponse(json.dumps({
            "aw-watcher-window_host": {}, "aw-watcher-afk_host": {},
        }).encode())
    payload = json.loads(request.data)
    assert payload["timeperiods"] == ["2026-08-24T04:00:00+00:00/2026-08-31T04:00:00+00:00"]
    query_text = "\n".join(payload["query"])
    assert "sum_durations(events)" in query_text
    assert "title" not in query_text and "url" not in query_text
    return FakeResponse(b"[14400]")


original_urlopen = worklog_week.urlopen
worklog_week.urlopen = fake_urlopen
try:
    active = query_activitywatch_active_seconds(
        datetime.fromisoformat("2026-08-24T00:00:00-04:00"),
        datetime.fromisoformat("2026-08-31T00:00:00-04:00"),
    )
finally:
    worklog_week.urlopen = original_urlopen
assert active == 14400 and len(activity_calls) == 2
assert query_activitywatch_active_seconds(
    datetime.fromisoformat("2026-08-24T00:00:00-04:00"),
    datetime.fromisoformat("2026-08-31T00:00:00-04:00"),
    base_url="https://activitywatch.example",
) is None

print("ALL CHECKS PASSED ✓ (weekly Worklog rollup + atomic section + reconciliation)")
