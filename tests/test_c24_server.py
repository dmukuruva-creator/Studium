"""Cycle 24 server pins: session token (T3, F3), app-only static serving and headers (T4, F8/F11),
themes write safety and payload typing (T5, F4/F5/F6). The "C24 audit" pins (A4, B1, B2, B3) were
added by the cycle 24 audit fixes and fail on 70b40b0.

Run with `python3 tests/test_c24_server.py` (assertion script, not pytest). Every pin is recorded
and the script exits 1 listing each failed pin, so a run against an older server shows all of them.

Hermetic: every path the server writes (Quant themes, Worklog, GRE exposure log, task files) points
at a scratch folder, `HOME` is a scratch folder, the Keychain `security` call, `open` and the
upstream proxy forward are replaced with recorders. Nothing of David's is read or written.
"""
import http.client
import json
import os
import re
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

class PinServer(app.ThreadingHTTPServer):
    # The production backlog is the stdlib default of 5 (threat review F9, deferred to BACKLOG): eleven
    # simultaneous connects can be reset before the handler runs. The F4 pins test the themes
    # write path, not the backlog, so the test server takes a deeper queue.
    request_queue_size = 64


server = PinServer(("127.0.0.1", PORT), app.StudiumHandler)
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

    # ══ T4 (F8, F11): serve only the app, with headers ══════════════════════
    not_app = ["/", "/TASK.md", "/HANDOFF.md", "/README.md", "/GOALS.md", "/CLAUDE.md", "/studium_server.py",
               "/studium_launcher.sh", "/install_studium.sh", "/worklog_week.py", "/tests/", "/tests/lint.js",
               "/tests/test_c24_server.py", "/docs/", "/vendor/", "/vendor/katex/", "/vendor/pdfjs/wasm/",
               "/Studium.app/", "/Studium.app/Contents/Resources/index.html", "/Studium.app/Contents/Info.plist",
               "/studium.html/", "/%73tudium_server.py", "/vendor/../studium_server.py", "/vendor/%2e%2e/TASK.md"]
    served = {p: request("GET", p, headers={"Cookie": COOKIE})[0] for p in not_app}
    pin("T4 everything outside the app page and vendor/ returns 404 (GET)", all(v == 404 for v in served.values()),
        {k: v for k, v in served.items() if v != 404})
    heads = {p: request("HEAD", p)[0] for p in ("/", "/studium_server.py", "/tests/", "/vendor/", "/README.md")}
    pin("T4 the same paths return 404 to HEAD", all(v == 404 for v in heads.values()), heads)
    _, _, root_body = request("GET", "/")
    pin("T4 no directory listing at / or /vendor/",
        b"Directory listing" not in root_body and b"Directory listing" not in request("GET", "/vendor/")[2], root_body[:120])
    for dot in ("/.git/config", "/%2Egit/config", "/.cycle/STATE.md", "/vendor/.hidden"):
        control("T4 dot-segment path still refused: " + dot, request("GET", dot)[0] == 404)

    # Bundle layout with planted files: a symlink inside vendor/ must not lead out of it.
    (SCRATCH / "outside-secret.txt").write_text("private")
    (bundle / "vendor").mkdir()
    (bundle / "vendor" / "ok.css").write_text("body{}")
    os.symlink(SCRATCH / "outside-secret.txt", bundle / "vendor" / "leak.css")
    os.symlink(SCRATCH / "outside-secret.txt", bundle / "notes.txt")
    (bundle / "TASK.md").write_text("private triage")
    # C24 audit A4: the check decoded the path twice, the server once. A request for
    # /vendor/a%2520b.js was checked as vendor/a b.js (a real vendor file) and served as
    # vendor/a%20b.js, here a symlink out of vendor/.
    (bundle / "vendor" / "a b.js").write_text("// inside vendor")
    os.symlink(SCRATCH / "outside-secret.txt", bundle / "vendor" / "a%20b.js")
    port = free_port()
    proc = subprocess.Popen([sys.executable, str(bundle / "studium_server.py")], cwd=bundle,
                            env={**os.environ, **ENV, "STUDIUM_PORT": str(port)},
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(80):
            if request("GET", "/health", port=port)[0] == 200:
                break
            time.sleep(0.05)
        got = {p: request("GET", p, port=port)[0] for p in ("/vendor/leak.css", "/notes.txt", "/TASK.md", "/studium_server.py")}
        pin("T4 bundle layout: symlink out of vendor/, planted files and the server source are 404",
            all(v == 404 for v in got.values()), got)
        s, _, body = request("GET", "/vendor/a%2520b.js", port=port)
        hs = request("HEAD", "/vendor/a%2520b.js", port=port)[0]
        pin("C24 audit A4: /vendor/a%2520b.js is checked as the file it serves (404, nothing outside vendor/)",
            s == 404 and hs == 404 and b"private" not in body, (s, hs, body[:60]))
        s, _, body = request("GET", "/vendor/a%20b.js", port=port)
        control("C24 audit A4: /vendor/a%20b.js still serves vendor/a b.js", s == 200 and body == b"// inside vendor", (s, body[:60]))
        control("T4 bundle layout: a real vendor file and index.html are served",
                request("GET", "/vendor/ok.css", port=port)[0] == 200 and request("GET", "/index.html", port=port)[0] == 200)
    finally:
        proc.terminate()
        proc.wait(timeout=5)

    # Headers.
    csp_expected = ("default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
                    "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; "
                    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    _, ph, _ = request("GET", "/studium.html")
    pin("T4 page: Content-Security-Policy is the cycle-24 policy", ph.get("content-security-policy") == csp_expected,
        ph.get("content-security-policy"))
    pin("C24 audit B1: the page CSP carries form-action 'self'",
        "form-action 'self'" in (ph.get("content-security-policy") or "").split("; "), ph.get("content-security-policy"))
    pin("T4 page: X-Content-Type-Options nosniff and X-Frame-Options DENY",
        ph.get("x-content-type-options") == "nosniff" and ph.get("x-frame-options") == "DENY", ph)
    samples = {
        "asset": request("GET", "/vendor/katex/katex.min.js")[1],
        "json": request("GET", "/health")[1],
        "api-403": request("GET", "/quant/themes")[1],
        "api-200": request("GET", "/keychain/status", headers={"Cookie": COOKIE})[1],
        "404": request("GET", "/TASK.md")[1],
        "304": request("GET", "/studium.html", headers={"If-Modified-Since": ph.get("last-modified", "")})[1],
        "head": request("HEAD", "/studium.html")[1],
    }
    missing = {k: (h.get("x-content-type-options"), h.get("x-frame-options")) for k, h in samples.items()
               if h.get("x-content-type-options") != "nosniff" or h.get("x-frame-options") != "DENY"}
    pin("T4 every response (asset, JSON, 403, 404, 304, HEAD) carries nosniff and DENY", not missing, missing)
    pin("T4 the HTML 404 page carries the CSP too", samples["404"].get("content-security-policy") == csp_expected,
        samples["404"].get("content-security-policy"))
    control("T4 non-HTML responses carry no CSP (the GRE PDFs open in the browser's viewer)",
            "content-security-policy" not in samples["asset"] and "content-security-policy" not in samples["json"])

    # Every asset the page actually loads is still served, with its type.
    html = (ROOT / "studium.html").read_text(encoding="utf-8")
    refs = set(re.findall(r"""['"](?:\./)?(vendor/[^'"?#]+\.(?:js|mjs|css))['"]""", html))
    refs |= {"vendor/pdfjs/pdf.worker.mjs", "vendor/pdfjs/pdf.mjs"}
    refs |= {"vendor/pdfjs/wasm/" + f.name for f in (ROOT / "vendor/pdfjs/wasm").iterdir()
             if f.suffix in (".wasm", ".js")}
    for css in [r for r in refs if r.endswith(".css")]:
        base = css.rsplit("/", 1)[0]
        refs |= {base + "/" + u.strip("'\"") for u in re.findall(r"url\(([^)]+)\)", (ROOT / css).read_text())
                 if not u.strip("'\"").startswith("data:")}
    types = {".js": "javascript", ".mjs": "text/javascript", ".css": "text/css", ".woff2": "font/woff2",
             ".woff": "font/woff", ".ttf": "font/ttf", ".wasm": "application/wasm"}
    bad_assets = {}
    for ref in sorted(refs):
        st, hh, _ = request("GET", "/" + ref)
        want = types.get(os.path.splitext(ref)[1], "")
        if st != 200 or want not in (hh.get("content-type") or ""):
            bad_assets[ref] = (st, hh.get("content-type"))
    control("T4 every asset the page loads (%d: scripts, modules, CSS, fonts, Wasm) is served with its type" % len(refs),
            not bad_assets and len(refs) > 20, bad_assets)

    # ══ T5 (F4, F5, F6): themes writes and payload types ════════════════════
    post_hdrs = {"Cookie": COOKIE, "Origin": ORIGIN}
    THEMES.write_text(THEMES_BASE)
    inode = THEMES.stat().st_ino
    s, _, b = request("POST", "/quant/themes", {"name": "Atomic probe"}, post_hdrs)
    pin("T5/F4 a themes write is an atomic replace (new inode), not an in-place truncate",
        s == 200 and THEMES.stat().st_ino != inode and "Atomic probe" in THEMES.read_text(), (s, b[:120]))

    partial, results = [], []
    for round_no in range(3):
        stop = threading.Event()

        def reader():
            while not stop.is_set():
                st, _, body = request("GET", "/quant/themes", headers={"Cookie": COOKIE})
                text = json.loads(body).get("text", "") if st == 200 else ""
                if not (text.startswith("\\documentclass") and text.rstrip().endswith("\\end{document}")):
                    partial.append((st, len(text)))

        readers = [threading.Thread(target=reader) for _ in range(3)]
        for t in readers:
            t.start()
        names = ["Race%d_%d" % (round_no, i) for i in range(8)]
        out = {}

        def post(n):
            out[n] = request("POST", "/quant/themes", {"name": n}, post_hdrs)

        writers = [threading.Thread(target=post, args=(n,)) for n in names]
        for t in writers:
            t.start()
        for t in writers:
            t.join()
        stop.set()
        for t in readers:
            t.join()
        text = THEMES.read_text()
        results.append({"statuses": sorted(str(out[n][0]) for n in names),
            "acked": sum(1 for n in names if out[n][0] == 200 and json.loads(out[n][2] or b"{}").get("added") is True),
            "stubs": sum(1 for n in names if "\\section{Theme --- %s}" % n.replace("_", "\\_") in text),
        })
    pin("T5/F4 8 concurrent POSTs give 8 acknowledged writes and 8 stubs (3 rounds)",
        all(r["acked"] == 8 and r["stubs"] == 8 for r in results), results)
    pin("T5/F4 a concurrent GET never sees a partial themes file", not partial, partial[:5])

    THEMES.write_text(THEMES_BASE)  # a clean file: the F5 stub is the only one
    s, _, b = request("POST", "/quant/themes", {"name": "Break\n\nOut\r\nNow", "note": "Line one.\n\nLine two."}, post_hdrs)
    text = THEMES.read_text()
    pin("T5/F5 a name with CR/LF becomes one line inside \\section{}",
        s == 200 and "\\section{Theme --- Break Out Now}" in text and "Break\n" not in text, (s, b[:120]))
    pdflatex = shutil.which("pdflatex") or ("/Library/TeX/texbin/pdflatex" if os.path.exists("/Library/TeX/texbin/pdflatex") else None)
    if pdflatex:
        small = SCRATCH / "compile"
        small.mkdir()
        doc = THEMES.read_text()
        start = doc.index("% ===== Theme captured")
        preamble = doc[:doc.index("\\begin{document}") + len("\\begin{document}\n")]
        (small / "t.tex").write_text(preamble + doc[start:] if "Break" in doc[start:] else preamble)
        res = subprocess.run([pdflatex, "-interaction=nonstopmode", "-halt-on-error", "t.tex"], cwd=small,
                             capture_output=True, text=True, timeout=120)
        pin("T5/F5 the themes file with the newline stub compiles with pdflatex", res.returncode == 0, res.stdout[-400:])
    else:
        print("note: pdflatex not found; the compile pin was skipped")
    control("T5/F5 LaTeX escaping is kept for names",
            request("POST", "/quant/themes", {"name": "P&L 100% {x}_1"}, post_hdrs)[0] == 200
            and "\\section{Theme --- P\\&L 100\\% \\{x\\}\\_1}" in THEMES.read_text())

    bad_bodies = [
        ("/quant/themes", b"[1]"), ("/quant/themes", b'"x"'), ("/quant/themes", b"null"), ("/quant/themes", b"5"),
        ("/quant/themes", b'{"name":5}'), ("/quant/themes", b'{"name":"ok","note":["x"]}'),
        ("/quant/themes", b"\xff\xfe"), ("/quant/themes", b"[" * 100000),
        ("/proxy/openai-compatible", b"[]"), ("/proxy/openai-compatible", b'{"_base_url":5}'),
        ("/proxy/anthropic", b"[]"), ("/proxy/openai", b'"x"'), ("/proxy/google", b"[1]"),
        ("/proxy/anthropic", b"\xff"), ("/keychain/anthropicKey", b"[]"),
    ]
    forwarded = len(SIDE["forward"])
    replies = {}
    for path, body in bad_bodies:
        st, hh, payload = request("POST", path, headers=post_hdrs, raw=body)
        is_json = (hh.get("content-type") or "").startswith("application/json") and "error" in json.loads(payload or b"{}")
        replies[path + " " + body[:20].decode("latin-1")] = (st, is_json)
    pin("T5/F6 a non-object or wrongly typed JSON body gets a 400 JSON reply, not a dropped connection",
        all(v == (400, True) for v in replies.values()), {k: v for k, v in replies.items() if v != (400, True)})
    # C24 audit B2: /worklog/export parsed with json.loads and caught only JSONDecodeError, so deep
    # nesting raised RecursionError and dropped the connection. B3: a lone surrogate in a theme name
    # raised on the UTF-8 write and came back as a raw 500.
    METRICS.joinpath("worklog.jsonl").touch()
    worklog_before = METRICS.joinpath("worklog.jsonl").read_bytes()
    deep = {}
    for label, body in (("[ x100000", b"[" * 100000), ('{"a": x100000', b'{"a":' * 100000), ("[]", b"[]")):
        st, hh, payload = request("POST", "/worklog/export", headers=post_hdrs, raw=body)
        try:
            is_json = (hh.get("content-type") or "").startswith("application/json") and "error" in json.loads(payload or b"{}")
        except ValueError:
            is_json = False
        deep[label] = (st, is_json)
    pin("C24 audit B2: /worklog/export answers deeply nested or non-object JSON with a 400 JSON reply",
        all(v == (400, True) for v in deep.values()) and METRICS.joinpath("worklog.jsonl").read_bytes() == worklog_before, deep)
    THEMES.write_text(THEMES_BASE)
    st, hh, payload = request("POST", "/quant/themes", headers=post_hdrs, raw=b'{"name":"\\ud800"}')
    st2, _, _ = request("POST", "/quant/themes", headers=post_hdrs, raw=b'{"name":"ok","note":"\\udfff tail"}')
    pin("C24 audit B3: a lone surrogate in a theme name or note is a 400 JSON reply and nothing is written",
        st == 400 and st2 == 400 and (hh.get("content-type") or "").startswith("application/json")
        and THEMES.read_text() == THEMES_BASE, (st, st2, payload[:120]))

    real_get = app.keychain_get
    app.keychain_get = lambda field: "test-key-not-real"
    try:
        st, _, payload = request("POST", "/proxy/google", {"_model": 5, "contents": []}, post_hdrs)
    finally:
        app.keychain_get = real_get
    pin("T5/F6 /proxy/google with a non-string _model gets 400", st == 400, (st, payload[:120]))
    pin("T5/F6 no malformed body reached the upstream forward", len(SIDE["forward"]) == forwarded, SIDE["forward"])
    forwarded = len(SIDE["forward"])
    control("T5/F6 a well-formed proxy body still reaches the forward",
            request("POST", "/proxy/openai-compatible", {"_base_url": "https://127.0.0.1:9/v1", "messages": []},
                    post_hdrs)[0] == 200 and len(SIDE["forward"]) == forwarded + 1)

finally:
    server.shutdown()
    shutil.rmtree(SCRATCH, ignore_errors=True)

print("test_c24_server.py: %d pins passed, %d controls passed, %d failed" % (len(PASSED), len(CONTROLS), len(FAILED)))
if FAILED:
    sys.exit(1)
