#!/usr/bin/env node
'use strict';
// Cycle 23 audit regression pins. Each pin failed on 018c1e8 for the reason stated beside it.
//   S1  pomoCfg is normalised on boot and on restore, the focus-length attribute is escaped, and
//       the focus start (pomoQuickStart since C25-T5) refuses a draft that _validateWorkDraft would
//       reject (also red-team R3).
//   S2  the attempt-face handlers receive the card id as an escaped JSON literal.
//   R1  week practice cannot reveal a task card before an attempt; a reveal is an exposure for
//       the delayed-recall rule (card.lastExposedAt), and the field survives backup.
//   R2  a review enters S.reviewJournal only after its durable write succeeded.
//   R4  attempt state is kept per card id.
//   R5  S.newCardReturnWeek is cleared by tab and section navigation.
//   R6  ids that resolve to no course fold into a single "No course" row.
//   CR3 the evidence note says "not marked as assisted".
// Production functions are extracted from studium.html (tests/_grab.js); the backup round trip
// runs the real loadState / exportBackup / _applyBackupData against a fake IndexedDB.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const { grab, cardTaskSource, uiActionSource } = require('./_grab');
const dom = require('./_dom');
function between(from, to) {
  const a = SRC.indexOf(from), b = SRC.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error('Could not extract ' + from);
  return SRC.slice(a, b);
}
// A helper added by the fix is loaded if present, so a missing helper fails on behaviour.
const opt = n => { try { return grab(n); } catch (e) { return ''; } };

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.error('  FAIL ' + name + '\n         ' + (e && e.message)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const REAL_ESC = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
assert(SRC.includes("function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;'); }"), 'esc changed: update REAL_ESC');

// ── Backup harness (as c23-daily.test.js) ──
const DEFAULT_POMO = { focus: 25, short: 5, long: 15, longEvery: 4, sound: true };
const seed = () => ({
  docs: [], cards: [], cmap: null, hist: [], subjects: [], subjectDocKey: '', extractWarnings: [], coverage: {},
  quantBanks: [], quantBankFile: 'problems.json', quantLog: [], quantItemStats: {}, quantThemeAcks: [],
  nextInterview: null, speedLog: [], checkpointLog: [], pomoLog: [], pomoCfg: Object.assign({}, DEFAULT_POMO),
  workLog: [], workDraft: null, workExport: { pending: 0, lastError: '' },
  streak: { count: 0, lastDate: null }, meta: {}, profile: { level: '', goal: '' },
  cfg: { activeModel: 'm1', autoFallback: false, visionOcr: false, routingMode: 'frontier', persona: 'tutor', openaiCompatibleBaseUrl: '', usage: {} },
  analytics: { sessions: [], currentSession: null }, pomo: { remainingMs: 0 },
  activityLog: [], activityPaused: false, activityError: '', storageNotice: '',
});
function world(opts = {}) {
  const local = new Map(Object.entries(opts.local || {}));
  const stores = {};
  ['docs', 'cards', 'cmap', 'hist', 'reviews'].forEach(s => { stores[s] = new Map(); });
  Object.entries(opts.idb || {}).forEach(([s, rows]) => rows.forEach(r => stores[s].set(String(r.id), structuredClone(r))));
  const tick = fn => setTimeout(fn, 0);
  const db = {
    objectStoreNames: { contains: () => true },
    transaction(store, mode) {
      const live = stores[store], staged = new Map(live), tx = { error: null };
      const read = (produce) => { const r = {}; tick(() => { r.result = produce(); r.onsuccess && r.onsuccess(); }); return r; };
      tx.objectStore = () => ({
        getAll: () => read(() => [...live.values()].map(v => structuredClone(v))),
        get: k => read(() => live.has(k) ? structuredClone(live.get(k)) : undefined),
        clear() { staged.clear(); return {}; },
        put(item, key) { staged.set(key !== undefined ? key : String(item.id != null ? item.id : item.name), structuredClone(item)); return {}; },
        add(item) { return this.put(item); },
      });
      tx.abort = () => {};
      if (mode === 'readwrite') tick(() => { live.clear(); staged.forEach((v, k) => live.set(k, v)); tx.oncomplete && tx.oncomplete(); });
      return tx;
    },
  };
  const downloads = [], toasts = [];
  const c = {
    console, Date, Math, JSON, Promise, Set, Map, Number, String, Array, Object, Error, Uint8Array, structuredClone, setTimeout, clearTimeout,
    S: seed(),
    localStorage: {
      get length() { return local.size; }, key: i => [...local.keys()][i],
      getItem: k => local.has(k) ? local.get(k) : null,
      setItem(k, v) { local.set(k, String(v)); }, removeItem: k => local.delete(k),
    },
    indexedDB: { open() { const req = {}; tick(() => req.onsuccess && req.onsuccess({ target: { result: db } })); return req; } },
    crypto: webcrypto,
    toast: m => toasts.push(m), render() {}, esc: REAL_ESC, confirm: () => true,
    setDocs: v => { c.S.docs = v; }, normalizeAnalytics: v => v || { sessions: [], currentSession: null },
    defaultAnalytics: () => ({ sessions: [], currentSession: null }),
    _validateWorkRecord: () => ({ ok: true }), _validateWorkDraft: () => true, _resumeWorkDraft() {},
    migrateModelId: v => v, saveCfg() {}, saveAnalytics() {}, getSafeCfg: () => structuredClone(c.S.cfg),
    migrateLegacySecrets: () => Promise.resolve(), loadKeychainSecrets: () => Promise.resolve(), validateModels: () => Promise.resolve(),
    bumpSubjectsVersion() {}, finalizeCurrentSession() {}, _hintShown: false,
    Blob: function (parts) { this.text = parts.join(''); },
    URL: { createObjectURL: b => { downloads.push(b.text); return 'blob:x'; }, revokeObjectURL() {} },
    document: { hidden: false, hasFocus: () => true, addEventListener() {}, createElement: () => ({ click() {} }) },
    window: { addEventListener() {} }, setInterval: () => 1,
    _scopeInfo: () => ({ type: 'all', scope: 'all', docNames: [] }), _attemptInScope: () => true,
  };
  vm.createContext(c);
  vm.runInContext(between('// ACTIVITY TELEMETRY BEGIN', '// ACTIVITY TELEMETRY END'), c);
  vm.runInContext(between('function lsGet(', 'const KEYCHAIN_FIELDS'), c);
  ['_trimQuantLog', '_mergeQuantLog', '_mergeItemStats', '_greBackupPrefs', '_applyGREPrefs', '_qbankSanitize', '_qretiredSanitize', 'loadState', 'saveDocs', 'saveCards', 'saveCmap', 'saveHist', '_storageNoticeSync', '_storageNoticeHtml', '_onStorageEvent'].forEach(n => vm.runInContext(grab(n), c));
  vm.runInContext(between('var BACKUP_VERSION =', '// ════════════════════════════════════════════\n// ACTIONS — MISTAKE REDO'), c);
  return { c, stores, local, downloads, toasts };
}
const BASE = {
  version: 7, exportedAt: '2026-12-01T12:00:00.000Z',
  docs: [{ name: 'groups.md', content: '# Groups' }], cards: [], cmap: null, hist: [], subjects: [], subjectDocKey: '',
  extractWarnings: [], coverage: {}, quantBanks: [], quantBankFile: 'problems.json', quantLog: [], quantItemStats: {}, quantThemeAcks: [],
  nextInterview: null, speedLog: [], checkpointLog: [], pomoLog: [], pomoCfg: Object.assign({}, DEFAULT_POMO),
  workLog: [], workDraft: null, workExport: { pending: 0, lastError: '' }, streak: { count: 0, lastDate: null }, meta: {},
  profile: { level: '', goal: '' }, cfg: { activeModel: 'm1' }, analytics: { sessions: [], currentSession: null },
  activityLog: [], activityPaused: false,
};

// renderPomo with the real esc, so the attribute is rendered exactly as in the app.
function renderPomoHTML(pomoCfg) {
  const topbar = { innerHTML: '' };
  const c = { S: { pomo: { mode: 'focus', running: false, remainingMs: 25 * 60000, round: 1 }, pomoCfg,
    pomoLog: [], workLog: [], workDraft: null, workTasks: [], workTasksState: 'idle', workTasksError: '', workExport: { pending: 0, lastError: '' }, pomoOpen: true },
    document: { getElementById: id => id === 'topbar-pomo' ? topbar : null }, Date, Math,
    POMO_MODES: { focus: 'Focus', short: 'Short break', long: 'Long break' }, WORK_LANES: ['math'], esc: REAL_ESC };
  vm.createContext(c);
  vm.runInContext(uiActionSource(), c);
  ['_pomoDuration', '_pomoFormat', '_pomoStats', '_pomoRemaining', '_pomoColor', '_pomoRing', 'renderPomo'].forEach(n => vm.runInContext(grab(n), c));
  vm.runInContext(opt('_pomoCfgNormalize'), c);
  c.renderPomo();
  return topbar.innerHTML;
}
const XSS = '25"><img src=x onerror=globalThis.pwned=1>';
function focusInput(html) {
  const m = /<input class="inp" id="pomo-focus-len"[^>]*>/.exec(html);
  return m ? m[0] : '';
}

// Attempt-face harness with the real esc.
function faceWorld() {
  const c = { S: { cardAttempt: null, cardAttempts: {} }, esc: REAL_ESC, _mathNormalize: String, _cardBodyHTML: s => String(s), document: { getElementById: () => null } };
  vm.createContext(c);
  vm.runInContext(cardTaskSource(), c);
  vm.runInContext(uiActionSource(), c);
  vm.runInContext(opt('_cardAttemptFor'), c);
  ['_cardAttemptFaceHTML', 'promptHTML', 'metaHTML', '_richText', 'attemptHTML', 'referenceHTML', 'answerPairHTML', 'noteHTML', 'setCardAttemptText', 'setCardAttemptFlag'].forEach(n => vm.runInContext(grab(n), c));
  return c;
}
// Runs every inline handler in html as the browser would: entity-decoded attribute text, `this` = element.
function runHandlers(html) {
  const calls = [], errors = [];
  const sandbox = { calls, globalThis: null, __el: { value: 'typed', checked: true },
    setCardAttemptText: (...a) => calls.push(['text', ...a]), setCardAttemptFlag: (...a) => calls.push(['flag', ...a]),
    submitCardAttempt: (...a) => calls.push(['submit', ...a]) };
  vm.createContext(sandbox);
  sandbox.globalThis = sandbox;
  const handlers = [...html.matchAll(/\s(on[a-z]+)="([^"]*)"/g)].map(m => ({ attr: m[1], code: m[2].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&') }));
  handlers.forEach(h => { try { vm.runInContext('(function(){' + h.code + '\n}).call(__el)', sandbox); } catch (e) { errors.push(h.attr + ': ' + e.message); } });
  // C24-T1: the id-bearing controls now carry data-act* and data-args; they run through the app's
  // delegated dispatcher, so they count as handlers here.
  vm.runInContext(uiActionSource() + grab('_uiDispatch'), Object.assign(sandbox, { esc: REAL_ESC, document: { addEventListener() {} } }));
  dom.actions(html).forEach(a => {
    handlers.push({ attr: a.attr, code: a.name });
    try { if (!dom.dispatch(sandbox, a, { value: 'typed', checked: true }).ran) errors.push(a.attr + ': did not run'); } catch (e) { errors.push(a.attr + ': ' + e.message); }
  });
  return { calls, errors, handlers, pwned: sandbox.pwned };
}

// rateCard against a stub scheduler (as c23-features.test.js).
function reviewWorld(cards, addReview) {
  const saved = [];
  const lib = { Rating: { Again: 1, Hard: 2, Good: 3, Easy: 4 }, generatorParameters: () => ({}), createEmptyCard: () => ({ reps: 0, state: 0 }),
    fsrs: () => ({ next: (card) => ({ card: Object.assign({}, card, { reps: (card.reps || 0) + 1, state: 2 }) }) }) };
  const c = { console: { warn() {}, log() {}, error() {} }, Date, Math, Set, Promise, String, Object,
    S: { cards: structuredClone(cards), cardAttempt: null, cardAttempts: {}, reviewJournal: [], todayActive: false, todayFlipped: false, fcFlipped: false },
    fsrsLib: () => lib, toast(m) { c.toasted = m; }, render() {}, recordStreak() {}, _isNewCard: x => !x.fsrs || !x.fsrs.reps, _isQuantCard: () => false,
    saveCardRow: async () => ({ ok: true }), _dbAddReview: addReview || (async r => { saved.push(r); }), _idbUnavailable: {},
    document: { getElementById: () => null } };
  vm.createContext(c);
  vm.runInContext(cardTaskSource(), c);
  vm.runInContext(opt('_cardAttemptFor'), c);
  ['rateCard', 'submitCardAttempt', 'setCardAttemptText', 'setCardAttemptFlag'].forEach(n => vm.runInContext(grab(n), c));
  return { c, saved };
}

const TASK = { id: 9, front: 'Prove that $\\sqrt 2$ is irrational.', back: 'Assume $p/q$ in lowest terms; both even.', kind: 'proof', rubric: 'Lowest terms first.', sourceLocator: 'Notebook p. 12', fsrs: { reps: 1, state: 2 } };
const PLAIN = { id: 10, front: 'Define a group.', back: 'Associative, identity, inverses.', fsrs: { reps: 1, state: 2 } };

(async () => {
  console.log('\nS1 — focus length: normalised on boot and restore, escaped in the attribute, validated before a bound start');
  // 018c1e8: _applyBackupData copied pomoCfg verbatim and renderPomo wrote it raw into value="…".
  await t('a restored pomoCfg.focus of 25"><img …> renders no element and no attribute', async () => {
    const w = world();
    await w.c.loadState();
    await w.c._applyBackupData(Object.assign(structuredClone(BASE), { pomoCfg: { focus: XSS, short: 5, long: 15, longEvery: 4, sound: true } }));
    assert(w.c.S.pomoCfg.focus === 25, 'restored focus not normalised: ' + JSON.stringify(w.c.S.pomoCfg.focus));
    assert(JSON.parse(w.local.get('sd_pomocfg')).focus === 25, 'stored focus not normalised');
    const html = renderPomoHTML(w.c.S.pomoCfg);
    assert(!/<img/i.test(html) && !/onerror/i.test(html), 'markup injected: ' + focusInput(html));
    assert(focusInput(html) === '<input class="inp" id="pomo-focus-len" type="number" min="1" max="180" step="1" value="25" onchange="pomoSetFocusLength(this.value)">', focusInput(html));
  });
  // 018c1e8: an in-memory value reached innerHTML without esc().
  await t('the attribute is escaped even if an unnormalised value reaches renderPomo', () => {
    const html = renderPomoHTML({ focus: XSS, short: 5, long: 15, longEvery: 4, sound: true });
    assert(!/<img/i.test(html), 'markup injected: ' + focusInput(html));
    const input = focusInput(html);
    const attrs = input.replace(/^<input|>$/g, '').match(/\s[a-z-]+="[^"]*"|\s\S+/g).map(a => a.trim().split('=')[0]);
    assert(attrs.join(',') === 'class,id,type,min,max,step,value,onchange', 'attribute set changed: ' + attrs.join(','));
  });
  // 018c1e8: boot and restore kept 999, "40", 0, -5 and "abc" verbatim.
  await t('values 999, "40", 0, -5 and "abc" normalise on boot and on restore; short, long and longEvery are bounded', async () => {
    const cases = [[999, 25], ['40', 40], [0, 25], [-5, 25], ['abc', 25], [2.5, 25], [180, 180], [1, 1]];
    for (const [raw, want] of cases) {
      const boot = world({ local: { sd_pomocfg: JSON.stringify({ focus: raw, short: 5, long: 15, longEvery: 4, sound: true }) } });
      await boot.c.loadState();
      assert(boot.c.S.pomoCfg.focus === want, 'boot ' + JSON.stringify(raw) + ' → ' + JSON.stringify(boot.c.S.pomoCfg.focus));
      const rest = world();
      await rest.c.loadState();
      await rest.c._applyBackupData(Object.assign(structuredClone(BASE), { pomoCfg: { focus: raw, short: 5, long: 15, longEvery: 4, sound: true } }));
      assert(rest.c.S.pomoCfg.focus === want, 'restore ' + JSON.stringify(raw) + ' → ' + JSON.stringify(rest.c.S.pomoCfg.focus));
    }
    const bad = world({ local: { sd_pomocfg: JSON.stringify({ focus: 30, short: -1, long: '1e9', longEvery: 0, sound: 'yes', extra: '<b>' }) } });
    await bad.c.loadState();
    assert(same(bad.c.S.pomoCfg, { focus: 30, short: 5, long: 15, longEvery: 4, sound: true }), JSON.stringify(bad.c.S.pomoCfg));
    const good = world({ local: { sd_pomocfg: JSON.stringify({ focus: 50, short: 10, long: 30, longEvery: 3, sound: false }) } });
    await good.c.loadState();
    assert(same(good.c.S.pomoCfg, { focus: 50, short: 10, long: 30, longEvery: 3, sound: false }), 'valid settings changed: ' + JSON.stringify(good.c.S.pomoCfg));
  });
  // 018c1e8: the bound start built the draft from S.pomoCfg.focus and started it without validation.
  // C25-T5 replaced it with the one-click start, pomoQuickStart; the property is the same.
  await t('the focus start never starts a session whose draft fails _validateWorkDraft', () => {
    function boundWorld(focus) {
      const fields = { 'work-task': { value: 'Problem set 4' }, 'work-lane': { value: 'math' }, 'work-project': { value: 'MATH 71' }, 'work-est': { value: '' } };
      const c = { S: { workDraft: null, workTasks: [], pomoCfg: { focus, short: 5, long: 15, longEvery: 4, sound: true }, pomo: { mode: 'focus', remainingMs: 0 }, quantLog: [] },
        document: { getElementById: id => fields[id] || null }, Date, Math, Number, String, isFinite, toasts: [], started: 0, saved: 0 };
      c.toast = m => c.toasts.push(m); c.pomoStart = () => { c.started++; }; c._saveWorkState = () => { c.saved++; }; c._quantLogId = s => s.id;
      vm.createContext(c);
      vm.runInContext(between('var WORK_LANES =', '\n'), c);
      ['_validateWorkDraft', 'pomoQuickStart'].forEach(n => vm.runInContext(grab(n), c));
      c.S.pomo.running = false; c.pomoStart = () => { c.started++; return true; };
      c.pomoQuickStart();
      return c;
    }
    for (const focus of [5000, 1441, -3, 'abc', XSS]) {
      const c = boundWorld(focus);
      assert(c.S.workDraft === null && c.started === 0 && c.saved === 0, 'started a bound session with focus ' + JSON.stringify(focus) + ': ' + JSON.stringify(c.S.workDraft));
      assert(c.toasts.length === 1, 'no explanation given for ' + JSON.stringify(focus));
    }
    const ok = boundWorld(50);
    assert(ok.started === 1 && ok.S.workDraft && ok.S.workDraft.planned_min === 50, 'a valid bound start was refused');
  });

  console.log('\nS2 — attempt-face handlers receive the card id as an escaped literal');
  // 018c1e8: fc.id was concatenated raw into oninput, onchange and onclick.
  await t('a hostile card id cannot add an attribute or run code; every handler receives the exact id', () => {
    for (const id of ['1);globalThis.pwned=1;(0', 'x" onfocus="globalThis.pwned=2', "a'b\\c</textarea>"]) {
      const c = faceWorld(), card = Object.assign({}, TASK, { id });
      const before = c._cardAttemptFaceHTML(card, 'today', []);
      const r1 = runHandlers(before);
      assert(r1.handlers.map(h => h.attr).join(',') === 'data-act-input,data-act-change,data-act', 'handler attributes: ' + r1.handlers.map(h => h.attr).join(','));
      assert(!r1.pwned && !r1.errors.length, 'id ' + JSON.stringify(id) + ': ' + (r1.errors.join('; ') || 'code ran'));
      assert(r1.calls.length === 3 && r1.calls.every(x => x[1] === id), 'wrong id passed: ' + JSON.stringify(r1.calls));
      c._cardAttemptState(id).submitted = true;
      const r2 = runHandlers(c._cardAttemptFaceHTML(card, 'today', []));
      assert(r2.handlers.map(h => h.attr).join(',') === 'data-act-change' && !r2.pwned && !r2.errors.length && r2.calls[0][1] === id, JSON.stringify(r2));
    }
  });
  // 018c1e8: setCardAttemptText(abc-1,this.value) is a ReferenceError.
  await t('a legitimate non-numeric string id works end to end; a numeric id is passed as a number', () => {
    const c = faceWorld(), card = Object.assign({}, TASK, { id: 'card-abc' });
    const r = runHandlers(c._cardAttemptFaceHTML(card, 'library', []));
    assert(!r.errors.length, r.errors.join('; '));
    assert(same(r.calls, [['text', 'card-abc', 'typed'], ['flag', 'card-abc', 'assisted', true], ['submit', 'card-abc', 'library']]), JSON.stringify(r.calls));
    const n = runHandlers(faceWorld()._cardAttemptFaceHTML(TASK, 'today', []));
    assert(same(n.calls[0], ['text', 9, 'typed']), JSON.stringify(n.calls));
  });

  console.log('\nR1 — week practice respects the attempt gate; a reveal is an exposure');
  function weekPracticeWorld(cards, answer) {
    const writes = [];
    const c = { S: { cards: structuredClone(cards), cardAttempts: {}, weekPractice: { scope: 'wk:m:3', index: 0, answer, revealed: false, assisted: false,
      questions: cards.map(x => ({ cardId: x.id, question: x.front, answer: x.back, sourceDoc: 'a', sourceSection: 's' })) } },
      Date, toasts: [], render() {}, saveCardRow: async card => { writes.push(structuredClone(card)); return { ok: true }; } };
    c.toast = m => c.toasts.push(m);
    vm.createContext(c);
    vm.runInContext(cardTaskSource(), c);
    vm.runInContext(opt('_recordCardExposure'), c);
    vm.runInContext(grab('revealWeekPractice'), c);
    return { c, writes };
  }
  // 018c1e8: "I'm stuck · show reference" revealed a kind or rubric card with no attempt.
  await t('the week reveal of a task card is refused before an attempt, including "I\'m stuck"', () => {
    for (const assisted of [true, false]) {
      const { c } = weekPracticeWorld([TASK], '   ');
      c.revealWeekPractice(assisted);
      assert(c.S.weekPractice.revealed === false, 'revealed with assisted=' + assisted);
      assert(/attempt/i.test(c.toasts[0] || ''), 'no explanation: ' + c.toasts[0]);
      assert(!c.S.cards[0].lastExposedAt, 'a refused reveal recorded an exposure');
    }
    const after = weekPracticeWorld([TASK], 'Lowest terms, both even.').c;
    after.revealWeekPractice(true);
    assert(after.S.weekPractice.revealed && after.S.weekPractice.assisted, 'an attempt then "I\'m stuck" must reveal, marked assisted');
    const plain = weekPracticeWorld([PLAIN], '').c;
    plain.revealWeekPractice(true);
    assert(plain.S.weekPractice.revealed, 'an untyped card keeps the stuck reveal');
  });
  // 018c1e8: the reveal recorded nothing on the card, so the next review counted as delayed.
  await t('a week reveal records lastExposedAt durably, and a backup keeps it', async () => {
    const { c, writes } = weekPracticeWorld([PLAIN], '');
    const before = Date.now();
    c.revealWeekPractice(true);
    await new Promise(r => setTimeout(r, 0));
    const at = Date.parse(c.S.cards[0].lastExposedAt);
    assert(Number.isFinite(at) && at >= before, 'no exposure recorded: ' + JSON.stringify(c.S.cards[0]));
    assert(writes.length === 1 && writes[0].lastExposedAt === c.S.cards[0].lastExposedAt, 'exposure not written durably');
    assert(same(c.S.cards[0].fsrs, PLAIN.fsrs), 'the reveal changed the schedule');
    const exposed = Object.assign({}, PLAIN, { lastExposedAt: c.S.cards[0].lastExposedAt });
    const a = world({ idb: { cards: [exposed] } });
    await a.c.loadState();
    await a.c.exportBackup();
    const b = world();
    await b.c.loadState();
    await b.c._applyBackupData(JSON.parse(a.downloads[0]));
    assert(b.c.S.cards[0].lastExposedAt === exposed.lastExposedAt, 'backup dropped lastExposedAt');
  });
  // 018c1e8: _courseEvidence measured the gap from the previous review only.
  await t('a review made after a reveal is not counted as delayed; an exposure after the review is ignored', () => {
    const c = {};
    vm.createContext(c);
    vm.runInContext(cardTaskSource(), c);
    vm.runInContext(grab('_courseEvidence'), c);
    const T0 = Date.parse('2026-12-01T09:00:00.000Z'), H = 3600000, iso = ms => new Date(ms).toISOString();
    const subjects = [{ id: 'm', name: 'Math', docNames: [] }];
    const reviews = [{ cardId: 1, rating: 3, ts: iso(T0) }, { cardId: 1, rating: 3, ts: iso(T0 + 37 * H) }];
    const exposedBefore = c._courseEvidence(reviews, [{ id: 1, courseId: 'm', lastExposedAt: iso(T0 + 36 * H) }], subjects)[0];
    assert(exposedBefore.delayed === 0 && exposedBefore.delayedShare === null, 'a review one hour after a reveal counted as delayed: ' + JSON.stringify(exposedBefore));
    const exposedAfter = c._courseEvidence(reviews, [{ id: 1, courseId: 'm', lastExposedAt: iso(T0 + 50 * H) }], subjects)[0];
    assert(exposedAfter.delayed === 1 && exposedAfter.delayedRecalled === 1, 'a later exposure changed an earlier review: ' + JSON.stringify(exposedAfter));
  });

  console.log('\nR2 — the journal follows the durable review write');
  // 018c1e8: the rejection was caught and the row was pushed regardless.
  await t('a rejecting _dbAddReview leaves the journal unchanged; a skipped write too', async () => {
    const rej = reviewWorld([PLAIN], async () => { throw new Error('quota'); });
    await rej.c.rateCard(10, 3);
    assert(rej.c.S.reviewJournal.length === 0, 'journal gained an unsaved row');
    const skip = reviewWorld([PLAIN]);
    skip.c._idbUnavailable.cards = 'restore';
    await skip.c.rateCard(10, 3);
    assert(skip.c.S.reviewJournal.length === 0 && skip.saved.length === 0, 'journal gained a skipped row');
    const ok = reviewWorld([PLAIN]);
    assert(await ok.c.rateCard(10, 3) === true && ok.c.S.reviewJournal.length === 1 && same(ok.c.S.reviewJournal[0], ok.saved[0]), 'a saved review must enter the journal');
  });

  console.log('\nR4 — attempt state is kept per card');
  // 018c1e8: one global S.cardAttempt was replaced whenever another task card rendered.
  await t('rendering another task card keeps both an unsubmitted and a submitted attempt', () => {
    const c = faceWorld(), A = Object.assign({}, TASK, { id: 1 }), B = Object.assign({}, TASK, { id: 2 }), C = Object.assign({}, TASK, { id: 3 });
    c._cardAttemptFaceHTML(A, 'library', []);
    c.setCardAttemptText(1, 'draft on A');
    c._cardAttemptFaceHTML(C, 'library', []);
    c.setCardAttemptText(3, 'submitted on C'); c._cardAttemptState(3).submitted = true;
    c._cardAttemptFaceHTML(B, 'library', []);
    assert(c._cardAttemptState(1).text === 'draft on A', 'unsubmitted attempt on A was dropped');
    assert(c._cardAttemptFaceHTML(A, 'library', []).includes('draft on A'), 'A re-rendered without its draft');
    assert(c._cardRevealAllowed(C, c._cardAttemptState(3)), 'submitted attempt on C was dropped');
    assert(c._cardAttemptFaceHTML(C, 'library', []).includes(C.back), 'C hid its reference again');
  });
  await t('rating one task card closes only that card\'s attempt', async () => {
    const { c } = reviewWorld([Object.assign({}, TASK, { id: 1 }), Object.assign({}, TASK, { id: 2 })]);
    c.setCardAttemptText(1, 'A'); c.submitCardAttempt(1, 'library');
    c.setCardAttemptText(2, 'B'); c.submitCardAttempt(2, 'library');
    assert(await c.rateCard(2, 3) === true, 'B could not be rated');
    assert(c._cardAttemptState(1).submitted && c._cardAttemptState(1).text === 'A', 'rating B dropped A');
    assert(await c.rateCard(1, 3) === true, 'A lost its submitted attempt');
  });

  console.log('\nR5 — the week return is cleared by navigation');
  function navWorld() {
    const c = { S: { docs: [{ name: 'a', weeks: ['3'] }], subjects: [{ id: 'm', name: 'Math', docNames: ['a'] }], cards: [], sectionScope: 'all', weekView: 'wk:m:3', tab: 'library', librarySection: 'docs', newCardReturnWeek: '', studyIntent: null },
      document: { getElementById: () => null }, window: {}, render() {}, toast() {}, confirm: () => true, confirmStudyNavigation: () => true,
      activityEnd() {}, _quantTeardown() {}, _cardsProtectedToast: () => false, esc: String };
    vm.createContext(c);
    ['_weekLabels', '_weekName', '_weekScopeInfo', '_scopeInfo', 'openNewCard', 'writeWeekCard', 'setTab', 'setLibrarySection', '_returnToWeekAfterCard'].forEach(n => vm.runInContext(grab(n), c));
    return c;
  }
  // 018c1e8: setTab and setLibrarySection left the return week set, so a later save jumped back to the week.
  await t('a tab or Library section change clears newCardReturnWeek; it is declared in the state literal', () => {
    for (const go of [c => c.setTab('progress'), c => c.setTab('study'), c => c.setLibrarySection('docs'), c => c.setLibrarySection('cards')]) {
      const c = navWorld();
      c.writeWeekCard();
      assert(c.S.newCardReturnWeek === 'wk:m:3', 'week card did not record its return');
      go(c);
      assert(c.S.newCardReturnWeek === '', 'return week survived navigation: ' + go.toString());
      assert(c._returnToWeekAfterCard() === false, 'a later save would still jump to the week');
    }
    const c = navWorld();
    c.writeWeekCard(); c.openNewCard();
    assert(c.S.newCardReturnWeek === '', 'a new card opened from elsewhere kept the return');
    const literal = SRC.slice(SRC.indexOf('const S = {'), SRC.indexOf('\n};', SRC.indexOf('const S = {')));
    assert(/\bnewCardReturnWeek: ''/.test(literal), 'newCardReturnWeek is not declared in const S');
  });

  console.log('\nR6 — deleted-course ids fold into one "No course" row');
  // 018c1e8: each unknown id made its own row named "No course".
  await t('ids that resolve to no course make a single "No course" row', () => {
    const c = {};
    vm.createContext(c);
    vm.runInContext(cardTaskSource(), c);
    vm.runInContext(grab('_courseEvidence'), c);
    const ts = '2026-12-01T09:00:00.000Z';
    const rows = c._courseEvidence(
      [{ cardId: 1, rating: 3, ts }, { cardId: 2, rating: 3, ts }, { cardId: 3, rating: 3, ts }, { cardId: 4, rating: 3, ts, courseId: 'gone3' }, { cardId: 5, rating: 3, ts }],
      [{ id: 1, courseId: 'gone1' }, { id: 2, courseId: 'gone2' }, { id: 3 }, { id: 5, courseId: 'm' }],
      [{ id: 'm', name: 'Math', docNames: [] }]);
    const none = rows.filter(r => r.name === 'No course');
    assert(none.length === 1, none.length + ' "No course" rows: ' + JSON.stringify(rows.map(r => r.courseId)));
    assert(none[0].reviews === 4 && rows.find(r => r.name === 'Math').reviews === 1, JSON.stringify(rows));
  });

  console.log('\nCR3 — wording of the delayed-recall rule');
  // 018c1e8: the note said "unassisted", but rows with no assisted field are counted.
  await t('the evidence note says "not marked as assisted"', () => {
    const c = { esc: REAL_ESC };
    vm.createContext(c);
    vm.runInContext(cardTaskSource(), c);
    vm.runInContext(grab('_courseEvidenceHTML'), c);
    const html = c._courseEvidenceHTML([]);
    assert(/not marked as assisted/.test(html) && !/counts unassisted/.test(html), html);
  });

  console.log('\nc23-audit.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
