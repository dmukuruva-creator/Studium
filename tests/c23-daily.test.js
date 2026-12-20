#!/usr/bin/env node
'use strict';
// Cycle 23 T1: blockers found by the daily-use walkthrough (.cycle/evals/c23-daily/BLOCKERS.md).
//   B1 the app's own backup restores after an import with poorly read pages; legacy string-shaped
//      extraction warnings restore and are normalised; validation is not loosened otherwise.
//   B2 a plainly labelled focus-length setting, persisted in S.pomoCfg, bounded 1–180 minutes.
//   B4 a card written from a week view returns the user to that week.
//   B5 a plain success confirmation after import, with the count of poorly read pages.
// Production functions are extracted from studium.html; the backup round trip runs the real
// handleFiles / exportBackup / _applyBackupData against a fake IndexedDB (as c23-features.test.js).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const { grab, cardTaskSource, uiActionSource } = require('./_grab');
function between(from, to) {
  const a = SRC.indexOf(from), b = SRC.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error('Could not extract ' + from);
  return SRC.slice(a, b);
}

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.error('  FAIL ' + name + '\n         ' + (e && e.message)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── Backup harness: production loadState / handleFiles / exportBackup / _applyBackupData ──
const seed = () => ({
  docs: [], cards: [], cmap: null, hist: [], subjects: [], subjectDocKey: '', extractWarnings: [], coverage: {},
  quantBanks: [], quantBankFile: 'problems.json', quantLog: [], quantItemStats: {}, quantThemeAcks: [],
  nextInterview: null, speedLog: [], checkpointLog: [], pomoLog: [],
  pomoCfg: { focus: 25, short: 5, long: 15, longEvery: 4, sound: true },
  workLog: [], workDraft: null, workExport: { pending: 0, lastError: '' },
  streak: { count: 0, lastDate: null }, meta: {}, profile: { level: '', goal: '' },
  cfg: { activeModel: 'm1', autoFallback: false, visionOcr: false, routingMode: 'frontier', persona: 'tutor', openaiCompatibleBaseUrl: '', usage: {} },
  analytics: { sessions: [], currentSession: null }, pomo: { remainingMs: 0 },
  activityLog: [], activityPaused: false, activityError: '', storageNotice: '',
});
const IMPORT_FUNCS = ['_fileFingerprint', '_docForFile', '_docTitle', '_docShingles', '_docSameDocument', '_docUniqueName',
  '_docModified', '_docImportDecision', '_forgetDocCourse', '_applyDocImports', '_docCourse', '_docAiAllowed', '_importSummary', 'handleFiles'];
function world(opts = {}) {
  const local = new Map(Object.entries(opts.local || {}));
  const stores = {};
  ['docs', 'cards', 'cmap', 'hist', 'reviews'].forEach(s => { stores[s] = new Map(); });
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
    toast: m => toasts.push(m), render() {}, esc: String, confirm: () => true,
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
    // Import stubs: the PDF text layer reports two unreadable pages, as the CHEM 052 notebook did.
    extractFile: async f => f.text, hasKey: () => false, getActiveModel: () => ({ prov: 'anthropic' }),
    _parseBadExtract: text => /\.pdf/.test(text) ? { clean: text, badPages: [8, 9], total: 154 } : { clean: text, badPages: [], total: 1 },
    _weekBeginIntake() {}, saveSubjects() {},
  };
  vm.createContext(c);
  vm.runInContext(between('// ACTIVITY TELEMETRY BEGIN', '// ACTIVITY TELEMETRY END'), c);
  vm.runInContext(between('function lsGet(', 'const KEYCHAIN_FIELDS'), c);
  ['_trimQuantLog', '_mergeQuantLog', '_mergeItemStats', '_greBackupPrefs', '_applyGREPrefs', '_qbankSanitize', '_qretiredSanitize', 'loadState', 'saveDocs', 'saveCards', 'saveCmap', 'saveHist', '_storageNoticeSync', '_storageNoticeHtml', '_onStorageEvent'].forEach(n => vm.runInContext(grab(n), c));
  vm.runInContext(between('var BACKUP_VERSION =', '// ════════════════════════════════════════════\n// ACTIONS — MISTAKE REDO'), c);
  IMPORT_FUNCS.forEach(n => vm.runInContext(grab(n), c));
  return { c, stores, local, downloads, toasts };
}
const pdfFile = { name: 'CHEM_notes.pdf', lastModified: 2, text: 'notes.pdf body', arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer };
const texFile = { name: 'answers.tex', lastModified: 3, text: '\\section{Answers} body' };
const POOR = 'CHEM_notes.pdf: pages 8, 9 of 154 read poorly (scanned/image PDF?).';
const BASE = {
  version: 7, exportedAt: '2026-12-01T12:00:00.000Z',
  docs: [{ name: 'groups.md', content: '# Groups' }], cards: [], cmap: null, hist: [], subjects: [], subjectDocKey: '',
  extractWarnings: [], coverage: {}, quantBanks: [], quantBankFile: 'problems.json', quantLog: [], quantItemStats: {}, quantThemeAcks: [],
  nextInterview: null, speedLog: [], checkpointLog: [], pomoLog: [], pomoCfg: { focus: 25, short: 5, long: 15, longEvery: 4, sound: true },
  workLog: [], workDraft: null, workExport: { pending: 0, lastError: '' }, streak: { count: 0, lastDate: null }, meta: {},
  profile: { level: '', goal: '' }, cfg: { activeModel: 'm1' }, analytics: { sessions: [], currentSession: null },
  activityLog: [], activityPaused: false,
};

