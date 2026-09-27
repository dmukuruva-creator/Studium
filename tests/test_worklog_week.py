#!/usr/bin/env python3
"""Cycle 05 weekly Worklog consumer contracts; all files are temporary."""

import importlib
import io
import json
import pathlib
import re
import subprocess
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
local_datetime = worklog_week.local_datetime
worklog_zone = worklog_week.worklog_zone

BASE = {
    "kind": "pomodoro", "status": "completed", "planned_min": 60, "pauses": 0,
    "task_id": "", "task": "work", "project": "P", "src": "adhoc", "focus": 4,
    "output": {"problems": 0, "correct": 0, "proofs": 0, "pages": 0,
               "cards_reviewed": 0, "note": ""},
}
# F18. Studium writes ts_start with toISOString(), i.e. always UTC with a `Z`
# suffix; before this cycle every fixture here used a numeric offset, which is why
# five cycles of green tests never saw the bug. Both shapes are represented below,
# and 2026-08-24T12:00Z is exactly 08:00 in America/New_York.
ROWS = [
    {**BASE, "id": "wl_math", "ts_start": "2026-08-24T12:00:00.000Z",
     "ts_end": "2026-08-24T13:00:00.000Z", "actual_min": 60, "lane": "math",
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
assert rollup["timezone"] == "America/New_York"
assert sorted(rollup["focus_by_hour"]) == ["08", "15"], rollup["focus_by_hour"]

# F18 -- the falsifying cases. A `Z` row and an offset row for one instant must bin
# together; a 20:00-local session must not migrate to the next day (or, on a Sunday,
# the next week); and the zone must be configuration, not a hard-coded constant.
SAME_INSTANT = [
    {**BASE, "id": "wl_zulu", "ts_start": "2026-08-26T13:00:00.000Z",
     "ts_end": "2026-08-26T14:00:00.000Z", "actual_min": 60, "lane": "math", "est_min": 60},
    {**BASE, "id": "wl_offset", "ts_start": "2026-08-26T09:00:00-04:00",
     "ts_end": "2026-08-26T10:00:00-04:00", "actual_min": 60, "lane": "math", "est_min": 60},
]
same = aggregate_worklog(SAME_INSTANT, "2026-08-24", "2026-08-31")
assert list(same["focus_by_hour"]) == ["09"], same["focus_by_hour"]
assert same["focus_by_hour"]["09"]["count"] == 2

# 2026-08-25T00:00Z is 20:00 on Monday 2026-08-24 in America/New_York.
LATE = [{**BASE, "id": "wl_late", "ts_start": "2026-08-25T00:00:00.000Z",
         "ts_end": "2026-08-25T01:00:00.000Z", "actual_min": 60, "lane": "research", "est_min": 60}]
assert aggregate_worklog(LATE, "2026-08-24", "2026-08-31")["completed"] == 1
assert aggregate_worklog(LATE, "2026-08-25", "2026-09-01")["completed"] == 0
assert list(aggregate_worklog(LATE, "2026-08-24", "2026-08-31")["focus_by_hour"]) == ["20"]

utc_view = aggregate_worklog(LATE, "2026-08-25", "2026-09-01", tz_name="UTC")
assert utc_view["completed"] == 1 and list(utc_view["focus_by_hour"]) == ["00"]
assert utc_view["timezone"] == "UTC"

assert local_datetime("2026-08-25T00:00:00.000Z").hour == 20
assert local_datetime("2026-08-24T20:00:00-04:00").hour == 20
for bad in ("2026-08-24T20:00:00", "not-a-timestamp"):
    try:
        local_datetime(bad)
        raise AssertionError(f"naive/invalid timestamp accepted: {bad}")
    except ValueError:
        pass
try:
    worklog_zone("Not/AZone")
    raise AssertionError("unusable timezone accepted")
except ValueError:
    pass

# F21. validate_worklog_record bounds actual_min at a minimum of 0
# (studium_server.py:263), so a completed zero-minute session carrying output is a
# legal record. The render guard used to test output[field] rather than
# rates[field] is not None, and the resulting TypeError aborted the whole weekly
# write -- the failure mode was no weekly artifact at all.
ZERO_MINUTE = [{**BASE, "id": "wl_zero", "ts_start": "2026-08-24T12:00:00.000Z",
                "ts_end": "2026-08-24T12:00:00.000Z", "actual_min": 0, "lane": "math",
                "est_min": 30, "output": {**BASE["output"], "problems": 3}}]
zero_rollup = aggregate_worklog(ZERO_MINUTE, "2026-08-24", "2026-08-31")
assert zero_rollup["completed"] == 1 and zero_rollup["rates"]["problems"] is None
zero_section = render_worklog_section(zero_rollup, activitywatch_reconciliation(0, None))
assert "rate undefined" in zero_section and "3 problems" in zero_section
assert "0.00 problems/hour" not in zero_section

# F28. Rates divided by the already-rounded hours figure. 50 min is 0.8333 h,
# displayed as 0.83; 10 problems over it is 12.05/hour rounded-of-rounded and
# 12.00/hour exact. Divide by the exact denominator.
ROUNDING = [{**BASE, "id": "wl_round", "ts_start": "2026-08-24T12:00:00.000Z",
             "ts_end": "2026-08-24T12:50:00.000Z", "actual_min": 50, "lane": "math",
             "est_min": 50, "output": {**BASE["output"], "problems": 10}}]
rounding = aggregate_worklog(ROUNDING, "2026-08-24", "2026-08-31")
assert rounding["lanes"]["math"]["hours"] == 0.83
assert rounding["rates"]["problems"] == 12.0, rounding["rates"]["problems"]
assert rounding["lanes"]["math"]["rates"]["problems"] == 12.0

section = render_worklog_section(rollup, activitywatch_reconciliation(180, 14400))
assert "<!-- STUDIUM-WORKLOG:START -->" in section
assert "wl_math" in section and "problems/hour" in section
assert "America/New_York" in section
assert "4.00 h observed computer-active" in section and "3.00 h logged" in section
assert re.search(r"coverage \d", section) is None, "F22: no coverage ratio may be rendered"
assert "window titles: omitted" in section

# F22. ActivityWatch measures computer time only, so logged routinely exceeds
# active and the old logged/active*100 rendered "coverage 1000.0%; gap -9.00 h"
# verbatim into week-NN.md. The reading is now one-sided and both totals survive.
offline_heavy = activitywatch_reconciliation(600, 3600)
assert offline_heavy["logged_hours"] == 10.0 and offline_heavy["active_hours"] == 1.0
assert offline_heavy["unobserved_logged_hours"] == 9.0
assert offline_heavy["unlogged_active_hours"] == 0.0
assert "coverage_pct" not in offline_heavy and "gap_hours" not in offline_heavy
computer_heavy = activitywatch_reconciliation(180, 14400)
assert computer_heavy["unobserved_logged_hours"] == 0.0
assert computer_heavy["unlogged_active_hours"] == 1.0
offline_section = render_worklog_section(rollup, offline_heavy)
assert "At least 9.00 logged hours had no computer activity" in offline_section
assert re.search(r"coverage \d", offline_section) is None
assert not re.search(r"-\d+\.\d+ h", offline_section), "F22: no negative gap may be rendered"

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

    worklog.write_text("".join(json.dumps(row) + "\n" for row in ZERO_MINUTE), encoding="utf-8")
    week.write_text(original, encoding="utf-8")
    write_weekly_metrics(worklog, week, "2026-08-24", activity_seconds=None)
    assert "rate undefined" in week.read_text(encoding="utf-8")

    worklog.write_text("".join(json.dumps(row) + "\n" for row in ROWS), encoding="utf-8")
    week.write_text(original, encoding="utf-8")
    write_weekly_metrics(worklog, week, "2026-08-24", activity_seconds=None)
    written = week.read_text(encoding="utf-8")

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

# C11-T4: a missing worklog is still a hard failure (exit 1, no artifact), reported as one
# sentence naming the path rather than a raw traceback.
with tempfile.TemporaryDirectory() as tmp:
    week = pathlib.Path(tmp) / "week-35.md"
    run = subprocess.run(
        [sys.executable, str(ROOT / "worklog_week.py"), "--metrics-root", tmp,
         "--worklog", str(pathlib.Path(tmp) / "worklog.jsonl"), "--week-file", str(week), "--week-start", "2026-08-24", "--activitywatch", "off"],
        capture_output=True, text=True,
    )
    assert run.returncode == 1, run.returncode
    assert "Traceback" not in run.stderr, run.stderr
    assert "worklog.jsonl" in run.stderr and "not found" in run.stderr.lower(), run.stderr
    assert not week.exists()

# audit11-7: other operator errors (bad zone) also fail with one line, not a traceback.
with tempfile.TemporaryDirectory() as tmp:
    run = subprocess.run(
        [sys.executable, str(ROOT / "worklog_week.py"), "--metrics-root", tmp,
         "--worklog", str(pathlib.Path(tmp) / "worklog.jsonl"), "--week-file", str(pathlib.Path(tmp) / "w.md"),
         "--week-start", "2026-08-24", "--activitywatch", "off", "--timezone", "Not/AZone"],
        capture_output=True, text=True,
    )
    assert run.returncode == 1 and "Traceback" not in run.stderr and "timezone" in run.stderr.lower(), run.stderr

print("ALL CHECKS PASSED ✓ (weekly Worklog rollup + atomic section + reconciliation)")
