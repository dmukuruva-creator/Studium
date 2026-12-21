#!/usr/bin/env node
'use strict';
// Cycle 25 audit pins (.cycle/cycles/cycle-25: red-team, UX evaluators and reviews). Each pin failed
// on c654c35 (the produced cycle, before these fixes) for the reason stated beside it; a test named
// "control" passed there too and guards behaviour the fix must keep. The run against a
// `git archive c654c35` copy is recorded in the cycle report.
//
// The app runs whole, as in tests/c25-contract.test.js: every inline <script> block of
// studium.html in one vm context with a fake IndexedDB, a Map-backed localStorage and the small
// live DOM of tests/_fakedom.js; DOMContentLoaded is fired. Only the network is stubbed. The fake
// IndexedDB can also refuse the writes of one store (fail.fn), so a review-row delete can fail
// while card writes succeed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const { fakeDocument, focusName } = require('./_fakedom');

const HTML = process.argv[2] && /\.html$/.test(process.argv[2]) ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'studium.html');
const SRC = fs.readFileSync(HTML, 'utf8');
const BODY = SRC.slice(SRC.indexOf('<body>') + 6, SRC.indexOf('<script', SRC.indexOf('<body>')));

let passed = 0, failed = 0;
const only = process.argv[2] && !/\.html$/.test(process.argv[2]) ? process.argv[2] : '';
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
  // fail.fn(store), when set, refuses the write of one store (the red-team harness's idea, C25 audit).
  const fail = { idb: false, local: false, fn: null };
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
        if (fail.idb || (fail.fn && fail.fn(store))) { tx.error = new Error('QuotaExceededError'); tx.onerror && tx.onerror({ target: tx }); tx.onabort && tx.onabort({ target: tx }); return; }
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

// Shared setups.
async function reviewing(opts, cards) {
  const w = await boot(opts);
  w.run('S.cards = [' + (cards || "_newSelfCard({front: 'F1', back: 'B1'}, 101), _newSelfCard({front: 'F2', back: 'B2'}, 102)") + ']; saveCards();');
  await settle();
  await w.run("setTab('study'); startTodaySession('standard')"); await settle();
  w.run('S.todayFlipped = true; render()');
  return w;
}
async function library(cards) {
  const w = await boot();
  w.run('S.cards = [' + (cards || "_newSelfCard({front: 'F1', back: 'B1'}, 101), _newSelfCard({front: 'F2', back: 'B2'}, 102)") + ']; saveCards();');
  await settle();
  w.run("setTab('library'); setLibrarySection('cards'); render()");
  return w;
}
const undoBtn = (w) => w.doc.querySelector('#toast [data-act="uiUndo"]');
const undoId = (w) => { assert(undoBtn(w), 'no undo offered'); return JSON.parse(undoBtn(w).getAttribute('data-args'))[0]; };
const cardJSON = (w, id) => w.run('JSON.stringify(S.cards.find(function(c){return c.id===' + id + '}))');
const toasts = (w) => w.run('JSON.stringify(_uiToastTexts())');
const tasks404 = (u) => /\/tasks\/today/.test(u) ? Promise.resolve({ ok: false, status: 404, json: async () => ({}) })
  : /\/worklog\/export/.test(u) ? Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) }) : Promise.reject(new Error('no network in tests'));

