"""Bounded, local GRE refresher retrieval; no provider requests."""
import http.client
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
import threading
from unittest.mock import patch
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

def get(topic, origin=None):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
    headers = {'Cookie': COOKIE}
    if origin:
        headers['Origin'] = origin
    conn.request('GET', '/gre/context?topic=' + quote(topic), headers=headers)
    res = conn.getresponse()
    body = res.read()
    conn.close()
    return res.status, json.loads(body)

try:
    topics = ['Limits & Derivatives', 'Integration', 'Series', 'Multivariable & Vector Calculus',
              'Differential Equations', 'Elementary Algebra & Precalculus', 'Linear Algebra',
              'Abstract Algebra', 'Number Theory', 'Real Analysis', 'Topology', 'Complex Analysis',
              'Combinatorics & Discrete Math', 'Probability & Statistics', 'Numerical Analysis', 'Geometry']
    for topic in topics:
        code, data = get(topic)
        assert code == 200, (topic, data)
        assert data['topic'] == topic
        assert data['reference'].count(r'\subsection*') == 1
        assert len(data['reference']) <= 16000
        assert data['sources'].startswith(r'\item['), topic
        assert 'GR3768' not in json.dumps(data) and 'official_attempts' not in json.dumps(data)
    assert 'LEBL' in get('Limits & Derivatives')[1]['sources']
    for invalid in ['', '../../etc/passwd', 'GR3768', 'GR1768', 'GR1268', '05 Logs/official_attempts.md']:
        assert get(invalid)[0] == 404
    assert get('Integration', 'https://example.com')[0] == 403
    with tempfile.TemporaryDirectory() as tmp:
        home = Path(tmp)
        root = home / 'Academics/Academic Work/Graduate School Meditation/GRE Math Subject'
        target = root / '07 Refresher/tex/GRE_Refresher_Reference.tex'
        target.parent.mkdir(parents=True)
        outside = home / 'outside.tex'
        outside.write_text('private')
        target.symlink_to(outside)
        with patch.object(app.Path, 'home', return_value=home):
            assert get('Integration')[0] == 403
        target.unlink()
        with patch.object(app.Path, 'home', return_value=home):
            assert get('Integration')[0] == 404
        target.write_text('x' * 200001)
        with patch.object(app.Path, 'home', return_value=home):
            assert get('Integration')[0] == 413
    print('GRE context: all 16 topics, source IDs, invalid paths, origin, symlink, missing and oversized resource checks passed')
finally:
    server.shutdown()
