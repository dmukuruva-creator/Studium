"""Hardening 2026-10-30: problem-bank containment, dot-path static refusal, POST-only tracker, GRE exposure log.

Hermetic: a throwaway HOME with a fake credential file, a Quant Prep bank folder and a GRE bank folder.
Reproduces the pressure-test bypasses (P1, P2, P5, P8, P10) and the exposure endpoint (P4).
"""
import http.client
import json
import os
import socket
import sys
import tempfile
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

checks = 0


def ok(cond, msg):
    global checks
    assert cond, msg
    checks += 1


home = Path(tempfile.mkdtemp(prefix='studium-home-'))
os.environ['HOME'] = str(home)
(home / '.codex').mkdir()
(home / '.codex' / 'auth.json').write_text('{"OPENAI_API_KEY": "sk-test"}')
(home / 'secret.csv').write_text('a,b\n')
qp = home / 'Academics' / 'Professional Materials' / 'Quant Prep' / 'Problem Bank'
qp.mkdir(parents=True)
(qp / 'problems.json').write_text('[{"q": "1+1", "a": "2"}]')
legacy = home / 'Academics' / 'Academic Work'
legacy.mkdir(parents=True)
os.symlink(home / 'Academics' / 'Professional Materials' / 'Quant Prep', legacy / 'Quant Prep')
gre = home / 'Academics' / 'Academic Work' / 'Graduate School Meditation' / 'GRE Math Subject'
bank = gre / '06 Problem Bank'
(bank / 'data').mkdir(parents=True)
(gre / '05 Logs').mkdir(parents=True)
for name in ['gre_bank.jsonl', 'gre_bank_authored.jsonl', 'gre_bank_authored_review.jsonl', 'gre_ets_reserved.jsonl', 'gre_bank.csv']:
    (bank / name).write_text('{"id": "x", "q": "q", "a": "A", "tracks": ["gre"]}\n')
(bank / 'data' / 'ets_keys.json').write_text('{"GR3768": {}}')
os.symlink(home / 'secret.csv', qp / 'link_out.csv')
exposure = gre / '05 Logs' / 'form_exposure.csv'
exposure.write_text('date,form,kind,notes\n')

app.QUANT_PREP_BANK_DIR = str(qp)
app.QUANT_PROBLEM_BANK_EXTRA = ''
app.GRE_DIR = str(gre)
app.GRE_BANK_DIR = str(bank)
app.GRE_EXPOSURE_LOG = str(exposure)

server = app.ThreadingHTTPServer(('127.0.0.1', port), app.StudiumHandler)
threading.Thread(target=server.serve_forever, daemon=True).start()
ORIGIN = 'http://127.0.0.1:%d' % port
COOKIE = page_cookie(port)
assert COOKIE, 'page response sets the session token cookie'


def req(method, path, body=None):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
    headers = {'Origin': ORIGIN, 'Cookie': COOKIE}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers['Content-Type'] = 'application/json'
    conn.request(method, path, body=data, headers=headers)
    res = conn.getresponse()
    raw = res.read()
    conn.close()
    return res.status, raw


def bank_get(spec):
    return req('GET', '/quant/problem-bank?file=' + quote(spec))


