'use strict';
const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const {spawn} = require('child_process');
const {grab} = require('./_grab');
(async () => {
  let fail = true, fetches = 0, paints = 0;
  const status = {textContent: ''};
  const canvas = {dataset: {form: 'GR0568', page: '36'}, parentElement: {clientWidth: 600}, style: {}, getContext: () => ({drawImage() { paints++; }})};
  const doc = {getPage: async () => ({getViewport: () => ({width: 600, height: 800}), render: () => ({promise: Promise.resolve()})})};
  const ctx = {
    _greBook: {docs: {}, loading: {}, pages: {}, token: 0, resizeBound: false, leases: {}, wanted: null}, GRE_BOOK_CACHE_MAX: 6,
    document: {getElementById: id => id === 'gre-book-canvas' ? canvas : status, createElement: () => ({getContext: () => ({})})},
    window: {devicePixelRatio: 1, addEventListener() {}, pdfjsLib: {getDocument: () => ({promise: Promise.resolve(doc)})}},
    fetch: async () => {fetches++; if(fail) throw new TypeError('Failed to fetch'); return {ok: true, arrayBuffer: async () => new ArrayBuffer(8)};},
    setTimeout, clearTimeout, Uint8Array, URL,
  };
  vm.createContext(ctx);
  vm.runInContext(grab('_pdfDocOptions') + grab('_pdfReady') + grab('_pdfOpen') + grab('_greBookDoc') + grab('_greBookCollect') + grab('_greBookUse') + grab('drawGREBook'), ctx);
  await ctx.drawGREBook();
  assert.match(status.textContent, /Relaunch Studium/);
  assert.match(status.textContent, /Full book needs the same helper/);
  assert.equal(ctx._greBook.loading.GR0568, undefined, 'failed load must be retryable');
  fail = false;
  await ctx.drawGREBook();
  assert.equal(fetches, 2); assert.equal(paints, 1); assert.equal(status.textContent, '');
  await ctx.drawGREBook();
  assert.equal(fetches, 2); assert.equal(paints, 2, 'cached page paints on rerender');
  console.log('GRE fetch failure → retry → painted page → cached redraw: passed');

  // Execute the actual browser-launch/lifetime block with a browser handoff that
  // immediately exits; no real browser, profile, study state or default port touched.
  const source = fs.readFileSync(path.join(__dirname, '..', 'studium_launcher.sh'), 'utf8');
  const tail = source.slice(source.indexOf('if [ -d "/Applications/Microsoft Edge.app" ]'));
  const script = `set -eu\nopen() { return 0; }\nalert_error() { echo "$1"; }\nURL=http://127.0.0.1:1/\nsleep 30 &\nSERVER_PID=$!\ntrap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT\ntrap 'exit 0' TERM INT\necho ready\n${tail}`;
  const child = spawn('bash', ['-c', script], {stdio: ['ignore', 'pipe', 'pipe']});
  let out = '', err = ''; child.stdout.on('data', b => out += b); child.stderr.on('data', b => err += b);
  const ended = new Promise(resolve => child.once('exit', resolve));
  try {
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.match(out, /ready/);
    assert.equal(child.exitCode, null, 'browser handoff must not end helper ownership: ' + err);
  } finally { if (child.exitCode === null) child.kill('SIGTERM'); await ended; }
  console.log('Browser handoff leaves launcher/helper alive; explicit termination cleans up: passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
