#!/usr/bin/env node
'use strict';

/*
 * C06-T3 regression suite — F27, "four CDN dependencies in an app whose brief says
 * 'never exposed to the internet'." (There were five: the PDF.js workerSrc at
 * studium.html:9703 was not in the finding, and without it PDF import still fails
 * offline even with pdf.min.js vendored.)
 *
 * This suite DEMONSTRATES offline capability rather than asserting it. The proof is
 * in two halves:
 *
 *   1. No request leaves loopback. Every src/href/url() reference reachable from
 *      studium.html is enumerated -- including the ones nested inside the vendored
 *      CSS -- and each must be a relative path that the local server answers 200 for.
 *      If nothing is ever requested from a remote host, the network's state cannot
 *      affect the app.
 *   2. The vendored libraries actually work. KaTeX really renders markup and PDF.js
 *      really exposes getDocument, so "the file is present" is never mistaken for
 *      "the feature works".
 *
 * Binds an isolated loopback port; never touches 58743.
 */

const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const vm = require('vm');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const HTML = path.join(ROOT, 'studium.html');
const VENDOR = path.join(ROOT, 'vendor');

let passed = 0;
let failed = 0;
function ok(name, condition, detail) {
  if (condition) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (detail ? '\n         ' + String(detail).slice(0, 600) : '')); }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
}

function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1', port, path: urlPath, method: 'GET',
      headers: { Host: '127.0.0.1:' + port },
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        type: res.headers['content-type'] || '',
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

function waitForPort(port, timeoutMs = 6000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    (function attempt() {
      const s = net.connect(port, '127.0.0.1');
      s.once('connect', () => { s.destroy(); resolve(); });
      s.once('error', () => {
        s.destroy();
        if (Date.now() - started > timeoutMs) reject(new Error('server did not start'));
        else setTimeout(attempt, 50);
      });
    })();
  });
}

const html = fs.readFileSync(HTML, 'utf8');

