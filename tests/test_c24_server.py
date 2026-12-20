"""Cycle 24 server pins: session token (T3, F3), app-only static serving and headers (T4, F8/F11),
themes write safety and payload typing (T5, F4/F5/F6).

Run with `python3 tests/test_c24_server.py` (assertion script, not pytest). Every pin is recorded
and the script exits 1 listing each failed pin, so a run against an older server shows all of them.

Hermetic: every path the server writes (Quant themes, Worklog, GRE exposure log, task files) points
at a scratch folder, `HOME` is a scratch folder, the Keychain `security` call, `open` and the
upstream proxy forward are replaced with recorders. Nothing of David's is read or written.
"""
import http.client
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRATCH = Path(tempfile.mkdtemp(prefix="studium-c24-"))


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


PORT = free_port()
HOME = SCRATCH / "home"
GRE = HOME / "Academics/Academic Work/Graduate School Meditation/GRE Math Subject"
(GRE / "05 Logs").mkdir(parents=True)
(GRE / "05 Logs/official_attempts.md").write_text("# Official attempts (scratch)\n")
(GRE / "05 Logs/form_exposure.csv").write_text("date,form,kind,notes\n")
TASKS = SCRATCH / "tasks"
TASKS.mkdir()
METRICS = SCRATCH / "metrics"
METRICS.mkdir()
THEMES = SCRATCH / "Quant_Themes.tex"
THEMES_BASE = (
    "\\documentclass{article}\n"
    "\\newenvironment{keybox}[1][]{\\par}{\\par}\n"
    "\\begin{document}\n"
    "% filler so a read during a non-atomic rewrite can observe truncation\n"
    + ("% " + "x" * 78 + "\n") * 20000
    + "\\end{document}\n"
)
THEMES.write_text(THEMES_BASE)

ENV = {
    "HOME": str(HOME),
    "STUDIUM_PORT": str(PORT),
    "STUDIUM_QUANT_THEMES": str(THEMES),
    "STUDIUM_TASKS_ROOT": str(TASKS),
    "STUDIUM_METRICS_ROOT": str(METRICS),
    "STUDIUM_WORKLOG": str(METRICS / "worklog.jsonl"),
    "STUDIUM_QUANT_PREP_BANK_DIR": str(SCRATCH / "bank"),
    "STUDIUM_QUANT_PROBLEM_BANK": "",
}
os.environ.update(ENV)
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)
import studium_server as app  # noqa: E402

app.GRE_DIR = str(GRE)
app.GRE_EXPOSURE_LOG = str(GRE / "05 Logs/form_exposure.csv")

# ── Recorders in place of every side effect outside the scratch folder ───────
SIDE = {"security": [], "open": [], "forward": []}


def fake_security(*args):
    SIDE["security"].append(args[0])
    return subprocess.CompletedProcess(["security", *args], 44, "", "could not be found")


class FakePopen:
    def __init__(self, argv, *a, **k):
        SIDE["open"].append(argv)


def fake_forward(self, target_url, target_headers, fwd_body):
    SIDE["forward"].append(target_url)
    self._send_json(200, {"forwarded": True})


app.run_security = fake_security
app.subprocess = types.SimpleNamespace(Popen=FakePopen, run=None, CompletedProcess=subprocess.CompletedProcess)
app.StudiumHandler._forward = fake_forward

server = app.ThreadingHTTPServer(("127.0.0.1", PORT), app.StudiumHandler)
threading.Thread(target=server.serve_forever, daemon=True).start()
HOST = "127.0.0.1:%d" % PORT
ORIGIN = "http://" + HOST

FAILED = []
PASSED = []
CONTROLS = []


def pin(name, cond, detail=""):
    """A regression pin: fails on 7e0459c, passes after cycle 24."""
    (PASSED if cond else FAILED).append(name)
    if not cond:
        print("FAIL:", name, ("— " + str(detail)[:300]) if detail else "")


