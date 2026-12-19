#!/usr/bin/env node
// C21 audit pins (red-team, 2026-12-18). Each failed against cda7039 for the stated reason:
// F1 a rating during an unfinished localStorage→IndexedDB migration wrote one row and the deck
//    became that one card; F2 the Reader collapsed the user's own indentation; F3 a heading
//    right after a list item stayed a literal "##"; F4 a PDF import with no PDF.js saved the
//    "not loaded yet" placeholder as the document's text.
'use strict';
const assert = require('assert'), vm = require('vm');
const { SRC, grab } = require('./_grab');
let n = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); n++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + String(e.message).split('\n')[0].slice(0, 300)); }
}

(async () => {
  // F1
  const store = new Map();
  const ctx = {
    console, structuredClone, _db: {}, _idbUnavailable: {}, _idbWriteQueues: {}, rowWrites: 0, fullSaves: 0,
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC.match(/^function lsGet\(k\).*$/m)[0] + '\n' + ['_storageSnapshot', '_idbFallbackMarker', '_idbFallbackActive', '_queueIdbWrite', 'saveCardRow'].map(x => grab(x)).join('\n'), ctx);
  ctx._dbPutAll = async () => { ctx.rowWrites++; };
  ctx.saveCards = async () => { ctx.fullSaves++; return { ok: true }; };
  await test('F1 an unmigrated localStorage deck forces the full save, never a one-row write', async () => {
    store.set('sd_cards', JSON.stringify([{ id: 1 }, { id: 2 }, { id: 3 }]));
    await ctx.saveCardRow({ id: 1 });
    assert.strictEqual(ctx.rowWrites, 0, 'one row was written while localStorage held the deck');
    assert.strictEqual(ctx.fullSaves, 1);
  });
  await test('F1 with no localStorage copy the rating writes one row', async () => {
    store.clear();
    await ctx.saveCardRow({ id: 1 });
    assert.strictEqual(ctx.rowWrites, 1);
    assert.strictEqual(ctx.fullSaves, 1);
  });

  // F2
  await test('F2 the Reader keeps the user\'s indentation and runs of spaces (pre-wrap)', () => {
    assert.match(SRC, /\.reader-sec \.rich\{white-space:pre-wrap\}/);
    const body = grab('renderReader');
    assert.match(body, /class="reader-sec"/);
    assert.match(body, /<div class="rich math-rich">/, 'Reader body no longer uses .rich inside .reader-sec');
  });

  // F3
  const m = { S: {} };
  vm.createContext(m);
  vm.runInContext(['esc', '_mdLite', '_mathNormalize', '_mdHeadings', '_richText', '_aiRichText'].map(x => grab(x)).join('\n'), m);
  await test('F3 a heading directly after a list item renders as a heading', () => {
    const h = m._aiRichText('Intro\n- a\n- b\n## Next\n- c');
    assert.match(h, /<span class="md-h">Next<\/span>/, h);
    assert.doesNotMatch(h, /##/, h);
    const h2 = m._aiRichText('- a\n## H\nText');
    assert.match(h2, /<span class="md-h">H<\/span>/, h2);
  });
  await test('F3 user text keeps a literal "#" after a list (C20 R5 holds)', () => {
    const h = m._richText('- a\n## not a heading');
    assert.doesNotMatch(h, /md-h/, h);
    assert.match(h, /## not a heading/);
  });

  // F4
  const f = { window: {}, _pdfOpen: () => { throw new Error('PDF reader unavailable'); } };
  vm.createContext(f);
  vm.runInContext(grab('extractFile'), f);
  await test('F4 a PDF import without PDF.js throws instead of returning placeholder text', async () => {
    let threw = null;
    try { await f.extractFile({ name: 'lecture.pdf', arrayBuffer: async () => new ArrayBuffer(0) }); } catch (e) { threw = e; }
    assert.ok(threw, 'extractFile returned a value that would be saved as the document');
    assert.match(threw.message, /PDF reader unavailable/);
  });

  console.log('\nc21-audit.test.js: ' + n + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})();
