#!/usr/bin/env node
'use strict';
// Cycle 23 features (docs/PLAN_Study.md Phase 1, items 2–4):
//   T2 task kind, source locator and rubric on cards;
//   T3 attempt before feedback, with assistance and verification provenance;
//   T4 per-course evidence in Progress.
// Runs production functions extracted from studium.html; the backup round trip runs the real
// load/save/restore code against a fake IndexedDB (same harness as data-safety.test.js).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const { grab, cardTaskSource } = require('./_grab');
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
const FSRS = { due: '2026-12-01T10:00:00.000Z', stability: 4.2, difficulty: 5.1, elapsed_days: 3, scheduled_days: 4, reps: 3, lapses: 1, state: 2, last_review: '2026-11-27T10:00:00.000Z' };

// ── Backup harness: production loadState / _makeBackupData / _applyBackupData on a fake IDB ──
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
function world(opts = {}) {
  const local = new Map();
  const stores = {};
  ['docs', 'cards', 'cmap', 'hist', 'reviews'].forEach(s => { stores[s] = new Map(); });
  Object.entries(opts.idb || {}).forEach(([s, items]) => items.forEach(i => stores[s].set(String(i.id), structuredClone(i))));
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
  const downloads = [];
  const c = {
    console, Date, Math, JSON, Promise, Set, Map, Number, String, Array, Object, Error, structuredClone, setTimeout, clearTimeout,
    S: seed(),
    localStorage: {
      get length() { return local.size; }, key: i => [...local.keys()][i],
      getItem: k => local.has(k) ? local.get(k) : null,
      setItem(k, v) { local.set(k, String(v)); }, removeItem: k => local.delete(k),
    },
    indexedDB: { open() { const req = {}; tick(() => req.onsuccess && req.onsuccess({ target: { result: db } })); return req; } },
    crypto: { randomUUID: () => Math.random().toString(36).slice(2) },
    toast() {}, render() {}, esc: String, confirm: () => true,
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
  return { c, stores, local, downloads };
}

// A version-7 backup written before cycle 23: cards and reviews carry none of the new fields.
const LEGACY = {
  version: 7, exportedAt: '2026-12-01T12:00:00.000Z',
  docs: [{ name: 'groups.md', content: '# Groups' }],
  cards: [
    { id: 101, front: 'State Lagrange’s theorem.', back: 'For finite $G$ and $H \\le G$, $|H|$ divides $|G|$.', note: '', authored: 'self', sourceDoc: 'groups.md', sourceSection: '', sourceSectionId: '', sourceLocator: 'D&F §3.2', courseId: 'm71', typed: false, fsrs: FSRS },
    { id: 102, front: 'Define a normal subgroup.', back: '$gNg^{-1} = N$ for all $g$.', topic: 'Groups', sourceSection: 'Intro', fsrs: null },
  ],
  cmap: null, hist: [], subjects: [{ id: 'm71', name: 'MATH 71', docNames: ['groups.md'], ai: 'manual' }], subjectDocKey: '',
  extractWarnings: [], coverage: {}, quantBanks: [], quantBankFile: 'problems.json', quantLog: [], quantItemStats: {}, quantThemeAcks: [],
  nextInterview: null, speedLog: [], checkpointLog: [], pomoLog: [], pomoCfg: { focus: 25, short: 5, long: 15, longEvery: 4, sound: true },
  workLog: [], workDraft: null, workExport: { pending: 0, lastError: '' }, streak: { count: 0, lastDate: null }, meta: {},
  profile: { level: '', goal: '' }, cfg: { activeModel: 'm1' }, analytics: { sessions: [], currentSession: null },
  activityLog: [], activityPaused: false,
  reviews: [{ id: 'r1', cardId: 101, rating: 3, ts: '2026-11-27T10:00:00.000Z', state: 2 }],
};

(async () => {
  console.log('\nT2 — task kind, source locator and rubric on cards');
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(cardTaskSource(), ctx);

  await t('the four task kinds are the only accepted values; absent or unknown is untyped', () => {
    assert(same(ctx.CARD_KINDS.map(k => k[0]), ['definition', 'proof', 'example', 'application']));
    assert(ctx._cardKind({ kind: 'proof' }) === 'proof');
    assert(ctx._cardKind({}) === '' && ctx._cardKind({ kind: 'lemma' }) === '' && ctx._cardKind(null) === '');
    assert(ctx._cardKindLabel('example') === 'Example or counterexample' && ctx._cardKindLabel('') === 'Untyped');
  });
  await t('setting the fields leaves FSRS state untouched (same object, same values)', () => {
    const fsrs = structuredClone(FSRS), card = { id: 1, front: 'f', back: 'b', fsrs };
    const out = ctx._applyCardTaskFields(card, { kind: 'proof', sourceLocator: ' Notebook p. 12 ', rubric: ' Names every hypothesis. ' });
    assert(out.kind === 'proof' && out.sourceLocator === 'Notebook p. 12' && out.rubric === 'Names every hypothesis.', JSON.stringify(out));
    assert(out.fsrs === fsrs && same(out.fsrs, FSRS), 'FSRS changed');
    assert(card.kind === undefined, 'input card mutated');
  });
  await t('a legacy card saved with empty task fields gains no keys', () => {
    const legacy = structuredClone(LEGACY.cards[1]);
    assert(same(ctx._applyCardTaskFields(legacy, { kind: '', sourceLocator: '', rubric: '' }), legacy));
  });
  await t('clearing a field removes the kind and empties the text; an unknown kind is dropped', () => {
    const out = ctx._applyCardTaskFields({ id: 1, kind: 'proof', rubric: 'x', sourceLocator: 'p. 3' }, { kind: 'lemma', sourceLocator: '', rubric: '' });
    assert(!('kind' in out) && out.rubric === '' && out.sourceLocator === '', JSON.stringify(out));
  });

  await t('a self-authored card carries kind and rubric from the new-card form, FSRS new', () => {
    const c = { S: { docs: [], subjects: [], cards: [] }, fsrsLib: () => ({ createEmptyCard: () => ({ reps: 0, state: 0 }) }), _docCourse: () => null };
    vm.createContext(c);
    vm.runInContext(cardTaskSource(), c);
    vm.runInContext(grab('_newSelfCard'), c);
    const card = c._newSelfCard({ front: 'Prove $\\sqrt2$ is irrational.', back: 'Suppose $p/q$ in lowest terms...', kind: 'proof', rubric: 'Lowest terms stated.', locator: 'Notebook p. 12', course: 'm71' }, 7);
    assert(card.kind === 'proof' && card.rubric === 'Lowest terms stated.' && card.sourceLocator === 'Notebook p. 12', JSON.stringify(card));
    assert(card.fsrs.reps === 0 && card.authored === 'self');
    const plain = c._newSelfCard({ front: 'a', back: 'b' }, 8);
    assert(!('kind' in plain) && !('rubric' in plain), 'an untyped card must not gain kind or rubric keys');
  });

  await t('the existing card editor edits the three fields and keeps FSRS state', () => {
    const fields = { 'edit-front': 'Define a coset.', 'edit-back': '$gH$', 'edit-note': '', 'edit-kind': 'definition', 'edit-locator': 'Notebook p. 4', 'edit-rubric': 'Left coset named.' };
    const c = { S: { cards: [{ id: 5, front: 'old', back: 'old', fsrs: structuredClone(FSRS) }], editingCardId: 5 },
      document: { getElementById: id => (id in fields ? { value: fields[id] } : null) }, toast() {}, render() {}, saveCards() { c.saved = true; }, _isQuantCard: () => false };
    vm.createContext(c);
    vm.runInContext(cardTaskSource(), c);
    vm.runInContext(grab('saveCardEdit'), c);
    c.saveCardEdit(5);
    const card = c.S.cards[0];
    assert(card.kind === 'definition' && card.sourceLocator === 'Notebook p. 4' && card.rubric === 'Left coset named.' && card.front === 'Define a coset.', JSON.stringify(card));
    assert(same(card.fsrs, FSRS) && c.saved);
  });
  await t('the fields are in the existing editor and new-card form; no tab or scheduler is added', () => {
    const editor = grab('renderCards'), form = grab('renderNewCardForm');
    ['edit-kind', 'edit-locator', 'edit-rubric'].forEach(id => assert(editor.includes('id="' + id + '"'), id));
    ['new-kind', 'new-rubric', 'new-locator'].forEach(id => assert(form.includes('id="' + id + '"'), id));
    assert(!/fsrs/.test(grab('_applyCardTaskFields')), 'the field helper must not touch scheduling');
    assert(!/f\.next\(/.test(cardTaskSource()), 'no scheduler call in the task helpers');
  });

  await t('legacy backup fixture restores unchanged', async () => {
    const w = world();
    await w.c.loadState();
    await w.c._applyBackupData(structuredClone(LEGACY));
    assert(same(w.c.S.cards, LEGACY.cards), 'cards in memory differ');
    assert(same([...w.stores.cards.values()].sort((a, b) => a.id - b.id), LEGACY.cards), 'stored cards differ');
    assert(same([...w.stores.reviews.values()], LEGACY.reviews), 'stored reviews differ');
  });
  await t('kind, sourceLocator and rubric survive backup and restore', async () => {
    const typed = { id: 201, front: 'Prove the tube lemma.', back: 'Cover $x \\times Y$...', kind: 'proof', sourceLocator: 'Munkres §26', rubric: 'Compactness of $Y$ used.', courseId: 'm54', fsrs: FSRS };
    const a = world({ idb: { cards: [typed] } });
    await a.c.loadState();
    await a.c.exportBackup();
    const file = JSON.parse(a.downloads[0]);
    assert(same(file.cards[0], typed), 'export dropped a field');
    const b = world();
    await b.c.loadState();
    await b.c._applyBackupData(file);
    assert(same(b.c.S.cards[0], typed) && same([...b.stores.cards.values()][0], typed), 'restore dropped a field');
  });

  console.log('\nc23-features.test.js: ' + passed + ' passed, ' + failed + ' failed');
  process.exitCode = failed ? 1 : 0;
})();
