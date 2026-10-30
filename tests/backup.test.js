#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const start = SRC.indexOf('var BACKUP_VERSION =');
const end = SRC.indexOf('// ════════════════════════════════════════════\n// ACTIONS — MISTAKE REDO', start);
if (start < 0 || end < 0) throw new Error('Could not extract backup implementation');

const local = new Map();
const writes = [];
const seed = {
  docs: [{ name: 'notes', content: 'x', weeks: ['3', 'Unit 2'] }], cards: [{ id: 'c1', front: 'q', sourceDoc: 'notes', sourceSection: 'Intro', sourceSectionId: 'sec-x' }], cmap: { nodes: [] },
  hist: [{ id: 'h1', ts: 1 }], subjects: [{ id: 's1', name: 'Math' }], subjectDocKey: 'notes',
  extractWarnings: [{ page: 2 }], coverage: { 'cov2|notes|sec-x': { quizzed: 1 } },
  quantBanks: [{ id: 'b1', items: [] }], quantBankFile: 'bank.json', quantLog: [{ ts: 2 }],
  quantItemStats: { q1: { seen: 1 } }, quantThemeAcks: ['probability'],
  nextInterview: { date: '2026-09-01', firm: 'X' }, speedLog: [{ val: 42 }],
  checkpointLog: [{ week: '2026-W35' }], pomoLog: [{ ts: 3, min: 25 }],
  pomoCfg: { focus: 30, short: 5, long: 20, longEvery: 3, sound: false },
  workLog: [{ id: 'wl_1', kind: 'pomodoro', status: 'completed', ts_start: '2026-08-27T10:00:00Z', ts_end: '2026-08-27T10:25:00Z', planned_min: 25, actual_min: 25, pauses: 0, task_id: 'T-0001', task: 'Proof set', lane: 'math', project: '26X', src: 'TODAY.md', focus: 4, est_min: 30, output: { problems: 4, correct: 3, proofs: 1, pages: 0, cards_reviewed: 0, note: '' }, export_state: 'exported' }],
  workDraft: { id: 'wl_draft', status: 'paused', planned_min: 30, elapsed_before_ms: 60000, ts_start: '2026-08-27T11:00:00Z', task: 'Proof set', lane: 'math', project: '26X' },
  workExport: { pending: 0, lastError: '' },
  streak: { count: 4, lastDate: 'today' }, meta: { dailyNewCap: 9 },
  profile: { level: 'advanced', goal: 'proofs' },
  cfg: { dailyTokenCap: 50000, genEconomy: false, activeModel: 'm1', autoFallback: false, visionOcr: true, routingMode: 'frontier', persona: 'rigorous', openaiCompatibleBaseUrl: 'http://127.0.0.1:11434/v1', usage: { m1: 7 } },
  analytics: { sessions: [{ id: 'a1' }], currentSession: null },
  pomo: { remainingMs: 0 },
};
const context = {
  console,
  Date,
  S: structuredClone(seed),
  localStorage: {
    getItem: key => local.has(key) ? local.get(key) : null,
    setItem: (key, value) => local.set(key, value),
    removeItem: key => local.delete(key),
  },
  getSafeCfg: () => structuredClone(context.S.cfg),
  defaultAnalytics: () => ({ sessions: [], currentSession: null }),
  normalizeAnalytics: value => structuredClone(value),
  migrateModelId: value => value,
  _validateWorkRecord: value => ({ ok: !!value && /^wl_/.test(value.id || ''), errors: [] }),
  _validateWorkDraft: value => !!value && /^wl_/.test(value.id || ''),
  _resumeWorkDraft: () => { context.S.pomo.remainingMs = context.S.workDraft ? 29 * 60000 : context.S.pomoCfg.focus * 60000; },
  setDocs: value => { context.S.docs = structuredClone(value); },
  bumpSubjectsVersion: () => {},
  _idbSaveDocs: () => {}, _idbSaveCards: () => {}, _idbSaveCmap: () => {}, _idbSaveHist: () => {},
  _saveWithFallback: async (store, key, value) => {
    await new Promise(resolve => setTimeout(resolve, 3));
    writes.push(store);
    return { ok: true, backend: 'indexedDB', value: structuredClone(value) };
  },
  toast: function () {}, render: function () {},
  Blob: function () {}, URL: {}, document: {},
};
vm.createContext(context);
vm.runInContext(require('./_grab').grab('_qretiredSanitize'), context);
['_trimQuantLog', '_mergeQuantLog', '_mergeItemStats', '_greBackupPrefs', '_applyGREPrefs'].forEach(n => vm.runInContext(require('./_grab').grab(n), context));
vm.runInContext(SRC.slice(SRC.indexOf('// ACTIVITY TELEMETRY BEGIN'), SRC.indexOf('// ACTIVITY TELEMETRY END')), context);
vm.runInContext(SRC.slice(start, end), context);

