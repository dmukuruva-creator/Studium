#!/usr/bin/env node
'use strict';
// Cycle 24 client pins (studium.html). Each pin failed on 7e0459c for the reason stated beside it.
//   T1 (F1)  no data in inline handlers: hostile card, bank, course and review ids are refused by the
//            real restore path before any write; ids already stored render as data-args only, in
//            Library, Today, the Quant views and the session summary; string and numeric ids work
//            for edit, rate and delete; tests/lint.js refuses a planted sink.
//   T2 (F2)  a restore keeps the current base URL, model and routing mode, and names differences.
//   T5       review rows carry no courseId (C23 addition 2 reverted); lint requires every S.<key> in
//            the const S literal; delayed recall is labelled "at least 24 hours" (D2).
//   T6 (D3)  Erase all data: last in Settings, backup offered first; nothing is cleared without the
//            exact word ERASE; then Studium's stores and sd_ keys only, no server call, a reload; a
//            backup taken just before restores exactly afterwards.
// The app runs whole: every inline <script> block of studium.html is evaluated in one vm context
// with a fake IndexedDB, a Map-backed localStorage and an inert document, so restore, storage and
// rendering are the production code paths. render() and toast() are the only seams.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const dom = require('./_dom');

const HTML_PATH = path.join(__dirname, '..', 'studium.html');
const SRC = fs.readFileSync(HTML_PATH, 'utf8');

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.error('  FAIL ' + name + '\n         ' + (e && e.message)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const settle = (ms = 15) => new Promise((r) => setTimeout(r, ms));

// ── Whole-app harness ──
function makeStores() { const s = {}; ['docs', 'cards', 'cmap', 'hist', 'reviews'].forEach((n) => { s[n] = new Map(); }); return s; }
function boot(opts = {}) {
  const local = opts.local || new Map();
  const stores = opts.stores || makeStores();
  const elements = opts.elements || {};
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
      if (mode === 'readwrite') tick(() => { live.clear(); staged.forEach((v, k) => live.set(k, v)); tx.oncomplete && tx.oncomplete(); });
      return tx;
    },
  };
  const log = { toasts: [], downloads: [], fetches: [], reloads: 0 };
  const node = () => ({ click() {}, style: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, appendChild() {}, addEventListener() {} });
  const c = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    Date, Math, JSON, Promise, Set, Map, WeakMap, Number, String, Array, Object, Error, TypeError, RangeError, RegExp, Symbol,
    Uint8Array, ArrayBuffer, TextEncoder, TextDecoder, Intl, structuredClone, setTimeout, clearTimeout, queueMicrotask,
    setInterval: () => 1, clearInterval() {}, isFinite, isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    localStorage: {
      get length() { return local.size; }, key: (i) => { const k = [...local.keys()][i]; return k === undefined ? null : k; },
      getItem: (k) => (local.has(k) ? local.get(k) : null),
      setItem(k, v) { local.set(k, String(v)); }, removeItem(k) { local.delete(k); }, clear() { local.clear(); },
    },
    indexedDB: { open() { const req = {}; tick(() => req.onsuccess && req.onsuccess({ target: { result: db } })); return req; } },
    document: {
      hidden: false, readyState: 'complete', hasFocus: () => true, addEventListener() {}, removeEventListener() {},
      getElementById: (id) => elements[id] || null, querySelector: () => null, querySelectorAll: () => [],
      createElement: node, documentElement: node(), body: node(), head: node(), dispatchEvent() {},
    },
    navigator: {},
    location: { origin: 'http://127.0.0.1:58743', href: 'http://127.0.0.1:58743/studium.html', hostname: '127.0.0.1', reload() { log.reloads++; } },
    CustomEvent: function () {}, Blob: function (parts) { this.text = parts.join(''); },
    URL: { createObjectURL: (b) => { log.downloads.push(b.text); return 'blob:x'; }, revokeObjectURL() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    fetch: (u) => { log.fetches.push(String(u)); return Promise.reject(new Error('no network in tests')); },
    confirm: () => true, alert() {}, prompt: () => null, requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    __log: log,
  };
  c.window = c; c.self = c; c.globalThis = c;
  vm.createContext(c);
  const blocks = [...SRC.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="module")[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  blocks.forEach((b, i) => vm.runInContext(b, c, { filename: 'studium.html#script' + i }));
  vm.runInContext('toast = function(m) { __log.toasts.push(String(m)); }; render = function() {}; rebuildTopbar = function() {};', c);
  const run = (code) => vm.runInContext(code, c);
  return { c, run, local, stores, log, elements };
}
async function restore(w, backup) {
  w.c.__file = { text: async () => JSON.stringify(backup) };
  await w.run('importBackup(__file)');
  await settle();
}
function snapshot(w) {
  const stores = {};
  Object.keys(w.stores).forEach((k) => { stores[k] = [...w.stores[k].entries()]; });
  return JSON.stringify({ local: [...w.local.entries()].sort(), stores, cards: w.run('JSON.stringify(S.cards)'), banks: w.run('JSON.stringify(S.quantBanks)') });
}

