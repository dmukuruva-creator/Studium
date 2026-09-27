#!/usr/bin/env node
'use strict';
// Cycle 10 falsifiers: a failed read must never become an erased store (T1), an interrupted
// restore is detectable on next load (T2), old activity generations prune only after an
// export and a confirmation (T3), and a finished cloze batch continues as cloze (T4).
// Runs the production load/save/restore/activity code against a fake IndexedDB.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
function between(from, to) {
  const a = SRC.indexOf(from), b = SRC.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error('Could not extract ' + from);
  return SRC.slice(a, b);
}
function grab(name) {
  const a = SRC.search(new RegExp('\\n(?:async )?function ' + name + '\\(')) + 1;
  if (a <= 0) return '';
  const b = SRC.slice(a + 10).search(/\n(?:async )?function |\nconst |\nvar /);
  return SRC.slice(a, a + 10 + b);
}

const seed = () => ({
  docs: [{ name: 'notes', content: 'x' }], cards: [{ id: 'c1', front: 'q', sourceDoc: 'notes', sourceSection: 'Intro', sourceSectionId: 'sec-x' }], cmap: { nodes: [] },
  hist: [{ id: 'h1', ts: 1 }], subjects: [], subjectDocKey: '', extractWarnings: [], coverage: {},
  quantBanks: [], quantBankFile: 'problems.json', quantLog: [], quantItemStats: {}, quantThemeAcks: [],
  nextInterview: null, speedLog: [], checkpointLog: [], pomoLog: [],
  pomoCfg: { focus: 25, short: 5, long: 15, longEvery: 4, sound: true },
  workLog: [], workDraft: null, workExport: { pending: 0, lastError: '' },
  streak: { count: 0, lastDate: null }, meta: {}, profile: { level: '', goal: '' },
  cfg: { activeModel: 'm1', autoFallback: false, visionOcr: false, routingMode: 'frontier', persona: 'tutor', openaiCompatibleBaseUrl: '', usage: {} },
  analytics: { sessions: [], currentSession: null }, pomo: { remainingMs: 0 },
  activityLog: [], activityPaused: false, activityError: '', storageNotice: '',
  queue: [], qi: 0, ans: '', result: null, missedQOffer: null,
});

