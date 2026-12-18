#!/usr/bin/env python3
"""Render validated Studium Worklog JSONL into one canonical weekly metrics section."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from studium_server import validate_worklog_record

START_MARKER = "<!-- STUDIUM-WORKLOG:START -->"
END_MARKER = "<!-- STUDIUM-WORKLOG:END -->"
OUTPUT_FIELDS = ("problems", "correct", "proofs", "pages", "cards_reviewed")
LANES = ("human", "recruiting", "research", "math", "gate", "build", "errand", "wellbeing")
# System assigns `wellbeing` a non-intellect domain (taskctl.py LANE_DOMAIN). Its hours appear in the
# lane table but stay out of output/hour, effort calibration and focus-by-hour (C20 audit F4).
NON_OUTPUT_LANES = frozenset({"wellbeing"})
MAX_WORKLOG_BYTES = 50 * 1024 * 1024
ACTIVITYWATCH_BASE = "http://127.0.0.1:5600"

# F18. Studium writes every Worklog timestamp with `Date.toISOString()`, which is
# always UTC (`...Z`). Reading the day or the hour off the raw string therefore
# reports UTC while calling it local: focus bins land +4 h off under EDT, and any
# session starting at or after 20:00 local is attributed to the next day and,
# on a Sunday, the next week. The fix lives here in the consumer rather than in
# the producer because it is correct for *both* timestamp shapes -- a `Z` row and
# an offset row for the same instant now bin identically -- whereas rewriting the
# producer to emit a local offset would leave every already-written `Z` row misread.
# The zone is configuration, not a constant: default America/New_York, overridable
# in the same style as STUDIUM_METRICS_ROOT.
WORKLOG_TZ_NAME = os.environ.get("STUDIUM_WORKLOG_TZ", "America/New_York")


def _round2(value: float) -> float:
    return round(value + 1e-10, 2)


def worklog_zone(name: str | None = None) -> ZoneInfo:
    """Resolve the reporting zone, failing closed on an unusable STUDIUM_WORKLOG_TZ."""
    zone_name = WORKLOG_TZ_NAME if name is None else name
    try:
        return ZoneInfo(zone_name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError(f"unusable Worklog timezone {zone_name!r}: {exc}") from exc


def local_datetime(timestamp: str, zone: ZoneInfo | None = None) -> datetime:
    """Parse any ISO-8601 Worklog timestamp -- `Z` or numeric offset -- into the reporting zone."""
    parsed = datetime.fromisoformat(str(timestamp).replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Worklog timestamp must include a timezone")
    return parsed.astimezone(zone or worklog_zone())


def load_worklog_jsonl(path: Path) -> list[dict]:
    """Load a bounded canonical JSONL file; reject corruption and duplicate identities."""
    target = Path(path)
    if not target.exists() or not target.is_file():
        raise ValueError(f"Worklog file not found: {target}")
    if target.stat().st_size > MAX_WORKLOG_BYTES:
        raise ValueError("Worklog file exceeds the 50 MiB review limit")
    rows, seen = [], set()
    try:
        with target.open(encoding="utf-8") as handle:
            for number, line in enumerate(handle, 1):
                if not line.strip():
                    continue
                try:
                    raw = json.loads(line)
                except json.JSONDecodeError as exc:
                    raise ValueError(f"invalid Worklog JSON on line {number}") from exc
                try:
                    record = validate_worklog_record(raw)
                except ValueError as exc:
                    raise ValueError(f"invalid Worklog record on line {number}: {exc}") from exc
                if record["id"] in seen:
                    raise ValueError(f"duplicate Worklog id on line {number}: {record['id']}")
                seen.add(record["id"])
                rows.append(record)
    except (OSError, UnicodeError) as exc:
        raise ValueError(f"could not read Worklog: {exc}") from exc
    return rows


def aggregate_worklog(
    rows: list[dict], start_date: str, end_date: str, tz_name: str | None = None,
    prevalidated: bool = False,
) -> dict:
    """Compute native-unit metrics for [start_date, end_date) in the reporting zone."""
    start, end = date.fromisoformat(start_date), date.fromisoformat(end_date)
    if end <= start:
        raise ValueError("weekly range end must follow start")
    zone = worklog_zone(tz_name)
    completed, abandoned, local_starts = [], [], {}
    for raw in rows:
        # F28: load_worklog_jsonl already validated every row it returns, so the
        # canonical path validates once rather than twice on the 50 MiB bound. A
        # caller passing raw dicts still gets validation, which is the contract the
        # fixtures rely on.
        record = raw if prevalidated else validate_worklog_record(raw)
        local_start = local_datetime(record["ts_start"], zone)
        if not start <= local_start.date() < end:
            continue
        local_starts[record["id"]] = local_start
        if record["status"] == "completed":
            completed.append(record)
        elif record["status"] == "abandoned":
            abandoned.append(record)

    def output_zero() -> dict[str, int]:
        return {field: 0 for field in OUTPUT_FIELDS}

    lanes: dict[str, dict] = {}
    output = output_zero()
    focus_bins: dict[str, dict] = {}
    calibration_errors = []
    pauses = 0
    for record in completed:
        lane = record["lane"]
        lane_row = lanes.setdefault(lane, {"minutes": 0.0, "hours": 0.0, "output": output_zero()})
        lane_row["minutes"] += record["actual_min"]
        pauses += record["pauses"]
        for field in OUTPUT_FIELDS:
            value = record["output"][field]
            output[field] += value
            lane_row["output"][field] += value
        if lane in NON_OUTPUT_LANES:
            continue
        if record["est_min"]:
            calibration_errors.append(abs(record["est_min"] - record["actual_min"]) / record["est_min"] * 100)
        hour = f"{local_starts[record['id']].hour:02d}"
        focus = focus_bins.setdefault(hour, {"total": 0, "count": 0, "mean": 0.0, "ids": []})
        focus["total"] += record["focus"]
        focus["count"] += 1
        focus["mean"] = _round2(focus["total"] / focus["count"])
        focus["ids"].append(record["id"])

    total_minutes = sum(record["actual_min"] for record in completed)
    total_hours = _round2(total_minutes / 60)
    output_minutes = sum(r["actual_min"] for r in completed if r["lane"] not in NON_OUTPUT_LANES)
    # F28: divide by exact hours, never by the already-rounded display figure --
    # rounding a rounded quantity moves the rate by up to 0.005 h of denominator.
    rates = {
        field: (_round2(output[field] / (output_minutes / 60)) if output_minutes else None)
        for field in OUTPUT_FIELDS
    }
    for row in lanes.values():
        exact_minutes = row["minutes"]
        row["minutes"] = _round2(exact_minutes)
        row["hours"] = _round2(exact_minutes / 60)
        row["rates"] = {
            field: (_round2(row["output"][field] / (exact_minutes / 60)) if exact_minutes else None)
            for field in OUTPUT_FIELDS
        }
    return {
        "range": {"start": start.isoformat(), "end": end.isoformat()},
        "timezone": str(zone),
        "completed": len(completed), "abandoned": len(abandoned),
        "total_minutes": _round2(total_minutes), "total_hours": total_hours,
        "lanes": lanes, "output": output, "rates": rates,
        "calibration": {
            "count": len(calibration_errors),
            "mean_abs_pct": _round2(sum(calibration_errors) / len(calibration_errors)) if calibration_errors else None,
        },
        "interruptions": {
            "pauses": pauses, "abandons": len(abandoned),
            "per_completed": _round2((pauses + len(abandoned)) / len(completed)) if completed else None,
        },
        "focus_by_hour": focus_bins,
        "contributing_ids": [record["id"] for record in completed],
        "interruption_ids": [record["id"] for record in completed + abandoned],
        "formulas": {
            "hours by lane": "sum(actual_min for completed rows) / 60",
            "output/hour": "sum(native output units) / completed focused hours, excluding the wellbeing lane",
            "effort calibration": "mean(abs(est_min - actual_min) / est_min) * 100",
            "interruption rate": "(completed pauses + abandoned sessions) / completed sessions",
            "focus by hour": f"mean(focus) grouped by ts_start hour converted to {zone}",
            "day and week attribution": f"ts_start converted to {zone}, then binned by local date",
        },
    }


def activitywatch_reconciliation(logged_minutes: float, activity_seconds: float | None) -> dict:
    """Report the two measured totals one-sidedly. No ratio: the two are not comparable.

    F22. ActivityWatch measures AFK-filtered *computer* time. Paper proofs, whiteboard
    work, tutoring, CTC shifts and HAM are real logged work that no computer observes,
    so logged routinely exceeds active and the old `logged / active * 100` produced
    readings like `coverage 1000.0%; gap -9.00 h`, rendered verbatim into week-NN.md.
    A percentage above 100 is not a coverage figure and a negative gap is not a gap;
    the quantity is meaningless in exactly the math, research and human lanes where
    most of the real work happens.

    What is replaced is the ratio, not the measurement. Both raw totals are still
    reported, plus two named one-sided readings, at most one of which is non-zero:

      unobserved_logged_hours   logged work the computer never saw -- a LOWER BOUND on
                                offline work, because logged and active overlap only
                                partially; it is not a measurement of offline time.
      unlogged_active_hours     AFK-filtered computer time with no Worklog session
                                against it -- likewise a lower bound.

    Neither total is clamped; the clamp is only on which of the two one-sided readings
    is populated, and the other is reported as an explicit 0.0 rather than suppressed.
    """
    if activity_seconds is None:
        return {"status": "unavailable", "logged_hours": _round2(logged_minutes / 60)}
    if not isinstance(activity_seconds, (int, float)) or isinstance(activity_seconds, bool) or activity_seconds < 0:
        raise ValueError("ActivityWatch active seconds must be non-negative")
    logged_seconds = logged_minutes * 60
    return {
        "status": "measured", "logged_hours": _round2(logged_minutes / 60),
        "active_hours": _round2(activity_seconds / 3600),
        "unobserved_logged_hours": _round2(max(0.0, logged_seconds - activity_seconds) / 3600),
        "unlogged_active_hours": _round2(max(0.0, activity_seconds - logged_seconds) / 3600),
        "basis": (
            "one-sided; ActivityWatch observes computer time only, so neither total "
            "bounds the other and no coverage ratio is reported"
        ),
        "redaction": "window titles: omitted; URLs: omitted; raw events: omitted",
    }


def render_worklog_section(rollup: dict, reconciliation: dict) -> str:
    lane_lines = ["| Lane | Completed hours | Native output/hour |"]
    lane_lines.append("|---|---:|---|")
    for lane in LANES:
        if lane not in rollup["lanes"]:
            continue
        row = rollup["lanes"][lane]
        rate_parts = [
            f"{row['rates'][field]:.2f} {field.replace('_', ' ')}/hour"
            for field in OUTPUT_FIELDS
            if row["output"][field] and row["rates"][field] is not None
        ]
        if not rate_parts and any(row["output"][field] for field in OUTPUT_FIELDS):
            # F21: real output over zero recorded minutes -- report it, do not divide by it.
            counted = " · ".join(
                f"{row['output'][field]} {field.replace('_', ' ')}"
                for field in OUTPUT_FIELDS if row["output"][field]
            )
            rate_parts = [f"{counted} in 0.00 recorded hours (rate undefined)"]
        lane_lines.append(f"| {lane} | {row['hours']:.2f} | {' · '.join(rate_parts) or 'no counted output'} |")
    if len(lane_lines) == 2:
        lane_lines.append("| — | 0.00 | not measured |")

    focus = " · ".join(
        f"{hour}:00 {row['mean']:.2f}/5 (n={row['count']})"
        for hour, row in sorted(rollup["focus_by_hour"].items())
    ) or "not measured"
    calibration = rollup["calibration"]
    calibration_text = (
        f"{calibration['mean_abs_pct']:.2f}% mean absolute proportional error (n={calibration['count']})"
        if calibration["mean_abs_pct"] is not None else "not measured"
    )
    interruptions = rollup["interruptions"]
    interruption_text = (
        f"{interruptions['per_completed']:.2f} per completed session "
        f"({interruptions['pauses']} pauses + {interruptions['abandons']} abandons)"
        if interruptions["per_completed"] is not None else "not measured"
    )
    native_rates = " · ".join(
        f"{rollup['rates'][field]:.2f} {field.replace('_', ' ')}/hour"
        for field in OUTPUT_FIELDS
        if rollup["output"][field] and rollup["rates"][field] is not None
    ) or (
        "output recorded over 0.00 hours; rate undefined"
        if any(rollup["output"][field] for field in OUTPUT_FIELDS) else "not measured"
    )
    if reconciliation["status"] == "measured":
        aw_text = (
            f"{reconciliation['logged_hours']:.2f} h logged; "
            f"{reconciliation['active_hours']:.2f} h observed computer-active. "
            f"At least {reconciliation['unobserved_logged_hours']:.2f} logged hours had no "
            f"computer activity; at least {reconciliation['unlogged_active_hours']:.2f} "
            f"computer-active hours had no logged session. "
            f"{reconciliation['basis']}. {reconciliation['redaction']}."
        )
    else:
        aw_text = "ActivityWatch unavailable; intentional Worklog hours are still measured. window titles: omitted; URLs: omitted; raw events: omitted."
    formulas = " · ".join(f"{name}: {formula}" for name, formula in rollup["formulas"].items())
    ids = ", ".join(rollup["contributing_ids"]) or "none"
    return "\n".join([
        START_MARKER,
        "## Studium Worklog — measured",
        "",
        f"Range: {rollup['range']['start']} to {rollup['range']['end']} (end exclusive), "
        f"days and hours resolved in {rollup.get('timezone', 'unspecified zone')}. "
        "Source: `System/metrics/worklog.jsonl`.",
        "",
        f"**Output per focused hour:** {native_rates}",
        "",
        *lane_lines,
        "",
        f"- Effort calibration: {calibration_text}",
        f"- Interruption rate: {interruption_text}",
        f"- Focus by start hour ({rollup.get('timezone', 'unspecified zone')}): {focus}",
        f"- Completed sessions: {rollup['completed']}; abandoned sessions: {rollup['abandoned']}",
        f"- ActivityWatch reconciliation: {aw_text}",
        f"- Contributing Worklog IDs: `{ids}`",
        f"- Formulas: {formulas}",
        END_MARKER,
    ])


def replace_worklog_section(existing: str, section: str) -> str:
    starts, ends = existing.count(START_MARKER), existing.count(END_MARKER)
    if starts != ends or starts > 1:
        raise ValueError("weekly metrics file has malformed Studium Worklog markers")
    clean = section.strip() + "\n"
    if starts == 0:
        return existing.rstrip() + "\n\n" + clean
    start = existing.index(START_MARKER)
    end = existing.index(END_MARKER, start) + len(END_MARKER)
    return existing[:start] + clean.rstrip() + existing[end:]


def _atomic_write(path: Path, content: str) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".tmp", dir=target.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, target)
        directory_fd = os.open(target.parent, os.O_RDONLY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    except Exception:
        try:
            os.unlink(temp_name)
        except FileNotFoundError:
            pass
        raise


def write_weekly_metrics(
    worklog_path: Path, week_path: Path, week_start: str, activity_seconds: float | None,
    tz_name: str | None = None,
) -> dict:
    start = date.fromisoformat(week_start)
    end = start + timedelta(days=7)
    rows = load_worklog_jsonl(Path(worklog_path))
    rollup = aggregate_worklog(rows, start.isoformat(), end.isoformat(), tz_name, prevalidated=True)
    reconciliation = activitywatch_reconciliation(rollup["total_minutes"], activity_seconds)
    section = render_worklog_section(rollup, reconciliation)
    target = Path(week_path)
    if target.exists():
        existing = target.read_text(encoding="utf-8")
    else:
        iso_week = start.isocalendar().week
        existing = f"# Week {iso_week} Metrics — {start.isoformat()} to {(end - timedelta(days=1)).isoformat()}\n"
    updated = replace_worklog_section(existing, section)
    _atomic_write(target, updated)
    return {"rollup": rollup, "reconciliation": reconciliation, "path": str(target)}


def _activitywatch_buckets(base_url: str, timeout: float) -> tuple[str, str]:
    parsed = urlparse(base_url)
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError("ActivityWatch URL must be loopback HTTP")
    with urlopen(f"{base_url.rstrip('/')}/api/0/buckets/", timeout=timeout) as response:
        payload = json.load(response)
    if not isinstance(payload, dict):
        raise ValueError("ActivityWatch bucket response is invalid")
    windows = sorted(key for key in payload if key.startswith("aw-watcher-window_"))
    afks = sorted(key for key in payload if key.startswith("aw-watcher-afk_"))
    for window in windows:
        suffix = window.removeprefix("aw-watcher-window_")
        match = f"aw-watcher-afk_{suffix}"
        if match in afks:
            return window, match
    raise ValueError("ActivityWatch has no matching window/AFK bucket pair")


def query_activitywatch_active_seconds(
    start: datetime, end: datetime, base_url: str = ACTIVITYWATCH_BASE, timeout: float = 2.0
) -> float | None:
    """Return only an AFK-filtered aggregate duration; raw titles/events never leave aw-server."""
    if start.tzinfo is None or end.tzinfo is None or end <= start:
        raise ValueError("ActivityWatch query range must be ordered and timezone-aware")
    try:
        window_bucket, afk_bucket = _activitywatch_buckets(base_url, timeout)
        query = [
            f'events = flood(query_bucket("{window_bucket}"));',
            f'not_afk = flood(query_bucket("{afk_bucket}"));',
            'not_afk = filter_keyvals(not_afk, "status", ["not-afk"]);',
            "events = filter_period_intersect(events, not_afk);",
            "RETURN = sum_durations(events);",
        ]
        period = f"{start.astimezone(timezone.utc).isoformat()}/{end.astimezone(timezone.utc).isoformat()}"
        body = json.dumps({"timeperiods": [period], "query": query}).encode()
        request = Request(
            f"{base_url.rstrip('/')}/api/0/query/", data=body,
            headers={"Content-Type": "application/json"}, method="POST",
        )
        with urlopen(request, timeout=timeout) as response:
            payload = json.load(response)
        if not isinstance(payload, list) or len(payload) != 1 or not isinstance(payload[0], (int, float)):
            raise ValueError("ActivityWatch aggregate response is invalid")
        seconds = float(payload[0])
        maximum = (end - start).total_seconds() * 1.01
        if not 0 <= seconds <= maximum:
            raise ValueError("ActivityWatch aggregate duration is outside the query range")
        return seconds
    except (OSError, HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError):
        return None


def _inside(root: Path, target: Path) -> bool:
    try:
        return os.path.commonpath((str(root.resolve()), str(target.resolve()))) == str(root.resolve())
    except ValueError:
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    default_root = Path(os.environ.get("STUDIUM_METRICS_ROOT", "~/Academics/System/metrics")).expanduser()
    parser.add_argument("--metrics-root", type=Path, default=default_root)
    parser.add_argument("--worklog", type=Path, default=default_root / "worklog.jsonl")
    parser.add_argument("--week-file", type=Path, required=True)
    parser.add_argument("--week-start", required=True, help="ISO Monday, YYYY-MM-DD")
    parser.add_argument("--activitywatch", choices=("auto", "off"), default="auto")
    parser.add_argument(
        "--timezone", default=WORKLOG_TZ_NAME,
        help="IANA zone the day/hour bins are resolved in (env: STUDIUM_WORKLOG_TZ)",
    )
    args = parser.parse_args()
    root, worklog, week_file = args.metrics_root.expanduser(), args.worklog.expanduser(), args.week_file.expanduser()
    if not _inside(root, worklog) or not _inside(root, week_file) or worklog.suffix != ".jsonl" or week_file.suffix != ".md":
        parser.error("worklog and week file must stay inside metrics root with canonical extensions")
    start_day = date.fromisoformat(args.week_start)
    if start_day.weekday() != 0:
        parser.error("week-start must be an ISO Monday")
    # Operator errors stay hard failures with no artifact written (weekly-review reports
    # `not measured`); only the surface changes, from a traceback to one sentence.
    try:
        zone = worklog_zone(args.timezone)
        activity_seconds = None
        if args.activitywatch == "auto":
            # F18: the ActivityWatch window must be the same local week the rollup bins by,
            # not the machine's own zone, or the cross-check compares different weeks.
            start_dt = datetime.combine(start_day, time.min, tzinfo=zone)
            activity_seconds = query_activitywatch_active_seconds(start_dt, start_dt + timedelta(days=7))
        result = write_weekly_metrics(
            worklog, week_file, start_day.isoformat(), activity_seconds, tz_name=str(zone)
        )
    except (ValueError, OSError) as exc:
        print(f"worklog_week: {exc}", file=sys.stderr)
        return 1
    print(json.dumps({
        "ok": True, "path": result["path"], "completed": result["rollup"]["completed"],
        "activitywatch": result["reconciliation"]["status"], "timezone": str(zone),
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