(async () => {
  console.log('\nB1 — the app\'s own backup restores after an import with poorly read pages');
  await t('import with poor pages → Export backup → restore into empty storage succeeds and keeps the warning', async () => {
    const a = world();
    await a.c.loadState();
    await a.c.handleFiles([pdfFile, texFile]);
    assert(a.c.S.docs.length === 2, 'import did not add both documents');
    assert(a.c.S.extractWarnings.length === 1, 'no extraction warning recorded: ' + JSON.stringify(a.c.S.extractWarnings));
    await a.c.exportBackup();
    const file = JSON.parse(a.downloads[0]);
    assert(file.extractWarnings.length === 1, 'backup lost the warning');
    const b = world();
    await b.c.loadState();
    await b.c._applyBackupData(file); // threw 'Backup field "extractWarnings" must contain objects' before the fix
    assert(b.c.S.docs.length === 2, 'documents not restored');
    assert(b.c._extractWarningText(b.c.S.extractWarnings[0]).includes('pages 8, 9 of 154 read poorly'), JSON.stringify(b.c.S.extractWarnings));
    assert(same(JSON.parse(b.local.get('sd_extractWarnings')), b.c.S.extractWarnings), 'stored warnings differ from memory');
  });
  await t('an existing backup with string-shaped warnings restores and is normalised to { text }', async () => {
    const w = world();
    await w.c.loadState();
    await w.c._applyBackupData(Object.assign(structuredClone(BASE), { extractWarnings: [POOR] }));
    assert(same(w.c.S.extractWarnings, [{ text: POOR }]), JSON.stringify(w.c.S.extractWarnings));
    assert(same(JSON.parse(w.local.get('sd_extractWarnings')), [{ text: POOR }]), 'stored shape not normalised');
  });
  await t('object-shaped warnings restore unchanged (backups made after this fix, and older test fixtures)', async () => {
    const w = world();
    await w.c.loadState();
    await w.c._applyBackupData(Object.assign(structuredClone(BASE), { extractWarnings: [{ text: POOR }, { page: 2 }] }));
    assert(same(w.c.S.extractWarnings, [{ text: POOR }, { page: 2 }]), JSON.stringify(w.c.S.extractWarnings));
  });
  await t('validation is not loosened: non-string, non-object warnings and string items elsewhere are refused', async () => {
    for (const bad of [[42], [null], [['x']], [true]]) {
      const w = world();
      await w.c.loadState();
      let err = '';
      try { await w.c._applyBackupData(Object.assign(structuredClone(BASE), { extractWarnings: bad })); } catch (e) { err = e.message; }
      assert(/extractWarnings/.test(err), 'accepted extractWarnings ' + JSON.stringify(bad));
    }
    for (const field of ['subjects', 'quantBanks', 'quantLog', 'speedLog', 'checkpointLog', 'pomoLog']) {
      const w = world();
      await w.c.loadState();
      let err = '';
      try { await w.c._applyBackupData(Object.assign(structuredClone(BASE), { [field]: ['x'] })); } catch (e) { err = e.message; }
      assert(err.includes('"' + field + '" must contain objects'), field + ' accepted a string item');
    }
  });
  await t('legacy string warnings already in localStorage are normalised at boot', async () => {
    const w = world({ local: { sd_extractWarnings: JSON.stringify([POOR]) } });
    await w.c.loadState();
    assert(same(w.c.S.extractWarnings, [{ text: POOR }]), JSON.stringify(w.c.S.extractWarnings));
  });
  await t('the Library banner renders the warning text for both shapes, never "[object Object]"', () => {
    const c = {};
    vm.createContext(c);
    vm.runInContext(grab('_isPlainObject') + grab('_extractWarningText'), c);
    assert(c._extractWarningText(POOR) === POOR && c._extractWarningText({ text: POOR }) === POOR && c._extractWarningText({ page: 2 }) === '');
    const banner = SRC.slice(SRC.indexOf('var extractWarnHTML'), SRC.indexOf('Dismiss</button>', SRC.indexOf('var extractWarnHTML')));
    assert(banner.includes('_extractWarningText(w)') && !banner.includes('esc(w)'), 'banner does not read the warning text');
  });

  console.log('\nB5 — plain confirmation after import');
  await t('import confirms the document count and the pages read poorly in one toast', async () => {
    const w = world();
    await w.c.loadState();
    await w.c.handleFiles([pdfFile, texFile]);
    assert(w.toasts.length === 1, 'expected one toast, got ' + JSON.stringify(w.toasts));
    assert(w.toasts[0] === 'Imported 2 documents. 2 pages in 1 file read poorly; see the warning in Library.', w.toasts[0]);
  });
  await t('a clean import says so plainly; duplicate notes are kept in the same toast', async () => {
    const w = world();
    await w.c.loadState();
    await w.c.handleFiles([texFile]);
    assert(w.toasts[0] === 'Imported 1 document.', w.toasts[0]);
    await w.c.handleFiles([texFile]);
    assert(/^Imported 1 document\. answers\.tex is already in the Library/.test(w.toasts[1]), w.toasts[1]);
  });
  await t('a storage failure is not hidden behind the success message', async () => {
    const w = world();
    await w.c.loadState();
    w.c.saveDocs = async () => ({ ok: false });
    await w.c.handleFiles([texFile]);
    assert(w.toasts.length === 1 && /could not be saved/.test(w.toasts[0]) && !/^Imported \d/.test(w.toasts[0]), JSON.stringify(w.toasts));
  });

  console.log('\nB2 — focus-session length');
  function pomoWorld() {
    const writes = new Map(), toasts = [];
    const c = { S: { pomo: { mode: 'focus', running: false, remainingMs: 25 * 60000, round: 1 }, pomoCfg: { focus: 25, short: 5, long: 15, longEvery: 4, sound: true }, pomoLog: [], workDraft: null },
      lsSet: (k, v) => { writes.set(k, JSON.stringify(v)); return true; }, toast: m => toasts.push(m), renderPomo() {} };
    vm.createContext(c);
    ['_pomoDuration', 'savePomo', '_pomoFocusMinutes', 'pomoSetFocusLength'].forEach(n => vm.runInContext(grab(n), c));
    return { c, writes, toasts };
  }
  await t('bounds: whole minutes 1 to 180; anything else is refused, not clamped', () => {
    const { c } = pomoWorld();
    [['1', 1], ['180', 180], [' 45 ', 45], [50, 50]].forEach(([v, want]) => assert(c._pomoFocusMinutes(v) === want, JSON.stringify(v)));
    ['0', '181', '2.5', '-5', 'abc', '', null, '1e2'].forEach(v => assert(c._pomoFocusMinutes(v) === null, 'accepted ' + JSON.stringify(v)));
  });
  await t('a valid length persists in sd_pomocfg and resets the idle focus timer', () => {
    const { c, writes } = pomoWorld();
    c.pomoSetFocusLength('50');
    assert(c.S.pomoCfg.focus === 50 && JSON.parse(writes.get('sd_pomocfg')).focus === 50, 'not persisted');
    assert(c.S.pomo.remainingMs === 50 * 60000, 'idle timer not reset');
  });
  await t('an invalid length changes nothing and says why', () => {
    const { c, writes, toasts } = pomoWorld();
    c.pomoSetFocusLength('0');
    assert(c.S.pomoCfg.focus === 25 && !writes.has('sd_pomocfg') && c.S.pomo.remainingMs === 25 * 60000);
    assert(/1 to 180/.test(toasts[0]), toasts[0]);
  });
  await t('a running or bound session keeps the length it started with', () => {
    const run = pomoWorld();
    run.c.S.pomo.running = true; run.c.S.pomo.remainingMs = 7;
    run.c.pomoSetFocusLength('40');
    assert(run.c.S.pomoCfg.focus === 40 && run.c.S.pomo.remainingMs === 7);
    const bound = pomoWorld();
    bound.c.S.workDraft = { planned_min: 25 }; bound.c.S.pomo.remainingMs = 9;
    bound.c.pomoSetFocusLength('40');
    assert(bound.c.S.pomo.remainingMs === 9 && bound.c.S.workDraft.planned_min === 25);
  });
  await t('the saved length survives a reload', async () => {
    const w = world({ local: { sd_pomocfg: JSON.stringify({ focus: 50, short: 5, long: 15, longEvery: 4, sound: true }) } });
    await w.c.loadState();
    assert(w.c.S.pomoCfg.focus === 50);
  });
  await t('the focus panel shows a labelled length input whose bounds match the helper', () => {
    const topbar = { innerHTML: '' };
    const c = { S: { pomo: { mode: 'focus', running: false, remainingMs: 50 * 60000, round: 1 }, pomoCfg: { focus: 50, short: 5, long: 15, longEvery: 4, sound: true },
      pomoLog: [], workLog: [], workDraft: null, workTasks: [], workTasksState: 'idle', workTasksError: '', workExport: { pending: 0, lastError: '' }, pomoOpen: true },
      document: { getElementById: id => id === 'topbar-pomo' ? topbar : null }, Date, Math,
      POMO_MODES: { focus: 'Focus', short: 'Short break', long: 'Long break' }, WORK_LANES: ['math'], esc: v => String(v == null ? '' : v) };
    vm.createContext(c);
    vm.runInContext(uiActionSource(), c);
    ['_pomoDuration', '_pomoFormat', '_pomoStats', '_pomoRemaining', '_pomoColor', '_pomoRing', 'renderPomo'].forEach(n => vm.runInContext(grab(n), c));
    c.renderPomo();
    const h = topbar.innerHTML;
    assert(/<label[^>]*for="pomo-focus-len"[^>]*>Focus length \(minutes\)<input[^>]*id="pomo-focus-len"/.test(h), 'no labelled input');
    assert(/id="pomo-focus-len" type="number" min="1" max="180" step="1" value="50" onchange="pomoSetFocusLength\(this\.value\)"/.test(h), 'input attributes');
  });

  console.log('\nB4 — a card written from the week view returns to the week');
  function weekWorld() {
    const fields = {}, messages = [];
    const c = { S: { docs: [{ name: 'a', weeks: ['3'] }], subjects: [{ id: 'm', name: 'Math', docNames: ['a'] }], cards: [], sectionScope: 'all', weekView: 'wk:m:3', tab: 'library', librarySection: 'docs', newCardReturnWeek: '' },
      document: { getElementById: id => fields[id] || null }, fields, messages, window: {}, render() {}, toast: m => messages.push(m), confirm: () => true,
      esc: s => String(s), _mathNormalize: s => s, studySections: () => [], activeSubjects: () => c.S.subjects, _sectionForSource: () => null,
      _cardsProtectedToast: () => false, saveCards: async () => ({ ok: true }) };
    vm.createContext(c);
    vm.runInContext(cardTaskSource(), c);
    ['_weekLabels', '_weekName', '_weekScopeInfo', '_scopeInfo', '_docCourse', '_cardInScope', '_newSelfCard', '_selfCardDuplicate', 'renderNewCardForm',
      'openNewCard', 'updateNewCardPreview', 'saveNewCard', 'closeNewCard', '_returnToWeekAfterCard', 'writeWeekCard'].forEach(n => vm.runInContext(grab(n), c));
    c.render = () => { if (c.S.newCardOpen) c.renderNewCardForm(); };
    return c;
  }
  const fill = (c, values) => { for (const [k, v] of Object.entries(values)) c.fields['new-' + k] = { value: v, focus() {} }; c.updateNewCardPreview(); };
  await t('Add card from the week view lands back on the week, not the Flashcards list', async () => {
    const c = weekWorld();
    c.writeWeekCard();
    assert(c.S.librarySection === 'cards' && c.S.newCardOpen, 'form not opened');
    fill(c, { front: 'State Hess\'s law.', back: 'Enthalpy is a state function.', doc: 'a', course: 'm' });
    await c.saveNewCard();
    assert(c.S.cards.length === 1, 'card not saved');
    assert(c.S.weekView === 'wk:m:3' && c.S.librarySection === 'docs' && c.S.tab === 'library' && !c.S.newCardOpen, JSON.stringify({ v: c.S.weekView, s: c.S.librarySection, o: c.S.newCardOpen }));
    assert(c.S.sectionScope === 'all' && c.S.newCardReturnWeek === '');
    assert(/this week's practice/.test(c.messages[c.messages.length - 1]));
  });
  await t('Done from the week view also returns to the week', () => {
    const c = weekWorld();
    c.writeWeekCard();
    c.closeNewCard();
    assert(c.S.weekView === 'wk:m:3' && c.S.librarySection === 'docs' && !c.S.newCardOpen);
  });
  await t('a failed save keeps the form and draft open on the card page', async () => {
    const c = weekWorld();
    c.writeWeekCard();
    fill(c, { front: 'f', back: 'b', doc: 'a' });
    c.saveCards = async () => ({ ok: false });
    await c.saveNewCard();
    assert(c.S.newCardOpen && c.S.librarySection === 'cards' && c.S.newCardDraft && c.S.newCardReturnWeek === 'wk:m:3');
  });
  await t('New card from the Library keeps the Library behaviour (form stays open for the next card)', async () => {
    const c = weekWorld();
    c.S.weekView = ''; c.S.librarySection = 'cards';
    c.openNewCard();
    fill(c, { front: 'f', back: 'b' });
    await c.saveNewCard();
    assert(c.S.cards.length === 1 && c.S.newCardOpen && c.S.librarySection === 'cards', 'library flow changed');
  });

  console.log('\nc23-daily.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