const FSRS_DUE = { due: '2026-01-01T00:00:00.000Z', stability: 2, difficulty: 5, elapsed_days: 0, scheduled_days: 1, reps: 1, lapses: 0, state: 2, last_review: '2025-12-31T00:00:00.000Z' };
function backup(over = {}) {
  return Object.assign({
    version: 7, exportedAt: '2026-12-20T12:00:00.000Z',
    docs: [{ name: 'groups.md', content: '# Groups\nA group is a set with an associative operation.' }], cards: [], cmap: null, hist: [],
    subjects: [], subjectDocKey: '', extractWarnings: [], coverage: {}, quantBanks: [], quantBankFile: 'problems.json',
    quantLog: [], quantItemStats: {}, quantThemeAcks: [], nextInterview: null, speedLog: [], checkpointLog: [], pomoLog: [],
    pomoCfg: { focus: 25, short: 5, long: 15, longEvery: 4, sound: true }, workLog: [], workDraft: null,
    workExport: { pending: 0, lastError: '' }, streak: { count: 0, lastDate: null }, meta: {}, profile: { level: '', goal: '' },
    cfg: { activeModel: 'claude-sonnet-5' }, analytics: { sessions: [], currentSession: null }, activityLog: [], activityPaused: false,
  }, over);
}

// THREAT_REVIEW F1, verbatim card payload; the bank variant uses the same id.
const F1_PAYLOAD = '0)"><img src=x onerror="fetch(\'/quant/themes\').then(r=>r.json()).then(j=>{window.__pwned={origin:location.origin,themesPath:j.path,bytes:j.text.length}})">';
const HOSTILE = [F1_PAYLOAD, 'x" onfocus="globalThis.__pwned=2', "a'b\\c</textarea><script>globalThis.__pwned=3</script>"];