(async function main() {
  // ── A1: the keyed renderer reused inputs across items ─────────────────────────────────────
  // c654c35: the Library card face had no key, so fcGo kept the same <textarea> and its typed text;
  // submitting then recorded card A's attempt as card B's.
  await t('A1 Library: a typed attempt does not follow fcGo to the next card', async () => {
    const w = await library("_newSelfCard({front: 'Prove A', back: 'ref A', kind: 'proof'}, 101), _newSelfCard({front: 'Prove B', back: 'ref B', kind: 'proof'}, 102)");
    const first = w.run('_filteredCards(S.fcFilt)[S.fcIdx].id');
    w.$('#card-attempt-ans').value = 'my proof of A'; w.run('setCardAttemptText(' + first + ", 'my proof of A')");
    w.doc.body.focus();
    w.run('fcGo(1)');
    const next = w.run('_filteredCards(S.fcFilt)[S.fcIdx].id');
    assert(next !== first, 'setup: fcGo did not move');
    assert(w.$('#card-attempt-ans').value === '', 'card ' + next + ' shows the attempt typed for card ' + first + ': ' + JSON.stringify(w.$('#card-attempt-ans').value));
    assert(w.run('_cardAttemptState(' + first + ').text') === 'my proof of A', 'the first card lost its draft');
  });
  // c654c35: the quiz attempt form had no key, so Skip kept the field and its text.
  await t('A1 Today: Skip does not carry the typed answer to the next question', async () => {
    const w = await boot();
    w.run("S.todayQ = [{type:'quiz', q:{question:'Q1', answer:'a'}}, {type:'quiz', q:{question:'Q2', answer:'b'}}]; S.todayIdx = 0; S.todayActive = true;"
      + " S.todayStats = {start: Date.now(), quiz: [], cards: 0, again: 0, byTopic: {}, missed: [], mainLen: 2}; S.tab = 'study'; render()");
    const ta = w.$('#today-q-ans'); assert(ta, 'setup: no answer field');
    ta.value = 'answer to Q1'; w.run("S.todayAns = 'answer to Q1'");
    w.doc.body.focus();
    w.run('todayNextQ()');
    assert(w.$('#today-q-ans') && w.$('#today-q-ans').value === '', 'Q2 shows the answer typed for Q1: ' + JSON.stringify(w.$('#today-q-ans') && w.$('#today-q-ans').value));
  });
  // c654c35: _uiPatchNode kept an unfocused field's live value whenever its default text was the
  // same, even when the field now belonged to another item (different action arguments).
  await t('A1 _uiPatchNode: an unfocused field that now belongs to another item takes its value', async () => {
    const w = await boot();
    w.run("var __host = document.createElement('div'); document.body.appendChild(__host); __host.innerHTML = '<textarea data-args=\"[1]\"></textarea>'; var __ta = __host.firstChild; __ta.value = 'typed for 1';"
      + " _uiMorph(__host, _uiParse('<textarea data-args=\"[2]\"></textarea>'));");
    assert(w.run('__host.firstChild === __ta'), 'setup: the node was replaced');
    assert(w.run('__ta.value') === '', 'item 2 shows the text typed for item 1: ' + JSON.stringify(w.run('__ta.value')));
  });
  await t('A1 control: an unfocused field for the same item keeps its unsaved text (R5)', async () => {
    const w = await boot();
    w.run("var __host = document.createElement('div'); document.body.appendChild(__host); __host.innerHTML = '<textarea data-args=\"[1]\"></textarea>'; var __ta = __host.firstChild; __ta.value = 'unsaved';"
      + " _uiMorph(__host, _uiParse('<textarea data-args=\"[1]\"></textarea>'));");
    assert(w.run('__ta.value') === 'unsaved', 'unsaved text lost');
  });

  // ── A2: the reused file input ──────────────────────────────────────────────────────────────
  // c654c35: #file-inp kept its value across renders, so choosing the same file again fired no
  // change event; the handler never cleared it.
  await t('A2 the file input is cleared once its files are taken, and its handler is constant', async () => {
    const w = await boot();
    w.run("setTab('library'); setLibrarySection('docs')");
    const fi = w.$('#file-inp'); assert(fi, 'setup: no file input');
    const handler = fi.getAttribute('onchange');
    assert(!/\+|\$\{/.test(handler), 'the handler carries data: ' + handler);
    fi.value = 'C:\\fakepath\\notes.txt'; fi.files = [];
    w.c.__fi = fi;
    w.run('(function(){' + handler + '}).call(__fi)'); await settle(40);
    assert(fi.value === '', 'the input still holds the chosen file, so the same file cannot be chosen again: ' + fi.value);
  });

  // ── A3: delete and suspend persist before claiming, and their undo ─────────────────────────
  // c654c35: deleteCard removed the card, toasted "Card deleted." and offered Undo before (and
  // whatever) the write did.
  await t('A3 a refused delete keeps the card, shows a failure in place and offers no undo', async () => {
    const w = await library();
    w.fail.idb = true; w.fail.local = true;
    const ok = await w.run('UI_ACTIONS.deleteCard([101])'); await settle(40);
    assert(w.run('S.cards.some(function(c){return c.id===101})'), 'the card left memory although the delete was not saved');
    assert(ok === false, 'deleteCard reported success: ' + ok);
    assert(!undoBtn(w) && !/Card deleted/.test(toasts(w)), 'success or undo shown for a refused delete: ' + toasts(w));
    assert(w.key('fail-cards'), 'no failure state in the cards view');
  });
  // c654c35: on a protected (unreadable) store the card left memory, then the save was refused.
  await t('A3 delete on a protected store changes nothing and says so', async () => {
    const w = await library();
    w.run("_idbUnavailable.cards = 'read'; render()");
    await w.run('UI_ACTIONS.deleteCard([101])'); await settle(40);
    assert(w.run('S.cards.length') === 2 && w.stores.cards.size === 2, 'memory ' + w.run('S.cards.length') + ', store ' + w.stores.cards.size);
    assert(!undoBtn(w), 'an undo was offered');
    assert(w.key('fail-cards'), 'no failure state');
  });
  // c654c35: suspendCard marked the card and offered Undo without checking either write.
  await t('A3 a refused suspend (suspended list not saved) restores memory and the store, with no undo', async () => {
    const w = await reviewing();
    const before = cardJSON(w, 101);
    w.fail.local = true;
    const ok = await w.run('UI_ACTIONS.suspendCard([101])'); await settle(40);
    assert(cardJSON(w, 101) === before && !w.stores.cards.get('101').suspended, 'the card stayed suspended although the suspended list was not saved');
    assert(ok === false, 'suspendCard reported success: ' + ok);
    assert(!undoBtn(w), 'an undo was offered');
    assert(w.key('fail-review'), 'no failure state in the review');
  });
  // c654c35: the view change dismissed the toast and deleted its undo function with it.
  await t('A3 delete, then a view change, then Undo restores the card in memory and in the store', async () => {
    const w = await library();
    const before = w.run('JSON.stringify(S.cards)');
    await w.run('UI_ACTIONS.deleteCard([101])'); await settle(40);
    assert(w.stores.cards.size === 1, 'setup: delete not saved');
    const id = undoId(w);
    w.run("setTab('study')");
    assert(undoBtn(w), 'the Undo toast went with the view change');
    const r = await w.run('_uiUndoRun(' + id + ')'); await settle(40);
    assert(r === true, 'undo returned ' + r);
    assert(w.run('JSON.stringify(S.cards)') === before, 'memory not restored');
    assert(w.stores.cards.has('101'), 'store not restored');
  });
  // c654c35: three later toasts evicted the delete's toast and its undo.
  await t('A3 the delete undo is not evicted by the three-toast cap', async () => {
    const w = await library();
    await w.run('UI_ACTIONS.deleteCard([101])'); await settle(40);
    const id = undoId(w);
    w.run("toast('a'); toast('b'); toast('c')");
    assert(w.run('!!_uiUndoFns[' + id + ']'), 'undo dropped by the toast cap');
    assert(await w.run('_uiUndoRun(' + id + ')') === true && w.run('S.cards.length') === 2, 'undo did not restore');
  });
  // c654c35: the delete's undo put the card back in memory and claimed success without checking its write.
  await t('A3 a refused undo of a delete leaves it deleted and says so', async () => {
    const w = await library();
    await w.run('UI_ACTIONS.deleteCard([101])'); await settle(40);
    const id = undoId(w);
    w.fail.idb = true; w.fail.local = true;
    const r = await w.run('_uiUndoRun(' + id + ')'); await settle(40);
    assert(r === false, 'undo reported success: ' + r);
    assert(!w.run('S.cards.some(function(c){return c.id===101})') && !w.stores.cards.has('101'), 'memory and store disagree after a refused undo');
    assert(w.key('fail-cards'), 'no failure state');
  });

  // ── A4: undo of a rating ───────────────────────────────────────────────────────────────────
  const proofCards = "_newSelfCard({front: 'Prove A', back: 'ref A', kind: 'proof'}, 101), _newSelfCard({front: 'F2', back: 'B2'}, 102)";
  // c654c35: the rating deleted the submitted attempt and the undo did not restore it, so the
  // reference was hidden again, no rating buttons were drawn and focus fell to <body>.
  await t('A4 undo of a task-card rating restores the submitted attempt and focus on the rating', async () => {
    const w = await boot();
    w.run('S.cards = [' + proofCards + ']; saveCards();'); await settle();
    await w.run("setTab('study'); startTodaySession('standard')"); await settle();
    w.$('#card-attempt-ans').value = 'long proof attempt'; w.run("submitCardAttempt(101, 'today')");
    assert(await w.run('rateCard(101, 3)') === true, 'setup: rating failed'); await settle(40);
    await w.run('_uiUndoRun(' + undoId(w) + ')'); await settle(40);
    const a = w.run("JSON.stringify(S.cardAttempts['101'] || null)");
    assert(JSON.parse(a) && JSON.parse(a).text === 'long proof attempt' && JSON.parse(a).submitted === true, 'attempt not restored: ' + a);
    assert(focus(w) === 'k:rate-3', 'focus on ' + focus(w));
  });
  // c654c35 (red-team a11): after undoing card 101, the Retry of card 102's refused rating was
  // still live and rated card 102 while card 101 was on screen.
  await t('A4 undo clears a stale failure and its Retry', async () => {
    const w = await reviewing();
    await w.run('rateCard(101, 3)'); await settle(40);
    const id = undoId(w);
    w.run('S.todayFlipped = true; render()');
    w.fail.idb = true; w.fail.local = true;
    await w.run('rateCard(102, 1)'); await settle(40);
    w.fail.idb = false; w.fail.local = false;
    assert(w.key('fail-review'), 'setup: no failure for the refused rating');
    await w.run('UI_ACTIONS.uiUndo([' + id + '])'); await settle(40);
    assert(w.run('S.uiFail') === null && !w.doc.querySelector('[data-act="uiRetry"]'), 'a stale failure or Retry survived the undo');
    assert(w.run('Object.keys(_uiRetryFns).length') === 0, 'a retry function survived the undo');
  });
  // c654c35 (red-team a1 A): a rating made while an undo was in flight was then overwritten by the
  // undo's session restore.
  await t('A4 no new rating is taken while an undo is in flight', async () => {
    const w = await reviewing();
    const b102 = cardJSON(w, 102);
    await w.run('rateCard(101, 3)'); await settle(40);
    const p = w.run('UI_ACTIONS.uiUndo([' + undoId(w) + '])');
    w.run('S.todayFlipped = true');
    const r = await w.run('rateCard(102, 3)');
    await p; await settle(60);
    assert(r === false, 'a rating was taken during the undo');
    assert(cardJSON(w, 102) === b102, 'card 102 changed during the undo');
    assert(w.run('S.todayIdx') === 0 && w.run('S.reviewJournal.length') === 0, 'idx ' + w.run('S.todayIdx') + ', journal ' + w.run('S.reviewJournal.length'));
  });
  // c654c35 (red-team a1 B): a failed review-row delete was swallowed: the card was restored and the
  // in-memory row dropped while the stored row stayed.
  await t('A4 a failed review-row delete during undo is shown, and memory and the store still agree', async () => {
    const w = await reviewing();
    await w.run('rateCard(101, 3)'); await settle(40);
    const rated = cardJSON(w, 101);
    w.fail.fn = (s) => s === 'reviews';
    const r = await w.run('_uiUndoRun(' + undoId(w) + ')'); await settle(40);
    assert(r === false, 'undo reported success: ' + r);
    assert(w.key('fail-review'), 'no failure state');
    assert(w.run('S.reviewJournal.length') === 1 && w.stores.reviews.size === 1, 'journal ' + w.run('S.reviewJournal.length') + ' in memory, ' + w.stores.reviews.size + ' stored');
    assert(cardJSON(w, 101) === rated && JSON.stringify(w.stores.cards.get('101')) === rated, 'the card does not match its stored rating');
  });
  // c654c35 (red-team a1 C): a refused rating whose review row could not be removed left a row in the
  // store and none in memory, silently.
  await t('A4 a refused rating whose review row cannot be removed keeps it in memory, voided, and says so', async () => {
    const w = await reviewing();
    const before = cardJSON(w, 101);
    let n = 0;
    w.fail.fn = (s) => { if (s === 'cards') return true; if (s === 'reviews') { n++; return n >= 2; } return false; };
    w.fail.local = true;
    const ok = await w.run('rateCard(101, 3)'); await settle(60);
    assert(ok === false && cardJSON(w, 101) === before, 'setup: the rating was not refused');
    assert(w.stores.reviews.size === 1, 'setup: the review row was removed');
    assert(w.run('S.reviewJournal.length') === 1 && w.run('S.reviewJournal[0].voided') === true, 'memory journal: ' + w.run('JSON.stringify(S.reviewJournal)'));
    assert(w.run('_courseEvidence(S.reviewJournal, S.cards, S.subjects).reduce(function(n, r){return n + r.reviews}, 0)') === 0, 'a voided row counts as a review');
    assert(w.key('fail-review') && /record of this rating/.test(w.key('fail-review').textContent), 'the leftover record is not mentioned: ' + (w.key('fail-review') || {}).textContent);
  });

  // ── A5, A6: course hue and ids ─────────────────────────────────────────────────────────────
  // c654c35: _courseHue looked the course up by object identity, so a copy got hue 0 (c-0).
  await t('A5 _courseHue gives a copy of a course (activeSubjects) its creation-order hue', async () => {
    const w = await boot();
    w.run("S.subjects = [{ id: 'a', name: 'A', docNames: [], examDate: null, ai: 'manual' }, { id: 'b', name: 'B', docNames: [], examDate: null, ai: 'manual' }]");
    assert(w.run('_courseHue(Object.assign({}, S.subjects[1]))') === 2, 'copy: ' + w.run('_courseHue(Object.assign({}, S.subjects[1]))'));
    assert(w.run('_courseHue(activeSubjects()[1])') === 2, 'activeSubjects copy: ' + w.run('_courseHue(activeSubjects()[1])'));
  });
  // c654c35: ids were 'subj' + Date.now(), so courses made in one millisecond collided (red-team a10).
  await t('A6 courses made in the same millisecond get distinct ids and rows', async () => {
    const w = await boot();
    const realNow = Date.now;
    try {
      Date.now = () => 1767225600000;
      w.run("setTab('library')");
      ['CHEM 52', 'MATH 71', 'PHYS 13'].forEach((n) => { w.$('#course-name').value = n; w.run('createCourse()'); });
    } finally { Date.now = realNow; }
    const ids = JSON.parse(w.run('JSON.stringify(S.subjects.map(function(c){return c.id}))'));
    assert(new Set(ids).size === 3, 'ids collide: ' + ids.join(', '));
    assert(w.doc.querySelectorAll('[data-key^="course:"]').length === 3, 'not one row per course');
  });

  // ── B7: auto-filing never makes a note AI-eligible silently ────────────────────────────────
  // c654c35: with one course, or the scope set to a course, a paste was filed there without asking,
  // even when that course allowed AI (red-team a5).
  await t('B7 a paste is not filed into an AI-allowed course without an explicit choice', async () => {
    const w = await boot();
    w.run("S.subjects = [{ id: 'subjA', name: 'ONLY', docNames: [], examDate: null, ai: 'allowed', color: 1 }]; saveSubjects(); setTab('library'); setLibrarySection('docs')");
    w.$('#paste-text').value = 'Any note'; await w.run('addPaste()'); await settle(40);
    assert(w.run('_docAiAllowed(S.docs[0].name)') === false, 'the note became AI-eligible without a choice');
    assert(w.run('S.weekIntake.length') === 1, 'no organise step');
    assert(w.run("S.readingDoc === S.docs[0].name") && w.run('S.weekIntake.length') === 1, 'first import did not open the note while retaining its organization draft');
    const w2 = await boot();
    w2.run("S.subjects = [{ id: 'subjA', name: 'AI COURSE', docNames: [], examDate: null, ai: 'allowed' }, { id: 'subjB', name: 'MANUAL', docNames: [], examDate: null, ai: 'manual' }]; saveSubjects(); S.sectionScope = 'subj:subjA'; setTab('library'); setLibrarySection('docs')");
    w2.$('#paste-text').value = 'Problem set 3 solutions'; await w2.run('addPaste()'); await settle(40);
    assert(w2.run('_docAiAllowed(S.docs[0].name)') === false && w2.run('S.weekIntake.length') === 1, 'scoped AI course: filed without asking');
  });
  await t('B7 control: with one manual-only course a paste is still filed at once', async () => {
    const w = await boot();
    w.run("S.subjects = [{ id: 'subjM', name: 'MANUAL', docNames: [], examDate: null, ai: 'manual' }]; saveSubjects(); setTab('library'); setLibrarySection('docs')");
    w.$('#paste-text').value = 'Any note'; await w.run('addPaste()'); await settle(40);
    assert(w.run('(_docCourse(S.docs[0].name) || {}).id') === 'subjM' && w.run('S.weekIntake.length') === 0, 'not filed');
  });

  // ── B8: the estimate ───────────────────────────────────────────────────────────────────────
  // c654c35: T5 removed the estimate field, so est_min was always null.
  await t('B8 a logged block with an estimate exports est_min', async () => {
    const posts = [];
    const w = await boot({ fetch: (u, o) => { if (/\/worklog\/export/.test(u)) posts.push(JSON.parse(o.body)); return tasks404(u, o); } });
    w.run('pomoQuickStart()'); w.run("workOpenCloseout('completed')"); await settle(20);
    assert(w.$('#work-est'), 'no estimate field in Log this block');
    w.$('#work-focus').value = '4'; w.$('#work-task').value = 'Problem set 4'; w.$('#work-lane').value = w.run('WORK_LANES[0]'); w.$('#work-project').value = 'MATH 71';
    w.$('#work-est').value = '0';
    w.run('workFinishCloseout()'); await settle(20);
    assert(posts.length === 0 && w.run('S.workDraft && S.workDraft.status') === 'closeout', 'an invalid estimate was logged');
    w.$('#work-est').value = '30';
    w.run('workFinishCloseout()'); await settle(40);
    assert(posts.length === 1 && posts[0].est_min === 30, 'est_min: ' + (posts[0] && posts[0].est_min));
    w.c.__rec = posts[0];
    assert(w.run('_validateWorkRecord(__rec).ok') === true, 'record rejected by its own validator');
  });

  // ── C9–C13: the second evaluator's severity-2 findings ─────────────────────────────────────
  // c654c35: Front, Back, Note and Rubric had <p> captions, not labels (WCAG 1.3.1).
  await t('C9 the card form fields have <label for> names', async () => {
    const w = await boot();
    w.run("setTab('library'); setLibrarySection('cards'); openNewCard()");
    const missing = ['new-front', 'new-back', 'new-note', 'new-rubric'].filter((id) => !w.doc.querySelector('label[for="' + id + '"]'));
    assert(!missing.length, 'no label for ' + missing.join(', '));
  });
  // c654c35: after a save the draft was dropped, so the second card from the same note had no source.
  await t('C10 Make a card keeps the note across consecutive saves and offers the way back', async () => {
    const w = await boot();
    w.run("setTab('library')"); w.$('#course-name').value = 'CHEM 52'; w.run('createCourse()');
    w.$('#course-name').value = 'MATH 71'; w.run('createCourse()');
    w.run("S.sectionScope = 'subj:' + S.subjects[0].id; setLibrarySection('docs')");
    w.$('#paste-name').value = 'Equilibrium'; w.$('#paste-text').value = 'Le Chatelier.'; await w.run('addPaste()'); await settle(40);
    w.run("S.sectionScope = 'all'; openReader('Equilibrium')");
    w.run("UI_ACTIONS.makeCardFrom(['Equilibrium'])");
    w.$('#new-front').value = 'Q1'; w.$('#new-back').value = 'A1';
    await w.run('saveNewCard()'); await settle(40);
    assert(w.$('#new-doc') && w.$('#new-doc').value === 'Equilibrium', 'source document reset after the first save: ' + (w.$('#new-doc') || {}).value);
    assert(w.$('#new-front').value === '' && w.$('#new-back').value === '', 'text fields not reset');
    w.$('#new-front').value = 'Q2'; w.$('#new-back').value = 'A2';
    await w.run('saveNewCard()'); await settle(40);
    const last = JSON.parse(w.run('JSON.stringify(S.cards[S.cards.length - 1])'));
    assert(last.sourceDoc === 'Equilibrium' && last.courseId === w.run('S.subjects[0].id'), 'second card lost its source: ' + JSON.stringify(last));
    const back = w.key('card-saved-back');
    assert(back && /Back to the note/.test(back.textContent), 'no Back to the note');
    w.run('UI_ACTIONS.openReader(' + back.getAttribute('data-args') + ')');
    assert(w.run('S.readingDoc') === 'Equilibrium', 'Back to the note did not open the note');
  });
  // c654c35: no keyboard save in the card form.
  await t('C11 Cmd+Enter and Ctrl+Enter save the card form', async () => {
    const w = await boot();
    w.run("setTab('library'); setLibrarySection('cards'); openNewCard()");
    const press = async (mods, front) => {
      w.$('#new-front').value = front; w.$('#new-back').value = 'back';
      const form = w.$('#new-card-form'), h = form.getAttribute('onkeydown');
      assert(h, 'the card form has no key handler');
      w.c.__f = form; w.c.__ev = Object.assign({ key: 'Enter', preventDefault() {} }, mods);
      w.run('(function(event){' + h + '}).call(__f, __ev)'); await settle(40);
    };
    await press({ metaKey: true }, 'cmd front');
    await press({ ctrlKey: true }, 'ctrl front');
    assert(w.run('S.cards.length') === 2, 'cards saved: ' + w.run('S.cards.length'));
  });
  // c654c35: the Retry button had no key and nothing focused it.
  await t('C12 after a failed card save, focus is on Retry', async () => {
    const w = await boot();
    w.run("setTab('library'); setLibrarySection('cards'); openNewCard()");
    w.$('#new-front').value = 'q'; w.$('#new-back').value = 'a';
    w.fail.idb = true; w.fail.local = true;
    await w.run('saveNewCard()'); await settle(40);
    assert(focus(w) === 'k:retry-card-form', 'focus on ' + focus(w));
  });
  // c654c35: startTodaySession rendered with no focus request, so focus fell to <body>.
  await t('C12 entering a review session focuses the first item', async () => {
    const w = await boot();
    w.run("S.cards = [_newSelfCard({front: 'F1', back: 'B1'}, 101)]; saveCards();"); await settle();
    w.run("setTab('study')");
    w.doc.body.focus();
    await w.run("startTodaySession('standard')"); await settle();
    assert(focus(w) === '#today-reveal', 'focus on ' + focus(w));
  });
  // c654c35: the deleted card's form went and focus fell to <body>.
  await t('C12 after delete, focus is on the Undo', async () => {
    const w = await library();
    w.run("editCardStart(101)");
    w.doc.querySelector('[data-act="deleteCard"]').focus();
    await w.run('UI_ACTIONS.deleteCard([101])'); await settle(40);
    const a = w.doc.activeElement;
    assert(a && a.getAttribute('data-act') === 'uiUndo', 'focus on ' + focus(w));
  });
  // c654c35: Do not log removed the panel's controls and focus fell to <body>; its undo too.
  await t('C12 after Do not log focus is on its Undo, and after the undo on the block', async () => {
    const w = await boot({ fetch: tasks404 });
    w.run('pomoQuickStart()'); w.run("workOpenCloseout('completed')"); await settle(20);
    w.doc.querySelector('[onclick="workDiscardBlock()"]').focus();
    w.run('workDiscardBlock()');
    const a = w.doc.activeElement;
    assert(a && a.getAttribute('data-act') === 'uiUndo', 'after Do not log: focus on ' + focus(w));
    w.run('UI_ACTIONS.uiUndo(' + a.getAttribute('data-args') + ')');
    assert(w.run('S.workDraft && S.workDraft.status') === 'closeout', 'setup: undo did not restore the block');
    assert(focus(w) === '#work-focus', 'after its undo: focus on ' + focus(w));
  });
  // c654c35: leaving after the summary asked "Leave this study view?" although nothing was in progress.
  await t('C13 leaving a finished session (summary shown) asks nothing', async () => {
    const w = await reviewing(undefined, "_newSelfCard({front: 'F1', back: 'B1'}, 101)");
    await w.run('rateCard(101, 3)'); await settle(40);
    assert(w.key('summary-next'), 'setup: no summary');
    let asked = 0; w.c.confirm = () => { asked++; return false; };
    w.run("setTab('library')");
    assert(asked === 0 && w.run('S.tab') === 'library', 'asked ' + asked + ' time(s); tab ' + w.run('S.tab'));
  });
  await t('C26 saving a week card confirms inline after returning to its week', async () => {
    const w = await boot();
    w.run("S.subjects=[{id:'chem',name:'CHEM',docNames:['N'],examDate:null,ai:'manual',color:1}]; S.docs=[{name:'N',content:'Note.',weeks:['1']}]; setDocs(S.docs); S.tab='library'; S.librarySection='cards'; S.weekView='wk:chem:1'; S.newCardOpen=true; S.newCardReturnWeek='wk:chem:1'; S.newCardDraft={dirty:false,front:'Question',back:'Answer',note:'',kind:'',rubric:'',doc:'N',course:'chem',locator:'',section:'',weekScope:'wk:chem:1'}; render()");
    await w.run('saveNewCard()'); await settle(40);
    assert(w.run("S.weekView === 'wk:chem:1'") && w.key('week-card-saved'), 'no inline confirmation in the returned week');
    assert(!w.run("_uiToastTexts().some(function(t){return /Card added/.test(t)})"), 'a success toast still covered the week');
  });
  await t('C26 Enter on the session summary takes its suggested next learning step', async () => {
    const w = await reviewing();
    w.run('S.todayIdx = S.todayQ.length; render()');
    assert(w.$('#summary-act'), 'summary next step missing');
    await w.press('Enter', w.doc.body);
    assert(!w.run('S.todayActive') && w.run("S.tab === 'library' && S.librarySection === 'cards' && S.newCardOpen"), 'Enter did not take the suggested learning action');
  });
  await t('C26 rating undo survives navigation and restores the same session card', async () => {
    const w = await reviewing();
    const id = w.run('S.todayQ[S.todayIdx].id');
    await w.run('rateCard(' + id + ', 3)'); await settle(30);
    assert(w.run('S.todayIdx') === 1, 'rating did not advance');
    w.run("setTab('progress'); setTab('settings'); setTab('library'); resumeReviewSession()");
    assert(w.run('S.todayIdx') === 1 && w.run('S.todayActive'), 'session position changed on return');
    const undo = undoBtn(w); assert(undo, 'rating undo was cleared during navigation');
    await w.run('_uiUndoRun(' + JSON.parse(undo.getAttribute('data-args'))[0] + ')'); await settle(30);
    assert(w.run('S.todayIdx') === 0 && w.run('S.todayActive'), 'undo did not restore the card and session position');
  });
  await t('C26 navigation suspends an active review without a confirmation', async () => {
    const w = await reviewing();
    let asked = 0; w.c.confirm = () => { asked++; return false; };
    w.run("setTab('library')");
    assert(asked === 0 && w.run('S.tab') === 'library' && w.run('S.reviewSuspended'), 'session did not suspend cleanly');
    w.run('resumeReviewSession()');
    assert(w.run('S.tab') === 'study' && w.run('S.todayActive') && !w.run('S.reviewSuspended'), 'session did not resume');
  });

  await t('C26 default Today exposes first-use paste and file input directly', async () => {
    const w = await boot();
    assert(w.$('#paste-text') && w.$('#drop-zone') && /Start with your notes/.test(w.$('#view').textContent || w.$('#view').innerHTML), 'empty profile did not land on first-use Today');
  });
  await t('C26 Enter saves a note-linked two-field card composer', async () => {
    const w = await boot();
    w.run("S.docs=[{name:'Equilibrium',content:'Le Chatelier.'}]; setDocs(S.docs); openReader('Equilibrium'); makeCardFrom('Equilibrium')");
    w.$('#new-front').value = 'Question'; w.$('#new-back').value = 'Answer';
    const form = w.$('#new-card-form'), handler = form.getAttribute('onkeydown');
    w.c.__form = form; w.c.__event = { key:'Enter', target:w.$('#new-back'), preventDefault(){} };
    await w.run('(function(event){' + handler + '}).call(__form,__event)'); await settle(30);
    assert(w.run('S.cards.length') === 1 && w.run("S.cards[0].sourceDoc === 'Equilibrium'"), 'Enter did not save the linked card');
  });
  await t('C26 first use suggests an existing course locally and keeps it manual only', async () => {
    const w = await boot();
    w.run("S.subjects=[{id:'chem',name:'CHEM 052',docNames:[],examDate:null,ai:'manual',color:1}]; S.docs=[{name:'CHEM 052 chapter.pdf',content:'# CHEM 052 Chapter Notes.'}]; saveSubjects(); setDocs(S.docs); openReader(S.docs[0].name);");
    assert(/Use this course/.test(w.$('#view').textContent || w.$('#view').innerHTML), 'no local course suggestion');
    await w.run("acceptCourseSuggestion(S.docs[0].name)"); await settle(30);
    assert(w.run("_docCourse(S.docs[0].name).id") === 'chem' && w.run("S.subjects[0].ai") === 'manual', 'suggestion changed AI policy or was not applied');
  });
  await t('C26 no course match creates a manual-only course from the note title', async () => {
    const w = await boot();
    w.run("S.docs=[{name:'New Lecture.md',content:'# Lecture 7: Thermodynamics\\nNotes.'}]; setDocs(S.docs); openReader(S.docs[0].name);");
    await w.run("acceptCourseSuggestion(S.docs[0].name)"); await settle(30);
    assert(w.run("S.subjects.length") === 1 && w.run("S.subjects[0].name") === 'Lecture 7: Thermodynamics' && w.run("S.subjects[0].ai") === 'manual', 'course was not created safely');
  });

  // ── D14–D18: nits ──────────────────────────────────────────────────────────────────────────
  // c654c35: the print block's :root (0,1,0) lost to :root[data-ramp="vellum"] (0,2,0) in light.
  await t('D14 print resets beat a light candidate ramp (:root[data-ramp])', async () => {
    const m = /@media print\{\s*@page\{[^}]*\}\s*([^{]*)\{--bg:#fff/.exec(SRC);
    const sels = m ? m[1].split(',').map((s) => s.trim()) : [];
    assert(sels.includes(':root[data-ramp]'), 'print selectors: ' + sels.join(' '));
  });
  // c654c35: "AI on · asks before sending" (it does not ask; sending is the user's request).
  await t('D15 the status line says "AI on · sends only when you ask"', async () => {
    const w = await boot();
    w.run("S.cfg.activeModel = 'claude-sonnet-5'; S.cfg.anthropicKey = '__saved__'; S.subjects = [{ id: 's1', name: 'C', docNames: ['N'], examDate: null, ai: 'allowed' }]; S.docs = [{ name: 'N', content: 'x', addedAt: 1 }]; setTab('library'); openReader('N')");
    assert(w.$('#topbar-model').textContent.trim() === 'AI on · sends only when you ask', w.$('#topbar-model').textContent.trim());
  });
  // c654c35: "Could not save cmap." (a raw store id), and the GRE coach named the provider and model.
  await t('D16 failures name stores in plain words; the GRE coach note is provider-neutral', async () => {
    const w = await boot();
    w.run("S.cmap = { nodes: [], edges: [] }");
    w.fail.idb = true; w.fail.local = true;
    await w.run('saveCmap()'); await settle(20);
    assert(/Could not save concept map\./.test(toasts(w)) && !/cmap/.test(toasts(w)), toasts(w));
    assert(!/Sent to Anthropic Sonnet 5/.test(SRC) && /Sent to the model only when you ask\./.test(SRC), 'GRE coach note still names the provider');
  });
  await t('D17 dead text and placeholders are gone', async () => {
    assert(!/Bind this focus session to a task first/.test(SRC), 'dead toast text remains');
    assert(!/\bstreakBar\b/.test(SRC), 'streakBar placeholder remains');
    const c23 = fs.readFileSync(path.join(__dirname, 'c23-audit.test.js'), 'utf8');
    assert(!/workStartBound/.test(c23), 'stale workStartBound comments in c23-audit.test.js');
  });
  // c654c35: rule 8 matched only the plain spelling.
  await t('D18 lint rule 8 catches a comment, CSS escapes and all-small-caps', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c25-lint-'));
    try {
      const variants = ['text-transform:/**/uppercase', 'text-transform:upp\\65rcase', '\\74 ext-transform:uppercase', 'font-variant:all-small-caps', 'font-variant-caps:all-small-caps'];
      const anchor = '.eyebrow {font-size:14px';
      assert(SRC.includes(anchor), 'setup: anchor rule not found');
      const missed = variants.filter((v, i) => {
        const file = path.join(dir, 'v' + i + '.html');
        fs.writeFileSync(file, SRC.replace(anchor, '.eyebrow {' + v + ';font-size:14px'));
        const r = spawnSync(process.execPath, [path.join(__dirname, 'lint.js'), file], { encoding: 'utf8' });
        return r.status === 0;
      });
      // The same in a rendered style attribute.
      const file = path.join(dir, 'attr.html');
      fs.writeFileSync(file, SRC.replace("'<p class=\"qz-note\">Uses '", "'<p class=\"qz-note\" style=\"text-transform:/**/uppercase\">Uses '"));
      const attr = spawnSync(process.execPath, [path.join(__dirname, 'lint.js'), file], { encoding: 'utf8' });
      assert(!missed.length, 'lint passed: ' + missed.join(' | '));
      assert(SRC.includes("'<p class=\"qz-note\">Uses '") && attr.status !== 0, 'lint passed a commented uppercase in a style attribute');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  console.log('c25-audit.test.js: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