function world(opts = {}) {
  const local = new Map(Object.entries(opts.local || {}).map(([k, v]) => [k, JSON.stringify(v)]));
  const stores = {};
  ['docs', 'cards', 'cmap', 'hist', 'reviews'].forEach(s => { stores[s] = new Map(); });
  Object.entries(opts.idb || {}).forEach(([s, items]) => {
    if (s === 'cmap') stores.cmap.set('main', items);
    else items.forEach(i => stores[s].set(String(i.id != null ? i.id : i.name), i));
  });
  const fail = { read: [], throwOn: [], write: [], open: false, localKey: null };
  Object.assign(fail, opts.fail || {});
  const tick = fn => setTimeout(fn, 0);
  const db = {
    objectStoreNames: { contains: () => true },
    transaction(store, mode) {
      if (fail.throwOn.includes(store)) throw new Error('InvalidStateError: ' + store);
      const live = stores[store], staged = new Map(live), tx = { error: null };
      const read = (produce) => { const r = {}; tick(() => {
        if (fail.read.includes(store)) { r.error = new Error('read failed'); r.onerror && r.onerror(); }
        else { r.result = produce(); r.onsuccess && r.onsuccess(); } }); return r; };
      tx.objectStore = () => ({
        getAll: () => read(() => [...live.values()].map(v => structuredClone(v))),
        get: k => read(() => live.has(k) ? structuredClone(live.get(k)) : undefined),
        clear() { staged.clear(); return {}; },
        put(item, key) { staged.set(key !== undefined ? key : String(item.id != null ? item.id : item.name), structuredClone(item)); return {}; },
        add(item) { return this.put(item); },
      });
      tx.abort = () => {};
      if (mode === 'readwrite') tick(() => {
        if (fail.write.includes(store)) { tx.error = new Error('write failed'); tx.onerror && tx.onerror(); return; }
        live.clear(); staged.forEach((v, k) => live.set(k, v)); tx.oncomplete && tx.oncomplete();
      });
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
      setItem(k, v) { if (fail.localKey && (fail.localKey === '*' || fail.localKey === k)) throw new Error('quota'); local.set(k, String(v)); },
      removeItem: k => local.delete(k),
    },
    indexedDB: { open() { const req = {}; tick(() => { if (fail.open) { req.error = new Error('open failed'); req.onerror && req.onerror(); } else req.onsuccess && req.onsuccess({ target: { result: db } }); }); return req; } },
    crypto: { randomUUID: () => Math.random().toString(36).slice(2) },
    toast() {}, render() {}, esc: String, confirm: () => c._confirmAnswer, _confirmAnswer: true,
    setDocs: v => { c.S.docs = v; }, normalizeAnalytics: v => v || { sessions: [], currentSession: null },
    defaultAnalytics: () => ({ sessions: [], currentSession: null }),
    _validateWorkRecord: () => ({ ok: true }), _validateWorkDraft: () => true, _resumeWorkDraft() {},
    migrateModelId: v => v, saveCfg() {}, saveAnalytics() {}, getSafeCfg: () => structuredClone(c.S.cfg),
    migrateLegacySecrets: () => Promise.resolve(), loadKeychainSecrets: () => Promise.resolve(), validateModels: () => Promise.resolve(),
    bumpSubjectsVersion() {}, finalizeCurrentSession() {}, _hintShown: false,
    genQuiz() { c.generated = 'quiz'; }, genCloze() { c.generated = 'cloze'; },
    Blob: function (parts) { this.text = parts.join(''); },
    URL: { createObjectURL: b => { downloads.push(b.text); return 'blob:x'; }, revokeObjectURL() {} },
    document: { hidden: false, hasFocus: () => true, addEventListener() {}, createElement: () => ({ click() { c.clicked = (c.clicked || 0) + 1; } }) },
    window: { addEventListener() {} }, setInterval: () => 1,
    _scopeInfo: () => ({ type: 'all', scope: 'all', docNames: [] }), _attemptInScope: () => true,
  };
  vm.createContext(c);
  vm.runInContext(between('// ACTIVITY TELEMETRY BEGIN', '// ACTIVITY TELEMETRY END'), c);
  vm.runInContext(between('function lsGet(', 'const KEYCHAIN_FIELDS'), c);
  ['loadState', 'saveDocs', 'saveCards', 'saveCmap', 'saveHist', 'nextQ', '_storageNoticeSync', '_storageNoticeHtml', '_onStorageEvent'].forEach(n => { const g = grab(n); if (g) vm.runInContext(g, c); });
  vm.runInContext(between('var BACKUP_VERSION =', '// ════════════════════════════════════════════\n// ACTIONS — MISTAKE REDO'), c);
  return { c, stores, local, fail, downloads, db };
}

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.error('  FAIL ' + name + '\n         ' + (e && e.message)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
const notice = c => String(c.S.storageNotice || '');

(async () => {
  console.log('\nT1 — a failed read never becomes an erased store');
  await t('read error on one store: it loads nothing and a save leaves it intact', async () => {
    const w = world({ idb: { docs: [{ name: 'notes' }], cards: [{ id: 'c1' }, { id: 'c2' }] }, fail: { read: ['cards'] } });
    await w.c.loadState();
    assert(w.c.S.docs.length === 1, 'healthy store must still load');
    assert(w.c.S.cards.length === 0, 'unreadable store shows nothing');
    const r = await w.c.saveCards();
    assert(w.stores.cards.size === 2, 'stored cards were erased: ' + w.stores.cards.size);
    assert(r && r.ok === false, 'the blocked save must not report success');
    assert(w.local.get('sd_idb_fallback_cards') === undefined, 'no fallback copy may shadow the real store');
    assert(/cards/.test(notice(w.c)), 'banner must name the store: ' + notice(w.c));
  });
  await t('a healthy store still saves while another is unavailable', async () => {
    const w = world({ idb: { docs: [{ name: 'notes' }], cards: [{ id: 'c1' }] }, fail: { read: ['cards'] } });
    await w.c.loadState();
    w.c.S.docs = [{ name: 'notes' }, { name: 'more' }];
    await w.c.saveDocs();
    assert(w.stores.docs.size === 2);
  });
  await t('synchronous transaction() throw is per-store, not a global fallback', async () => {
    const w = world({ idb: { docs: [{ name: 'notes' }], cards: [{ id: 'c1' }], hist: [{ id: 'h1', ts: 1 }] }, fail: { throwOn: ['cards'] } });
    await w.c.loadState();
    assert(w.c.S.docs.length === 1 && w.c.S.hist.length === 1, 'other stores must load: docs ' + w.c.S.docs.length);
    w.fail.throwOn = [];
    await w.c.saveCards();
    assert(w.stores.cards.size === 1, 'stored cards were erased');
  });
  await t('unreadable concept map is not cleared by a save', async () => {
    const w = world({ idb: { cmap: { nodes: [1] } }, fail: { read: ['cmap'] } });
    await w.c.loadState();
    await w.c.saveCmap();
    assert(w.stores.cmap.has('main'), 'concept map was cleared');
  });
  await t('a failed open does not let an empty fallback shadow the database later', async () => {
    const w = world({ idb: { cards: [{ id: 'c1' }] }, local: { sd_cfg: {} }, fail: { open: true } });
    await w.c.loadState();
    await w.c.saveCards();
    assert(w.local.get('sd_idb_fallback_cards') === undefined, 'empty fallback marker written');
    w.fail.open = false; w.c._db = null; w.c.S = seed();
    await w.c.loadState();
    assert(w.c.S.cards.length === 1, 'cards hidden on the next healthy load: ' + w.c.S.cards.length);
  });
  await t('a failed open still loads data that genuinely lives in the fallback', async () => {
    const w = world({ local: { sd_cards: [{ id: 'fb' }], sd_idb_fallback_cards: true }, fail: { open: true } });
    await w.c.loadState();
    assert(w.c.S.cards.length === 1 && w.c.S.cards[0].id === 'fb');
    w.c.S.cards.push({ id: 'fb2' });
    const r = await w.c.saveCards();
    assert(r.ok && JSON.parse(w.local.get('sd_cards')).length === 2, 'fallback-backed store must keep saving');
  });
  await t('empty database still migrates from localStorage (non-regression)', async () => {
    const w = world({ local: { sd_cards: [{ id: 'old' }] } });
    await w.c.loadState();
    assert(w.c.S.cards.length === 1 && w.stores.cards.has('old') && !w.local.has('sd_cards'));
    assert(notice(w.c) === '', 'no banner on a healthy load: ' + notice(w.c));
  });
  await t('one failed migration write does not reset stores loaded from the database', async () => {
    const w = world({ idb: { docs: [{ name: 'notes' }] }, local: { sd_cards: [{ id: 'old' }] }, fail: { write: ['cards'] } });
    await w.c.loadState();
    assert(w.c.S.docs.length === 1, 'docs were reset to the empty fallback');
    assert(w.c.S.cards.length === 1 && w.local.has('sd_cards'), 'unmigrated cards must stay in localStorage');
  });
  await t('an explicit restore may replace an unreadable store, and clears the banner', async () => {
    const w = world({ idb: { cards: [{ id: 'c1' }] }, fail: { read: ['cards'] } });
    await w.c.loadState();
    w.fail.read = [];
    const backup = w.c._makeBackupData(); backup.cards = [{ id: 'r1', front: 'x' }];
    await w.c._applyBackupData(backup);
    assert(w.stores.cards.size === 1 && w.stores.cards.has('r1'), 'restore did not write');
    assert(!/cards/.test(notice(w.c)), 'banner should clear: ' + notice(w.c));
  });
  await t('exporting a backup is refused while a store is unreadable', async () => {
    const w = world({ idb: { cards: [{ id: 'c1' }] }, fail: { read: ['cards'] } });
    await w.c.loadState();
    w.c.exportBackup();
    assert(!w.c.clicked, 'an incomplete backup was downloaded');
  });

  console.log('\nT1 audit pins (fresh-context seat, 2026-09-26)');
  await t('audit 1: a partly failed restore keeps every store protected until reload', async () => {
    const w = world({ idb: { cards: [{ id: 'c1' }], docs: [{ name: 'notes' }] }, fail: { read: ['cards'] } });
    await w.c.loadState();
    w.fail.read = [];
    const backup = w.c._makeBackupData(); backup.cards = [{ id: 'r1', front: 'x' }]; backup.hist = [{ id: 'h9', ts: 9 }];
    w.fail.write = ['hist']; w.fail.localKey = 'sd_hist';
    let threw = false;
    try { await w.c._applyBackupData(backup); } catch (e) { threw = true; }
    assert(threw, 'restore should fail');
    w.fail.write = []; w.fail.localKey = null;
    w.c.S.cards = [{ id: 'new' }];
    const r = await w.c.saveCards();
    assert(r.ok === false && w.stores.cards.has('r1') && !w.stores.cards.has('new'), 'restored cards overwritten');
    assert((await w.c.saveDocs()).ok === false, 'docs saved from stale memory after a partial restore');
    assert(/restore did not finish/i.test(notice(w.c)) && /paused/i.test(notice(w.c)), notice(w.c));
    assert(!/could not be read/.test(notice(w.c)), 'a restore block must not claim a read failure: ' + notice(w.c));
  });
  await t('audit 2: a new profile whose database cannot open still saves locally, with no banner', async () => {
    const w = world({ fail: { open: true } });
    await w.c.loadState();
    assert(notice(w.c) === '', 'false banner: ' + notice(w.c));
    w.c.S.docs = [{ name: 'first' }];
    const r = await w.c.saveDocs();
    assert(r.ok && r.backend === 'localStorage');
    w.local.set('sd_cfg', '{}'); w.c.S = seed(); w.c._db = null;
    await w.c.loadState();
    assert(w.c.S.docs.length === 1 && notice(w.c) === '', 'second load of the same profile: ' + notice(w.c));
    w.c.S.cmap = { nodes: [2] };
    assert((await w.c.saveCmap()).ok, 'never-saved store must stay saveable');
  });
  await t('audit 2: once the database has opened, a later open failure protects the stores again', async () => {
    const w = world({ fail: { open: true } });
    await w.c.loadState();
    w.local.set('sd_cfg', '{}'); w.fail.open = false; w.c._db = null;
    await w.c.loadState();
    w.c.S.cards = [{ id: 'c1' }]; await w.c.saveCards();
    w.fail.open = true; w.c._db = null; w.c.S = seed();
    await w.c.loadState();
    assert((await w.c.saveCards()).ok === false && w.stores.cards.has('c1'));
  });
  await t('audit 3: a stale localStorage copy does not win over an unreadable database', async () => {
    const w = world({ idb: { cards: [{ id: 'c1' }, { id: 'c2' }] }, local: { sd_cards: [{ id: 'old' }] }, fail: { read: ['cards'] } });
    await w.c.loadState();
    assert(w.c.S.cards.length === 0, 'stale copy loaded');
    await w.c.saveCards();
    assert(w.stores.cards.size === 2 && !w.stores.cards.has('old'));
  });

  console.log('\nT2 — an interrupted restore is visible on the next load');
  await t('failure between the database and local phases leaves a marker and a banner', async () => {
    const w = world();
    await w.c.loadState();
    const backup = w.c._makeBackupData();
    w.fail.localKey = 'sd_subjects';
    let threw = false;
    try { await w.c._applyBackupData(backup); } catch (e) { threw = true; }
    assert(threw, 'restore should fail');
    w.fail.localKey = null; w.c.S = seed(); w.c._db = null;
    await w.c.loadState();
    assert(/restore did not finish/i.test(notice(w.c)), 'no interrupted-restore banner: ' + notice(w.c));
  });
  await t('a completed restore leaves no marker', async () => {
    const w = world();
    await w.c.loadState();
    await w.c._applyBackupData(w.c._makeBackupData());
    assert(!w.local.has('sd_restore_pending') && !/restore/i.test(notice(w.c)));
  });
  await t('re-importing after an interrupted restore clears the banner', async () => {
    const w = world();
    await w.c.loadState();
    const backup = w.c._makeBackupData();
    w.fail.localKey = 'sd_subjects';
    try { await w.c._applyBackupData(backup); } catch (e) {}
    w.fail.localKey = null;
    await w.c._applyBackupData(backup);
    assert(!w.local.has('sd_restore_pending') && !/restore/i.test(notice(w.c)));
  });
  await t('a backup rejected by validation writes no marker', async () => {
    const w = world();
    await w.c.loadState();
    try { await w.c._applyBackupData({ version: 6, docs: [], cards: [], hist: [] }); } catch (e) {}
    assert(!w.local.has('sd_restore_pending'));
  });
  await t('if the marker cannot be written, nothing durable is touched', async () => {
    const w = world({ idb: { cards: [{ id: 'c1' }] } });
    await w.c.loadState();
    const backup = w.c._makeBackupData(); backup.cards = [];
    w.fail.localKey = '*';
    let threw = false;
    try { await w.c._applyBackupData(backup); } catch (e) { threw = true; }
    assert(threw && w.stores.cards.size === 1, 'restore proceeded without a marker');
  });

  console.log('\nT3 — old activity generations prune only after export and confirmation');
  function activityWorld() {
    const w = world({ local: {
      sd_activity_manifest: { generation: 'restore_2_b', records: [] },
      sd_activity_paused: false,
      sd_activity_restore_2_b_use_cur: { id: 'use_cur' },
      sd_activity_restore_2_b_use_bad: '{',
      sd_activity_initial_use_old1: { id: 'use_old1' },
      sd_activity_restore_1_a_use_old2: { id: 'use_old2' },
    } });
    w.c._activityRead(); w.c._activity.initialized = true;
    return w;
  }
  await t('stale keys are exactly the other generations', async () => {
    const w = activityWorld();
    const stale = w.c._activityStaleKeys();
    assert(stale.keys.length === 2 && stale.keys.every(k => /old/.test(k)), JSON.stringify(stale.keys));
    assert(stale.bytes > 0);
  });
  await t('prune downloads the stale rows, then removes only them', async () => {
    const w = activityWorld();
    w.c.pruneActivityGenerations();
    assert(w.downloads.length === 1 && /use_old1/.test(w.downloads[0]) && /use_old2/.test(w.downloads[0]), 'copy not downloaded first');
    assert(!w.local.has('sd_activity_initial_use_old1') && !w.local.has('sd_activity_restore_1_a_use_old2'));
    ['sd_activity_manifest', 'sd_activity_paused', 'sd_activity_restore_2_b_use_cur', 'sd_activity_restore_2_b_use_bad']
      .forEach(k => assert(w.local.has(k), 'removed ' + k));
  });
  await t('declining the confirmation removes nothing', async () => {
    const w = activityWorld(); w.c._confirmAnswer = false;
    w.c.pruneActivityGenerations();
    assert(w.local.has('sd_activity_initial_use_old1'));
  });
  await t('an unreadable or changed manifest refuses to prune', async () => {
    const w = activityWorld();
    w.local.set('sd_activity_manifest', '{');
    w.c.pruneActivityGenerations();
    assert(w.local.has('sd_activity_initial_use_old1') && w.downloads.length === 0);
    const v = activityWorld();
    v.local.set('sd_activity_manifest', JSON.stringify({ generation: 'restore_9_z', records: [] }));
    v.c.pruneActivityGenerations();
    assert(v.local.has('sd_activity_initial_use_old1'), 'pruned against a stale generation');
  });

  console.log('\nT4 — a finished cloze batch continues as cloze');
  await t('last cloze item answered → genCloze', async () => {
    const w = world();
    Object.assign(w.c.S, { queue: [{ type: 'cloze' }, { type: 'cloze' }], qi: 1, result: { score: 3 } });
    w.c.nextQ();
    assert(w.c.generated === 'cloze', 'generated ' + w.c.generated);
  });
  await t('last short-answer item answered → genQuiz (non-regression)', async () => {
    const w = world();
    Object.assign(w.c.S, { queue: [{}, {}], qi: 1, result: { score: 3 } });
    w.c.nextQ();
    assert(w.c.generated === 'quiz');
  });

  console.log('\nC11-T2 — other tabs see restore state change');
  await t('another tab starting a restore pauses saving here, with its own message', async () => {
    const w = world({ idb: { cards: [{ id: 'c1' }] } });
    await w.c.loadState();
    w.local.set('sd_restore_pending', JSON.stringify({ at: 1 }));
    w.c._onStorageEvent({ key: 'sd_restore_pending', newValue: '{"at":1}' });
    assert(/another studium tab/i.test(notice(w.c)), notice(w.c));
    w.c.S.cards = [{ id: 'stale' }];
    assert((await w.c.saveCards()).ok === false && w.stores.cards.has('c1'), 'stale tab overwrote restored data');
  });
  await t('the other tab finishing clears "did not finish" but keeps saving paused until reload', async () => {
    const w = world();
    await w.c.loadState();
    w.local.set('sd_restore_pending', JSON.stringify({ at: 1 }));
    w.c._onStorageEvent({ key: 'sd_restore_pending', newValue: '{"at":1}' });
    w.local.delete('sd_restore_pending');
    w.c._onStorageEvent({ key: 'sd_restore_pending', newValue: null });
    assert(!/did not finish/i.test(notice(w.c)) && /another studium tab/i.test(notice(w.c)), notice(w.c));
  });
  await t('unrelated storage events change nothing', async () => {
    const w = world();
    await w.c.loadState();
    w.c._onStorageEvent({ key: 'sd_cfg', newValue: '{}' });
    assert(notice(w.c) === '' && (await w.c.saveCards()).ok);
  });

  await t('audit11-1: a stale tab cannot write restore-owned local keys (Worklog, quant, settings)', async () => {
    const w = world();
    await w.c.loadState();
    w.local.set('sd_worklog', JSON.stringify(['RESTORED']));
    w.c._onStorageEvent({ key: 'sd_restore_pending', newValue: '{"at":1}' });
    assert(w.c.lsSet('sd_quantlog', [{ stale: 1 }]) === false && !w.local.has('sd_quantlog'), 'lsSet wrote a restore-owned key');
    assert(w.c.lsSet('sd_theme_pref_unrelated', 1) === true, 'unrelated keys must still save');
  });
  await t('audit11-1: after a partial restore the same keys are protected in the restoring tab', async () => {
    const w = world();
    await w.c.loadState();
    const b = w.c._makeBackupData();
    w.fail.localKey = 'sd_subjects';
    try { await w.c._applyBackupData(b); } catch (e) {}
    w.fail.localKey = null;
    assert(w.c.lsSet('sd_cfg', { stale: 1 }) === false);
  });

  console.log('\nC11-T6 — the review journal is in backups');
  const REV = [{ id: 'r1', cardId: 'c1', rating: 3, ts: '2026-09-01T10:00:00.000Z', state: 2 }];
  await t('export includes review rows', async () => {
    const w = world({ idb: { reviews: REV } });
    await w.c.loadState();
    await w.c.exportBackup();
    const out = JSON.parse(w.downloads[0] || '{}');
    assert(Array.isArray(out.reviews) && out.reviews.length === 1 && out.reviews[0].id === 'r1', JSON.stringify(out.reviews));
  });
  await t('restore replaces the journal with the backup rows', async () => {
    const w = world({ idb: { reviews: [{ id: 'old', cardId: 'c1', rating: 1, ts: '2026-08-01T10:00:00.000Z', state: 1 }] } });
    await w.c.loadState();
    const b = w.c._makeBackupData(); b.reviews = REV;
    await w.c._applyBackupData(b);
    assert(w.stores.reviews.size === 1 && w.stores.reviews.has('r1'));
  });
  await t('a backup without reviews keeps the current journal', async () => {
    const w = world({ idb: { reviews: REV } });
    await w.c.loadState();
    const b = w.c._makeBackupData(); delete b.reviews;
    await w.c._applyBackupData(b);
    assert(w.stores.reviews.has('r1'));
  });
  await t('malformed review rows reject the backup before any write', async () => {
    const w = world({ idb: { cards: [{ id: 'c1' }], reviews: REV } });
    await w.c.loadState();
    const b = w.c._makeBackupData(); b.cards = []; b.reviews = [{ id: 'bad', rating: 9 }];
    let threw = false;
    try { await w.c._applyBackupData(b); } catch (e) { threw = true; }
    assert(threw && w.stores.cards.size === 1 && !w.local.has('sd_restore_pending'), 'wrote before rejecting');
  });
  await t('a profile without a database restores study data and skips the journal', async () => {
    const w = world({ fail: { open: true } });
    await w.c.loadState();
    const b = w.c._makeBackupData(); b.reviews = REV; b.cards = [{ id: 'x1', front: 'f' }];
    await w.c._applyBackupData(b);
    assert(JSON.parse(w.local.get('sd_cards'))[0].id === 'x1');
  });

  console.log('\ndata-safety.test.js: ' + passed + ' passed, ' + failed + ' failed');
  process.exitCode = failed ? 1 : 0;
})();