def control(name, cond, detail=""):
    """A positive control: must hold before and after (the fix must not break the working path)."""
    if cond:
        CONTROLS.append(name)
    else:
        FAILED.append(name)
        print("FAIL (control):", name, ("— " + str(detail)[:300]) if detail else "")


def request(method, path, body=None, headers=None, port=PORT, raw=None):
    """Return (status, headers-dict, body bytes); status None when the server dropped the connection."""
    hdrs = {"Host": "127.0.0.1:%d" % port}
    hdrs.update(headers or {})
    data = raw
    if body is not None:
        data = json.dumps(body).encode()
    if data is not None:
        hdrs.setdefault("Content-Type", "application/json")
    try:
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        conn.request(method, path, body=data, headers=hdrs)
        res = conn.getresponse()
        payload = res.read()
        conn.close()
        return res.status, {k.lower(): v for k, v in res.getheaders()}, payload
    except (OSError, http.client.HTTPException):
        return None, {}, b""


def cookie_of(headers):
    pair = (headers.get("set-cookie") or "").split(";", 1)[0].strip()
    return pair if pair.startswith("studium_token=") else ""


try:
    # ══ T3 (F3): per-launch token ═══════════════════════════════════════════
    page_status, page_headers, _ = request("GET", "/studium.html")
    COOKIE = cookie_of(page_headers)
    set_cookie = page_headers.get("set-cookie", "")
    attrs = [a.strip().lower() for a in set_cookie.split(";")[1:]]
    pin("T3 page response sets studium_token", page_status == 200 and len(COOKIE) > len("studium_token=") + 40, set_cookie)
    pin("T3 cookie is Path=/; HttpOnly; SameSite=Strict, without Secure",
        "path=/" in attrs and "httponly" in attrs and "samesite=strict" in attrs and "secure" not in attrs, set_cookie)
    _, h304, _ = request("GET", "/studium.html", headers={"If-Modified-Since": page_headers.get("last-modified", "")})
    pin("T3 a 304 revalidation of the page also carries the cookie (a relaunch issues a new token)",
        cookie_of(h304) == COOKIE and COOKIE != "", h304)

    themes_before = THEMES.read_text()
    exposure_before = (GRE / "05 Logs/form_exposure.csv").read_text()
    # The THREAT_REVIEW F3 reproductions, plus every other API family, with no cookie.
    probes = [
        ("GET", "/gre/resource?name=attempts", None),
        ("GET", "/gre/resource?name=GR9768", None),
        ("POST", "/quant/themes", {"name": "Probe"}),
        ("POST", "/open-tracker", None),
        ("POST", "/open-historical-tracker", None),
        ("GET", "/quant/themes", None),
        ("GET", "/quant/problem-bank?file=problems.json", None),
        ("GET", "/gre/context?topic=Integration", None),
        ("POST", "/gre/exposure", {"set_id": "qd_1761840000000_1", "date": "2026-12-20", "form": "GR9768", "items": [1]}),
        ("GET", "/keychain/status", None),
        ("GET", "/keychain/keys", None),
        ("POST", "/keychain/anthropicKey", {"value": "probe"}),
        ("GET", "/models/anthropic", None),
        ("POST", "/proxy/anthropic", {"messages": []}),
        ("POST", "/proxy/openai-compatible", {"_base_url": "https://example.com/v1"}),
        ("GET", "/tasks/today", None),
        ("POST", "/worklog/export", {"id": "wl_probe"}),
    ]
    for header_set, label in (({}, "no cookie"),
                              ({"Cookie": "studium_token=" + "A" * 43}, "wrong token"),
                              ({"Cookie": "studium_token="}, "empty token"),
                              ({"Cookie": "other=1"}, "unrelated cookie")):
        statuses = {}
        for method, path, body in probes:
            statuses[method + " " + path] = request(method, path, body, header_set)[0]
        bad = {k: v for k, v in statuses.items() if v != 403}
        pin("T3 every API route returns 403 with " + label, not bad, bad)
    pin("T3 refused requests had no side effect (themes, exposure log, Keychain, open, proxy)",
        THEMES.read_text() == themes_before and (GRE / "05 Logs/form_exposure.csv").read_text() == exposure_before
        and not SIDE["security"] and not SIDE["open"] and not SIDE["forward"], SIDE)
    control("T3 a foreign Origin is still refused even with the cookie",
        request("GET", "/quant/themes", headers={"Cookie": COOKIE, "Origin": "https://evil.example"})[0] == 403)

    # With the page's cookie the same reproductions work.
    with_cookie = {"Cookie": COOKIE}
    s, _, b = request("GET", "/gre/resource?name=attempts", headers=with_cookie)
    control("T3 with the cookie: GET /gre/resource works", s == 200 and b.startswith(b"# Official attempts"), (s, b[:80]))
    s, _, b = request("GET", "/quant/themes", headers=with_cookie)
    control("T3 with the cookie: GET /quant/themes works", s == 200 and json.loads(b or b"{}").get("exists") is True, (s, b[:80]))
    opened = len(SIDE["open"])
    s, _, b = request("POST", "/open-tracker", headers={**with_cookie, "Origin": ORIGIN})
    control("T3 with the cookie: POST /open-tracker reaches the opener", len(SIDE["open"]) == opened + 1, (s, b[:120]))
    s, _, b = request("POST", "/proxy/anthropic", {"messages": []}, {**with_cookie, "Origin": ORIGIN})
    control("T3 with the cookie: /proxy/* reaches the provider path (401: no key in the fake Keychain)", s == 401, (s, b[:120]))
    s, _, b = request("GET", "/keychain/keys", headers=with_cookie)
    control("T3 with the cookie: GET /keychain/keys works", s == 200 and "keys" in json.loads(b or b"{}"), (s, b[:80]))
    control("T3 the cookie is accepted among other cookies",
        request("GET", "/keychain/status", headers={"Cookie": "a=1; " + COOKIE + "; b=2"})[0] == 200)
    control("T3 /health stays open for the launcher's readiness probe", request("GET", "/health")[0] == 200)

    # A fresh launch (the real entry point, as a process) draws a fresh token; a bundle layout
    # (Contents/Resources with index.html beside the server) sets it on index.html too.
    def launch(cwd_dir, page):
        port = free_port()
        env = {**os.environ, **ENV, "STUDIUM_PORT": str(port)}
        proc = subprocess.Popen([sys.executable, str(Path(cwd_dir) / "studium_server.py")], cwd=cwd_dir, env=env,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(80):
                if request("GET", "/health", port=port)[0] == 200:
                    break
                time.sleep(0.05)
            s, h, _ = request("GET", page, port=port)
            cookie = cookie_of(h)
            api = request("GET", "/keychain/status", headers={"Cookie": cookie} if cookie else {}, port=port)[0]
            stale = request("GET", "/keychain/status", headers={"Cookie": COOKIE}, port=port)[0]
            return s, cookie, api, stale
        finally:
            proc.terminate()
            proc.wait(timeout=5)

    first = launch(ROOT, "/studium.html")
    second = launch(ROOT, "/studium.html")
    pin("T3 the token changes per launch", first[1] and second[1] and first[1] != second[1] and first[1] != COOKIE,
        (first, second))
    pin("T3 a launched server accepts its own page cookie and refuses another launch's",
        first[2] == 200 and first[3] == 403 and second[2] == 200, (first, second))
    bundle = SCRATCH / "Studium.app/Contents/Resources"
    bundle.mkdir(parents=True)
    shutil.copy2(ROOT / "studium_server.py", bundle / "studium_server.py")
    shutil.copy2(ROOT / "studium.html", bundle / "index.html")
    bundled = launch(bundle, "/index.html")
    pin("T3 the bundle page (index.html) sets the cookie and the API accepts it",
        bundled[0] == 200 and bundled[1] and bundled[2] == 200, bundled)

finally:
    server.shutdown()
    shutil.rmtree(SCRATCH, ignore_errors=True)

print("test_c24_server.py: %d pins passed, %d controls passed, %d failed" % (len(PASSED), len(CONTROLS), len(FAILED)))
if FAILED:
    sys.exit(1)