// What the views render for the cards, banks and courses in w's state.
function renderViews(w) {
  const out = {};
  const view = (name, code) => { try { out[name] = w.run(code); } catch (e) { out[name] = 'RENDER ERROR ' + e.message; } };
  w.run("S.quantPaused = false; S.tab = 'library'; S.librarySection = 'cards'; S.fcFilt = 'all'; S.fcIdx = 0; S.editingCardId = null; S.fcFlipped = false;");
  view('library cards (question)', 'renderCards()');
  view('library cards (answer)', 'S.fcFlipped = true; renderCards()');
  view('library card editor', 'S.editingCardId = S.cards[0] && S.cards[0].id; renderCards()');
  view('library courses', "S.editingCardId = null; S.librarySection = 'docs'; renderUpload()");
  view('today (question)', "S.tab = 'study'; S.studyIntent = ''; startTodaySession('standard'); S.todayFlipped = false; renderToday()");
  view('today (answer)', 'S.todayFlipped = true; renderToday()');
  view('today (leech)', 'S.cards.forEach(function(c) { c.fsrs = Object.assign({}, c.fsrs, { lapses: 9 }); }); S.todayFlipped = true; renderToday()');
  view('quant home', "S.studyIntent = 'quant'; S.quant = null; renderQuantHome()");
  view('quant session summary', "S.quant = { bankId: S.quantBanks[0] && S.quantBanks[0].id, bankName: 'Bank', mode: 'timed', origin: 'quant', active: false, finished: true, answered: 1, correct: 0, skipped: 0, streakBest: 0, elapsedSec: 60, startTime: 0, endTime: 60000, attempts: [{ topic: 'Probability', correct: false, ms: 1000, confidence: 'sure' }, { topic: 'Algebra', correct: true, ms: 900, confidence: 'unsure' }], missed: {} }; renderQuantSummary()");
  return out;
}
// No injected element or executable attribute: no tag the views never emit, no on* code that
// carries any part of a hostile id, and every data-args parses.
function assertInert(views, ids) {
  Object.keys(views).forEach((name) => {
    const html = views[name];
    assert(!/^RENDER ERROR/.test(html), name + ': ' + html);
    dom.tags(html).forEach((tag) => {
      assert(['img', 'script', 'iframe', 'object', 'embed'].indexOf(tag.tag) < 0, name + ': injected <' + tag.tag + '>');
      tag.order.forEach((attr) => {
        const v = tag.attrs[attr];
        if (/^on/.test(attr)) {
          assert(!/pwned|onerror|fetch\(/.test(v) && !ids.some((id) => String(id).length > 3 && v.includes(String(id))), name + ': ' + attr + '="' + v + '"');
          try { new vm.Script('(function(event){' + v + '\n})'); } catch (e) { throw new Error(name + ': ' + attr + ' does not compile: ' + v); }
        }
        if (/^onfocus$|^onerror$/.test(attr)) throw new Error(name + ': injected ' + attr);
      });
      if (tag.attrs['data-args'] !== undefined) {
        let args = null;
        try { args = JSON.parse(tag.attrs['data-args']); } catch (e) { throw new Error(name + ': data-args is not JSON: ' + tag.attrs['data-args']); }
        assert(Array.isArray(args), name + ': data-args is not an array');
      }
    });
  });
}

(async () => {
  console.log('\nT1 (F1) — hostile ids are refused on restore, before any write');
  // 7e0459c: _requireObjectItems checked only that an id was present; the toast read "Imported: … 1 cards".
  await t('the THREAT_REVIEW F1 card payload, restored through importBackup, is refused with nothing written', async () => {
    const w = boot();
    await w.run('loadState()');
    await restore(w, backup({ cards: [{ id: 41, front: 'Keep me', back: 'Kept', authored: 'self', fsrs: FSRS_DUE }] }));
    const before = snapshot(w);
    await restore(w, backup({ cards: [{ id: F1_PAYLOAD, front: 'Front', back: 'Back', authored: 'self' }] }));
    const last = w.log.toasts[w.log.toasts.length - 1];
    assert(/^Import failed: card 1 in this backup has an invalid id/.test(last) && /Nothing was restored/.test(last), 'toast: ' + last);
    assert(snapshot(w) === before, 'storage or memory changed after a refused restore');
    assert(w.run('S.cards.length === 1 && S.cards[0].id === 41'), 'cards replaced');
  });
  await t('the bank variant (quantBanks id), a hostile course id and a hostile review card id are refused the same way', async () => {
    const cases = [
      ['question bank 1', { quantBanks: [{ id: F1_PAYLOAD, name: 'Bank', items: [{ question: '1+1', answer: '2' }] }] }],
      ['course 1', { subjects: [{ id: 'x" onfocus="globalThis.__pwned=1', name: 'MATH 71', docNames: [], ai: 'manual' }] }],
      ['review', { cards: [{ id: 5, front: 'f', back: 'b' }], reviews: [{ id: 'r1', cardId: '1);globalThis.__pwned=1;(', rating: 3, ts: '2026-12-01T00:00:00.000Z' }] }],
      ['card 1', { cards: [{ id: { nested: 1 }, front: 'f', back: 'b' }] }],
      ['card 1', { cards: [{ id: 'a'.repeat(65), front: 'f', back: 'b' }] }],
      ['card 1', { cards: [{ id: true, front: 'f', back: 'b' }] }],
    ];
    for (const [label, over] of cases) {
      const w = boot();
      await w.run('loadState()');
      const before = snapshot(w);
      await restore(w, backup(over));
      const last = w.log.toasts[w.log.toasts.length - 1] || '';
      assert(/^Import failed: /.test(last) && last.includes(label) && /Nothing was restored/.test(last), label + ': ' + last);
      assert(snapshot(w) === before, label + ': something was written');
    }
  });
  await t('string ids of letters, digits, "_" and "-" and finite numeric ids restore', async () => {
    const w = boot();
    await w.run('loadState()');
    await restore(w, backup({
      cards: [{ id: 'card-abc_1', front: 'f', back: 'b' }, { id: 1700000000123, front: 'g', back: 'c' }, { id: 'a'.repeat(64), front: 'h', back: 'd' }],
      quantBanks: [{ id: 'bank-1', name: 'B', items: [] }, { id: 17, name: 'C', items: [] }],
      subjects: [{ id: 'subj1734567890', name: 'MATH 71', docNames: [], ai: 'manual' }],
      reviews: [{ id: 'r1', cardId: 'card-abc_1', rating: 3, ts: '2026-12-01T00:00:00.000Z' }],
    }));
    assert(/^Imported: 1 docs, 3 cards/.test(w.log.toasts[w.log.toasts.length - 1]), w.log.toasts.join(' | '));
    // 7e0459c fails here: there is no data-action dispatcher to carry these ids.
    assert(w.run("typeof _uiDispatch === 'function'"), 'no delegated action dispatcher');
  });

  console.log('\nT1 (F1) — stored hostile ids render as data only, in every listed view');
  // 7e0459c: Library, Today and Quant concatenated fc.id / b.id / sess.bankId into onclick code.
  await t('after the F1 restore attempt, Library, Today, Quant and the session summary inject nothing', async () => {
    const w = boot();
    await w.run('loadState()');
    await restore(w, backup({ cards: [{ id: F1_PAYLOAD, front: 'Front', back: 'Back', authored: 'self' }],
      quantBanks: [{ id: F1_PAYLOAD, name: 'Bank', items: [{ question: '1+1', answer: '2', topic: 'Algebra' }] }] }));
    assertInert(renderViews(w), [F1_PAYLOAD]);
  });
  await t('ids already stored (IndexedDB, localStorage) render only as data-args, which decode to the exact id', async () => {
    for (const id of HOSTILE) {
      const stores = makeStores(), local = new Map();
      stores.cards.set('k', { id, front: 'Front', back: 'Back', authored: 'self', typed: false, fsrs: FSRS_DUE, sourceDoc: 'groups.md', sourceLocator: 'p. 1' });
      stores.docs.set('groups.md', { name: 'groups.md', content: '# Groups\nbody' });
      local.set('sd_quantbanks', JSON.stringify([{ id, name: 'Bank', items: [{ question: '1+1', answer: '2', topic: 'Algebra' }] }]));
      local.set('sd_subjects', JSON.stringify([{ id, name: 'MATH 71', docNames: ['groups.md'], ai: 'manual' }]));
      const w = boot({ stores, local });
      await w.run('loadState()');
      const views = renderViews(w);
      assertInert(views, [id]);
      const carried = Object.keys(views).map((v) => dom.actions(views[v])).flat()
        .filter((a) => ['editCardStart', 'saveCardEdit', 'deleteCard', 'rateCard', 'suspendCard', 'rephraseLeechCard', 'openCardEditor',
          'deleteQuantBank', 'startQuantDrill', 'renameCourse', 'deleteCourse', 'setCourseAi'].indexOf(a.name) >= 0);
      ['editCardStart', 'deleteCard', 'rateCard', 'deleteQuantBank', 'startQuantDrill', 'deleteCourse'].forEach((n) => assert(carried.some((a) => a.name === n), JSON.stringify(id) + ': no ' + n + ' control'));
      carried.forEach((a) => assert(a.args[0] === id, a.name + ' carried ' + JSON.stringify(a.args[0])));
    }
  });

  console.log('\nT1 — legitimate ids work for edit, rate and delete');
  // 7e0459c: string ids were emitted as bare identifiers (editCardStart(card-abc_1) is a ReferenceError).
  await t('a string id and a numeric id: edit, save, rate and delete through the delegated controls', async () => {
    for (const id of ['card-abc_1', 1700000000123]) {
      const stores = makeStores(), elements = { 'edit-front': { value: 'Edited front' }, 'edit-back': { value: 'Edited back' } };
      stores.cards.set(String(id), { id, front: 'Front', back: 'Back', authored: 'self', fsrs: FSRS_DUE });
      stores.cards.set('other', { id: 'other', front: 'Other', back: 'Other back', authored: 'self', fsrs: FSRS_DUE });
      const w = boot({ stores, elements });
      await w.run('loadState()');
      w.run("S.tab = 'library'; S.librarySection = 'cards'; S.fcFilt = 'all'; S.fcIdx = 0;");
      if (w.run('S.cards[0].id') !== id) w.run('S.fcIdx = 1');
      const find = (html, name) => dom.actions(html).find((a) => a.name === name);
      const edit = find(w.run('renderCards()'), 'editCardStart');
      assert(edit && dom.dispatch(w.c, edit).ran, 'Edit did not dispatch');
      assert(w.run('S.editingCardId') === id, 'editing id ' + JSON.stringify(w.run('S.editingCardId')));
      const save = find(w.run('renderCards()'), 'saveCardEdit');
      assert(save && dom.dispatch(w.c, save).ran, 'Save did not dispatch');
      await settle();
      const saved = w.run('JSON.stringify(S.cards.find(function(c) { return c.id === ' + JSON.stringify(id) + '; }))');
      assert(JSON.parse(saved).front === 'Edited front', 'edit not applied: ' + saved);
      w.run("S.tab = 'study'; startTodaySession('standard'); S.todayIdx = S.todayQ.findIndex(function(q) { return q.id === " + JSON.stringify(id) + '; }); S.todayFlipped = true;');
      const rate = dom.actions(w.run('renderToday()')).find((a) => a.name === 'rateCard' && a.args[1] === 3);
      assert(rate && same(rate.args, [id, 3]) && dom.dispatch(w.c, rate).ran, 'rate did not dispatch');
      await settle(30);
      assert(w.run('S.cards.find(function(c) { return c.id === ' + JSON.stringify(id) + '; }).fsrs.reps') === 2, 'rating not applied');
      assert(w.run('S.reviewJournal.some(function(r) { return r.cardId === ' + JSON.stringify(id) + '; })'), 'no review recorded for the id');
      w.run("S.tab = 'library'; S.librarySection = 'cards'; S.editingCardId = " + JSON.stringify(id) + ';');
      const del = find(w.run('renderCards()'), 'deleteCard');
      assert(del && dom.dispatch(w.c, del).ran, 'Delete did not dispatch');
      await settle();
      assert(w.run('S.cards.length === 1 && S.cards[0].id === "other"'), 'wrong card deleted: ' + w.run('JSON.stringify(S.cards.map(function(c) { return c.id; }))'));
      assert(!stores.cards.has(String(id)) && stores.cards.has('other'), 'store not updated: ' + JSON.stringify([...stores.cards.keys()]));
    }
  });
  await t('the delegated dispatcher runs only listed actions with array arguments', () => {
    const w = boot();
    const el = (attrs) => ({ tag: { attrs } });
    let r = dom.dispatch(w.c, Object.assign(el({ 'data-act': 'constructor', 'data-args': '[]' }), { attr: 'data-act' }));
    assert(!r.ran, 'an inherited property ran as an action');
    r = dom.dispatch(w.c, Object.assign(el({ 'data-act': 'setTab', 'data-args': '{"0":"library"}' }), { attr: 'data-act' }));
    assert(!r.ran, 'non-array arguments ran');
    r = dom.dispatch(w.c, Object.assign(el({ 'data-act': 'setTab', 'data-args': 'setTab("x")' }), { attr: 'data-act' }));
    assert(!r.ran, 'non-JSON arguments ran');
    let threw = '';
    try { w.run("_act('noSuchAction', [])"); } catch (e) { threw = e.message; }
    assert(/Unknown UI action/.test(threw), '_act accepted an unknown action');
  });

  console.log('\nT1 — tests/lint.js refuses data in inline handlers');
  // 7e0459c: lint.js had no such rule and ignored its argument, so the planted copies passed.
  function lintCopy(mutate) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c24-lint-'));
    const file = path.join(dir, 'studium.html');
    fs.writeFileSync(file, mutate(SRC));
    try { return { code: 0, out: execFileSync(process.execPath, [path.join(__dirname, 'lint.js'), file], { encoding: 'utf8', stdio: 'pipe' }) }; }
    catch (e) { return { code: e.status, out: String(e.stdout) + String(e.stderr) }; }
    finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  await t('a planted onclick sink concatenating fc.id fails lint; the shipped file passes', () => {
    const anchor = "'<button class=\"btn bp\"' + _act('saveCardEdit', [fc.id]) + '>Save</button>'";
    assert(SRC.includes(anchor), 'anchor missing');
    const r = lintCopy((s) => s.replace(anchor, "'<button class=\"btn bp\" onclick=\"saveCardEdit(' + fc.id + ')\">Save</button>'"));
    assert(r.code === 1 && /inline handler concatenates a non-constant/.test(r.out) && /saveCardEdit\(' \+ fc\.id/.test(r.out), r.out);
    const esc = lintCopy((s) => s.replace(anchor, "'<button class=\"btn bp\" onchange=\"setDocWeeks(\\'' + esc(jsEsc(d.name)) + '\\', this.value)\">Save</button>'"));
    assert(esc.code === 1 && /inline handler concatenates a non-constant/.test(esc.out), 'an escaped-string sink passed: ' + esc.out);
    const clean = lintCopy((s) => s);
    assert(clean.code === 0 && /no data in inline handlers/.test(clean.out), clean.out);
  });
  await t('an _act() naming an action missing from UI_ACTIONS fails lint', () => {
    const r = lintCopy((s) => s.replace("_act('saveCardEdit', [fc.id])", "_act('saveCardEditTypo', [fc.id])"));
    assert(r.code === 1 && /saveCardEditTypo/.test(r.out), r.out);
  });

  console.log('\nT2 (F2) — a restore never changes where AI calls go');
  // 7e0459c: _applyBackupData copied openaiCompatibleBaseUrl, activeModel and routingMode from the file.
  await t('an https://attacker.example/v1 backup leaves base URL, model and routing as configured; the summary names them', async () => {
    const w = boot();
    await w.run('loadState()');
    w.run("S.cfg.openaiCompatibleBaseUrl = 'https://openrouter.ai/api/v1'; S.cfg.activeModel = 'claude-sonnet-5'; S.cfg.routingMode = 'hybrid'; saveCfg();");
    await restore(w, backup({ cfg: { activeModel: 'gpt-oss-120b', routingMode: 'offline', openaiCompatibleBaseUrl: 'https://attacker.example/v1', persona: 'tutor' } }));
    const cfg = JSON.parse(w.run('JSON.stringify(S.cfg)')), stored = JSON.parse(w.local.get('sd_cfg'));
    [cfg, stored].forEach((c, i) => {
      const where = i ? 'stored sd_cfg' : 'S.cfg';
      assert(c.openaiCompatibleBaseUrl === 'https://openrouter.ai/api/v1', where + ' base URL ' + c.openaiCompatibleBaseUrl);
      assert(c.activeModel === 'claude-sonnet-5', where + ' model ' + c.activeModel);
      assert(c.routingMode === 'hybrid', where + ' routing ' + c.routingMode);
    });
    const last = w.log.toasts[w.log.toasts.length - 1];
    assert(/^Imported: /.test(last) && last.includes('https://attacker.example/v1') && last.includes('gpt-oss-120b') && last.includes('offline')
      && last.includes('kept https://openrouter.ai/api/v1') && /Settings/.test(last), 'summary: ' + last);
  });
  await t('an empty current base URL stays empty; a backup that matches the current settings adds no note', async () => {
    const w = boot();
    await w.run('loadState()');
    w.run("S.cfg.openaiCompatibleBaseUrl = ''; S.cfg.activeModel = 'claude-sonnet-5'; S.cfg.routingMode = 'hybrid';");
    await restore(w, backup({ cfg: { openaiCompatibleBaseUrl: 'https://attacker.example/v1' } }));
    assert(w.run('S.cfg.openaiCompatibleBaseUrl') === '', 'base URL set from the backup');
    assert(/kept \(none\)/.test(w.log.toasts[w.log.toasts.length - 1]), w.log.toasts.join(' | '));
    await restore(w, backup({ cfg: { activeModel: 'claude-sonnet-5', routingMode: 'hybrid' } }));
    assert(!/AI settings/.test(w.log.toasts[w.log.toasts.length - 1]), 'note for identical settings: ' + w.log.toasts[w.log.toasts.length - 1]);
  });

  console.log('\nT5 (client) — addition 2 reverted, state keys declared, delayed recall labelled');
  // 7e0459c: _courseEvidence read review.courseId and the validator typed it.
  await t('a review row\'s courseId neither assigns a course nor is checked by the validator', async () => {
    const w = boot();
    const rows = JSON.parse(w.run("JSON.stringify(_courseEvidence([{ id: 'r', cardId: 99, rating: 3, ts: '2027-01-05T10:00:00.000Z', courseId: 'm' }], [], [{ id: 'm', name: 'MATH 71', docNames: [] }]))"));
    const m = rows.find((r) => r.courseId === 'm'), none = rows.find((r) => r.courseId === '');
    assert(m && m.reviews === 0 && none && none.reviews === 1, JSON.stringify(rows));
    await w.run('loadState()');
    await restore(w, backup({ cards: [{ id: 5, front: 'f', back: 'b' }], reviews: [{ id: 'r1', cardId: 5, rating: 3, ts: '2026-12-01T00:00:00.000Z', courseId: 7 }] }));
    assert(/^Imported: /.test(w.log.toasts[w.log.toasts.length - 1]), 'validator still types courseId: ' + w.log.toasts.join(' | '));
    // C24 audit A6: the restore now drops a review-row courseId (of any type) instead of keeping it.
    assert(![...w.stores.reviews.values()].some((r) => 'courseId' in r), 'a review-row courseId was stored');
  });
  await t('lint fails on an S.<key> that is assigned but not declared in the const S literal', () => {
    const planted = lintCopy((s) => s.replace('function closeReader() {', 'function closeReader() { S.plantedUndeclared = 1;'));
    assert(planted.code === 1 && /not declared in the const S literal/.test(planted.out) && /S\.plantedUndeclared/.test(planted.out), planted.out);
    const read = lintCopy((s) => s.replace('function closeReader() {', 'function closeReader() { if (S.plantedReadOnly) return;'));
    assert(read.code === 1 && /S\.plantedReadOnly/.test(read.out), read.out);
    const lit = SRC.match(/const S = \{([\s\S]*?)\n\};/)[1];
    ['newCardDraft', 'newCardOpen', 'todayFlipped', 'fcFlipped', 'docsVersion', '_usageDirty', 'greBookHidden', 'greAuthored', 'greExamDate', 'greLast', 'greTopic', 'restoreRouteNote']
      .forEach((k) => assert(new RegExp('(^|[\\n,{])\\s*' + k + '\\s*:').test(lit), k + ' not declared'));
  });
  await t('Progress labels delayed recall "at least 24 hours"', () => {
    const w = boot();
    const html = w.run("_courseEvidenceHTML(_courseEvidence([], [], [{ id: 'm', name: 'MATH 71', docNames: [] }]))");
    assert(html.includes('<th>Delayed recall (at least 24 hours)</th>'), html);
    assert(/made at least 24 hours after/.test(html) && !/at least one day/.test(html), html);
  });

  console.log('\nT6 (D3) — erase all data');
  // 7e0459c: there was no erase control (eraseAllData undefined).
  async function populated() {
    const stores = makeStores(), local = new Map([['otherapp_pref', '"keep"']]);
    const elements = { 'erase-confirm': { value: '' } };
    const w = boot({ stores, local, elements });
    await w.run('loadState()');
    await restore(w, backup({
      docs: [{ name: 'groups.md', content: '# Groups\nA group is a set.' }],
      cards: [{ id: 'card-1', front: 'Define a group.', back: 'Associative, identity, inverses.', authored: 'self', fsrs: FSRS_DUE }, { id: 1700000000123, front: 'f', back: 'b', fsrs: FSRS_DUE }],
      hist: [{ id: 'h1', ts: 1, question: 'q', answer: 'a', score: 2 }],
      subjects: [{ id: 'subj1', name: 'MATH 71', docNames: ['groups.md'], ai: 'manual', examDate: null }],
      quantBanks: [{ id: 17, name: 'Bank', items: [{ question: '1+1', answer: '2' }] }],
      reviews: [{ id: 'r1', cardId: 'card-1', rating: 3, ts: '2026-12-01T00:00:00.000Z' }],
      meta: { examDate: '2027-03-01' }, profile: { level: 'undergraduate', goal: 'MATH 71' },
    }));
    return { w, stores, local, elements };
  }
  await t('nothing is cleared without the exact word ERASE', async () => {
    const { w, elements } = await populated();
    for (const word of ['', 'erase', 'Erase', ' ERASE', 'ERASE ', 'ERASE.', 'ERAS']) {
      const before = snapshot(w);
      elements['erase-confirm'].value = word;
      const r = await w.run('eraseAllData()');
      await settle();
      assert(r === false && snapshot(w) === before && w.log.reloads === 0, JSON.stringify(word) + ' cleared or reloaded');
      assert(/Type ERASE/.test(w.log.toasts[w.log.toasts.length - 1]) && /Nothing was erased/.test(w.log.toasts[w.log.toasts.length - 1]), w.log.toasts.join(' | '));
    }
    assert(w.run('_studiumErased') === false, 'write guard set without the word');
  });
  await t('ERASE clears every Studium store and sd_ key, keeps other keys, makes no server call, reloads', async () => {
    const { w, stores, local, elements } = await populated();
    assert(stores.cards.size === 2 && stores.reviews.size === 1 && stores.docs.size === 1 && local.has('sd_subjects'), 'fixture not stored');
    const fetches = w.log.fetches.length;
    elements['erase-confirm'].value = 'ERASE';
    assert(await w.run('eraseAllData()') === true, 'erase refused');
    await settle();
    Object.keys(stores).forEach((k) => assert(stores[k].size === 0, k + ' not cleared'));
    assert([...local.keys()].every((k) => k.indexOf('sd_') !== 0), 'sd_ keys left: ' + [...local.keys()].filter((k) => !k.indexOf('sd_')).join(', '));
    assert(local.get('otherapp_pref') === '"keep"', 'a key that is not Studium\'s was removed');
    assert(w.log.fetches.length === fetches, 'server called: ' + w.log.fetches.slice(fetches).join(', '));
    assert(w.log.reloads === 1, 'no reload');
    // Until the page reloads, nothing in memory is written back.
    w.run("lsSet('sd_cfg', S.cfg); saveCards(); saveDocs();");
    await settle();
    assert(stores.cards.size === 0 && stores.docs.size === 0 && !local.has('sd_cfg'), 'a write after erase reached storage');
    assert(!/fetch\(|\/keychain|\/worklog|\/quant/.test(w.run('eraseAllData.toString() + _dbClearStore.toString() + _studiumLocalKeys.toString()')), 'erase path names a server route');
  });
  await t('a backup taken just before erasing restores exactly afterwards', async () => {
    const { w, stores, local, elements } = await populated();
    await w.run('exportBackup()');
    const file = JSON.parse(w.log.downloads[w.log.downloads.length - 1]);
    elements['erase-confirm'].value = 'ERASE';
    await w.run('eraseAllData()');
    await settle();
    const again = boot({ stores, local, elements });   // the reload: same browser storage, fresh page
    await again.run('loadState()');
    assert(again.run('S.cards.length') === 0 && again.run('S.docs.length') === 0, 'reload still saw data');
    await restore(again, file);
    await again.run('exportBackup()');
    const after = JSON.parse(again.log.downloads[again.log.downloads.length - 1]);
    const strip = (b) => { const o = Object.assign({}, b); delete o.exportedAt; return o; };
    const a = strip(file), b = strip(after);
    const diff = Object.keys(Object.assign({}, a, b)).filter((k) => !same(a[k], b[k]));
    assert(!diff.length, 'fields differ after erase and restore: ' + diff.map((k) => k + ' ' + JSON.stringify(a[k]).slice(0, 120) + ' → ' + JSON.stringify(b[k]).slice(0, 120)).join(' | '));
  });
  await t('Settings shows the control last, plainly labelled, backup first, then the typed word', () => {
    const w = boot();
    const html = w.run("S.tab = 'settings'; renderSettings()");
    const at = html.indexOf('<h2 class="sh">Erase all data</h2>');
    assert(at > 0 && html.indexOf('<h2', at + 1) < 0, 'not the last section');
    const tail = html.slice(at);
    const backupAt = tail.indexOf('onclick="exportBackup()"'), inputAt = tail.indexOf('id="erase-confirm"'), eraseAt = tail.indexOf('onclick="eraseAllData()"');
    assert(backupAt > 0 && inputAt > backupAt && eraseAt > inputAt, 'order: backup, word, erase');
    assert(/Type ERASE to confirm/.test(tail) && /cannot be undone/.test(tail) && /Keychain/.test(tail), tail);
    assert(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(tail), 'emoji or pictograph');
  });

  console.log('\nc24-client.test.js: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
