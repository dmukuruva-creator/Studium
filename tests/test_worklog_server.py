#!/usr/bin/env python3
"""Cycle 04 Worklog parser/export contracts; all paths are temporary."""

import importlib.util
import json
import pathlib
import tempfile
import threading

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("studium_server_worklog", ROOT / "studium_server.py")
ss = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ss)

TODAY = """# TODAY — 2026-08-27 (Wk 12)
top_task_id: T-0001
calendar_status: unknown

## 07:00–09:00 · Deep work · lane: math
- [ ] [T-0001] Solve the proof set (30m)

## 21:30–22:00 · Admin · lane: human
- [ ] [T-0002] Send the note (5m)
"""
TASKS = """# Tasks
- [ ] [T-0001] Solve the proof set
  lane: math   project: 26X   effort: 30m
- [ ] [T-0002] Send the note
  lane: human   project: System   effort: 5m
"""

parsed = ss.parse_today_tasks(TODAY, TASKS)
assert parsed["date"] == "2026-08-27"
assert [(x["id"], x["lane"], x["project"]) for x in parsed["tasks"]] == [
    ("T-0001", "math", "26X"), ("T-0002", "human", "System")
]
try:
    ss.parse_today_tasks(TODAY, TASKS, expected_date="2026-08-28")
    raise AssertionError("stale TODAY dispatch accepted")
except ValueError:
    pass

for bad in [
    TODAY.replace("[T-0001]", "without-id", 1),
    TODAY.replace("T-0001", "T-9999"),
    TODAY.replace("lane: math", "lane: mystery"),
    TODAY.replace("calendar_status: unknown", "calendar_status: stale"),
    TODAY.replace("top_task_id: T-0001", "top_task_id: T-0003"),
    TODAY + "\ncalendar_status: stale\n",
    TODAY.replace("2026-08-27", "2026-99-27", 1),
]:
    try:
        ss.parse_today_tasks(bad, TASKS)
        raise AssertionError("malformed TODAY was accepted")
    except ValueError:
        pass

record = {
    "id": "wl_123", "kind": "pomodoro", "status": "completed",
    "ts_start": "2026-08-27T11:30:00.000Z", "ts_end": "2026-08-27T12:00:00.000Z",
    "planned_min": 25, "actual_min": 27, "pauses": 1,
    "task_id": "T-0001", "task": "Solve the proof set", "lane": "math",
    "project": "26X", "src": "TODAY.md", "focus": 4, "est_min": 30,
    "output": {"problems": 12, "correct": 10, "proofs": 0, "pages": 0,
               "cards_reviewed": 0, "note": "", "drill_topic": "Combinatorics",
               "quant_session_ids": ["qd_123"]},
}
validated = ss.validate_worklog_record(record)
assert validated["id"] == "wl_123" and validated["output"]["quant_session_ids"] == ["qd_123"]
try:
    ss.validate_worklog_record({**record, "lane": "unknown"})
    raise AssertionError("unknown lane accepted")
except ValueError:
    pass
try:
    ss.validate_worklog_record({**record, "ts_end": "2026-08-27T10:00:00.000Z"})
    raise AssertionError("reversed Worklog timestamps accepted")
except ValueError:
    pass
for bad_record in [
    {**record, "task_id": 0},
    {**record, "pauses": 1.5},
    {**record, "output": {**record["output"], "problems": 1.5}},
    {**record, "output": {**record["output"], "quant_session_ids": ["qd_123", "qd_123"]}},
]:
    try:
        ss.validate_worklog_record(bad_record)
        raise AssertionError("lossy Worklog normalization was accepted")
    except ValueError:
        pass

with tempfile.TemporaryDirectory() as directory:
    target = pathlib.Path(directory) / "worklog.jsonl"
    results = []
    threads = [threading.Thread(target=lambda: results.append(ss.append_worklog_record(target, record))) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    rows = target.read_text(encoding="utf-8").splitlines()
    assert len(rows) == 1 and json.loads(rows[0])["id"] == "wl_123"
    assert results.count(True) == 1 and results.count(False) == 7

    corrupt = pathlib.Path(directory) / "corrupt.jsonl"
    corrupt.write_text("not-json\n", encoding="utf-8")
    try:
        ss.append_worklog_record(corrupt, {**record, "id": "wl_456"})
        raise AssertionError("append continued after corrupt canonical file")
    except ValueError:
        assert corrupt.read_text(encoding="utf-8") == "not-json\n"

with tempfile.TemporaryDirectory() as directory:
    root = pathlib.Path(directory)
    tasks_root = root / "tasks"
    metrics_root = root / "metrics"
    tasks_root.mkdir()
    metrics_root.mkdir()
    today_path = tasks_root / "TODAY.md"
    store_path = tasks_root / "TASKS.md"
    today_path.write_text(TODAY, encoding="utf-8")
    store_path.write_text(TASKS, encoding="utf-8")
    ss.TASKS_ROOT, ss.TODAY_PATH, ss.TASK_STORE_PATH = tasks_root, today_path, store_path
    ss.METRICS_ROOT, ss.WORKLOG_PATH = metrics_root, metrics_root / "worklog.jsonl"
    assert ss._configured_worklog_paths_valid()
    fixed_now = ss.datetime.fromisoformat("2026-08-27T12:00:00+00:00")
    current_week = ss.current_week_metrics_path(fixed_now)
    current_week.write_text("# Week 35\n", encoding="utf-8")
    assert ss.metrics_open_target(fixed_now) == current_week
    current_week.unlink()
    assert ss.metrics_open_target(fixed_now) == metrics_root

    handler = object.__new__(ss.StudiumHandler)
    sent = []
    handler._send_json = lambda status, payload: sent.append((status, payload))
    original_datetime = ss.datetime
    class FixedDateTime:
        @staticmethod
        def now():
            return original_datetime.fromisoformat("2026-08-27T12:00:00+00:00")
    ss.datetime = FixedDateTime
    handler._handle_today_tasks()
    ss.datetime = original_datetime
    assert sent[-1][0] == 200 and sent[-1][1]["tasks"][0]["project"] == "26X"

    handler._read_body_capped = lambda: json.dumps(record).encode()
    handler._handle_worklog_export()
    handler._handle_worklog_export()
    assert sent[-2][1]["added"] is True and sent[-1][1]["added"] is False
    assert len(ss.WORKLOG_PATH.read_text(encoding="utf-8").splitlines()) == 1

    ss.WORKLOG_PATH = root / "outside.jsonl"
    assert not ss._configured_worklog_paths_valid()
    handler._handle_worklog_export()
    assert sent[-1][0] == 500

print("ALL CHECKS PASSED ✓ (TODAY parser + validated idempotent Worklog export)")
