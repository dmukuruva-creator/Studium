#!/usr/bin/env node
'use strict';
// Cycle 25 pins: the interaction contract and a warmer Studium (.cycle/cycles/cycle-25/PLAN.md).
// Each pin failed on d6a650e (the commit before the cycle) for the reason stated beside it; the
// run against a `git archive d6a650e` copy is recorded in the cycle report. A test named
// "control" passed on d6a650e too: it guards behaviour the change must keep (focus 4 and 5 were
// already right there, by a direct focus() call the keyed render replaces).
//
// The app runs whole: every inline <script> block of studium.html is evaluated in one vm context
// with a fake IndexedDB, a Map-backed localStorage and a small live DOM (tests/_fakedom.js), and
// DOMContentLoaded is fired, so loadState, render() and the action functions are the production
// code paths. Nothing is stubbed except the network (fetch rejects unless a test answers it).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { fakeDocument, focusName } = require('./_fakedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const BODY = SRC.slice(SRC.indexOf('<body>') + 6, SRC.indexOf('<script', SRC.indexOf('<body>')));

let passed = 0, failed = 0;
const only = process.argv[2] || '';
async function t(name, fn) {
  if (only && !name.startsWith(only)) return;
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.error('  FAIL ' + name + '\n         ' + (e && e.message)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function makeStores() { const s = {}; ['docs', 'cards', 'cmap', 'hist', 'reviews'].forEach((n) => { s[n] = new Map(); }); return s; }
async function boot(opts = {}) {
  const local = opts.local || new Map();
  const stores = opts.stores || makeStores();
  const fail = { idb: false, local: false };
  const tick = (fn) => setTimeout(fn, 0);
  const db = {
    objectStoreNames: { contains: () => true },
    transaction(store, mode) {
      const live = stores[store], staged = new Map(live), tx = { error: null };
      const read = (produce) => { const r = {}; tick(() => { r.result = produce(); r.onsuccess && r.onsuccess(); }); return r; };
      tx.objectStore = () => ({
        getAll: () => read(() => [...live.values()].map((v) => structuredClone(v))),
        get: (k) => read(() => (live.has(k) ? structuredClone(live.get(k)) : undefined)),
        clear() { staged.clear(); return {}; },
        put(item, key) { staged.set(key !== undefined ? key : String(item.id != null ? item.id : item.name), structuredClone(item)); return {}; },
        add(item) { return this.put(item); },
        delete(k) { staged.delete(String(k)); return {}; },
      });
      tx.abort = () => {};
      if (mode === 'readwrite') tick(() => {
        if (fail.idb) { tx.error = new Error('QuotaExceededError'); tx.onerror && tx.onerror({ target: tx }); tx.onabort && tx.onabort({ target: tx }); return; }
        live.clear(); staged.forEach((v, k) => live.set(k, v)); tx.oncomplete && tx.oncomplete();
      });
      return tx;
    },
  };
  const doc = fakeDocument(BODY);
  const log = { fetches: [], reloads: 0 };
  const c = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    Date, Math, JSON, Promise, Set, Map, WeakMap, Number, String, Array, Object, Error, TypeError, RangeError, RegExp, Symbol,
    Uint8Array, ArrayBuffer, TextEncoder, crypto: require('crypto').webcrypto, TextDecoder, Intl, structuredClone, setTimeout, clearTimeout, queueMicrotask,
    setInterval: () => 1, clearInterval() {}, isFinite, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    localStorage: {
      get length() { return local.size; }, key: (i) => { const k = [...local.keys()][i]; return k === undefined ? null : k; },
      getItem: (k) => (local.has(k) ? local.get(k) : null),
      setItem(k, v) { if (fail.local) throw new Error('QuotaExceededError'); local.set(k, String(v)); },
      removeItem(k) { local.delete(k); }, clear() { local.clear(); },
    },
    indexedDB: { open() { const req = {}; tick(() => req.onsuccess && req.onsuccess({ target: { result: db } })); return req; } },
    document: doc,
    navigator: {},
    location: { origin: 'http://127.0.0.1:58743', href: 'http://127.0.0.1:58743/studium.html', hostname: '127.0.0.1', reload() { log.reloads++; } },
    CustomEvent: function () {}, Blob: function (parts) { this.text = parts.join(''); },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    fetch: (u, o) => { log.fetches.push(String(u)); return opts.fetch ? opts.fetch(String(u), o) : Promise.reject(new Error('no network in tests')); },
    confirm: () => true, alert() {}, prompt: () => null, requestAnimationFrame: (f) => { f(); return 1; }, cancelAnimationFrame() {},
    addEventListener() {}, removeEventListener() {}, __log: log,
  };
  c.window = c; c.self = c; c.globalThis = c;
  vm.createContext(c);
  const blocks = [...SRC.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="module")[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  blocks.forEach((b, i) => vm.runInContext(b, c, { filename: 'studium.html#script' + i }));
  const ready = (doc._l && doc._l.DOMContentLoaded) || [];
  for (const f of ready) await f();
  await settle();
  const run = (code) => vm.runInContext(code, c);
  const $ = (sel) => doc.querySelector(sel);
  const key = (k) => doc.querySelector('[data-key="' + k + '"]');
  // A key press as the browser delivers it to the document's listeners.
  const press = async (k, target) => { for (const f of (doc._l.keydown || [])) await f({ key: k, target: target || doc.activeElement, preventDefault() {}, stopPropagation() {} }); await settle(); };
  return { c, run, doc, $, key, press, local, stores, fail, log };
}
const focus = (w) => focusName(w.doc);

(async function main() {
  // ── T1: keyed rendering and focus survival (R6) ──────────────────────────────────────────
  // d6a650e: render() replaced #view with innerHTML, so every node an action touched was new and
  // focus fell to <body> after each of these actions (ST-5); none of the named targets existed.
  await t('T1 keyed render keeps the focused node and its typed text across a re-render', async () => {
    const w = await boot();
    w.run("setTab('library')");
    const field = w.$('#paste-text');
    field.value = 'half-typed note'; field.focus();
    w.run('render()');
    assert(w.$('#paste-text') === field, 'the field was replaced');
    assert(field.value === 'half-typed note', 'typed text lost: ' + field.value);
    assert(focus(w) === '#paste-text', 'focus moved to ' + focus(w));
  });
  await t('T1 an unfocused field keeps unsaved text while its state is unchanged (R5)', async () => {
    const w = await boot();
    w.run("setTab('library')");
    w.$('#paste-name').value = 'Draft title';
    w.$('#course-name').focus();
    w.run('render()');
    assert(w.$('#paste-name').value === 'Draft title', 'unsaved title lost');
  });
  await t('T1 control: a refused AI-permission choice snaps the select back to the stored state', async () => {
    const w = await boot();
    w.run("setTab('library'); document.getElementById('course-name').value = 'CHEM 52'; createCourse();");
    const sel = w.doc.querySelector('select[aria-label^="AI permission"]');
    sel.focus(); sel.value = 'allowed';
    w.run('confirm = function() { return false; }');
    w.run("setCourseAi(S.subjects[0].id, 'allowed')");
    assert(w.run('S.subjects[0].ai') === 'manual', 'state changed');
    assert(w.doc.querySelector('select[aria-label^="AI permission"]').value === 'manual', 'select still shows allowed');
  });

  // The ten scripted actions of PLAN T1, in the order a first session meets them.
  const w = await boot();
  await t('T1 focus 1/10 add course → the course name field, cleared', async () => {
    w.run("setTab('library')");
    w.$('#course-name').value = 'CHEM 52';
    w.$('#course-name').focus();
    w.run('createCourse()');
    assert(focus(w) === '#course-name', 'focus on ' + focus(w));
    assert(w.$('#course-name').value === '', 'field not cleared');
  });
  await t('T1 focus 2/10 add note → the next step for the new note', async () => {
    w.$('#paste-name').value = 'Equilibrium';
    w.$('#paste-text').value = 'Le Chatelier: a system at equilibrium shifts to oppose a change.';
    await w.run('addPaste()'); await settle();
    const f = focus(w);
    assert(f === '#intake-course-0' || f === 'k:paste-saved-make', 'focus on ' + f);
    assert(w.$('#paste-text').value === '' && w.$('#paste-name').value === '', 'paste fields not cleared');
  });
  await t('T1 focus 3/10 confirm organisation → the organised note\'s Read control', async () => {
    // T7 skips this step when nothing is ambiguous; it is forced here with a second course.
    w.run("S.subjects = S.subjects.concat([{ id: 'subjB', name: 'MATH 71', docNames: [], examDate: null, ai: 'manual' }]); saveSubjects(); _weekBeginIntake(['Equilibrium']); render();");
    await w.run('confirmWeekIntake()'); await settle();
    assert(focus(w) === 'k:read:Equilibrium', 'focus on ' + focus(w));
  });
  await t('T1 control: focus 4/10 open the card form → Front', async () => {
    w.run("setLibrarySection('cards'); openNewCard()");
    assert(focus(w) === '#new-front', 'focus on ' + focus(w));
  });
  await t('T1 control: focus 5/10 save a card → Front again, emptied for the next card', async () => {
    w.$('#new-front').value = 'What does Le Chatelier say?';
    w.$('#new-back').value = 'An equilibrium shifts to oppose a change.';
    await w.run('saveNewCard()'); await settle();
    assert(w.run('S.cards.length') === 1, 'card not saved');
    assert(focus(w) === '#new-front', 'focus on ' + focus(w));
    assert(w.$('#new-front').value === '', 'Front still holds the saved text');
  });
  await t('T1 focus 6/10 reveal → the Good rating button', async () => {
    await w.run("setTab('study'); startTodaySession('standard')"); await settle();
    assert(focus(w) === '#today-reveal' || w.$('#today-reveal'), 'no reveal control');
    await w.press(' ', w.doc.body);
    assert(w.run('S.todayFlipped') === true, 'Space did not reveal');
    assert(focus(w) === 'k:rate-3', 'focus on ' + focus(w));
  });
  await t('T1 focus 7/10 rate (key 3 from the focused button) → the session summary\'s next step', async () => {
    await w.press('3'); await settle(40);
    assert(w.run('S.reviewJournal.length') === 1, 'the rating key did nothing from a focused button');
    assert(focus(w) === 'k:summary-next', 'focus on ' + focus(w));
  });
  await t('T1 focus 10/10 end session → the suggested next action', async () => {
    w.run('endTodaySession()');
    assert(focus(w) === 'k:next-action', 'focus on ' + focus(w));
  });

  console.log('c25-contract.test.js: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