try:
    # P1: nothing outside the bank roots, however spelled.
    for spec in ['.codex/auth.json', '~/.codex/auth.json', str(home / '.codex' / 'auth.json'), 'secret.csv',
                 'Academics/Professional Materials/Quant Prep/Problem Bank/link_out.csv']:
        status, raw = bank_get(spec)
        ok(status in (403, 404) and b'sk-test' not in raw, 'outside a bank root: ' + spec)
    ok(bank_get('Academics/../.codex/auth.json')[0] == 400, '.. segments refused')

    # P2 / P5: GRE folder serves exactly the two named banks.
    gre_rel = 'Academics/Academic Work/Graduate School Meditation/GRE Math Subject/06 Problem Bank/'
    for name in ['gre_bank.jsonl', 'gre_bank_authored.jsonl']:
        ok(bank_get(gre_rel + name)[0] == 200, 'GRE bank served: ' + name)
    for name in ['data/ets_keys.json', 'gre_bank_authored_review.jsonl', 'gre_ets_reserved.jsonl', 'gre_bank.csv',
                 'GRE_ETS_RESERVED.jsonl', 'GRE_BANK.JSONL']:
        status, raw = bank_get(gre_rel + name)
        ok(status in (403, 404) and b'GR3768' not in raw, 'GRE non-bank refused: ' + name)

    # P7 / P8: a bare name resolves in Quant Prep; spellings collapse to one real path.
    status, raw = bank_get('problems.json')
    ok(status == 200, 'default problems.json resolves in Quant Prep')
    canonical = json.loads(raw)['path']
    status, raw = bank_get('Academics/Academic Work/Quant Prep/Problem Bank/problems.json')
    ok(status == 200 and json.loads(raw)['path'] == canonical, 'symlinked spelling returns the same identity')
    ok(bank_get('academics/professional materials/quant prep/problem bank/problems.json')[0] in (403, 404),
       'case-variant spelling refused (no duplicate bank)')
    (home / 'problems.json').write_text('[{"q": "decoy", "a": "1"}]')  # audit A1: a home-folder decoy
    status, raw = bank_get('problems.json')
    ok(status == 200 and json.loads(raw)['path'] == canonical and b'decoy' not in raw, 'bare name still reads Quant Prep with a home decoy')
    (home / 'problems.json').unlink()
    (qp / '.hidden.json').write_text('[{"q": "h", "a": "1"}]')
    (qp / '.cfg').mkdir()
    (qp / '.cfg' / 'bank.json').write_text('[{"q": "h", "a": "1"}]')
    (qp / 'extra.csv').write_text('q,a\n1+1,2\n')
    for spec in ['.hidden.json', 'Academics/Professional Materials/Quant Prep/Problem Bank/.cfg/bank.json']:
        ok(bank_get(spec)[0] == 403, 'dotfile inside a bank root refused: ' + spec)
    ok(bank_get('extra.csv')[0] == 200, 'CSV banks in Quant Prep remain allowed (by design)')

    # P10: dot paths and GET side effects.
    for path in ['/.git/config', '/.cycle/STATE.md', '/.claude/settings.json', '/%2Egit/config']:
        ok(req('GET', path)[0] == 404, 'dot path refused: ' + path)
    ok(req('GET', '/open-tracker')[0] == 405 and req('GET', '/open-historical-tracker')[0] == 405, 'tracker GET refused')
    # Audit F6: HEAD has the same guards.
    ok(req('HEAD', '/.git/config')[0] == 404, 'HEAD dot path refused')
    ok(req('HEAD', '/quant/problem-bank')[0] == 405, 'HEAD on an API route refused')
    # Audit F5: an extra root over the GRE folder (or home) cannot reach GRE keys/review/csv.
    app.QUANT_PROBLEM_BANK_EXTRA = str(home)
    for name in ['data/ets_keys.json', 'gre_bank_authored_review.jsonl', 'gre_bank.csv']:
        ok(bank_get(gre_rel + name)[0] == 403, 'extra root does not bypass GRE rules: ' + name)
    ok(bank_get(gre_rel + 'gre_bank.jsonl')[0] == 200, 'GRE bank still served with an extra root')
    app.QUANT_PROBLEM_BANK_EXTRA = ''

    # P4: exposure log — append-only, validated, idempotent.
    rec = {'set_id': 'qd_1761840000000_42', 'date': '2026-10-30', 'form': 'GR0568', 'items': [32, 5, 14]}
    status, raw = req('POST', '/gre/exposure', rec)
    ok(status == 200 and json.loads(raw)['duplicate'] is False, 'exposure appended')
    status, raw = req('POST', '/gre/exposure', rec)
    ok(status == 200 and json.loads(raw)['duplicate'] is True, 'same set is not appended twice')
    lines = exposure.read_text().splitlines()
    ok(lines == ['date,form,kind,notes', '2026-10-30,GR0568,partial-practice,Studium set qd_1761840000000_42: Q5 Q14 Q32'],
       'row format: ' + repr(lines))
    for bad in [dict(rec, form='GR3768'), dict(rec, items=[0]), dict(rec, items=[67]), dict(rec, items=[1, 1]),
                dict(rec, items=['1']), dict(rec, set_id='x'), dict(rec, date='2026-02-30'), dict(rec, items=[])]:
        ok(req('POST', '/gre/exposure', bad)[0] == 422, 'invalid exposure refused: ' + json.dumps(bad)[:60])
    # Audit F1: one set can expose both drill forms; each form gets its row.
    status, raw = req('POST', '/gre/exposure', dict(rec, form='GR9768', items=[5]))
    ok(status == 200 and json.loads(raw)['duplicate'] is False, 'second form of the same set is written')
    ok(sum(1 for line in exposure.read_text().splitlines() if 'qd_1761840000000_42' in line) == 2, 'both forms recorded once each')
    # Audit F7: non-object and short bodies are refused cleanly.
    for body in (b'[1]', b'"x"'):
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
        conn.request('POST', '/gre/exposure', body=body, headers={'Origin': ORIGIN, 'Cookie': COOKIE, 'Content-Type': 'application/json'})
        r = conn.getresponse()
        r.read()
        conn.close()
        ok(r.status == 400, 'non-object exposure body refused')
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=10)
    conn.putrequest('POST', '/gre/exposure')
    conn.putheader('Origin', ORIGIN)
    conn.putheader('Cookie', COOKIE)
    conn.putheader('Content-Length', '500')
    conn.endheaders()
    conn.send(b'{"set_id":')
    r = conn.getresponse()
    r.read()
    conn.close()
    ok(r.status == 400, 'short body times out into a 400, not a hung thread')
    exposure.write_text('wrong,header\n')
    ok(req('POST', '/gre/exposure', dict(rec, set_id='qd_1761840000001_1'))[0] == 409, 'unexpected header refused')
    print('test_server_containment.py: %d checks passed' % checks)
finally:
    server.shutdown()
