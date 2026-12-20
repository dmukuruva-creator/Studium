#!/usr/bin/env node
'use strict';
// Cycle 24 audit pins (studium.html and tests/lint.js). Each pin fails on 70b40b0, the cycle-24
// head the audit reviewed, for the reason stated beside it.
//   A1  erase in one tab: other tabs stop writing and reload; a stale tab's writes (a pagehide
//       flush included) cannot bring data back, even before the storage event arrives.
//   A2  a restore keeps the current automatic-fallback setting, names a difference, and ignores a
//       value that is not true or false.
//   A3  erase never reports success while IndexedDB data may remain: a failed store clear still
//       reloads and the next load says what was not cleared; with no open database the database
//       is deleted by name.
//   A5  lint: single-quoted, template-interpolated and mixed-case on*= sinks; nested S keys; unused
//       UI_ACTIONS entries.   B4  lint: \"-delimited and unquoted on*= values, assembled on+name,
//       S['key'] access.
//   A6  a review-row courseId is dropped on restore, whatever its type.
//   B5  a restore keeps vision OCR too; the summary (with the count of AI-allowed courses) stays in
//       Settings until dismissed.
// The whole-app harness is the one in c24-client.test.js (every inline script evaluated in one vm
// context with a fake IndexedDB and a Map-backed localStorage).
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const HTML_PATH = path.join(__dirname, '..', 'studium.html');
const SRC = fs.readFileSync(HTML_PATH, 'utf8');

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.error('  FAIL ' + name + '\n         ' + (e && e.message)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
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
      if (mode === 'readwrite') tick(() => {
        if (log.failWrite === store) { tx.error = new Error('planted failure'); (tx.onerror || tx.onabort || (() => {}))(); return; }
        live.clear(); staged.forEach((v, k) => live.set(k, v)); tx.oncomplete && tx.oncomplete();
      });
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
    indexedDB: opts.indexedDB ? opts.indexedDB(stores, log) : { open() { const req = {}; tick(() => req.onsuccess && req.onsuccess({ target: { result: db } })); return req; } },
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


const STUDY = {
  docs: [{ name: 'groups.md', content: '# Groups\nA group is a set.' }],
  cards: [{ id: 'card-1', front: 'Define a group.', back: 'Associative, identity, inverses.', authored: 'self', fsrs: FSRS_DUE }],
  hist: [{ id: 'h1', ts: 1, question: 'q', answer: 'a', score: 2 }],
  subjects: [{ id: 'subj1', name: 'MATH 71', docNames: ['groups.md'], ai: 'manual', examDate: null }],
  quantBanks: [{ id: 17, name: 'Bank', items: [{ question: '1+1', answer: '2' }] }],
  reviews: [{ id: 'r1', cardId: 'card-1', rating: 3, ts: '2026-12-01T00:00:00.000Z' }],
};
async function populated(opts = {}) {
  const stores = opts.stores || makeStores(), local = opts.local || new Map([['otherapp_pref', '"keep"']]);
  const elements = { 'erase-confirm': { value: '' } };
  const w = boot({ stores, local, elements });
  await w.run('loadState()');
  await restore(w, backup(STUDY));
  return { w, stores, local, elements };
}
// Every Studium trace in browser storage: sd_ keys and non-empty object stores.
function studiumData(stores, local) {
  const keys = [...local.keys()].filter((k) => k.indexOf('sd_') === 0);
  const rows = Object.keys(stores).filter((k) => stores[k].size).map((k) => k + ':' + stores[k].size);
  return keys.concat(rows);
}
// A browser delivers a storage event to every other tab for each key the erasing tab changed.
function storageEvents(before, local) {
  const keys = new Set([...before.keys(), ...local.keys()]);
  return [...keys].filter((k) => before.get(k) !== local.get(k))
    .map((k) => ({ key: k, oldValue: before.has(k) ? before.get(k) : null, newValue: local.has(k) ? local.get(k) : null }));
}
// What a stale tab would write back: routine saves, settings, and the pagehide flush with an
// answered quant set and an open activity record.
async function staleWrites(w) {
  w.run("S.quant = { bankId: 17, bankName: 'Bank', mode: 'timed', origin: 'quant', active: true, logged: false, answered: 1, correct: 1, skipped: 0, streakBest: 1, startTime: Date.now() - 60000, items: [{ question: '1+1', answer: '2', topic: 'Arithmetic' }], attempts: [{ idx: 0, topic: 'Arithmetic', correct: true, ms: 900, confidence: 'sure' }], missed: {} };");
  try { w.run("activityStart('quant')"); } catch (e) {}
  w.run("try { lsSet('sd_cfg', S.cfg); } catch (e) {} try { saveCards(); } catch (e) {} try { saveDocs(); } catch (e) {} try { lsSet('sd_subjects', S.subjects); } catch (e) {}");
  w.run("try { activityEnd('interrupted'); } catch (e) {} try { _quantLogOnPageHide(); } catch (e) {}");
  await settle(40);
}

// tests/lint.js on a planted copy of studium.html: { code, section(label) → the lines under a FAIL }.
function lintPlanted(edit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studium-c24-lint-'));
  const file = path.join(dir, 'studium.html');
  fs.writeFileSync(file, edit(SRC));
  const r = spawnSync(process.execPath, [path.join(__dirname, 'lint.js'), file], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  const out = (r.stdout || '') + (r.stderr || '');
  const section = (label) => {
    const lines = out.split('\n'), i = lines.findIndex((l) => /^\s*FAIL /.test(l) && l.includes(label));
    if (i < 0) return '';
    const rest = [];
    for (let j = i + 1; j < lines.length && !/^\s*(ok|FAIL) /.test(lines[j]) && lines[j].trim(); j++) rest.push(lines[j]);
    return lines[i] + '\n' + rest.join('\n');
  };
  return { code: r.status, out, section };
}
// Top-level JS planted just before the UI_ACTIONS table (inside the main inline script).
function plantJS(code) {
  return (src) => { const at = src.indexOf('\nvar UI_ACTIONS = {'); assert(at > 0, 'UI_ACTIONS not found'); return src.slice(0, at) + '\nfunction plantedGo() {}\n' + code + '\n' + src.slice(at); };
}
// Rule 6 must list the planted line; on 70b40b0 rule 6 did not see these forms at all.
function handlerSink(res) {
  const lines = res.out.split('\n');
  return lines.some((l, i) => /^\s*FAIL /.test(l) && /inline handler/.test(l) && /data-args/.test(l)
    && lines.slice(i + 1).some((x) => x.includes('plantedGo')));
}

(async () => {
  console.log('\nA1 — erase reaches every open tab');
  // 70b40b0: eraseAllData wrote no marker and _onStorageEvent knew only the restore marker, so the
  // other tab kept writing its in-memory data back after the erase.
  await t('the other tab, told by the storage events of the erase, stops writing and reloads', async () => {
    const { w, stores, local, elements } = await populated();
    const other = boot({ stores, local });
    await other.run('loadState()');
    const before = new Map(local);
    elements['erase-confirm'].value = 'ERASE';
    await w.run('eraseAllData()');
    await settle();
    assert(!studiumData(stores, local).length, 'erase left: ' + studiumData(stores, local).join(', '));
    other.c.__events = storageEvents(before, local);
    other.run('__events.forEach(function(e) { _onStorageEvent(e); })');
    assert(other.log.reloads === 1, 'the other tab did not reload');
    await staleWrites(other);
    assert(!studiumData(stores, local).length, 'the other tab wrote data back: ' + studiumData(stores, local).join(', '));
  });
  await t('a stale tab that has not received the event yet (pagehide flush included) cannot write data back', async () => {
    const { w, stores, local, elements } = await populated();
    const other = boot({ stores, local });
    await other.run('loadState()');
    elements['erase-confirm'].value = 'ERASE';
    await w.run('eraseAllData()');
    await settle();
    await staleWrites(other);
    assert(!studiumData(stores, local).length, 'the stale tab wrote data back: ' + studiumData(stores, local).join(', '));
  });
  await t('week preparation writes its lease and counters through the erase-guarded writer', () => {
    const at = SRC.indexOf('async function prepareWeek(');
    const end = SRC.indexOf('\n}\n', at);
    assert(at > 0 && end > at, 'prepareWeek not found');
    const fn = SRC.slice(at, end);
    assert(!/localStorage\.setItem/.test(fn), 'prepareWeek still calls localStorage.setItem directly');
  });

  console.log('\nA3 — erase never reports success while database data may remain');
  // 70b40b0: a failed store clear set _studiumErased and returned without a reload, leaving a live
  // tab that silently refuses every save; nothing said so after a reload.
  await t('one store fails to clear: the page still reloads and the next load names what was not cleared', async () => {
    const { w, stores, local, elements } = await populated();
    w.log.failWrite = 'cards';
    elements['erase-confirm'].value = 'ERASE';
    const r = await w.run('eraseAllData()');
    await settle();
    assert(r !== true, 'erase reported success');
    assert(w.log.reloads === 1 || w.run('_studiumErased') === false, 'left a tab with every write refused and no reload');
    assert(stores.cards.size === 1, 'fixture: the cards clear should have failed');
    const again = boot({ stores, local });
    await again.run('loadState()');
    const notice = again.run('S.storageNotice');
    assert(/did not finish/.test(notice) && /cards/.test(notice), 'no notice after reload: ' + JSON.stringify(notice));
  });
  // 70b40b0: with _db null the database was skipped and erase reported success (a reload) while
  // the stores still held study data.
  function closedDb(mode) {
    return (stores, log) => ({
      open() { const req = {}; setTimeout(() => { req.error = new Error('open failed'); req.onerror && req.onerror(); }, 0); return req; },
      deleteDatabase(name) {
        const req = {}; log.deleted = (log.deleted || []).concat([name]);
        setTimeout(() => {
          if (mode === 'ok') { Object.keys(stores).forEach((k) => stores[k].clear()); req.onsuccess && req.onsuccess(); }
          else if (mode === 'blocked') req.onblocked && req.onblocked();
          else { req.error = new Error('denied'); req.onerror && req.onerror(); }
        }, 0);
        return req;
      },
    });
  }
  for (const mode of ['ok', 'blocked', 'error']) {
    await t('no open database (open failed), deleteDatabase ' + mode + ': ' + (mode === 'ok' ? 'deleted by name, success' : 'not reported as success, named after reload'), async () => {
      const stores = makeStores(), local = new Map([['sd_cfg', '{}'], ['sd_subjects', '[]']]);
      stores.cards.set('card-1', { id: 'card-1', front: 'f', back: 'b' });
      stores.docs.set('groups.md', { name: 'groups.md', content: 'x' });
      const elements = { 'erase-confirm': { value: 'ERASE' } };
      const w = boot({ stores, local, elements, indexedDB: closedDb(mode) });
      await w.run('loadState()');
      assert(w.run('_db') === null, 'fixture: the database should not be open');
      const r = await w.run('eraseAllData()');
      await settle();
      assert(JSON.stringify(w.log.deleted) === '["studium"]', 'deleteDatabase not attempted for "studium": ' + JSON.stringify(w.log.deleted));
      if (mode === 'ok') {
        assert(r === true && !studiumData(stores, local).length, 'not fully erased: ' + studiumData(stores, local).join(', '));
      } else {
        assert(r !== true, 'erase reported success while the database still holds data');
        const again = boot({ stores, local, indexedDB: closedDb(mode) });
        await again.run('loadState()');
        assert(/did not finish/.test(again.run('S.storageNotice')), 'no notice after reload: ' + again.run('S.storageNotice'));
      }
    });
  }

  console.log('\nA2, B5 — restore keeps automatic fallback and vision OCR; the summary stays in Settings');
  // 70b40b0: _applyBackupData took autoFallback and visionOcr from the backup (any type).
  await t('a backup with autoFallback: true and visionOcr: true leaves both off here, and says so', async () => {
    const w = boot();
    await w.run('loadState()');
    w.run('S.cfg.autoFallback = false; S.cfg.visionOcr = false; saveCfg();');
    await restore(w, backup({ cfg: { activeModel: 'claude-sonnet-5', autoFallback: true, visionOcr: true } }));
    assert(w.run('S.cfg.autoFallback') === false && w.run('S.cfg.visionOcr') === false, 'restore changed them: ' + w.run('JSON.stringify([S.cfg.autoFallback, S.cfg.visionOcr])'));
    const stored = JSON.parse(w.local.get('sd_cfg'));
    assert(stored.autoFallback === false && stored.visionOcr === false, 'stored cfg changed: ' + w.local.get('sd_cfg'));
    const note = w.run('S.restoreRouteNote');
    assert(/automatic fallback on \(kept off\)/.test(note) && /vision OCR on \(kept off\)/.test(note), 'note: ' + note);
  });
  await t('a backup with autoFallback: "false" (a string) is ignored, the current true is kept as a boolean, and named', async () => {
    const w = boot();
    await w.run('loadState()');
    w.run('S.cfg.autoFallback = true; saveCfg();');
    await restore(w, backup({ cfg: { activeModel: 'claude-sonnet-5', autoFallback: 'false', visionOcr: 'yes' } }));
    assert(w.run('S.cfg.autoFallback') === true, 'autoFallback is now ' + JSON.stringify(w.run('S.cfg.autoFallback')));
    assert(w.run('typeof S.cfg.visionOcr') === 'boolean', 'visionOcr took a non-boolean');
    const note = w.run('S.restoreRouteNote');
    assert(/automatic fallback "false", which is not true or false, so it was ignored \(kept on\)/.test(note), 'note: ' + note);
  });
  await t('the restore summary counts courses allowing AI, keeps their permissions, and stays in Settings until dismissed', async () => {
    const w = boot();
    await w.run('loadState()');
    w.run('S.cfg.autoFallback = false; saveCfg();');
    await restore(w, backup({
      cfg: { activeModel: 'claude-sonnet-5', autoFallback: true },
      subjects: [{ id: 'a', name: 'MATH 71', docNames: [], ai: 'allowed' }, { id: 'b', name: 'ENGS 27', docNames: [], ai: 'manual' }, { id: 'c', name: 'COSC 30', docNames: [], ai: 'allowed' }],
    }));
    assert(w.run("S.subjects.map(function(c) { return c.ai; }).join(',')") === 'allowed,manual,allowed', 'course AI permissions were changed');
    let html = w.run("S.tab = 'settings'; renderSettings()");
    assert(/2 of 3 restored courses allow AI/.test(html), 'Settings does not show the AI course count');
    assert(/automatic fallback on \(kept off\)/.test(html), 'Settings does not show the route note');
    w.run('dismissRestoreNotice()');
    html = w.run('renderSettings()');
    assert(!/restored courses allow AI/.test(html), 'not dismissed');
  });

  console.log('\nA6 — review-row courseId');
  // 70b40b0: the validator accepted any courseId type and stored it.
  await t('a restored review row carries no courseId, whatever its type', async () => {
    const w = boot();
    await w.run('loadState()');
    await restore(w, backup({ cards: [{ id: 5, front: 'f', back: 'b' }], reviews: [
      { id: 'r1', cardId: 5, rating: 3, ts: '2026-12-01T00:00:00.000Z', courseId: { nested: 1 } },
      { id: 'r2', cardId: 5, rating: 2, ts: '2026-12-02T00:00:00.000Z', courseId: 'subj1' }] }));
    const rows = [...w.stores.reviews.values()];
    assert(rows.length === 2, 'reviews not restored: ' + w.log.toasts.join(' | '));
    assert(!rows.some((r) => 'courseId' in r) && !w.run('S.reviewJournal').some((r) => 'courseId' in r), 'courseId kept: ' + JSON.stringify(rows));
  });

  console.log('\nA5, B4 — lint holes (planted copies)');
  // 70b40b0: rule 6 matched only lower-case on[a-z]+=" and split on single quotes.
  const sinks = [
    ['single-quoted on*= (A5)', "var __p1 = function(id) { return '<b onclick=\\'plantedGo(\\' + id + \\')\\'>x</b>'; };"],
    ['template ${} inside on*= (A5)', 'var __p2 = function(id) { return `<b onclick="plantedGo(${id})">x</b>`; };'],
    ['mixed-case onClick (A5)', "var __p3 = function(id) { return '<b onClick=\"plantedGo(' + id + ')\">x</b>'; };"],
    ['double-quoted JS string concatenation (B4)', 'var __p4 = function(id) { return "<b onclick=\\"plantedGo(" + id + ")\\">x</b>"; };'],
    ['unquoted onclick=f(\' + x + \') (B4)', "var __p5 = function(id) { return '<b onclick=plantedGo(' + id + ')>x</b>'; };"],
    ["assembled 'on' + 'click=\"…' (B4)", "var __p6 = function(id) { return '<b on' + 'click=\"plantedGo(' + id + ')\">x</b>'; };"],
  ];
  for (const [label, code] of sinks) {
    await t('rule 6 refuses a planted ' + label, () => {
      const res = lintPlanted(plantJS(code));
      assert(res.code !== 0 && handlerSink(res), 'not caught:\n' + res.out.slice(-600));
    });
  }
  await t('rule 6 control: constant handlers stay allowed in a planted copy', () => {
    const res = lintPlanted(plantJS("var __c = '<b onclick=\"plantedGo()\">x</b><b onclick=\"plantedGo(' + 3 + ')\">y</b>';"));
    assert(!handlerSink(res), 'constant handler flagged:\n' + res.out.slice(-600));
  });
  // 70b40b0: rule 5 read every `key:` in the literal, nested ones included, and no S['key'].
  await t("rule 5 refuses S.<key> declared only as a nested key, and an undeclared S['key']", () => {
    const nested = lintPlanted((src) => plantJS('var __n = S.plantedNested;')(src.replace('mapSize: { w: 680, h: 460 },', 'mapSize: { w: 680, h: 460, plantedNested: 1 },')));
    assert(nested.code !== 0 && /S\.plantedNested/.test(nested.section('S.<field>')), 'nested key accepted:\n' + nested.out.slice(-500));
    const bracket = lintPlanted(plantJS("S['plantedBracket'] = 1;"));
    assert(bracket.code !== 0 && /S\.plantedBracket/.test(bracket.section('S.<field>')), 'bracket access accepted:\n' + bracket.out.slice(-500));
  });
  // 70b40b0: rule 7 checked only that _act names existed, not that every entry was used.
  await t('rule 7 refuses a UI_ACTIONS entry no _act() or known dynamic route references', () => {
    const res = lintPlanted((src) => src.replace('\nvar UI_ACTIONS = {\n', '\nvar UI_ACTIONS = {\n  plantedUnused: function(a) { },\n'));
    assert(res.code !== 0 && /plantedUnused/.test(res.section('UI_ACTIONS')), 'unused action accepted:\n' + res.out.slice(-500));
  });
  await t('lint passes on studium.html itself (overrideScore and todayOverrideScore are dynamic routes)', () => {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'lint.js')], { encoding: 'utf8' });
    assert(r.status === 0, r.stdout + r.stderr);
  });

  console.log('\nc24-audit.test.js: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
