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

  console.log('\nT3 — attempt before feedback, with provenance');
  // rateCard against a stub scheduler whose only effect is reps+1, so FSRS changes are visible.
  function reviewWorld(cards) {
    const saved = [];
    const lib = { Rating: { Again: 1, Hard: 2, Good: 3, Easy: 4 }, generatorParameters: () => ({}), createEmptyCard: () => ({ reps: 0, state: 0 }),
      fsrs: () => ({ next: (card, now, rating) => ({ card: Object.assign({}, card, { reps: (card.reps || 0) + 1, state: 2, lastRating: rating }) }) }) };
    const c = { console, Date, Math, Set, Promise, String, Object, S: { cards: structuredClone(cards), cardAttempts: {}, todayActive: false, todayFlipped: false, fcFlipped: false },
      fsrsLib: () => lib, toast(m) { c.toasted = m; }, render() {}, recordStreak() {}, _isNewCard: x => !x.fsrs || !x.fsrs.reps, _isQuantCard: () => false,
      saveCardRow: async () => ({ ok: true }), _dbAddReview: async r => { saved.push(r); }, _idbUnavailable: {},
      document: { getElementById: id => (id === 'card-attempt-ans' && c.field != null ? { value: c.field } : null) } };
    vm.createContext(c);
    vm.runInContext(cardTaskSource(), c);
    ['rateCard', 'submitCardAttempt', 'setCardAttemptText', 'setCardAttemptFlag'].forEach(n => vm.runInContext(grab(n), c));
    return { c, saved };
  }
  const TASK = { id: 9, front: 'Prove that $\\sqrt 2$ is irrational.', back: 'Assume $p/q$ in lowest terms; both even.', kind: 'proof', rubric: 'Lowest terms stated before the parity step.', sourceLocator: 'Notebook p. 12', fsrs: { reps: 1, state: 2 } };
  const PLAIN = { id: 10, front: 'Define a group.', back: 'A set with an associative operation, identity and inverses.', fsrs: { reps: 1, state: 2 } };

  await t('only cards with a kind or a rubric require an attempt; legacy cards keep the classic reveal', () => {
    assert(ctx._cardNeedsAttempt(TASK) && ctx._cardNeedsAttempt({ id: 1, rubric: 'x' }) && ctx._cardNeedsAttempt({ id: 1, kind: 'definition' }));
    assert(!ctx._cardNeedsAttempt(PLAIN) && !ctx._cardNeedsAttempt({ id: 1, rubric: '   ' }) && !ctx._cardNeedsAttempt({ id: 1, kind: 'lemma' }));
    assert(ctx._cardRevealAllowed(PLAIN, null));
  });
  await t('reveal is impossible before a submitted attempt on that card', () => {
    assert(!ctx._cardRevealAllowed(TASK, null));
    assert(!ctx._cardRevealAllowed(TASK, { cardId: 9, text: 'draft', submitted: false }));
    assert(!ctx._cardRevealAllowed(TASK, { cardId: 8, text: 'other card', submitted: true }), 'another card’s attempt does not unlock this one');
    assert(ctx._cardRevealAllowed(TASK, { cardId: 9, text: 'my proof', submitted: true }));
  });
  await t('an empty attempt is refused; a written one reveals in Review and in the Library', () => {
    const { c } = reviewWorld([TASK]);
    c.field = '   ';
    assert(c.submitCardAttempt(9, 'today') === false && c.S.todayFlipped === false && /attempt first/.test(c.toasted));
    c.field = 'Suppose sqrt 2 = p/q in lowest terms.';
    assert(c.submitCardAttempt(9, 'today') === true && c.S.todayFlipped === true && c.S.cardAttempts[9].submitted);
    const lib = reviewWorld([TASK]).c; lib.field = 'x';
    assert(lib.submitCardAttempt(9, 'library') === true && lib.S.fcFlipped === true);
  });
  await t('verification cannot be claimed before the attempt is submitted', () => {
    const { c } = reviewWorld([TASK]);
    c.setCardAttemptFlag(9, 'verified', true);
    assert(c.S.cardAttempts[9].verified === false);
    c.setCardAttemptFlag(9, 'assisted', true);
    assert(c.S.cardAttempts[9].assisted === true);
  });
  await t('a task card cannot be rated before its attempt: FSRS state and journal untouched', async () => {
    const { c, saved } = reviewWorld([TASK]);
    const r = await c.rateCard(9, 3);
    assert(r === false && saved.length === 0 && same(c.S.cards[0].fsrs, TASK.fsrs), 'rated without an attempt');
  });
  await t('the review row stores the attempt, assisted and verified; the open attempt then closes', async () => {
    const { c, saved } = reviewWorld([TASK]);
    c.setCardAttemptText(9, 'Lowest terms, then both even.'); c.setCardAttemptFlag(9, 'assisted', false);
    c.field = null; c.submitCardAttempt(9, 'today'); c.setCardAttemptFlag(9, 'verified', true);
    assert(await c.rateCard(9, 3) === true);
    const row = saved[0];
    assert(row.attempted === true && row.attempt === 'Lowest terms, then both even.' && row.assisted === false && row.verified === true && row.kind === 'proof', JSON.stringify(row));
    assert(c.S.cards[0].fsrs.reps === 2 && !('9' in c.S.cardAttempts));
  });
  await t('AI help used on the card while the attempt is open marks the attempt assisted', () => {
    assert(ctx._attemptProvenance({ text: 'x', aiUsed: true }, TASK).assisted === true);
    assert(ctx._attemptProvenance({ text: 'x', assisted: true }, TASK).assisted === true);
    assert(ctx._attemptProvenance({ text: 'x' }, TASK).assisted === false && ctx._attemptProvenance({ text: 'x' }, TASK).verified === false);
    const body = grab('rephraseLeechCard');
    assert(body.indexOf('openAttempt.aiUsed = true') >= 0 && body.indexOf('openAttempt.aiUsed = true') < body.indexOf('callAI('), 'Rephrase must mark the open attempt before the call');
    assert(/var openAttempt = _cardAttemptFor\(cardId\)/.test(body), 'Rephrase must mark the attempt on this card');
  });
  await t('legacy cards still rate as before, with no provenance fields on the row', async () => {
    const { c, saved } = reviewWorld([PLAIN]);
    assert(await c.rateCard(10, 1) === true && !('attempted' in saved[0]) && !('verified' in saved[0]));
  });
  await t('an unverified model verdict cannot set a rating; the user, an exact check or a verified verdict can', async () => {
    assert(ctx._autoRatingPermitted('self') && ctx._autoRatingPermitted('deterministic'));
    assert(!ctx._autoRatingPermitted('ai') && !ctx._autoRatingPermitted('ai', false) && !ctx._autoRatingPermitted(undefined) && ctx._autoRatingPermitted('ai', true));
    const a = reviewWorld([PLAIN]);
    assert(await a.c.rateCard(10, 3, { grading: 'ai', verified: false }) === false && a.saved.length === 0 && a.c.S.cards[0].fsrs.reps === 1, 'model verdict set a rating');
    const b = reviewWorld([PLAIN]);
    assert(await b.c.rateCard(10, 3, { grading: 'deterministic' }) === true && b.c.S.cards[0].fsrs.reps === 2);
  });
  await t('no model-graded path calls rateCard: every caller is a user control or the exact-match check', () => {
    const callers = new Set();
    let at = -1;
    while ((at = SRC.indexOf('rateCard(', at + 1)) >= 0) {
      if (/function\s+$|\.$|\w$/.test(SRC.slice(at - 9, at))) continue;
      const before = SRC.slice(0, at), m = [...before.matchAll(/\n(?:async )?function ([\w$]+)\s*\(/g)].pop();
      const docReady = before.lastIndexOf("document.addEventListener('DOMContentLoaded'");
      // C24-T1: the delegated-action table (UI_ACTIONS) runs only from a user's click on a control.
      const table = before.lastIndexOf('\nvar UI_ACTIONS = {');
      callers.add(table > (m ? m.index : -1) && SRC.indexOf('\n};', table) > at ? 'UI_ACTIONS'
        : docReady > (m ? m.index : -1) ? 'keyboard' : m[1]);
    }
    const allowed = ['renderToday', 'rateLibraryCard', 'submitTypedCard', 'keyboard', 'UI_ACTIONS'];
    assert([...callers].every(n => allowed.includes(n)), 'unexpected rateCard caller: ' + [...callers].join(', '));
    ['rateLibraryCard', 'submitTypedCard', 'renderToday'].forEach(n => assert(!/callAI\(|streamAI\(|gradeAnswer/.test(grab(n)), n + ' must not consult a model'));
    assert(/rateCard\(cardId, 3, \{ grading: 'deterministic' \}\)/.test(grab('submitTypedCard')), 'the exact-match auto-rate is declared deterministic');
  });
  await t('the attempt face hides reference, rubric and source until submission, then shows them', () => {
    const c = { S: { cardAttempts: {} }, esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), _mathNormalize: String, _cardBodyHTML: s => String(s) };
    vm.createContext(c);
    vm.runInContext(cardTaskSource(), c);
    vm.runInContext(uiActionSource(), c);
    ['_cardAttemptFaceHTML', 'promptHTML', 'metaHTML', '_richText', 'attemptHTML', 'referenceHTML', 'answerPairHTML', 'noteHTML'].forEach(n => vm.runInContext(grab(n), c));
    const before = c._cardAttemptFaceHTML(TASK, 'today', []);
    assert(before.includes('id="card-attempt-ans"') && before.includes('Submit attempt'), 'attempt form missing');
    assert(!before.includes(TASK.back) && !before.includes(TASK.rubric) && !before.includes(TASK.sourceLocator), 'feedback leaked before the attempt');
    c.S.cardAttempts[9].text = 'my proof'; c.S.cardAttempts[9].submitted = true;
    const after = c._cardAttemptFaceHTML(TASK, 'today', []);
    assert(after.includes(TASK.back) && after.includes(TASK.rubric) && after.includes('Source: ' + TASK.sourceLocator) && after.includes('my proof'), 'feedback missing after the attempt');
    assert(after.includes('card-attempt-verified-9') && /nothing is graded automatically/.test(after));
    assert(!/callAI|fetch\(|stream/.test(grab('_cardAttemptFaceHTML') + grab('submitCardAttempt')), 'the attempt path makes no provider call');
  });
  await t('Review, the Library flip and the Space key all consult the attempt gate', () => {
    assert(/_cardRevealAllowed\(fc, _cardAttemptState\(fc\.id\)\)\) S\.todayFlipped = false/.test(grab('renderToday')));
    assert(/_cardRevealAllowed\(fc, _cardAttemptState\(fc\.id\)\)\) S\.fcFlipped = false/.test(grab('renderCards')));
    assert(/_cardRevealAllowed\(fc, _cardAttemptFor\(fc\.id\)\)/.test(grab('flipCard')));
    assert(/!S\.todayFlipped && _cardRevealAllowed\(/.test(SRC), 'Space must not reveal a task card');
  });
  await t('attempt provenance is kept by backup and restore; malformed provenance is rejected', async () => {
    const row = { id: 'r9', cardId: 9, rating: 3, ts: '2026-12-19T10:00:00.000Z', state: 2, attempted: true, attempt: 'my proof', assisted: true, verified: false, kind: 'proof' };
    const a = world({ idb: { cards: [TASK], reviews: [row] } });
    await a.c.loadState();
    await a.c.exportBackup();
    const file = JSON.parse(a.downloads[0]);
    assert(same(file.reviews, [row]), 'export dropped provenance');
    const b = world();
    await b.c.loadState();
    await b.c._applyBackupData(structuredClone(file));
    assert(same([...b.stores.reviews.values()], [row]), 'restore dropped provenance');
    const bad = structuredClone(file); bad.reviews[0].verified = 'yes';
    let threw = false;
    try { await world().c._applyBackupData(bad); } catch (e) { threw = /attempt provenance/.test(e.message); }
    assert(threw, 'a non-boolean verified must reject the backup');
  });

  console.log('\nT4 — per-course evidence in Progress');
  const ev = { console, Date, Number, esc: x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;') };
  vm.createContext(ev);
  vm.runInContext(cardTaskSource(), ev);
  ['_courseEvidence', '_courseEvidenceHTML'].forEach(n => vm.runInContext(grab(n), ev));
  const SUBJECTS = [{ id: 'm71', name: 'MATH 71', docNames: ['groups.md'] }, { id: 'socy', name: 'SOCY 2', docNames: [] }, { id: 'e1', name: 'ENGS 27', docNames: [] }];
  const CARDS = [{ id: 1, courseId: 'm71', kind: 'proof' }, { id: 2, sourceDoc: 'groups.md' }, { id: 3, courseId: 'socy' }];
  const D = (day, hh) => new Date(Date.UTC(2027, 0, 5 + day, hh)).toISOString();
  const REVIEWS = [
    { id: 'a4', cardId: 1, rating: 1, ts: D(5, 10), attempted: true, kind: 'proof', assisted: false, verified: false },
    { id: 'a1', cardId: 1, rating: 3, ts: D(0, 10), attempted: true, kind: 'proof', assisted: false, verified: true },
    { id: 'a2', cardId: 1, rating: 1, ts: D(0, 12), attempted: true, kind: 'proof', assisted: false, verified: false },
    { id: 'a3', cardId: 1, rating: 3, ts: D(2, 10), attempted: true, kind: 'proof', assisted: false, verified: true },
    { id: 'b1', cardId: 2, rating: 3, ts: D(0, 10) },
    { id: 'b2', cardId: 2, rating: 2, ts: D(1, 10) },
    { id: 'b3', cardId: 2, rating: 4, ts: D(3, 10), attempted: true, kind: 'definition', assisted: true, verified: false },
    { id: 'c1', cardId: 3, rating: 3, ts: D(1, 9) },
    { id: 'd1', cardId: 99, rating: 3, ts: D(1, 9), courseId: 'socy', attempted: true, kind: 'definition', verified: true },
    { id: 'n1', cardId: 98, rating: 3, ts: D(1, 9) },
  ];
  const rows = ev._courseEvidence(REVIEWS, CARDS, SUBJECTS);
  const by = id => rows.find(r => r.courseId === id);

  await t('delayed recall: unassisted reviews at least a day after the previous one, share rated Hard or better', () => {
    const m = by('m71');
    assert(m.reviews === 7 && m.delayed === 3 && m.delayedRecalled === 2, JSON.stringify(m));
    assert(Math.abs(m.delayedShare - 2 / 3) < 1e-12);
  });
  // C24-T5 reverted C23 addition 2: review rows carry no courseId (nothing writes one), so the
  // reviews of a deleted card (d1, card 99) fall under "No course", as T2-T4-NOTES describes.
  await t('attempts by kind and the share verified, per course; a deleted card\'s reviews fall under "No course"', () => {
    const m = by('m71'), so = by('socy'), none = by('');
    assert(m.attempts === 5 && m.byKind.proof === 4 && m.byKind.definition === 1 && m.verified === 2 && m.verifiedShare === 0.4, JSON.stringify(m));
    assert(so.reviews === 1 && so.attempts === 0, JSON.stringify(so));
    assert(none.reviews === 2 && none.attempts === 1 && none.byKind.definition === 1 && none.verifiedShare === 1, JSON.stringify(none));
  });
  await t('metrics without data are null, and a course with no reviews is still listed', () => {
    const so = by('socy'), e = by('e1');
    assert(so.delayedShare === null, 'one review per card has no delayed review');
    assert(e && e.reviews === 0 && e.delayedShare === null && e.verifiedShare === null && e.attempts === 0);
    assert(by('').name === 'No course' && by('').reviews === 2, 'unassigned reviews are shown, not dropped');
    assert(same(ev._courseEvidence([], [], []), []), 'no courses and no reviews gives no rows');
  });
  await t('the Progress table says "not measured" for missing data and claims no mastery or gains', () => {
    const html = ev._courseEvidenceHTML(rows);
    const eRow = html.slice(html.indexOf('<td>ENGS 27</td>'), html.indexOf('</tr>', html.indexOf('<td>ENGS 27</td>')));
    assert((eRow.match(/not measured/g) || []).length === 3, eRow);
    assert(html.includes('67% (2 of 3)') && html.includes('40% (2 of 5)') && html.includes('Definition 1 · Proof 4'), html);
    assert(/class="results"/.test(html) && /class="card"/.test(html), 'uses the existing table and card components');
    assert(!/mastery score:|mastered|improv|learning gain(?!s\.)/i.test(html.replace('not a mastery score and do not establish learning gains', '')), 'no mastery or gains claim');
    assert(/not measured/.test(ev._courseEvidenceHTML([])));
    assert(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(grab('_courseEvidenceHTML')), 'no emoji or pictographs');
    assert(/_courseEvidenceHTML\(_courseEvidence\(S\.reviewJournal, S\.cards, S\.subjects\)\)/.test(grab('renderProgress')), 'shown in Progress');
  });
  await t('the journal feeding Progress loads at start, grows on each rating and follows a restore', async () => {
    const row = { id: 'r1', cardId: 1, rating: 3, ts: D(0, 10) };
    const w = world({ idb: { reviews: [row] } });
    await w.c.loadState();
    assert(same(w.c.S.reviewJournal, [row]), 'not loaded at start');
    const file = structuredClone(LEGACY);
    await w.c._applyBackupData(file);
    assert(same(w.c.S.reviewJournal, LEGACY.reviews), 'not replaced by the restore');
    const { c } = reviewWorld([PLAIN]); c.S.reviewJournal = [];
    await c.rateCard(10, 3);
    assert(c.S.reviewJournal.length === 1 && c.S.reviewJournal[0].cardId === 10, 'rating not appended');
  });

  console.log('\nc23-features.test.js: ' + passed + ' passed, ' + failed + ' failed');
  process.exitCode = failed ? 1 : 0;
})();
