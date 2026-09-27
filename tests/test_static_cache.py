"""C14-T1: static files must revalidate, so a browser never keeps showing an old build.

Run with `python3 tests/test_static_cache.py` (assertion script, not pytest).
"""
import http.client
import os
import socket
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    PORT = s.getsockname()[1]
os.environ["STUDIUM_PORT"] = str(PORT)
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)
import studium_server  # noqa: E402

server = studium_server.ThreadingHTTPServer(("127.0.0.1", PORT), studium_server.StudiumHandler)
threading.Thread(target=server.serve_forever, daemon=True).start()
HOST = f"127.0.0.1:{PORT}"


def get(path, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=5)
    conn.request("GET", path, headers={"Host": HOST, **(headers or {})})
    resp = conn.getresponse()
    resp.read()
    conn.close()
    return resp


passed = 0
page = get("/studium.html")
assert page.status == 200, page.status
assert page.getheader("Cache-Control") == "no-cache", f"page Cache-Control: {page.getheader('Cache-Control')!r}"
passed += 1
for asset in ("/vendor/katex/katex.min.js", "/vendor/katex/katex.min.css"):
    r = get(asset)
    assert r.status == 200 and r.getheader("Cache-Control") == "no-cache", (asset, r.getheader("Cache-Control"))
    passed += 1
api = get("/health")
assert api.getheader("Cache-Control") == "no-store", api.getheader("Cache-Control")
passed += 1
again = get("/studium.html", {"If-Modified-Since": page.getheader("Last-Modified")})
assert again.status == 304, f"unchanged page should revalidate to 304, got {again.status}"
passed += 1
server.shutdown()
print(f"test_static_cache.py: {passed} passed, 0 failed")
