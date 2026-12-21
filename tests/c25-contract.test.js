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
    assert(f === '#new-front', 'focus on ' + f);
    assert(w.run("S.docs.some(function(d){return d.name==='Equilibrium'})"), 'the note was not saved');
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
  await t('C26 focus end session → the suggested Today action', async () => {
    w.run('endTodaySession()');
    assert(focus(w) === 'k:today-continue', 'focus on ' + focus(w));
  });


  // ── T2: response primitives R1–R5, R8 ──────────────────────────────────────────────────
  // Two new cards and a session, the common start for the rating pins.
  async function reviewing(opts) {
    const w = await boot(opts);
    w.run("S.cards = [_newSelfCard({front: 'F1', back: 'B1'}, 101), _newSelfCard({front: 'F2', back: 'B2'}, 102)]; saveCards();");
    await settle();
    await w.run("setTab('study'); startTodaySession('standard')"); await settle();
    w.run('S.todayFlipped = true; render()');
    return w;
  }
  const undoBtn = (w) => w.doc.querySelector('#toast [data-act="uiUndo"]');
  const undoId = (w) => { assert(undoBtn(w), 'no undo offered'); return JSON.parse(undoBtn(w).getAttribute('data-args'))[0]; };

  // d6a650e: Add card set no busy state; the button stayed live while the write was in flight.
  await t('T2 R1 _uiBusy: Add card is busy in the same frame as the click', async () => {
    const w = await boot();
    w.run("setLibrarySection('cards'); openNewCard()");
    w.$('#new-front').value = 'q'; w.$('#new-back').value = 'a';
    const pending = w.run('saveNewCard()');
    assert(w.$('#new-card-add') && w.$('#new-card-add').getAttribute('aria-busy') === 'true', 'no busy state before the write settled');
    await pending; await settle();
    assert(w.$('#new-card-add').getAttribute('aria-busy') === null, 'busy state left on');
  });
  // d6a650e: success was a corner toast ("Card added — …"), not a check where the action happened.
  await t('T2 R2 _uiSaved: a durable card save shows an inline check with the next step', async () => {
    const w = await boot();
    w.run("setLibrarySection('cards'); openNewCard()");
    w.$('#new-front').value = 'q'; w.$('#new-back').value = 'a';
    await w.run('saveNewCard()'); await settle();
    const saved = w.key('card-saved');
    assert(saved && /Card added/.test(saved.textContent), 'no inline check');
    assert(saved.querySelector('button') && /Review now/.test(saved.textContent), 'no next step');
  });
  // d6a650e: a refused card write toasted, and a refused rating still advanced and counted.
  await t('T2 R2 a rejected IndexedDB write (and no fallback) shows no success', async () => {
    const w = await reviewing();
    const before = w.run('JSON.stringify(S.cards.find(function(c){return c.id===101}))');
    w.fail.idb = true; w.fail.local = true;
    const ok = await w.run('rateCard(101, 3)'); await settle(40);
    assert(ok === false, 'rateCard reported success');
    assert(w.run('JSON.stringify(S.cards.find(function(c){return c.id===101}))') === before, 'card changed after a refused write');
    assert(!undoBtn(w), 'an undo was offered for a rating that was not saved');
    assert(w.key('fail-review') && /not saved/.test(w.key('fail-review').textContent), 'no failure state in the review');
    w.run("setLibrarySection('cards'); openNewCard()");
    w.$('#new-front').value = 'q3'; w.$('#new-back').value = 'a3';
    await w.run('saveNewCard()'); await settle(40);
    assert(!w.key('card-saved') && w.run('S.uiSaved') === null, 'success shown for a refused card save');
    assert(w.key('fail-card-form'), 'no failure state in the card form');
  });
  // d6a650e: there was no undo after rating (ST-8).
  await t('T2 R3 undo a rating: the card is byte-identical, the journal row is gone, focus is back on the rating', async () => {
    const w = await reviewing();
    const before = w.run('JSON.stringify(S.cards.find(function(c){return c.id===101}))');
    await w.run('rateCard(101, 3)'); await settle(40);
    assert(w.run('S.reviewJournal.length') === 1 && w.stores.reviews.size === 1, 'rating not recorded');
    assert(undoBtn(w), 'no undo offered');
    const id = undoId(w);
    await w.run('UI_ACTIONS.uiUndo([' + id + '])'); await settle(40);
    assert(w.run('JSON.stringify(S.cards.find(function(c){return c.id===101}))') === before, 'card not restored exactly');
    assert(JSON.stringify(w.stores.cards.get('101')) === JSON.stringify(JSON.parse(before)), 'stored card not restored');
    assert(w.run('S.reviewJournal.length') === 0 && w.stores.reviews.size === 0, 'review row kept');
    assert(w.run('S.todayIdx') === 0 && w.run('S.todayFlipped') === true, 'session not back on the card');
    assert(focus(w) === 'k:rate-3', 'focus on ' + focus(w));
    assert(await w.run('_uiUndoRun(' + id + ')') === false, 'undo ran twice');
  });
  await t('T1 focus 8/10 undo → the rating button that was undone', async () => {
    const w = await reviewing();
    await w.run('rateCard(101, 2)'); await settle(40);
    await w.run('UI_ACTIONS.uiUndo([' + undoId(w) + '])'); await settle(40);
    assert(focus(w) === 'k:rate-2', 'focus on ' + focus(w));
  });
  // d6a650e: deleting a card asked confirm() and could not be undone; suspending had no undo.
  await t('T2 R3 delete card and suspend (archive) each undo exactly once', async () => {
    const w = await reviewing();
    const cards = w.run('JSON.stringify(S.cards)');
    let asked = 0; w.c.confirm = () => { asked++; return true; };
    // C25 audit A3: the undo is offered once the write is durable, so each action is awaited.
    await w.run("UI_ACTIONS.deleteCard([101])"); await settle();
    assert(asked === 0, 'delete still asks for confirmation');
    assert(w.run('S.cards.length') === 1, 'not deleted');
    await w.run('UI_ACTIONS.uiUndo([' + undoId(w) + '])'); await settle();
    assert(w.run('JSON.stringify(S.cards)') === cards, 'delete not undone exactly');
    await w.run('suspendCard(102)'); await settle();
    assert(w.run('S.cards.find(function(c){return c.id===102}).suspended') === true, 'not suspended');
    const sid = undoId(w);
    await w.run('UI_ACTIONS.uiUndo([' + sid + '])'); await settle();
    assert(w.run('JSON.stringify(S.cards)') === cards, 'suspend not undone exactly');
    assert(w.run('_uiUndoRun(' + sid + ')') === false, 'undo ran twice');
  });
  // d6a650e: a failure was a toast with no state and no retry.
  await t('T2 R4 _uiFail: what happened, what is safe, and a Retry that runs again', async () => {
    const w = await boot();
    w.run("setLibrarySection('cards'); openNewCard(); var __n = 0; _uiFail('card-form', { what: 'The card was not saved.', safe: 'Your draft is still here.', todo: 'Retry.' }, function() { __n++; }); render();");
    const box = w.key('fail-card-form');
    assert(box && /not saved/.test(box.textContent) && /draft is still here/.test(box.textContent), 'failure state incomplete');
    const retry = box.querySelector('[data-act="uiRetry"]');
    assert(retry, 'no Retry');
    w.run('UI_ACTIONS.uiRetry(' + retry.getAttribute('data-args') + ')');
    assert(w.run('__n') === 1 && w.run('S.uiFail') === null, 'Retry did not run once and clear the state');
  });
  // d6a650e: one toast slot, 5 s for everything, and it outlived the view (ST-10).
  await t('T2 R8 toasts: 5 s or 8 s with an action, at most three, none survive a view change', async () => {
    const w = await boot();
    w.run("toast('one'); toast('two'); toast('three'); toast('four');");
    assert(w.doc.querySelectorAll('#toast .toast').length === 3, 'more than three toasts');
    assert(w.run('_uiToastTexts().join()') === 'two,three,four', 'oldest not dropped first');
    assert(w.run('_uiToastList[0].left') === 5000, 'plain toast is not 5 s');
    w.run("_uiUndo('Undo me.', function() {})");
    assert(w.run('_uiToastList[_uiToastList.length - 1].left') === 8000, 'action toast is not 8 s');
    w.run("setTab('library')");
    assert(w.doc.querySelectorAll('#toast .toast').length === 0, 'a toast survived the view change');
  });

  // ── T3: warmth tokens and motion ─────────────────────────────────────────────────────────
  const CSS = SRC.slice(SRC.indexOf('<style>'), SRC.indexOf('</style>'));
  function blocksOf(at) {
    const out = []; let i = -1;
    while ((i = CSS.indexOf(at, i + 1)) >= 0) {
      let k = CSS.indexOf('{', i), depth = 0, j = k;
      for (; j < CSS.length; j++) { if (CSS[j] === '{') depth++; else if (CSS[j] === '}' && --depth === 0) break; }
      out.push(CSS.slice(k + 1, j));
    }
    return out;
  }
  const keyframes = {};
  for (const m of CSS.matchAll(/@keyframes ([\w-]+)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)) keyframes[m[1]] = m[2];
  const moves = (name) => /transform/.test(keyframes[name] || '');
  // d6a650e: no motion primitives at all, so no reveal, enter or save motion existed to reduce.
  await t('T3 motion exists for reveal, the next card, save and toasts, at 120–160 ms', async () => {
    const rules = { '.card-face .reference': 'c25-rise', '.card-face{': 'c25-enter', '.ui-check{': 'c25-draw', '.toast': 'c25-fade' };
    Object.keys(rules).forEach((sel) => assert(CSS.includes(sel) && new RegExp(rules[sel] + ' 1[2-6]0ms').test(CSS), 'no ' + rules[sel] + ' on ' + sel));
  });
  await t('T3 reduced motion: every moving animation is replaced by an opacity change, no transform remains', async () => {
    const reduced = blocksOf('@media (prefers-reduced-motion: reduce)').join('\n');
    assert(reduced, 'no reduced-motion block');
    assert(!/transition[^;}]*transform/.test(reduced), 'a transform transition under reduced motion');
    // Older animations (spinner, fadeUp) are stopped by the universal rule; the C25 ones keep an
    // opacity fade, which the more specific selector wins under !important.
    assert(/\*,\*::before,\*::after\s*\{animation:none!important/.test(CSS.replace(/ \{/g, '{').replace(/\{ /g, '{')) || /\*,\*::before,\*::after \{animation:none!important/.test(CSS), 'no universal stop');
    ['.card-face .reference', '.card-face', '.ui-saved', '.toast', '.ui-check'].forEach((sel) => {
      const m = new RegExp('(?:^|[,{}\\s])' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[,{][^{]*\\{?[^}]*?animation:\\s*([\\w-]+)').exec(reduced);
      assert(m && !moves(m[1]) && /opacity/.test(keyframes[m[1]] || ''), sel + ' has no opacity-only replacement under reduced motion');
    });
    for (const m of reduced.matchAll(/animation:\s*([\w-]+)/g)) assert(!moves(m[1]), m[1] + ' moves under reduced motion');
  });
  // d6a650e: .eyebrow, .qz-label and .sh were 13 px bold tracked capitals (ST-11).
  await t('T3 label classes are sentence case 14/20 at weight 600', async () => {
    ['.eyebrow', '.qz-label', '.sh', '.attn-panel-hd', '.field-label', '.kind'].forEach((cls) => {
      const m = new RegExp('(?:^|[}\\n])' + cls.replace('.', '\\.') + '\\s*\\{([^}]*)\\}').exec(CSS);
      assert(m, 'no rule for ' + cls);
      assert(!/uppercase|letter-spacing:\s*\.0/.test(m[1]), cls + ' is still tracked capitals');
      assert(/14px/.test(m[1]) && /20px/.test(m[1]) && /600/.test(m[1]), cls + ' is not 14/20/600: ' + m[1]);
    });
  });
  // d6a650e: courses had no colour field, hue or identity mark.
  await t('T3 course hues: assigned in creation order, editable, shown with the name, tolerated when absent', async () => {
    const w = await boot();
    w.run("setTab('library')");
    ['CHEM 52', 'MATH 71', 'PHYS 13'].forEach((n) => { w.$('#course-name').value = n; w.run('createCourse()'); });
    assert(w.run('JSON.stringify(S.subjects.map(function(c){return c.color}))') === '[1,2,3]', 'not in creation order');
    const row = w.key('course:' + w.run('S.subjects[1].id'));
    assert(row && row.classList.contains('c-2') && /MATH 71/.test(row.textContent) && row.querySelector('.course-dot'), 'row has no hue, dot or name');
    const sel = w.doc.querySelector('select[aria-label="Colour for MATH 71"]');
    assert(sel && sel.value === '2', 'no colour control');
    w.run("UI_ACTIONS.setCourseColor([S.subjects[1].id], { value: '6' })");
    assert(w.run('S.subjects[1].color') === 6 && w.key('course:' + w.run('S.subjects[1].id')).classList.contains('c-6'), 'colour not editable');
    w.run("UI_ACTIONS.setCourseColor([S.subjects[1].id], { value: 'red;}' })");
    assert(w.run('S.subjects[1].color') === 6, 'a non-hue value was stored');
    // A course from before C25 has no colour: it gets its position's hue and renders.
    w.run("S.subjects = [{ id: 'old', name: 'OLD 1', docNames: [], examDate: null, ai: 'manual' }]; render()");
    assert(w.run('_courseHue(S.subjects[0])') === 1 && w.key('course:old'), 'a course without colour does not render');
    w.run("S.subjects[0].color = '\"><b>x'; render()");
    assert(!w.doc.querySelector('#view b'), 'a stored colour reached the markup');
  });

  // ── T4: microcopy and the status line ─────────────────────────────────────────────────────
  const FORBIDDEN = /TODAY\.md|\.jsonl|claude-|gpt-|Sonnet/;
  // Every view a student uses, filled with synthetic data, with Settings left out (the model
  // family belongs there). d6a650e: the top bar read "Sonnet 5" and Progress named worklog.jsonl.
  await t('T4 no internal identifier in user-visible text (TODAY.md, .jsonl, claude-, gpt-, Sonnet)', async () => {
    const w = await boot();
    w.run("S.cfg.activeModel = 'claude-sonnet-5'; S.cfg.anthropicKey = '__saved__';");
    w.run("setTab('library')"); w.$('#course-name').value = 'CHEM 52'; w.run('createCourse()');
    w.$('#paste-name').value = 'Equilibrium'; w.$('#paste-text').value = 'Synthetic note.\nLine two.';
    await w.run('addPaste()'); await settle(40);
    w.run("S.cards = [_newSelfCard({front: 'F', back: 'B'}, 501)]; S.cards[0].courseId = S.subjects[0].id; saveCards()"); await settle();
    w.run("S.workLog = [{ id: 'wl_1', kind: 'pomodoro', status: 'completed', ts_start: '2026-12-01T10:00:00Z', ts_end: '2026-12-01T10:25:00Z', planned_min: 25, actual_min: 25, pauses: 0, task: 'Read', lane: 'math', project: 'X', focus: 4, export_state: 'exported' }]");
    const seen = [];
    const look = (label) => { const txt = w.doc.body.textContent; const m = FORBIDDEN.exec(txt); if (m) seen.push(label + ': ' + m[0]); };
    w.run("setTab('study')"); look('Today');
    w.run("setTab('library'); setLibrarySection('docs')"); look('Library');
    w.run("setLibrarySection('cards')"); look('Cards');
    w.run("openReader(S.docs[0].name)"); look('Reader');
    w.run("S.readingDoc = ''; setTab('study'); startTodaySession('standard')"); look('Review');
    w.run("S.todayFlipped = true; render()"); look('Review answer');
    w.run("S.todayActive = false; setTab('progress')"); look('Progress');
    ['learning', 'activity', 'worklog'].forEach((v) => { w.run("setProgressView('" + v + "')"); look('Progress ' + v); });
    assert(!seen.length, seen.join('; '));
  });
  // d6a650e: the top bar showed the model's short name whatever was open.
  await t('T4 status line: AI off for a manual course, AI on for an allowed one, On this Mac otherwise', async () => {
    const w = await boot();
    const bar = () => w.$('#topbar-model').textContent.trim();
    w.run("S.cfg.activeModel = 'claude-sonnet-5'; S.cfg.anthropicKey = '__saved__';");
    w.run("setTab('library')"); w.$('#course-name').value = 'CHEM 52'; w.run('createCourse()');
    w.$('#paste-name').value = 'Notes'; w.$('#paste-text').value = 'Synthetic.';
    await w.run('addPaste()'); await settle(40);
    w.run("setTab('study')");
    assert(bar() === 'On this Mac', 'nothing open: ' + bar());
    w.run("S.subjects[0].docNames = [S.docs[0].name]; setTab('library'); openReader(S.docs[0].name)");
    assert(S_name(w) && bar() === 'AI off for this course', 'manual course: ' + bar());
    w.run("S.subjects[0].ai = 'allowed'; render()");
    assert(bar() === 'AI on · sends only when you ask', 'allowed course: ' + bar());
    w.run("S.cfg.anthropicKey = ''; render()");
    assert(bar() === 'On this Mac', 'allowed course without a key: ' + bar());
    assert(!FORBIDDEN.test(w.$('#topbar-model').innerHTML), 'the model name is still in the top bar');
    // A card under review from that course: its course decides.
    w.run("S.readingDoc = ''; S.subjects[0].ai = 'manual'; S.cards = [_newSelfCard({front: 'F', back: 'B'}, 801)]; S.cards[0].courseId = S.subjects[0].id; S.cfg.anthropicKey = '__saved__'; setTab('study'); startTodaySession('standard')");
    assert(w.run('S.todayActive') && bar() === 'AI off for this course', 'manual course card under review: ' + bar());
  });
  function S_name(w) { return w.run('_docCourse(S.docs[0].name) && _docCourse(S.docs[0].name).name') === 'CHEM 52'; }
  // d6a650e: empty states named no action ("Upload documents first", "No data yet").
  await t('T4 empty states give the reason and one action', async () => {
    const w = await boot();
    const emptyBtn = () => { const e = w.doc.querySelector('#view .empty'); return e && e.querySelector('button') ? e.querySelector('button').textContent : ''; };
    w.run("setTab('library'); setLibrarySection('docs')");
    assert(emptyBtn() === 'Paste notes', 'Library: ' + emptyBtn());
    w.run("setLibrarySection('cards')");
    assert(emptyBtn() === 'New card', 'Cards: ' + emptyBtn());
    const quiz = w.run('renderQuiz()');
    assert(/No documents to work from yet/.test(quiz) && />Go to Library</.test(quiz), 'quiz with no documents: no action');
    w.run("S.cards = [_newSelfCard({front: 'F', back: 'B'}, 601)]; setTab('library'); setLibrarySection('cards'); setFcFilt('due')");
    const e = w.doc.querySelector('#view .empty');
    assert(!e || emptyBtn() === 'Show all cards', 'filtered Cards: ' + emptyBtn());
  });
  // d6a650e: AI failures were "<Thing> failed: " + the raw provider message (often "HTTP 429").
  await t('T4 errors say what happened, what is safe and what to do', async () => {
    const w = await boot();
    const cases = [[new Error('HTTP 429'), /busy/, /Wait a minute/], [new Error('invalid x-api-key'), /did not accept the API key/, /Check the key in Settings/],
      [new Error('Failed to fetch'), /could not reach/, /Check the connection/], [Object.assign(new Error('x'), { name: 'AbortError' }), /stopped/, /./]];
    cases.forEach(([err, why, todo]) => {
      w.c.__e = err;
      const msg = w.run("_failText('Card drafting', __e, 'No cards were added.')");
      assert(why.test(msg) && /No cards were added\./.test(msg) && todo.test(msg) && !/HTTP 429|x-api-key/.test(msg), msg);
    });
    const raw = [...SRC.matchAll(/toast\('(?!Import failed)[^']*failed: ' \+ e\.message\)/g)].map((m) => m[0]);
    assert(!raw.length, 'raw provider errors still toasted: ' + raw.slice(0, 3).join(' | '));
  });

  // ── T5: focus in one click ────────────────────────────────────────────────────────────────
  const tasks404 = (u) => /\/tasks\/today/.test(u) ? Promise.resolve({ ok: false, status: 404, json: async () => ({ error: 'Task source not found: TODAY.md' }) })
    : /\/worklog\/export/.test(u) ? Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) }) : Promise.reject(new Error('no network in tests'));
  // d6a650e: the chip opened a form that required a task, lane and project before Start (ST-6).
  await t('T5 one activation starts a 25-minute focus block', async () => {
    const w = await boot({ fetch: tasks404 });
    const chip = w.$('#topbar-pomo button');
    assert(chip && chip.getAttribute('onclick') === 'pomoQuickStart()', 'the first control does not start focus: ' + (chip && chip.getAttribute('onclick')));
    chip.focus(); w.run(chip.getAttribute('onclick'));
    assert(w.run('S.pomo.running') === true && w.run('S.pomo.mode') === 'focus', 'not running');
    assert(w.run('S.pomo.remainingMs') === 25 * 60000 && w.run('S.workDraft.planned_min') === 25, 'not a 25-minute block');
    assert(w.run('S.workDraft.unbound') === true && w.run('_validateWorkDraft(S.workDraft)') === true, 'draft is not a valid unbound block');
  });
  await t('T1 focus 9/10 start focus → the running timer', async () => {
    const w = await boot({ fetch: tasks404 });
    const chip = w.$('#pomo-quick'); assert(chip, 'no one-click start');
    chip.focus(); w.run('pomoQuickStart()');
    assert(focus(w) === '#pomo-chip', 'focus on ' + focus(w));
  });
  // d6a650e: a 404 task source rendered "Task source not found: TODAY.md" in the panel.
  await t('T5 a missing task source is silent', async () => {
    const w = await boot({ fetch: tasks404 });
    w.run('pomoTogglePanel()'); await settle(40);
    const idle = w.$('#topbar-pomo').textContent;
    assert(!/TODAY\.md|not found|could not/i.test(idle), 'error text in the idle panel: ' + idle.slice(0, 200));
    w.run('pomoQuickStart()'); w.run("workOpenCloseout('abandoned')"); await settle(40);
    const panel = w.$('#topbar-pomo').textContent;
    assert(w.run('S.workTasksState') === 'absent', 'state ' + w.run('S.workTasksState'));
    assert(!/TODAY\.md|not found|could not/i.test(panel) && !w.$('#topbar-pomo .ink-warn'), 'error text rendered: ' + panel.slice(0, 200));
    assert(/Log this block/.test(panel), 'no Log this block step');
  });
  await t('T5 Log this block exports the same Worklog record; Do not log records nothing and undoes', async () => {
    const posts = [];
    const w = await boot({ fetch: (u, o) => { if (/\/worklog\/export/.test(u)) posts.push(JSON.parse(o.body)); return tasks404(u, o); } });
    w.run('pomoQuickStart()'); w.run("workOpenCloseout('abandoned')"); await settle(20);
    w.$('#work-focus').value = '4'; w.$('#work-task').value = 'Problem set 4'; w.$('#work-lane').value = w.run('WORK_LANES[0]'); w.$('#work-project').value = 'MATH 71';
    w.run('workFinishCloseout()'); await settle(40);
    assert(posts.length === 1, 'exports: ' + posts.length);
    const rec = posts[0];
    w.c.__rec = rec;
    assert(w.run('_validateWorkRecord(__rec).ok') === true && !('unbound' in rec), 'record shape changed: ' + Object.keys(rec).join(','));
    assert(rec.task === 'Problem set 4' && rec.project === 'MATH 71' && rec.src === 'adhoc' && rec.status === 'abandoned' && rec.focus === 4, JSON.stringify(rec));
    w.run('pomoQuickStart()'); w.run("workOpenCloseout('completed')"); await settle(20);
    const id = w.run('S.workDraft.id');
    w.run('workDiscardBlock()');
    assert(w.run('S.workDraft') === null && w.run('S.workLog.length') === 1 && posts.length === 1, 'a discarded block was logged');
    w.run('UI_ACTIONS.uiUndo([' + JSON.parse(w.doc.querySelector('#toast [data-act="uiUndo"]').getAttribute('data-args'))[0] + '])');
    assert(w.run('S.workDraft && S.workDraft.id') === id, 'undo did not restore the block');
  });

  // ── T6: reflection instead of celebration ──────────────────────────────────────────────────
  // d6a650e: the summary led with "Session complete." and an N-day streak, and recommended
  // setting an exam date in Settings.
  await t('T6 the summary after a two-card session names both state changes and a due time', async () => {
    // Card 101 is new; card 102 is in learning (one Again an hour ago). Both are rated Good.
    const w = await boot();
    w.run("var L = window._fsrsLib, f = L.fsrs(L.generatorParameters()), past = new Date(Date.now() - 3600000);"
      + "S.cards = [_newSelfCard({front: 'F1', back: 'B1'}, 101), _newSelfCard({front: 'F2', back: 'B2'}, 102)];"
      + "S.cards[1].fsrs = f.next(L.createEmptyCard(past), past, L.Rating.Again).card; saveCards();");
    await settle();
    await w.run("setTab('study'); startTodaySession('standard')"); await settle();
    const order = w.run('JSON.stringify(S.todayQ.map(function(q){return q.id}))');
    const st = (id) => w.run('(function(c){return c.fsrs && c.fsrs.reps ? ["new","learning","review","relearning"][c.fsrs.state] : "new"})(S.cards.find(function(c){return c.id===' + id + '}))');
    const before = JSON.parse(order).map(st);
    assert(before.sort().join() === 'learning,new', 'setup: ' + before.join());
    for (const id of JSON.parse(order)) { w.run('S.todayFlipped = true; render()'); await w.run('rateCard(' + id + ', 3)'); await settle(40); }
    const head = w.doc.querySelector('#view .results-head');
    assert(head, 'no summary');
    const text = head.textContent;
    const words = { new: 'new', learning: 'learning', review: 'in review', relearning: 'relearning' };
    assert(st(101) === 'review' && st(102) === 'review', 'FSRS outcome changed: ' + st(101) + ', ' + st(102));
    assert(text.includes('1 card moved from new to ' + words[st(101)]) && text.includes('1 card moved from learning to ' + words[st(102)]), 'state changes not named: ' + text);
    assert(/Next card due (today|tomorrow) at \d/.test(text) || /Next card due \w+day, /.test(text), 'no due time: ' + text);
    assert(!/streak/i.test(w.doc.querySelector('#view').textContent), 'the summary shows a streak');
  });
  await t('T6 the summary offers one learning act and no settings action', async () => {
    const w = await reviewing();
    await w.run('rateCard(101, 3)'); await settle(40);
    w.run('S.todayFlipped = true; render()');
    await w.run('rateCard(102, 3)'); await settle(40);
    const view = w.doc.querySelector('#view');
    const act = w.key('summary-act');
    assert(act && act.getAttribute('data-act') === 'summaryNext', 'no single learning act');
    assert(view.querySelectorAll('.actions button').length === 2, 'more than Done and one act');
    assert(!/Settings/.test(view.textContent), 'a settings action is offered: ' + view.textContent.slice(0, 300));
  });
  await t('T6 no streak in user-visible text (Today, Progress, review summary, Quant summary)', async () => {
    const w = await boot();
    w.run("S.streak = { count: 6, lastDate: new Date().toDateString() }; S.cards = [_newSelfCard({front: 'F', back: 'B'}, 701)]; saveCards();"); await settle();
    const seen = [];
    const look = (label) => { if (/streak/i.test(w.doc.body.textContent)) seen.push(label); };
    w.run("setTab('study')"); look('Today');
    w.run("setTab('progress')"); ['overview', 'learning', 'activity', 'worklog'].forEach((v) => { w.run("setProgressView('" + v + "')"); look('Progress ' + v); });
    // Quant drill labels (rendered only mid-drill): every stat label literal is checked.
    const quant = [...SRC.matchAll(/(?:\bstat|bigStat|scard)\((?:[^()'\n]|\([^()\n]*\))*, '([^'\n]*)'/g)].map((m) => m[1]).filter((l) => /streak/i.test(l));
    if (quant.length) seen.push('labels: ' + quant.join(', '));
    assert(!seen.length, 'streak shown in ' + seen.join('; '));
  });
  await t('T6 control: a backup with a stored streak restores it unchanged (data kept, only hidden)', async () => {
    const w = await boot();
    const backup = { version: 7, exportedAt: '2026-12-20T12:00:00.000Z', docs: [], cards: [], cmap: null, hist: [], subjects: [], subjectDocKey: '', extractWarnings: [], coverage: {},
      quantBanks: [], quantBankFile: 'problems.json', quantLog: [], quantItemStats: {}, quantThemeAcks: [], nextInterview: null, speedLog: [], checkpointLog: [], pomoLog: [],
      pomoCfg: { focus: 25, short: 5, long: 15, longEvery: 4, sound: true }, workLog: [], workDraft: null, workExport: { pending: 0, lastError: '' },
      streak: { count: 9, lastDate: 'Sat Dec 19 2026' }, meta: {}, profile: { level: '', goal: '' }, cfg: { activeModel: 'claude-sonnet-5' },
      analytics: { sessions: [], currentSession: null }, activityLog: [], activityPaused: false };
    w.c.__file = { text: async () => JSON.stringify(backup) };
    await w.run('importBackup(__file)'); await settle(40);
    assert(w.run('S.streak.count') === 9 && JSON.parse(w.local.get('sd_streak')).count === 9, 'streak not restored: ' + w.run('JSON.stringify(S.streak)'));
  });

  // ── T7: context defaults ──────────────────────────────────────────────────────────────────
  async function pasteNote(w, title, text) {
    w.run("setTab('library'); setLibrarySection('docs')");
    w.$('#paste-name').value = title; w.$('#paste-text').value = text;
    await w.run('addPaste()'); await settle(40);
  }
  const docCourse = (w, name) => w.run('(_docCourse(' + JSON.stringify(name) + ') || {}).name || ""');
  // d6a650e: every paste needed a title and then an organise step, even with one course (ST-2).
  await t('T7 with exactly one course, a paste (title optional) is filed there and organise is skipped', async () => {
    const w = await boot();
    w.run("setTab('library')"); w.$('#course-name').value = 'CHEM 52'; w.run('createCourse()');
    await pasteNote(w, '', 'Le Chatelier principle\nA system at equilibrium shifts to oppose a change.');
    assert(w.run('S.docs.length') === 1 && w.run('S.docs[0].name') === 'Le Chatelier principle', 'title not taken from the first line: ' + w.run('JSON.stringify(S.docs.map(function(d){return d.name}))'));
    assert(docCourse(w, 'Le Chatelier principle') === 'CHEM 52', 'not filed in the only course');
    assert(w.run('S.weekIntake.length') === 0 && !w.doc.querySelector('[aria-label="Confirm course and week"]'), 'organise step shown');
    assert(w.run("S.readingDoc === 'Le Chatelier principle'"), 'first import did not open the note');
    assert(w.$('#new-card-form') && w.$('#new-doc'), 'first-use reader did not open the card composer');
  });
  await t('T7 with two courses, the selected course is the default; with none selected, organise stays', async () => {
    const w = await boot();
    w.run("setTab('library')");
    ['CHEM 52', 'MATH 71'].forEach((n) => { w.$('#course-name').value = n; w.run('createCourse()'); });
    w.run("S.sectionScope = 'subj:' + S.subjects[1].id");
    await pasteNote(w, 'Groups', 'A group is a set with an associative operation.');
    assert(docCourse(w, 'Groups') === 'MATH 71' && w.run('S.weekIntake.length') === 0, 'selected course not used: ' + docCourse(w, 'Groups'));
    w.run("S.sectionScope = 'all'");
    await pasteNote(w, 'Unfiled', 'Something general.');
    assert(docCourse(w, 'Unfiled') === '' && w.run('S.weekIntake.length') === 1, 'ambiguous import was filed without asking');
    // The organise step is still available for a filed import.
    w.run("UI_ACTIONS.reorganiseDocs([['Groups']])");
    assert(w.run('S.weekIntake.length') === 1 && w.run('S.weekIntake[0].name') === 'Groups', 'no way to change course or week');
  });
  // d6a650e: a card started from a document opened blank (no source, no course) (ST-4).
  await t('T7 a card made from an open document defaults its source and course', async () => {
    const w = await boot();
    w.run("setTab('library')"); w.$('#course-name').value = 'CHEM 52'; w.run('createCourse()');
    w.$('#course-name').value = 'MATH 71'; w.run('createCourse()');
    w.run("S.sectionScope = 'subj:' + S.subjects[0].id");
    await pasteNote(w, 'Equilibrium', 'Le Chatelier.');
    w.run("S.firstUsePending=false; closeNewCard(); S.sectionScope = 'all'; openReader('Equilibrium')");
    const btn = w.key('reader-card');
    assert(btn && btn.getAttribute('data-act') === 'makeCardFrom', 'no Make a card in the reader');
    w.run('UI_ACTIONS.makeCardFrom(' + btn.getAttribute('data-args') + ')');
    assert(w.$('#new-doc') && w.$('#new-doc').value === 'Equilibrium', 'source not defaulted: ' + (w.$('#new-doc') || {}).value);
    assert(w.$('#new-course').value === w.run('S.subjects[0].id'), 'course not defaulted');
    assert(focus(w) === '#new-front', 'focus on ' + focus(w));
    w.$('#new-front').value = 'State Le Chatelier.'; w.$('#new-back').value = 'Shifts to oppose a change.';
    await w.run('saveNewCard()'); await settle(40);
    const card = w.run('JSON.stringify(S.cards[S.cards.length - 1])');
    assert(JSON.parse(card).sourceDoc === 'Equilibrium' && JSON.parse(card).courseId === w.run('S.subjects[0].id'), 'saved card lost its defaults: ' + card);
  });

  console.log('c25-contract.test.js: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