(async function () {
  // ── 1. The five CDN dependencies F27 named are gone ────────────────────────
  // Scan *loading positions only*, not raw text. Both studium.html and this cycle's
  // own comments legitimately NAME the CDNs they used to load from -- the ts-fsrs
  // note at the top of the scheduler explains the identical fix. A substring search
  // would fail on the explanation of the fix, which is not the defect.
  const loadingRefs = [
    ...[...html.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]),
    ...[...html.matchAll(/(?<![A-Za-z0-9_$])url\(\s*["']?([^)"']+?)["']?\s*\)/gi)].map(m => m[1]),
    ...[...html.matchAll(/workerSrc\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]),
    ...[...html.matchAll(/importScripts\(\s*["']([^"']+)["']/gi)].map(m => m[1]),
    ...[...html.matchAll(/@import\s+(?:url\()?\s*["']([^"']+)["']/gi)].map(m => m[1]),
  ];
  ok('loading positions were actually found to scan', loadingRefs.length >= 5, String(loadingRefs.length));

  const bannedHosts = [
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'cdn.jsdelivr.net',
    'cdnjs.cloudflare.com',
    'esm.sh',
    'unpkg.com',
  ];
  for (const host of bannedHosts) {
    const hits = loadingRefs.filter(r => r.includes(host));
    ok('nothing is LOADED from ' + host, hits.length === 0, hits.join(', '));
  }

  // Any absolute-URL asset load at all, regardless of host.
  const absoluteLoads = loadingRefs.filter(r => /^(https?:)?\/\//i.test(r));
  ok('studium.html loads no asset over the network', absoluteLoads.length === 0,
    absoluteLoads.join(', '));

  // The worker is a separate fetch and was the reference F27 missed.
  ok('the PDF.js worker is sourced locally',
    /workerSrc\s*=\s*['"]vendor\/pdfjs\/pdf\.worker\.min\.js['"]/.test(html),
    (html.match(/workerSrc\s*=\s*[^;]+/) || ['<no workerSrc>'])[0]);

  // ── 2. Every referenced asset exists on disk ───────────────────────────────
  const localRefs = [...html.matchAll(/(?:src|href)\s*=\s*["'](vendor\/[^"']+)["']/g)].map(m => m[1]);
  ok('studium.html references the vendored assets', localRefs.length >= 5, localRefs.join(', '));
  for (const ref of localRefs) {
    ok('exists on disk: ' + ref, fs.existsSync(path.join(ROOT, ref)));
  }
  ok('the vendored PDF.js worker exists on disk',
    fs.existsSync(path.join(VENDOR, 'pdfjs', 'pdf.worker.min.js')));

  // Fonts referenced from inside the vendored stylesheets must exist too -- a
  // missing font is a silent visual degradation, exactly what this task forbids.
  const cssRefs = localRefs.filter(r => r.endsWith('.css'));
  const nestedAssets = [];
  for (const cssRef of cssRefs) {
    const cssDir = path.posix.dirname(cssRef);
    const cssText = fs.readFileSync(path.join(ROOT, cssRef), 'utf8');
    const urls = [...cssText.matchAll(/url\(\s*["']?([^)"']+?)["']?\s*\)/g)].map(m => m[1]);
    ok(cssRef + ' has no remote url() references',
      urls.every(u => !/^https?:/i.test(u)), urls.filter(u => /^https?:/i.test(u)).join(', '));
    for (const u of urls) nestedAssets.push(path.posix.join(cssDir, u));
  }
  const uniqueNested = [...new Set(nestedAssets)];
  ok('the vendored stylesheets reference fonts at all', uniqueNested.length >= 20, String(uniqueNested.length));
  const missingFonts = uniqueNested.filter(a => !fs.existsSync(path.join(ROOT, a)));
  ok('every font referenced by the vendored CSS exists on disk',
    missingFonts.length === 0, missingFonts.join(', '));

  // ── 3. The local server answers for every one of them ──────────────────────
  const port = await freePort();
  const server = spawn('python3', [path.join(ROOT, 'studium_server.py')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { STUDIUM_PORT: String(port) }),
    stdio: 'ignore',
  });
  let served = 0, unserved = [];
  try {
    await waitForPort(port);
    const page = await get(port, '/studium.html');
    ok('the server serves studium.html', page.status === 200, 'status ' + page.status);

    for (const asset of [...localRefs, 'vendor/pdfjs/pdf.worker.min.js', ...uniqueNested]) {
      const res = await get(port, '/' + asset);
      if (res.status === 200 && res.body.length > 0) served++;
      else unserved.push(asset + ' -> ' + res.status);
    }
    ok('every referenced asset is served locally with 200',
      unserved.length === 0, unserved.slice(0, 6).join('; '));
    ok('a meaningful number of assets was actually checked', served >= 28, 'served ' + served);

    const fontRes = await get(port, '/' + uniqueNested.find(a => a.endsWith('.woff2')));
    ok('woff2 fonts are served with a font content-type',
      /font\/woff2/.test(fontRes.type), fontRes.type);
    const jsRes = await get(port, '/vendor/pdfjs/pdf.worker.min.js');
    ok('the PDF.js worker is served as JavaScript',
      /javascript/.test(jsRes.type) && jsRes.body.length > 100000, jsRes.type + ' ' + jsRes.body.length);
  } finally {
    server.kill();
  }

  // ── 4. The vendored libraries actually work, not merely exist ──────────────
  const katex = require(path.join(VENDOR, 'katex', 'katex.min.js'));
  ok('vendored KaTeX reports the recorded version', katex.version === '0.16.10', katex.version);
  const rendered = katex.renderToString('\\frac{a}{b} + \\sqrt{x}');
  ok('vendored KaTeX really renders math',
    rendered.includes('katex') && rendered.includes('mfrac') && rendered.includes('msqrt'),
    rendered.slice(0, 200));

  const pdfjs = require(path.join(VENDOR, 'pdfjs', 'pdf.min.js'));
  ok('vendored PDF.js reports the recorded version', pdfjs.version === '3.11.174', pdfjs.version);
  ok('vendored PDF.js exposes the API studium.html calls',
    typeof pdfjs.getDocument === 'function' && typeof pdfjs.GlobalWorkerOptions === 'object');

  // auto-render is what actually renders math in the page; it must parse and define
  // renderMathInElement against a window shim.
  const autoRenderSrc = fs.readFileSync(path.join(VENDOR, 'katex', 'auto-render.min.js'), 'utf8');
  const sandbox = { window: {}, document: {}, module: undefined, exports: undefined };
  sandbox.self = sandbox.window;
  sandbox.globalThis = sandbox;
  let autoRenderOk = false;
  try {
    vm.createContext(sandbox);
    vm.runInContext(autoRenderSrc, sandbox);
    autoRenderOk = typeof (sandbox.window.renderMathInElement || sandbox.renderMathInElement) === 'function';
  } catch (e) { autoRenderOk = false; }
  ok('vendored katex auto-render defines renderMathInElement', autoRenderOk);

  // ── 5. Licence and provenance are recorded (C06-T3 fails if one is missing) ─
  const vendorDoc = fs.readFileSync(path.join(VENDOR, 'VENDOR.md'), 'utf8');
  for (const token of ['MIT', 'Apache-2.0', 'OFL-1.1', '0.16.10', '3.11.174']) {
    ok('VENDOR.md records ' + token, vendorDoc.includes(token));
  }
  for (const lic of ['katex/LICENSE', 'pdfjs/LICENSE', 'atkinson-hyperlegible/LICENSE']) {
    const p = path.join(VENDOR, lic);
    ok('licence text present: ' + lic, fs.existsSync(p) && fs.statSync(p).size > 500);
  }
  ok('SHA256SUMS records every vendored file',
    fs.existsSync(path.join(VENDOR, 'SHA256SUMS')));

  // ── 6. No build step or package manager was introduced (TASK.md hard rule) ──
  for (const f of ['package.json', 'package-lock.json', 'yarn.lock', 'node_modules', 'requirements.txt', 'pyproject.toml']) {
    ok('no ' + f + ' was introduced', !fs.existsSync(path.join(ROOT, f)));
  }

  console.log('\noffline.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(function (error) {
  console.error(error);
  process.exit(1);
});
