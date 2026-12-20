#!/usr/bin/env python3
"""
Studium local server — static file server + macOS Keychain helper + AI proxy.

The AI proxy (POST /proxy/<provider>) forwards model calls server-side so:
  - API keys are never sent to the browser
  - OpenAI / OpenAI-compatible calls work (no browser CORS restriction)
  - Access-Control-Allow-Origin wildcard is gone — cross-origin reads are blocked
"""

import http.client
import csv
import fcntl
import hmac
import ipaddress
import json
import os
import re
import secrets
import socket
import ssl
import stat
import subprocess
import tempfile
import threading
from datetime import date, datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

HOST = "127.0.0.1"
try:
    PORT = int(os.environ.get("STUDIUM_PORT", "58743"))
except ValueError as exc:
    raise RuntimeError("STUDIUM_PORT must be an integer") from exc
if not 1 <= PORT <= 65535:
    raise RuntimeError("STUDIUM_PORT must be between 1 and 65535")
ORIGIN = f"http://{HOST}:{PORT}"
CANONICAL_HOST = f"{HOST}:{PORT}"
SERVICE = "Studium"

# C24-T3 (threat review F3): a per-launch token. The page response sets it as an
# HttpOnly, SameSite=Strict cookie; every API route refuses a request without it.
# Limit, stated plainly: a process running as the same user can fetch the page and
# read the cookie. The token stops other accounts, sandboxed apps that cannot read
# the page, and blind requests; it does not stop same-user malware.
SESSION_TOKEN = secrets.token_urlsafe(32)
TOKEN_COOKIE = "studium_token"
APP_PAGES = ("/studium.html", "/index.html")  # source page, bundle page
API_PREFIXES = ("/proxy", "/keychain", "/models", "/quant", "/gre", "/tasks", "/worklog", "/open")
# C24-T4 (F8): static serving is an allowlist, the app page and the vendored assets it loads.
# Nothing else in the folder (TASK.md, HANDOFF.md, source, tests, Studium.app/) is served, and
# no directory is ever listed.
STATIC_TREE = "vendor"
# C24-T4 (F11): sent on every response; the CSP goes on HTML responses.
SECURITY_HEADERS = (("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "DENY"))
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; "
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
)


def cookie_token_valid(cookie_header: str) -> bool:
    """True when any studium_token cookie in the header equals this launch's token."""
    expected = SESSION_TOKEN.encode()
    found = False
    for part in (cookie_header or "").split(";"):
        name, sep, value = part.strip().partition("=")
        if sep and name == TOKEN_COOKIE:
            found = hmac.compare_digest(value.strip().strip('"').encode("utf-8", "replace"), expected) or found
    return found

# Frozen Weeks 1–5 accountability workbook. Canonical weekly actuals now live in
# System/metrics; this path remains only for an explicitly labeled historical action.
TRACKER_PATH = os.environ.get(
    "STUDIUM_TRACKER",
    os.path.expanduser("~/Academics/Projects/26X-Planning/26X_Tracker.xlsx"),
)

# Problem-bank locations. Retrieval is driven by user input (the browser sends
# ?file=<name-or-path>), but only allowed bank locations are readable.
#
# Hardening 2026-10-30 (pressure test P1/P2): the home folder is no longer a root. A bank
# must resolve (realpath) inside the Quant Prep Problem Bank folder, be one of the two
# named GRE bank files, or sit under the optional extra root STUDIUM_QUANT_PROBLEM_BANK.
# Client paths stay home-relative for compatibility; a bare name resolves in Quant Prep.
QUANT_PREP_BANK_DIR = os.path.expanduser(os.environ.get(
    "STUDIUM_QUANT_PREP_BANK_DIR",
    "~/Academics/Professional Materials/Quant Prep/Problem Bank",
))
QUANT_PROBLEM_BANK_EXTRA = os.environ.get("STUDIUM_QUANT_PROBLEM_BANK", "")
GRE_DIR = os.path.expanduser("~/Academics/Academic Work/Graduate School Meditation/GRE Math Subject")
GRE_BANK_DIR = os.path.join(GRE_DIR, "06 Problem Bank")
GRE_BANK_FILES = {"gre_bank.jsonl", "gre_bank_authored.jsonl"}  # exact names; review/reserved/csv/data never
GRE_EXPOSURE_LOG = os.path.join(GRE_DIR, "05 Logs", "form_exposure.csv")
GRE_EXPOSURE_FORMS = {"GR9768", "GR0568"}  # the only forms Studium drills
QUANT_PROBLEM_BANK_DEFAULT = "problems.json"
QUANT_PROBLEM_BANK_EXTS = {".json", ".jsonl", ".csv"}
RESERVED_PROBLEM_BANKS = {"gre_ets_reserved.jsonl"}


def _within(path, root):
    try:
        return os.path.commonpath([path, root]) == root
    except ValueError:
        return False


def resolve_problem_bank(raw):
    """Return (realpath, None) for an allowed bank file, else (None, (status, message))."""
    raw = (raw or "").strip()
    if not raw or "\x00" in raw:
        return None, (400, "Invalid problem-bank file")
    expanded = os.path.expanduser(raw)
    if os.path.isabs(expanded):
        candidates = [expanded]
    else:
        rel = raw.replace("\\", "/").lstrip("/")
        if ".." in rel.split("/"):
            return None, (400, "Invalid problem-bank file")
        home_c, prep_c = os.path.join(os.path.expanduser("~"), rel), os.path.join(QUANT_PREP_BANK_DIR, rel)
        # A bare name means the Quant Prep bank; a sub-path is home-relative (client compatibility).
        candidates = [prep_c, home_c] if "/" not in rel else [home_c, prep_c]
    first_error = None
    for cand in candidates:
        r = os.path.realpath(cand)
        if not os.path.isfile(r):
            continue
        real, err = _allowed_bank(r)
        if real:
            return real, None
        first_error = first_error or err  # a refused match never hides an allowed one
    return None, first_error or (404, "Problem-bank file not found")


def _allowed_bank(real):
    """(realpath, None) when an existing file is an allowed bank, else (None, (status, message))."""
    if os.path.splitext(real)[1].lower() not in QUANT_PROBLEM_BANK_EXTS:
        return None, (400, "Unsupported problem-bank file type")
    name = os.path.basename(real)
    if name.lower() in RESERVED_PROBLEM_BANKS:
        return None, (403, "Reserved diagnostic forms are not served")
    # Anything under the GRE folder is judged only by the GRE rule, whatever extra root is set (audit F5).
    if _within(real, os.path.realpath(GRE_DIR)):
        if os.path.dirname(real) == os.path.realpath(GRE_BANK_DIR) and name in GRE_BANK_FILES:
            return real, None
        return None, (403, "Not a problem-bank location")
    roots = [os.path.realpath(QUANT_PREP_BANK_DIR)]
    if QUANT_PROBLEM_BANK_EXTRA:
        roots.append(os.path.realpath(os.path.expanduser(QUANT_PROBLEM_BANK_EXTRA)))
    for root in roots:
        if _within(real, root):
            # No dotfiles or dot-folders inside a bank root either (audit, 2026-10-30).
            if any(seg.startswith(".") for seg in os.path.relpath(real, root).split(os.sep)):
                return None, (403, "Hidden files are not problem banks")
            return real, None
    if os.path.dirname(real) == os.path.realpath(GRE_BANK_DIR) and name in GRE_BANK_FILES:
        return real, None
    return None, (403, "Not a problem-bank location")

# Quant theme refresher (LaTeX). The Quant Drill reads this to know which themes
# are already written up, and appends a stub when the user acknowledges a new one
# they hit while drilling. Like TRACKER_PATH, the path is server-owned and fixed
# (env-overridable) — the browser never supplies it, so there's no writable-path
# injection surface; the only user input is the theme name/note text (escaped).
#
# Quant Prep moved from "Academic Work" to "Professional Materials" on 2026-08-03.
# Until 2026-08-30 this default still named the old location and only worked because
# a symlink was left behind at the old path; the real location is now the default and
# the legacy path is a fallback for a machine where the move has not happened. The
# fallback is chosen only when the canonical file is absent AND the legacy file is a
# real, readable file — so removing the symlink cannot break a migrated machine.
QUANT_THEMES_RELATIVE = "Roadmaps & Guides/Quant_Themes.tex"
QUANT_THEMES_CANONICAL = "~/Academics/Professional Materials/Quant Prep/" + QUANT_THEMES_RELATIVE
QUANT_THEMES_LEGACY = "~/Academics/Academic Work/Quant Prep/" + QUANT_THEMES_RELATIVE


def resolve_quant_themes_path(env_value=None, canonical=None, legacy=None, exists=None):
    """Resolve the theme-refresher path.

    Precedence: an explicit STUDIUM_QUANT_THEMES override always wins, even when the
    file does not exist yet (the caller owns that path). Otherwise the canonical
    "Professional Materials" location wins; the pre-2026-08-03 "Academic Work"
    location is used only when the canonical file is missing and the legacy one is
    present. With neither present the canonical path is returned, so error messages
    name the location the user should actually create.

    `exists` is injectable so the precedence can be tested without touching the disk.
    """
    if exists is None:
        exists = os.path.isfile
    if env_value:
        return os.path.expanduser(env_value)
    canonical_path = os.path.expanduser(canonical or QUANT_THEMES_CANONICAL)
    legacy_path = os.path.expanduser(legacy or QUANT_THEMES_LEGACY)
    if exists(canonical_path):
        return canonical_path
    if exists(legacy_path):
        return legacy_path
    return canonical_path


QUANT_THEMES_PATH = resolve_quant_themes_path(os.environ.get("STUDIUM_QUANT_THEMES"))

WORK_LANES = {"human", "recruiting", "research", "math", "gate", "build", "errand", "wellbeing"}
TASKS_ROOT = Path(
    os.environ.get("STUDIUM_TASKS_ROOT", os.path.expanduser("~/Academics/System/tasks"))
).expanduser().resolve()
TODAY_PATH = Path(os.environ.get("STUDIUM_TODAY", TASKS_ROOT / "TODAY.md")).expanduser().resolve()
TASK_STORE_PATH = Path(
    os.environ.get("STUDIUM_TASK_STORE", TASKS_ROOT / "TASKS.md")
).expanduser().resolve()
METRICS_ROOT = Path(
    os.environ.get("STUDIUM_METRICS_ROOT", os.path.expanduser("~/Academics/System/metrics"))
).expanduser().resolve()
WORKLOG_PATH = Path(
    os.environ.get("STUDIUM_WORKLOG", METRICS_ROOT / "worklog.jsonl")
).expanduser().resolve()
_WORKLOG_LOCK = threading.Lock()

_TODAY_HEADER_RE = re.compile(r"^# TODAY — (\d{4}-\d{2}-\d{2})(?: \([^)]*\))?$")
_TODAY_BLOCK_RE = re.compile(r"^## (.+?) · lane: ([a-z]+)$")
_TODAY_TASK_RE = re.compile(r"^- \[ \] \[(T-\d{4})\] (.+)$")
_STORE_TASK_RE = re.compile(r"^- \[[ x]\] \[(T-\d{4})\] (.+)$")
_TOP_TASK_RE = re.compile(r"^top_task_id: (T-\d{4})$")
_CALENDAR_STATUS_RE = re.compile(r"^calendar_status: (live|unknown)$")


def _inside(root: Path, target: Path) -> bool:
    try:
        return os.path.commonpath([str(root), str(target)]) == str(root)
    except ValueError:
        return False


def _configured_worklog_paths_valid() -> bool:
    return (
        _inside(TASKS_ROOT, TODAY_PATH)
        and _inside(TASKS_ROOT, TASK_STORE_PATH)
        and _inside(METRICS_ROOT, WORKLOG_PATH)
        and WORKLOG_PATH.suffix == ".jsonl"
    )


def current_week_metrics_path(now: datetime | None = None) -> Path:
    current = now or datetime.now().astimezone()
    return METRICS_ROOT / f"week-{current.isocalendar().week:02d}.md"


def metrics_open_target(now: datetime | None = None) -> Path:
    """Prefer the current canonical week file; fall back to its metrics directory."""
    target = current_week_metrics_path(now)
    if not _inside(METRICS_ROOT, target):
        raise ValueError("weekly metrics path is outside the configured root")
    if target.is_file():
        return target
    if METRICS_ROOT.is_dir():
        return METRICS_ROOT
    raise FileNotFoundError("canonical metrics directory does not exist")


def _task_store_index(text: str) -> dict[str, dict[str, str]]:
    lines = text.splitlines()
    found: dict[str, dict[str, str]] = {}
    for index, line in enumerate(lines):
        match = _STORE_TASK_RE.fullmatch(line)
        if not match:
            continue
        metadata = lines[index + 1] if index + 1 < len(lines) else ""
        lane_match = re.search(r"(?:^|\s)lane:\s+([^\s]+)", metadata)
        project_match = re.search(r"(?:^|\s)project:\s+(.+?)(?=\s{3}\S[^:]*:|$)", metadata)
        if not lane_match or not project_match:
            continue
        task_id = match.group(1)
        if task_id in found:
            raise ValueError(f"task store contains duplicate id {task_id}")
        found[task_id] = {
            "task": match.group(2).strip(),
            "lane": lane_match.group(1).strip(),
            "project": project_match.group(1).strip(),
        }
    return found


def parse_today_tasks(today_text: str, task_store_text: str, expected_date: str | None = None) -> dict:
    """Parse the frozen PT-8 dispatch and join stable IDs to canonical metadata."""
    lines = today_text.splitlines()
    header = _TODAY_HEADER_RE.fullmatch(lines[0] if lines else "")
    if not header:
        raise ValueError("TODAY content has no valid dated header")
    try:
        date.fromisoformat(header.group(1))
    except ValueError as exc:
        raise ValueError("TODAY header date is invalid") from exc
    if expected_date and header.group(1) != expected_date:
        raise ValueError(f"TODAY is stale: {header.group(1)}; expected {expected_date}")
    top_task_raw = [line for line in lines if line.startswith("top_task_id:")]
    calendar_raw = [line for line in lines if line.startswith("calendar_status:")]
    top_task = _TOP_TASK_RE.fullmatch(top_task_raw[0]) if len(top_task_raw) == 1 else None
    calendar_status = (
        _CALENDAR_STATUS_RE.fullmatch(calendar_raw[0]) if len(calendar_raw) == 1 else None
    )
    if not top_task:
        raise ValueError("TODAY must contain exactly one top_task_id")
    if not calendar_status:
        raise ValueError("TODAY must contain exactly one calendar_status")

    canonical = _task_store_index(task_store_text)
    current_block = ""
    current_lane = ""
    tasks = []
    seen = set()
    for line in lines:
        block = _TODAY_BLOCK_RE.fullmatch(line)
        if block:
            current_block, current_lane = block.group(1).strip(), block.group(2)
            if current_lane not in WORK_LANES:
                raise ValueError(f"TODAY contains unknown lane {current_lane}")
            continue
        if line.startswith("## "):
            current_block, current_lane = "", ""
            continue
        task = _TODAY_TASK_RE.fullmatch(line)
        if task:
            task_id, label = task.group(1), task.group(2).strip()
            if not current_lane:
                raise ValueError(f"TODAY task {task_id} is outside a lane block")
            if task_id in seen:
                raise ValueError(f"TODAY dispatches {task_id} more than once")
            meta = canonical.get(task_id)
            if not meta:
                raise ValueError(f"TODAY references unknown task id {task_id}")
            if meta["lane"] != current_lane:
                raise ValueError(f"TODAY lane disagrees with task store for {task_id}")
            seen.add(task_id)
            tasks.append({
                "id": task_id,
                "task": label,
                "lane": current_lane,
                "project": meta["project"],
                "block": current_block,
                "src": "TODAY.md",
            })
        elif line.startswith("- [ ]"):
            raise ValueError("TODAY contains a checkbox without a stable task id")
    if not tasks:
        raise ValueError("TODAY contains no dispatched tasks")
    if top_task.group(1) not in seen:
        raise ValueError("TODAY top_task_id is not dispatched")
    return {"date": header.group(1), "tasks": tasks}


def _bounded_number(value, name: str, minimum: float, maximum: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{name} must be numeric")
    number = float(value)
    if not minimum <= number <= maximum:
        raise ValueError(f"{name} is outside its allowed range")
    return number


def _bounded_integer(value, name: str, minimum: int, maximum: int) -> int:
    number = _bounded_number(value, name, minimum, maximum)
    if not number.is_integer():
        raise ValueError(f"{name} must be an integer")
    return int(number)


def validate_worklog_record(raw: dict) -> dict:
    """Return a JSON-safe validated Worklog row or raise before any file mutation."""
    if not isinstance(raw, dict):
        raise ValueError("Worklog record must be an object")
    record = dict(raw)
    for field in ("id", "kind", "status", "ts_start", "ts_end", "task", "lane", "project", "src"):
        value = record.get(field)
        if not isinstance(value, str) or not value.strip() or len(value) > 500:
            raise ValueError(f"invalid Worklog field {field}")
        record[field] = value.strip()
    if not re.fullmatch(r"wl_[A-Za-z0-9_-]{1,100}", record["id"]):
        raise ValueError("invalid Worklog id")
    if record["kind"] not in {"pomodoro", "manual"}:
        raise ValueError("invalid Worklog kind")
    if record["status"] not in {"completed", "abandoned"}:
        raise ValueError("invalid Worklog status")
    if record["lane"] not in WORK_LANES:
        raise ValueError("invalid Worklog lane")
    timestamps = {}
    for field in ("ts_start", "ts_end"):
        try:
            timestamps[field] = datetime.fromisoformat(record[field].replace("Z", "+00:00"))
            if timestamps[field].tzinfo is None:
                raise ValueError(f"Worklog timestamp {field} must include a timezone")
        except ValueError as exc:
            raise ValueError(f"invalid Worklog timestamp {field}") from exc
    if timestamps["ts_end"] < timestamps["ts_start"]:
        raise ValueError("Worklog end timestamp precedes its start")
    record["planned_min"] = _bounded_number(record.get("planned_min"), "planned_min", 1, 1440)
    record["actual_min"] = _bounded_number(record.get("actual_min"), "actual_min", 0, 1440)
    record["pauses"] = _bounded_integer(record.get("pauses"), "pauses", 0, 10000)
    record["focus"] = _bounded_integer(record.get("focus"), "focus", 1, 5)
    est = record.get("est_min")
    record["est_min"] = None if est in (None, "") else _bounded_number(est, "est_min", 1, 1440)
    task_id = record.get("task_id", "")
    if not isinstance(task_id, str) or (task_id and not re.fullmatch(r"T-\d{4}", task_id)):
        raise ValueError("invalid Worklog task_id")
    record["task_id"] = task_id
    output = record.get("output")
    if not isinstance(output, dict):
        raise ValueError("Worklog output must be an object")
    clean_output = {}
    for field in ("problems", "correct", "proofs", "pages", "cards_reviewed"):
        clean_output[field] = _bounded_integer(output.get(field, 0), field, 0, 1_000_000)
    note = output.get("note", "")
    if not isinstance(note, str) or len(note) > 2000:
        raise ValueError("invalid Worklog output note")
    clean_output["note"] = note
    topic = output.get("drill_topic", "")
    if not isinstance(topic, str) or len(topic) > 200:
        raise ValueError("invalid Worklog drill topic")
    clean_output["drill_topic"] = topic.strip()
    quant_ids = output.get("quant_session_ids", [])
    if (
        not isinstance(quant_ids, list)
        or len(quant_ids) > 100
        or any(
            not isinstance(item, str) or not re.fullmatch(r"qd_[A-Za-z0-9_-]{1,120}", item)
            for item in quant_ids
        )
    ):
        raise ValueError("invalid Worklog Quant session ids")
    if len(set(quant_ids)) != len(quant_ids):
        raise ValueError("duplicate Worklog Quant session ids")
    clean_output["quant_session_ids"] = quant_ids
    record["output"] = clean_output
    fields = (
        "id", "kind", "status", "ts_start", "ts_end", "planned_min", "actual_min",
        "pauses", "task_id", "task", "lane", "project", "src", "focus", "est_min", "output",
    )
    return {field: record[field] for field in fields}


def append_worklog_record(path: Path, raw: dict) -> bool:
    """Append a validated record once by id. True means added; False means already present."""
    record = validate_worklog_record(raw)
    target = Path(path)
    if target.suffix != ".jsonl":
        raise ValueError("Worklog export must target a .jsonl file")
    with _WORKLOG_LOCK:
        target.parent.mkdir(parents=True, exist_ok=True)
        encoded = json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n"
        with target.open("a+", encoding="utf-8") as handle:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
            try:
                handle.seek(0)
                for line in handle:
                    if not line.strip():
                        continue
                    try:
                        existing = json.loads(line)
                    except json.JSONDecodeError as exc:
                        raise ValueError("canonical Worklog JSONL is corrupt") from exc
                    if not isinstance(existing, dict) or not existing.get("id"):
                        raise ValueError("canonical Worklog JSONL contains an invalid row")
                    if existing["id"] == record["id"]:
                        return False
                handle.seek(0, os.SEEK_END)
                handle.write(encoded)
                handle.flush()
                os.fsync(handle.fileno())
            finally:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
        return True


def _latex_escape(s: str) -> str:
    """Escape LaTeX specials so a user note can't break compilation or inject commands."""
    repl = {
        "\\": r"\textbackslash{}", "&": r"\&", "%": r"\%", "$": r"\$",
        "#": r"\#", "_": r"\_", "{": r"\{", "}": r"\}",
        "~": r"\textasciitilde{}", "^": r"\textasciicircum{}",
    }
    return "".join(repl.get(c, c) for c in s if c == "\n" or ord(c) >= 32)


def _single_line(s: str) -> str:
    """Collapse every run of whitespace (CR, LF, tabs, Unicode line separators) to one space (C24-T5, F5).

    A theme name goes inside \\section{...}; a line break there ends the paragraph inside the
    macro argument and the refresher stops compiling."""
    return " ".join(s.split())


def _atomic_replace_text(path: str, text: str) -> None:
    """Write text to a temporary file beside the target, fsync it, then os.replace (C24-T5, F4).

    A reader sees the old file or the new one, never a truncated one, and a crash or full disk
    leaves the old file intact. A symlinked target is resolved so the link itself survives."""
    target = os.path.realpath(path)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(target), prefix=".studium-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        try:
            os.chmod(tmp, stat.S_IMODE(os.stat(target).st_mode))
        except OSError:
            pass
        os.replace(tmp, target)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


# One writer at a time: the read-modify-write of Quant_Themes.tex lost acknowledged stubs
# under concurrent POSTs (threat review F4).
_THEMES_LOCK = threading.Lock()


def _theme_stub(name: str, note: str, today: str) -> str:
    """A compilable section stub matching the doc's Theme structure."""
    body = _latex_escape(note) if note else r"\emph{To be completed.}"
    return (
        "\n% ===== Theme captured from Studium Quant Drill — " + today + " =====\n"
        "\\section{Theme --- " + _latex_escape(name) + "}\n\n"
        "\\textbf{Theme.} " + body + "\n\n"
        "\\begin{keybox}[Key tool]\n\\emph{To be filled in.}\n\\end{keybox}\n\n"
        "\\smallskip\n\\noindent\\textbf{Recognition cues.} \\emph{To be filled in.}\n\n"
    )

# Cap request bodies so an oversized upload can't exhaust memory (STU-1).
MAX_BODY_BYTES = 10 * 1024 * 1024  # 10 MB
# Opt-in escape hatch for users who deliberately run a model server on a LAN
# host (not loopback). Off by default — the proxy refuses private/link-local
# targets so it can't be aimed at cloud metadata (169.254.169.254) or internal
# services.
ALLOW_PRIVATE_PROXY = os.environ.get("STUDIUM_ALLOW_PRIVATE_PROXY") == "1"


def validate_target_url(url: str) -> None:
    """
    SSRF guard for user-supplied proxy targets (STU-1).

    Requires https except for loopback (where http is allowed for local model
    servers). Resolves the host and rejects any private / link-local / reserved
    / multicast address unless STUDIUM_ALLOW_PRIVATE_PROXY=1. Raises ValueError
    on anything disallowed.
    """
    parsed = urlparse(url)
    scheme = (parsed.scheme or "").lower()
    host = parsed.hostname
    if not host:
        raise ValueError("Invalid target URL")

    try:
        port = parsed.port or (443 if scheme == "https" else 80)
    except ValueError:
        raise ValueError("Invalid target URL port")

    try:
        infos = socket.getaddrinfo(host, port, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise ValueError("Could not resolve target host")
    ips = [ipaddress.ip_address(info[4][0]) for info in infos]
    if not ips:
        raise ValueError("Could not resolve target host")

    all_loopback = all(ip.is_loopback for ip in ips)

    if scheme == "http":
        if not all_loopback:
            raise ValueError("http:// is only allowed for localhost targets")
    elif scheme != "https":
        raise ValueError("Target URL must use https")

    if all_loopback:
        return  # local model server (e.g. Ollama) — explicitly allowed
    if ALLOW_PRIVATE_PROXY:
        return

    for ip in ips:
        if (ip.is_private or ip.is_loopback or ip.is_link_local
                or ip.is_reserved or ip.is_multicast or ip.is_unspecified):
            raise ValueError(
                "Target host resolves to a private/link-local address — blocked"
            )
KEYCHAIN_FIELDS = (
    "anthropicKey",
    "openaiKey",
    "googleKey",
    "openaiCompatibleKey",
)


def get_user() -> str:
    return os.environ.get("USER") or os.environ.get("USERNAME") or ""


def keychain_name(field: str) -> str:
    return f"{SERVICE}.{field}"


def run_security(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["security", *args], capture_output=True, text=True, check=False)


def keychain_get(field: str):
    user = get_user()
    if not user:
        return None
    result = run_security("find-generic-password", "-s", keychain_name(field), "-a", user, "-w")
    if result.returncode != 0:
        return None
    value = result.stdout.strip()
    return value or None


def keychain_set(field: str, value: str):
    user = get_user()
    if not user:
        raise RuntimeError("No user account available for Keychain access")
    result = run_security(
        "add-generic-password", "-s", keychain_name(field), "-a", user, "-w", value, "-U",
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "Failed to store secret in Keychain")


def keychain_delete(field: str):
    user = get_user()
    if not user:
        raise RuntimeError("No user account available for Keychain access")
    result = run_security("delete-generic-password", "-s", keychain_name(field), "-a", user)
    if result.returncode != 0 and "could not be found" not in result.stderr.lower():
        raise RuntimeError(result.stderr.strip() or "Failed to delete secret from Keychain")


class StudiumHandler(SimpleHTTPRequestHandler):
    # Static assets are served from the working directory (the source tree, or the
    # bundle's Resources/). Since 2026-08-30 that includes vendor/, which holds the
    # KaTeX and Atkinson Hyperlegible web fonts. mimetypes is not guaranteed to know
    # woff2 on every machine, and a font served as application/octet-stream is exactly
    # the kind of silent degradation C06-T3 exists to remove, so state it explicitly.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".woff2": "font/woff2",
        ".woff": "font/woff",
        ".ttf": "font/ttf",
        # PDF.js 6 (C21-T1): modules must be served as JavaScript or the browser refuses
        # them; Wasm as application/wasm or instantiateStreaming falls back (slower).
        ".mjs": "text/javascript",
        ".wasm": "application/wasm",
    }

    def log_message(self, format, *args):
        return

    # ── Security ─────────────────────────────────────────────────────────────

    def _check_origin(self) -> bool:
        """Require the canonical loopback Host and reject foreign browser origins.

        Same-origin browser GETs may omit Origin; POSTs carry ORIGIN. Host validation also
        closes the DNS-rebinding path where a hostile hostname resolves to 127.0.0.1.
        """
        host = self.headers.get("Host", "")
        if host != CANONICAL_HOST:
            self._send_json(403, {"error": "Forbidden: invalid Host header"})
            return False
        origin = self.headers.get("Origin", "")
        if origin and origin != ORIGIN:
            self._send_json(403, {"error": "Forbidden: cross-origin request rejected"})
            return False
        return True

    def _check_token(self) -> bool:
        """API routes need this launch's token cookie (C24-T3); static routes do not."""
        path = unquote(urlparse(self.path).path)
        if not path.startswith(API_PREFIXES):
            return True
        if cookie_token_valid(self.headers.get("Cookie", "")):
            return True
        self._send_json(403, {"error": "Forbidden: missing or wrong session token; reload the Studium page"})
        return False

    # ── Helpers ───────────────────────────────────────────────────────────────

    def _send_json(self, status_code: int, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # ── HTTP verbs ────────────────────────────────────────────────────────────

    def do_OPTIONS(self):
        # OPTIONS is only sent by browsers for cross-origin preflight checks.
        # All requests are same-origin, so we reject them.
        self.send_response(403)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):
        # Same guards as GET (audit F6): origin/host, no dot paths, API routes are not static files.
        if not self._check_origin():
            return
        path = unquote(urlparse(self.path).path)
        if any(seg.startswith(".") for seg in path.split("/") if seg):
            self.send_error(404)
            return
        if path.startswith(("/quant", "/gre", "/open", "/keychain", "/models", "/proxy", "/tasks", "/worklog", "/health")):
            self.send_error(405)
            return
        if not self._static_allowed(urlparse(self.path).path):
            self.send_error(404)
            return
        self._static = True
        self._mark_page(urlparse(self.path).path)
        return super().do_HEAD()

    def do_GET(self):
        if not self._check_origin():
            return
        if self.path == "/health":
            self._send_json(200, {"ok": True})
            return
        if not self._check_token():
            return
        if self.path == "/keychain/status":
            self._send_json(200, {"ok": True})
            return
        if self.path == "/keychain/keys":
            # Return booleans only — the proxy handles keys server-side; the page
            # only needs to know whether a key is saved, never the secret value.
            data = {field: keychain_get(field) is not None for field in KEYCHAIN_FIELDS}
            self._send_json(200, {"keys": data})
            return
        if self.path.startswith("/models/"):
            self._handle_models()
            return
        if urlparse(self.path).path == "/gre/context":
            self._handle_gre_context()
            return
        if urlparse(self.path).path == "/gre/resource":
            self._handle_gre_resource()
            return
        if self.path.startswith("/quant/problem-bank"):
            self._handle_quant_problem_bank()
            return
        if self.path == "/quant/themes":
            self._handle_quant_themes_get()
            return
        if self.path == "/tasks/today":
            self._handle_today_tasks()
            return
        if self.path in ("/open-tracker", "/open-historical-tracker"):
            self._send_json(405, {"error": "Use POST"})
            return
        raw_path = urlparse(self.path).path
        if not self._static_allowed(raw_path):
            self.send_error(404)  # not the app page or a vendored asset (C24-T4)
            return
        self._static = True
        self._mark_page(raw_path)
        return super().do_GET()

    def _static_allowed(self, raw_path: str) -> bool:
        """True only for the app page or a regular file inside vendor/ (C24-T4, F8).

        raw_path is the URL path as received (still percent-encoded). It is decoded once here,
        exactly as translate_path decodes it for serving, so the file checked is the file served
        (C24 audit A4: checking a twice-decoded path let /vendor/a%2520b.js pass on vendor/a b.js
        and then serve vendor/a%20b.js). Dot segments are refused first (.git, .claude, .cycle).
        The real path must stay inside the serving folder (page) or inside vendor/ (assets), so a
        symlink cannot lead out, and a directory is never a match, so nothing is ever listed.
        """
        path = unquote(raw_path)
        if "\\" in path or "\x00" in path or any(seg.startswith(".") for seg in path.split("/") if seg):
            return False
        root = os.path.realpath(self.directory)
        real = os.path.realpath(self.translate_path(raw_path))
        if path in APP_PAGES:
            return os.path.dirname(real) == root and os.path.isfile(real)
        if path.startswith("/" + STATIC_TREE + "/"):
            tree = os.path.join(root, STATIC_TREE)
            return real.startswith(tree + os.sep) and os.path.isfile(real)
        return False

    def list_directory(self, path):
        """Never list a directory (C24-T4, F8)."""
        self.send_error(404)
        return None

    def send_header(self, keyword, value):
        if keyword.lower() == "content-type":
            self._content_type = str(value)
        super().send_header(keyword, value)

    def _mark_page(self, raw_path: str):
        """The app page (200 or 304) carries this launch's token cookie (C24-T3)."""
        self._page = unquote(raw_path) in APP_PAGES and os.path.isfile(self.translate_path(raw_path))

    def end_headers(self):
        # Static files revalidate on every load (304 when unchanged). Without this the
        # browser picks its own freshness window from Last-Modified and keeps showing an
        # old build: Edge served a pre-cycle-07 studium.html for days (C14-T1).
        if getattr(self, "_static", False):
            self.send_header("Cache-Control", "no-cache")
            self._static = False
        if getattr(self, "_page", False):
            # No Secure attribute: the server is plain http on loopback.
            self.send_header("Set-Cookie", f"{TOKEN_COOKIE}={SESSION_TOKEN}; Path=/; HttpOnly; SameSite=Strict")
            self._page = False
        for name, value in SECURITY_HEADERS:
            self.send_header(name, value)
        if getattr(self, "_content_type", "").lower().startswith("text/html"):
            self.send_header("Content-Security-Policy", CONTENT_SECURITY_POLICY)
        self._content_type = ""
        super().end_headers()

    def _handle_today_tasks(self):
        """Return frozen TODAY dispatch bindings joined to canonical task metadata."""
        if not _configured_worklog_paths_valid():
            self._send_json(500, {"error": "Worklog task/metrics paths are outside configured roots"})
            return
        for path in (TODAY_PATH, TASK_STORE_PATH):
            if not path.exists() or not path.is_file():
                self._send_json(404, {"error": f"Task source not found: {path.name}"})
                return
            if path.stat().st_size > MAX_BODY_BYTES:
                self._send_json(413, {"error": f"Task source is too large: {path.name}"})
                return
        try:
            today_text = TODAY_PATH.read_text(encoding="utf-8")
            store_text = TASK_STORE_PATH.read_text(encoding="utf-8")
            payload = parse_today_tasks(
                today_text, store_text, expected_date=datetime.now().astimezone().date().isoformat()
            )
            self._send_json(200, {"ok": True, **payload})
        except (OSError, UnicodeError) as exc:
            self._send_json(500, {"error": str(exc)})
        except ValueError as exc:
            self._send_json(422, {"error": str(exc)})

    def _handle_gre_context(self):
        """Serve a bounded local topic excerpt; no external request or arbitrary path."""
        root = Path.home() / "Academics/Academic Work/Graduate School Meditation/GRE Math Subject"
        relative = "07 Refresher/tex/GRE_Refresher_Reference.tex"
        path = (root / relative).resolve()
        if not path.is_relative_to(root.resolve()):
            self._send_json(403, {"error": "GRE context outside study folder"})
            return
        topic = parse_qs(urlparse(self.path).query).get("topic", [""])[0]
        try:
            if path.stat().st_size > 200000:
                self._send_json(413, {"error": "GRE reference is too large"})
                return
            text = path.read_text(encoding="utf-8")
        except OSError:
            self._send_json(404, {"error": "GRE reference is unavailable"})
            return
        sections = list(re.finditer(r"\\subsection\*\{([^}]+)\}", text))
        for section in sections:
            if section[1].replace(r"\&", "&") != topic:
                continue
            following = re.search(r"\\(?:subsection|section)\*?\{", text[section.end():])
            end = section.end() + following.start() if following else len(text)
            excerpt = text[section.start():end].split(r"\end{multicols}")[0].strip()
            sources = [line for line in text.splitlines() if line.startswith(r"\item[")
                       and re.search(r"\b" + re.escape(line.split("]", 1)[0][6:]) + r"\b", excerpt)]
            if len(excerpt) > 16000:
                self._send_json(413, {"error": "GRE topic excerpt is too large"})
                return
            self._send_json(200, {"topic": topic, "source": relative,
                                  "reference": excerpt, "sources": "\n".join(sources)})
            return
        self._send_json(404, {"error": "Unknown GRE refresher topic"})

    def _handle_gre_resource(self):
        # Fixed public study-resource names only; reserved forms are never served here.
        root = Path.home() / "Academics/Academic Work/Graduate School Meditation/GRE Math Subject"
        resources = {
            "start": ("START_HERE.md", "text/plain; charset=utf-8"),
            "reference": ("07 Refresher/tex/GRE_Refresher_Reference.pdf", "application/pdf"),
            "notes": ("07 Refresher/tex/GRE_Refresher_Notes.pdf", "application/pdf"),
            "protocol": ("GRE_Endgame_Protocol_2026-10-16.pdf", "application/pdf"),
            "scoring": ("02 Released Forms/SCORING_TABLES.md", "text/plain; charset=utf-8"),
            "attempts": ("05 Logs/official_attempts.md", "text/plain; charset=utf-8"),
            "GR9768": ("02 Released Forms/GR9768_ETS_Practice_Book_archived-2005.pdf", "application/pdf"),
            "GR0568": ("02 Released Forms/GR0568_ETS_Practice_Book_archived-2008.pdf", "application/pdf"),
        }
        name = parse_qs(urlparse(self.path).query).get("name", [""])[0]
        resource = resources.get(name)
        if resource is None:
            self._send_json(404, {"error": "Unknown GRE resource"})
            return
        path = (root / resource[0]).resolve()
        if not path.is_relative_to(root.resolve()):
            self._send_json(403, {"error": "GRE resource outside study folder"})
            return
        try:
            body = path.read_bytes()
        except OSError:
            self._send_json(404, {"error": "GRE resource is unavailable on this device"})
            return
        self.send_response(200)
        self.send_header("Content-Type", resource[1])
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _handle_quant_problem_bank(self):
        """
        GET /quant/problem-bank?file=<name | sub/path | /abs/path | ~/path>

        Reads a JSON/JSONL/CSV problem bank chosen by the user. The resolved real
        path must be inside an allowed bank location (resolve_problem_bank), and it
        is returned as the bank's identity so different spellings refresh one bank.
        """
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        raw = (qs.get("file") or [QUANT_PROBLEM_BANK_DEFAULT])[0].strip()
        target, err = resolve_problem_bank(raw)
        if err:
            self._send_json(err[0], {"error": err[1]})
            return
        if os.path.getsize(target) > MAX_BODY_BYTES:
            self._send_json(413, {"error": "Problem-bank file is too large"})
            return

        try:
            with open(target, "r", encoding="utf-8-sig") as fh:
                text = fh.read()
            self._send_json(200, {
                "ok": True,
                "name": os.path.basename(target),
                "path": target,
                "text": text,
            })
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, {"error": str(exc)})

    def _handle_gre_exposure(self):
        """POST /gre/exposure — append a Studium GRE set's ETS exposure to 05 Logs/form_exposure.csv.

        Body: {"set_id": "qd_<ms>_<n>", "date": "YYYY-MM-DD", "form": "GR9768"|"GR0568",
        "items": [question numbers]}. Append-only and idempotent by set id: an existing row
        that names the set is never duplicated or rewritten."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        if length <= 0 or length > 20000:
            self._send_json(400, {"error": "Invalid exposure body"})
            return
        try:
            self.connection.settimeout(5)  # a short body must not hang the handler (audit F7)
            data = self.rfile.read(length)
            if len(data) != length:
                raise ValueError("short body")
            body = json.loads(data.decode("utf-8"))
        except (ValueError, UnicodeDecodeError, OSError):
            self._send_json(400, {"error": "Invalid JSON"})
            return
        if not isinstance(body, dict):
            self._send_json(400, {"error": "Exposure body must be an object"})
            return
        set_id, day, form, items = body.get("set_id"), body.get("date"), body.get("form"), body.get("items")
        if (not isinstance(set_id, str) or not re.fullmatch(r"qd_\d{10,16}_\d{1,7}", set_id)
                or not isinstance(day, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day)
                or form not in GRE_EXPOSURE_FORMS
                or not isinstance(items, list) or not 0 < len(items) <= 66
                or any(type(q) is not int or not 1 <= q <= 66 for q in items)
                or len(set(items)) != len(items)):
            self._send_json(422, {"error": "Invalid exposure record"})
            return
        try:
            datetime.strptime(day, "%Y-%m-%d")
        except ValueError:
            self._send_json(422, {"error": "Invalid exposure date"})
            return
        note = "Studium set " + set_id + ": Q" + " Q".join(str(q) for q in sorted(items))
        path = GRE_EXPOSURE_LOG
        if not os.path.isfile(path):
            self._send_json(404, {"error": "form_exposure.csv not found"})
            return
        try:
            with open(path, "r+", encoding="utf-8", newline="") as fh:
                fcntl.flock(fh, fcntl.LOCK_EX)
                text = fh.read()
                if not text.startswith("date,form,kind,notes"):
                    self._send_json(409, {"error": "Unexpected form_exposure.csv header"})
                    return
                # Idempotent per (set, form): one set can expose both drill forms (audit F1).
                prefix = "Studium set " + set_id + ":"
                if any(len(r) >= 4 and r[1] == form and r[3].startswith(prefix)
                       for r in csv.reader(text.splitlines()[1:])):
                    self._send_json(200, {"ok": True, "duplicate": True})
                    return
                if text and not text.endswith("\n"):
                    fh.write("\n")
                csv.writer(fh, lineterminator="\n").writerow([day, form, "partial-practice", note])
                fh.flush()
                os.fsync(fh.fileno())
            self._send_json(200, {"ok": True, "duplicate": False})
        except OSError as exc:
            self._send_json(500, {"error": str(exc)})

    def _handle_quant_themes_get(self):
        """GET /quant/themes — return the theme refresher's text so the drill can
        tell which themes are already written up. Missing file is not an error."""
        path = QUANT_THEMES_PATH
        if not os.path.exists(path) or not os.path.isfile(path):
            self._send_json(200, {"ok": True, "exists": False, "path": path, "text": ""})
            return
        if os.path.getsize(path) > MAX_BODY_BYTES:
            self._send_json(413, {"error": "Themes file is too large"})
            return
        try:
            with open(path, "r", encoding="utf-8") as fh:
                text = fh.read()
            self._send_json(200, {"ok": True, "exists": True, "path": path, "text": text})
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, {"error": str(exc)})

    def _handle_quant_themes_post(self):
        """POST /quant/themes {name, note} — insert a theme stub before
        \\end{document}. Only the name/note text is user-supplied (escaped); the
        file path is server-owned."""
        import datetime
        raw = self._read_body_capped()
        if raw is None:
            return  # 413 already sent
        payload = self._json_object(raw)
        if payload is None:
            return  # 400 already sent
        name, note = payload.get("name"), payload.get("note")
        if not all(v is None or isinstance(v, str) for v in (name, note)):
            self._send_json(400, {"error": "Theme name and note must be strings"})
            return
        try:  # C24 audit B3: a lone surrogate ("\ud800") cannot be written as UTF-8
            (name or "").encode("utf-8")
            (note or "").encode("utf-8")
        except UnicodeEncodeError:
            self._send_json(400, {"error": "Theme name and note must be valid Unicode text"})
            return
        name = _single_line(name or "")
        note = (note or "").strip()
        if not name:
            self._send_json(400, {"error": "Missing theme name"})
            return
        if len(name) > 120 or len(note) > 1000:
            self._send_json(400, {"error": "Theme name or note too long"})
            return

        with _THEMES_LOCK:
            self._insert_theme(name, note, datetime.date.today().isoformat())

    def _insert_theme(self, name: str, note: str, today: str):
        """Read, check and atomically rewrite the themes file; the caller holds _THEMES_LOCK."""
        path = QUANT_THEMES_PATH
        if not os.path.exists(path) or not os.path.isfile(path):
            self._send_json(404, {"error": "Themes file not found", "path": path})
            return
        try:
            with open(path, "r", encoding="utf-8") as fh:
                text = fh.read()
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, {"error": str(exc)})
            return

        # Already written up (full-phrase match, same rule the client uses).
        if name.lower() in text.lower():
            self._send_json(200, {"ok": True, "added": False, "reason": "already present"})
            return

        marker = "\\end{document}"
        idx = text.rfind(marker)
        if idx < 0:
            self._send_json(422, {"error": "Themes file has no \\end{document} to insert before"})
            return
        stub = _theme_stub(name, note, today)
        new_text = text[:idx] + stub + text[idx:]
        try:
            _atomic_replace_text(path, new_text)
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, {"error": str(exc)})
            return
        self._send_json(200, {"ok": True, "added": True, "path": path})

    def do_POST(self):
        if not self._check_origin():
            return

        if self.path == "/health":
            self._send_json(200, {"ok": True})
            return
        if not self._check_token():
            return

        if self.path.startswith("/proxy/"):
            self._handle_proxy()
            return

        if self.path == "/quant/themes":
            self._handle_quant_themes_post()
            return

        if self.path == "/worklog/export":
            self._handle_worklog_export()
            return

        if self.path == "/gre/exposure":
            self._handle_gre_exposure()
            return

        if self.path == "/open-tracker":
            # Compatibility route: the primary action now opens canonical weekly metrics.
            # POST-only since 2026-10-30, so a cross-site GET (an <img>) cannot open files.
            try:
                target = metrics_open_target()
                subprocess.Popen(["open", str(target)])  # macOS; fixed path, no shell
                self._send_json(200, {"ok": True, "kind": "canonical-metrics", "path": str(target)})
            except FileNotFoundError as exc:
                self._send_json(404, {"error": str(exc), "path": str(METRICS_ROOT)})
            except (OSError, ValueError) as exc:
                self._send_json(500, {"error": str(exc)})
            return
        if self.path == "/open-historical-tracker":
            if not os.path.isfile(TRACKER_PATH):
                self._send_json(404, {"error": "historical tracker not found", "path": TRACKER_PATH})
                return
            try:
                subprocess.Popen(["open", TRACKER_PATH])  # macOS; fixed path, no shell
                self._send_json(200, {"ok": True, "kind": "historical-xlsx", "path": TRACKER_PATH})
            except Exception as e:  # noqa: BLE001
                self._send_json(500, {"error": str(e)})
            return

        if not self.path.startswith("/keychain/"):
            self.send_error(404)
            return

        field = self.path.split("/", 2)[-1]
        if field not in KEYCHAIN_FIELDS:
            self._send_json(400, {"error": "Unknown key field"})
            return

        raw = self._read_body_capped()
        if raw is None:
            return  # 413 already sent
        payload = self._json_object(raw)
        if payload is None:
            return  # 400 already sent

        value = payload.get("value", "")
        if value is None:
            value = ""
        if not isinstance(value, str):
            self._send_json(400, {"error": "value must be a string"})
            return

        try:
            if value == "":
                keychain_delete(field)
            else:
                keychain_set(field, value)
            self._send_json(200, {"ok": True})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def _handle_worklog_export(self):
        """Validate and durably append one Worklog row, idempotently by session id."""
        if not _configured_worklog_paths_valid():
            self._send_json(500, {"error": "Worklog task/metrics paths are outside configured roots"})
            return
        raw = self._read_body_capped()
        if raw is None:
            return
        payload = self._json_object(raw)  # C24 audit B2: deep nesting or a non-object is a 400
        if payload is None:
            return
        try:
            added = append_worklog_record(WORKLOG_PATH, payload)
            self._send_json(200, {"ok": True, "added": added, "id": payload.get("id")})
        except ValueError as exc:
            self._send_json(422, {"error": str(exc)})
        except OSError as exc:
            self._send_json(500, {"error": str(exc)})

    # ── Model-list proxy ──────────────────────────────────────────────────────

    def _handle_models(self):
        """GET /models/<provider> — returns list of valid model IDs for the provider."""
        parts = self.path.split("/", 2)
        if len(parts) < 3 or not parts[2]:
            self._send_json(400, {"error": "Bad /models/<provider> path"})
            return
        provider = parts[2]
        try:
            if provider == "anthropic":
                key = keychain_get("anthropicKey")
                if not key:
                    self._send_json(401, {"error": "No Anthropic key configured"})
                    return
                url = "https://api.anthropic.com/v1/models"
                req_headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}
            elif provider == "openai":
                key = keychain_get("openaiKey")
                if not key:
                    self._send_json(401, {"error": "No OpenAI key configured"})
                    return
                url = "https://api.openai.com/v1/models"
                req_headers = {"Authorization": f"Bearer {key}"}
            elif provider == "google":
                key = keychain_get("googleKey")
                if not key:
                    self._send_json(401, {"error": "No Google key configured"})
                    return
                url = f"https://generativelanguage.googleapis.com/v1beta/models?key={key}"
                req_headers = {}
            else:
                self._send_json(400, {"error": f"Unknown provider: {provider!r}"})
                return

            parsed = urlparse(url)
            is_https = parsed.scheme == "https"
            ctx = ssl.create_default_context() if is_https else None
            ConnClass = http.client.HTTPSConnection if is_https else http.client.HTTPConnection
            conn = ConnClass(parsed.netloc, context=ctx, timeout=15)
            path = parsed.path + (f"?{parsed.query}" if parsed.query else "")
            conn.request("GET", path, headers=req_headers)
            resp = conn.getresponse()
            body = resp.read()
            conn.close()
            if not 200 <= resp.status < 300:
                self._send_json(502, {
                    "error": f"Provider model list returned HTTP {resp.status}"
                })
                return
            data = json.loads(body)
            if provider == "google":
                ids = [m["name"].split("/")[-1] for m in data.get("models", []) if "name" in m]
            else:
                ids = [m["id"] for m in data.get("data", []) if "id" in m]
            self._send_json(200, {"models": ids, "complete": not bool(data.get("has_more") or data.get("nextPageToken"))})
        except Exception as exc:
            self._send_json(502, {"error": str(exc)})

    # ── AI proxy ──────────────────────────────────────────────────────────────

    def _read_body_capped(self):
        """
        Read the request body, rejecting anything over MAX_BODY_BYTES with 413
        (STU-1). Returns the bytes, or None if a 413 was already sent.
        """
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"error": "Invalid Content-Length"})
            return None
        if length < 0 or length > MAX_BODY_BYTES:
            self._send_json(413, {"error": "Request body too large"})
            return None
        return self.rfile.read(length)

    def _json_object(self, raw: bytes):
        """Parse a request body that must be a JSON object; on anything else send 400 and return None.

        A list, a string, invalid UTF-8 or pathologically nested JSON used to raise inside the
        handler and drop the connection with no reply (threat review F6)."""
        try:
            payload = json.loads(raw or b"{}")
        except (ValueError, RecursionError):  # JSONDecodeError and UnicodeDecodeError are ValueErrors
            self._send_json(400, {"error": "Invalid JSON"})
            return None
        if not isinstance(payload, dict):
            self._send_json(400, {"error": "Request body must be a JSON object"})
            return None
        return payload

    def _handle_proxy(self):
        parts = self.path.split("/", 2)
        if len(parts) < 3 or not parts[2]:
            self._send_json(400, {"error": "Bad proxy path — use /proxy/<provider>"})
            return
        provider = parts[2]

        raw_body = self._read_body_capped()
        if raw_body is None:
            return  # 413 already sent
        payload = self._json_object(raw_body)
        if payload is None:
            return  # 400 already sent

        try:
            target_url, target_headers, fwd_body = self._build_target(provider, payload)
        except LookupError as exc:
            self._send_json(401, {"error": str(exc)})
            return
        except (ValueError, KeyError) as exc:
            self._send_json(400, {"error": str(exc)})
            return

        self._forward(target_url, target_headers, fwd_body)

    def _build_target(self, provider, payload):
        """Return (target_url, headers_dict, encoded_body) for the upstream call."""

        if provider == "anthropic":
            key = keychain_get("anthropicKey")
            if not key:
                raise LookupError("No Anthropic API key configured — add it in Settings")
            url = "https://api.anthropic.com/v1/messages"
            headers = {
                "Content-Type": "application/json",
                "x-api-key": key,
                "anthropic-version": "2023-06-01",
                "anthropic-beta": "prompt-caching-2024-07-31",
            }
            return url, headers, json.dumps(payload).encode()

        if provider == "openai":
            key = keychain_get("openaiKey")
            if not key:
                raise LookupError("No OpenAI API key configured — add it in Settings")
            url = "https://api.openai.com/v1/chat/completions"
            headers = {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {key}",
            }
            return url, headers, json.dumps(payload).encode()

        if provider == "google":
            key = keychain_get("googleKey")
            if not key:
                raise LookupError("No Google API key configured — add it in Settings")
            model_id = payload.pop("_model", "")
            if not isinstance(model_id, str):
                raise ValueError("_model must be a string")
            if not model_id:
                raise ValueError("Missing _model field for Google provider")
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{model_id}:generateContent?key={key}"
            )
            return url, {"Content-Type": "application/json"}, json.dumps(payload).encode()

        if provider == "openai-compatible":
            key = keychain_get("openaiCompatibleKey")
            base_url = payload.pop("_base_url", "")
            if not isinstance(base_url, str):
                raise ValueError("_base_url must be a string")
            base_url = base_url.rstrip("/")
            if not base_url:
                raise ValueError("Missing _base_url in request body for openai-compatible provider")
            if not base_url.endswith("/chat/completions"):
                base_url += "/chat/completions"
            validate_target_url(base_url)  # SSRF guard (STU-1)
            headers = {"Content-Type": "application/json"}
            if key:
                headers["Authorization"] = f"Bearer {key}"
            return base_url, headers, json.dumps(payload).encode()

        raise ValueError(f"Unknown provider: {provider!r}")

    def _forward(self, target_url, target_headers, fwd_body):
        """Forward fwd_body to target_url; stream SSE, buffer JSON responses."""
        parsed = urlparse(target_url)
        is_https = parsed.scheme == "https"
        host = parsed.netloc
        path = parsed.path + ("?" + parsed.query if parsed.query else "")

        ctx = ssl.create_default_context() if is_https else None
        ConnClass = http.client.HTTPSConnection if is_https else http.client.HTTPConnection

        headers_sent = False
        conn = None
        try:
            conn = ConnClass(host, context=ctx, timeout=120)
            conn.request("POST", path, body=fwd_body, headers=target_headers)
            resp = conn.getresponse()

            status = resp.status
            content_type = resp.getheader("Content-Type", "application/json")
            is_sse = "text/event-stream" in content_type

            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Cache-Control", "no-store")

            if is_sse:
                # HTTP chunked encoding lets the browser receive SSE events as they arrive.
                self.send_header("Transfer-Encoding", "chunked")
                self.end_headers()
                headers_sent = True
                while True:
                    chunk = resp.read(4096)
                    if not chunk:
                        self.wfile.write(b"0\r\n\r\n")
                        self.wfile.flush()
                        break
                    size_hex = format(len(chunk), "x").encode()
                    self.wfile.write(size_hex + b"\r\n" + chunk + b"\r\n")
                    self.wfile.flush()
            else:
                body = resp.read()
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                headers_sent = True
                self.wfile.write(body)
                self.wfile.flush()

        except Exception as exc:
            if not headers_sent:
                try:
                    err = json.dumps({"error": str(exc)}).encode()
                    self.send_response(502)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(err)))
                    self.end_headers()
                    self.wfile.write(err)
                except Exception:
                    pass
            else:
                self.close_connection = True  # mid-stream error; close the TCP connection
        finally:
            if conn:
                try:
                    conn.close()
                except Exception:
                    pass


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    httpd = ThreadingHTTPServer((HOST, PORT), StudiumHandler)
    print(f"Serving Studium on http://{HOST}:{PORT}/", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