let passed = 0;
let failed = 0;
function ok(name, condition, detail) {
  if (condition) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (detail ? '\n         ' + detail : '')); }
}

(async function () {
  console.log('\nComplete schema');
  const backup = context._makeBackupData();
  const fields = ['activityLog', 'activityPaused', 'profile', 'coverage', 'subjectDocKey', 'quantBanks', 'quantBankFile', 'quantLog',
    'quantItemStats', 'quantThemeAcks', 'nextInterview', 'speedLog', 'checkpointLog',
    'pomoLog', 'pomoCfg', 'workLog', 'workDraft', 'workExport', 'extractWarnings'];
  ok('export uses schema version 7', backup.version === 7);
  ok('every previously omitted persistent field is exported', fields.every(field => field in backup), fields.filter(field => !(field in backup)).join(', '));

  console.log('\nValidation before mutation');
  const before = JSON.stringify(context.S);
  let malformedRejected = false;
  try { await context._applyBackupData({ version: 6, docs: [], cards: [], hist: [] }); }
  catch (error) { malformedRejected = /must be/.test(error.message); }
  ok('malformed version-6 backup is rejected', malformedRejected);
  ok('invalid input does not mutate in-memory state', JSON.stringify(context.S) === before);
  const invalidItem = structuredClone(backup);
  invalidItem.docs = [null];
  let invalidItemRejected = false;
  try { await context._applyBackupData(invalidItem); }
  catch (error) { invalidItemRejected = /must contain objects/.test(error.message); }
  ok('malformed object-array entry is rejected before mutation', invalidItemRejected && JSON.stringify(context.S) === before);
  let malformedLegacyRejected = false;
  try { await context._applyBackupData({ version: 3, docs: [null], cards: [], hist: [], cmap: 'bad' }); }
  catch (error) { malformedLegacyRejected = /must contain objects|cmap/.test(error.message); }
  ok('malformed legacy backup is rejected before mutation', malformedLegacyRejected && JSON.stringify(context.S) === before);
  let unsupportedRejected = false;
  try { context._normalizeBackupData({ version: 99, docs: [], cards: [], hist: [] }); }
  catch (error) { unsupportedRejected = /Unsupported/.test(error.message); }
  ok('unsupported backup version is rejected', unsupportedRejected);
  const oldV4 = structuredClone(backup);
  oldV4.version = 4;
  delete oldV4.workLog; delete oldV4.workDraft; delete oldV4.workExport;
  const normalizedV4 = context._normalizeBackupData(oldV4);
  ok('version-4 backups remain importable with empty Worklog defaults', normalizedV4.workLog.length === 0 && normalizedV4.workDraft === null);
  const oldV5 = structuredClone(backup);
  oldV5.version = 5;
  const normalizedV5 = context._normalizeBackupData(oldV5);
  ok('version-5 Worklog backups remain importable', normalizedV5.workLog[0].id === 'wl_1');

  console.log('\nActivity in backups (cycle 07 red-team findings 2 and 6)');
  const goodActivity = { id: 'use_ok', mode: 'drill', scope: 'all', docs: [], sectionId: '', startedAt: 1000, updatedAt: 5000, endedAt: 5000,
    status: 'completed', segments: [[1000, 4000]], events: [] };
  const badActivity = Object.assign({}, goodActivity, { id: 'use_bad', updatedAt: 3000, segments: [[1000, 4000]] }); // segment past updatedAt
  const withBad = structuredClone(backup);
  withBad.activityLog = [goodActivity, badActivity];
  let tolerant = null;
  try { tolerant = context._normalizeBackupData(withBad); } catch (e) { tolerant = e; }
  ok('an invalid activity row does not block restoring the rest of the backup',
    tolerant && !(tolerant instanceof Error) && tolerant.activityLog.length === 1 && tolerant.activityDropped === 1 && tolerant.docs.length === backup.docs.length,
    tolerant instanceof Error ? tolerant.message : '');
  const oldV6 = structuredClone(backup);
  oldV6.version = 6; delete oldV6.activityLog; delete oldV6.activityPaused;
  const normalizedV6 = context._normalizeBackupData(oldV6);
  ok('a pre-activity (v6) backup marks activity as absent rather than empty', normalizedV6.activityLog === null && normalizedV6.activityPaused === null);

  console.log('\nDurable round trip');
  const exported = structuredClone(backup);
  Object.keys(context.S).forEach(key => {
    if (key === 'cfg') context.S.cfg = { activeModel: 'other', autoFallback: true, visionOcr: false, routingMode: 'hybrid', persona: 'tutor', usage: {} };
    else if (key === 'pomo') context.S.pomo = { remainingMs: 0 };
    else if (Array.isArray(context.S[key])) context.S[key] = [];
    else if (context.S[key] && typeof context.S[key] === 'object') context.S[key] = {};
    else context.S[key] = null;
  });
  await context._applyBackupData(exported);
  const restoredCfg = JSON.parse(local.get('sd_cfg'));
  ok('token cap and economy survive durable restore/reload', restoredCfg.dailyTokenCap === 50000 && restoredCfg.genEconomy === false);
  ok('all four IndexedDB-backed stores finish before apply resolves', writes.join(',') === 'docs,cards,cmap,hist', writes.join(','));
  ok('week metadata survives a backup round trip', context.S.docs[0].weeks.join(',') === '3,Unit 2');
  ok('documents/cards/history/cmap restore', context.S.docs[0].name === 'notes' && context.S.cards[0].id === 'c1' && context.S.cards[0].sourceSectionId === 'sec-x' && context.S.hist[0].id === 'h1' && Array.isArray(context.S.cmap.nodes));
  ok('Quant/interview/speed/checkpoint state restores', context.S.quantBanks[0].id === 'b1' && context.S.quantItemStats.q1.seen === 1 && context.S.nextInterview.firm === 'X' && context.S.speedLog[0].val === 42 && context.S.checkpointLog[0].week === '2026-W35');
  ok('profile/coverage/subject identity restore', context.S.profile.goal === 'proofs' && context.S.coverage['cov2|notes|sec-x'].quizzed === 1 && context.S.subjectDocKey === 'notes');
  ok('Pomodoro and Worklog state restore', context.S.pomoLog[0].min === 25 && context.S.pomoCfg.focus === 30 && context.S.workLog[0].id === 'wl_1' && context.S.workDraft.id === 'wl_draft' && context.S.pomo.remainingMs === 29 * 60000);
  ok('safe config and analytics restore', context.S.cfg.persona === 'rigorous' && context.S.cfg.usage.m1 === 7 && context.S.analytics.sessions[0].id === 'a1');
  ok('local durable keys are written', JSON.parse(local.get('sd_profile')).goal === 'proofs' && JSON.parse(local.get('sd_quantlog'))[0].ts === 2 && JSON.parse(local.get('sd_pomocfg')).focus === 30 && JSON.parse(local.get('sd_worklog'))[0].id === 'wl_1');

  const legacyCfgBackup = structuredClone(exported);
  delete legacyCfgBackup.cfg.dailyTokenCap; delete legacyCfgBackup.cfg.genEconomy;
  await context._applyBackupData(legacyCfgBackup);
  ok('legacy restore preserves current cap and economy', JSON.parse(local.get('sd_cfg')).dailyTokenCap === 50000 && context.S.cfg.genEconomy === false);

  context.S.activityLog = [goodActivity];
  const manifestBefore = local.get('sd_activity_manifest');
  await context._applyBackupData(oldV6);
  ok('restoring a v6 backup keeps current activity instead of erasing it',
    context.S.activityLog.length === 1 && context.S.activityLog[0].id === 'use_ok' && local.get('sd_activity_manifest') === manifestBefore);

  console.log('\nbackup.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(function (error) {
  console.error(error);
  process.exit(1);
});
