"""GRE resource allowlist, actual local assets, and origin guard."""
import http.client
import os
import socket
import sys
import threading
from pathlib import Path
from urllib.parse import quote
with socket.socket() as sock:
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
os.environ['STUDIUM_PORT'] = str(port)
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)  # the page (and its token cookie) is served from the project root
import studium_server as app  # noqa: E402
from _studium_http import page_cookie  # noqa: E402
server = app.ThreadingHTTPServer(('127.0.0.1', port), app.StudiumHandler)
threading.Thread(target=server.serve_forever, daemon=True).start()
COOKIE = page_cookie(port)
assert COOKIE, 'page response sets the session token cookie'
def get(name, origin=None):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
    headers = {'Cookie': COOKIE}
    if origin:
        headers['Origin'] = origin
    conn.request('GET', '/gre/resource?name='+name, headers=headers)
    res = conn.getresponse()
    body = res.read()
    conn.close()
    return res, body
try:
    for name in ['GR3768','GR1768','GR1268','../START_HERE.md','%2Fetc%2Fpasswd','']:
        assert get(name)[0].status == 404, name
    assert get('start', 'https://example.org')[0].status == 403
    for name in ['GR9768','GR0568','reference','notes','protocol']:
        res, body = get(name)
        assert res.status == 200 and body.startswith(b'%PDF'), name
        assert res.getheader('Content-Type') == 'application/pdf'
    res, body = get('start')
    assert res.status == 200 and b'next sitting' in body
    res, body = get('scoring')
    assert res.status == 200 and b'Raw score' in body and res.getheader('Content-Type').startswith('text/plain')
    res, body = get('attempts')
    assert res.status == 200 and b'Official attempts' in body
    for name in ['GR1768%20', 'notes/../GR3768', 'Scoring', 'ATTEMPTS']:
        assert get(name)[0].status == 404, name
    for fname in ['gre_ets_reserved.jsonl', 'GRE_ETS_RESERVED.jsonl']:
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
        conn.request('GET', '/quant/problem-bank?file=' + quote('Academics/Academic Work/Graduate School Meditation/GRE Math Subject/06 Problem Bank/' + fname),
                     headers={'Cookie': COOKIE})
        res = conn.getresponse()
        res.read()
        conn.close()
        assert res.status == 403, (fname, res.status)
    print('GRE resources: 26 checks passed')
finally:
    server.shutdown()
