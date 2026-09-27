#!/usr/bin/env node
'use strict';

// Cycle 04 Worklog contract. Functions are extracted from studium.html so these
// fixtures exercise the shipped implementation rather than a test-side copy.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

function grab(name) {
  const re = new RegExp('\\n(?:async )?function ' + name.replace(/[$]/g, '\\$&') + '\\s*\\(');
  const i = SRC.search(re);
  if (i < 0) throw new Error('Could not find function ' + name);
  const from = i + 1;
  const rest = SRC.slice(from + 10);
  const next = rest.search(/\n(?:async )?function [A-Za-z_$]/);
  return SRC.slice(from, next < 0 ? SRC.length : from + 10 + next);
}

const now = Date.parse('2026-08-27T12:00:00Z');
class FixedDate extends Date {
  constructor(value) { super(value === undefined ? now : value); }
  static now() { return now; }
}
const writes = new Map();
const context = {
  console, Date: FixedDate, Math, isFinite, structuredClone,
  WORK_LANES: ['human', 'recruiting', 'research', 'math', 'gate', 'build', 'errand'],
  S: {
    pomo: { mode: 'focus', running: true, remainingMs: 20 * 60000, round: 1, endTs: now + 20 * 60000 },
    pomoCfg: { focus: 25, short: 5, long: 15, longEvery: 4, sound: false },
    pomoLog: [], workLog: [], workDraft: null, quantLog: [],
    workTasks: [], workTasksState: 'idle', workTasksError: '', workExport: { pending: 0, lastError: '' },
    pomoOpen: true, attnOpen: false,
  },
  localStorage: {
    setItem: (key, value) => writes.set(key, value),
    getItem: key => writes.get(key) || null,
    removeItem: key => writes.delete(key),
  },
  lsSet: (key, value) => { writes.set(key, JSON.stringify(value)); return true; },
  renderPomoCalls: 0, renderCalls: 0,
  renderPomo: () => { context.renderPomoCalls++; },
  render: () => { context.renderCalls++; },
  toast: () => {}, clearInterval: () => {}, setInterval: () => 1,
  _pomoTimer: null, loadWorkTasks: () => {},
  POMO_MODES: { focus: 'Focus', short: 'Short break', long: 'Long break' },
  esc: value => String(value == null ? '' : value),
};
vm.createContext(context);
function install(name) { vm.runInContext(grab(name), context); }

let passed = 0, failed = 0;
function ok(name, condition, detail) {
  if (condition) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (detail ? '\n         ' + detail : '')); }
}

(async function () {
  console.log('\nWork record validation');
  ['_normalizeWorkOutput', '_normalizeWorkRecord', '_validateWorkRecord', '_validateWorkDraft', '_restoreWorkDraft', '_reconcileWorkDraft', '_quantLogId', '_quantOutputDelta', '_saveWorkState', '_pomoTick', '_writeLocalBatch'].forEach(install);
  const valid = {
    id: 'wl_123', kind: 'pomodoro', status: 'completed',
    ts_start: '2026-08-27T11:30:00.000Z', ts_end: '2026-08-27T12:00:00.000Z',
    planned_min: 25, actual_min: 27, pauses: 1,
    task_id: 'T-0001', task: 'Solve the set', lane: 'math', project: '26X', src: 'TODAY.md',
    focus: 4, est_min: 30,
    output: { problems: 12, correct: 10, proofs: 0, pages: 0, cards_reviewed: 0, note: '', drill_topic: 'Combinatorics', quant_session_ids: ['qd_123'] },
  };
  ok('a complete bounded record validates', context._validateWorkRecord(valid).ok === true);
  ok('an unknown lane fails closed', context._validateWorkRecord({ ...valid, lane: 'mystery' }).ok === false);
  ok('a completed record requires a valid end and focus rating', context._validateWorkRecord({ ...valid, ts_end: '', focus: 9 }).ok === false);
  ok('negative raw measurements are rejected before persistence', context._validateWorkRecord({ ...valid, actual_min: -4 }).ok === false);
  ok('unknown kinds and non-string task ids are not normalized into validity',
    context._validateWorkRecord({ ...valid, kind: 'other', task_id: 0 }).ok === false);
  ok('fractional count fields are rejected rather than truncated', context._validateWorkRecord({
    ...valid, pauses: 1.5, output: { ...valid.output, problems: 1.5 },
  }).ok === false);
  ok('Quant output provenance survives validation', context._validateWorkRecord(valid).record.output.drill_topic === 'Combinatorics'
    && context._validateWorkRecord(valid).record.output.quant_session_ids[0] === 'qd_123');
  ok('invalid Quant provenance fails closed', context._validateWorkRecord({
    ...valid, output: { ...valid.output, quant_session_ids: ['not-stable'] },
  }).ok === false);
  const normalized = context._normalizeWorkRecord({ ...valid, actual_min: -4, output: { problems: -2, note: 'x' } });
  ok('normalization cannot create negative time or output', normalized.actual_min === 0 && normalized.output.problems === 0);

  console.log('\nDraft recovery and input preservation');
  const running = {
    id: 'wl_run', status: 'running', planned_min: 25,
    ts_start: '2026-08-27T11:55:00.000Z', task: 'Proof set', lane: 'math', project: '26X',
    elapsed_before_ms: 2 * 60000, run_started_ms: now - 3 * 60000,
  };
  const restored = context._restoreWorkDraft(running, now);
  ok('running draft recovers elapsed wall time', restored.status === 'running' && restored.remainingMs === 20 * 60000);
  const expired = context._restoreWorkDraft({ ...running, run_started_ms: now - 30 * 60000 }, now);
  ok('expired draft becomes closeout rather than disappearing', expired.status === 'closeout' && expired.remainingMs === 0);
  ok('malformed draft is rejected instead of becoming phantom work', context._restoreWorkDraft({ id: 'bad' }, now) === null);
  ok('a crash-stale draft is cleared when its session is already logged', context._reconcileWorkDraft({ id: 'wl_123' }, [valid]) === null);
  context.S.workDraft = { ...running };
  context.S.pomo.endTs = now + 19 * 60000;
  context._pomoTick();
  ok('timer tick updates only the Pomodoro island', context.renderPomoCalls === 1 && context.renderCalls === 0);
  ok('timer tick persists its durable draft', writes.has('sd_workdraft'));

  console.log('\nBound timer transitions');
  ['_pomoDuration', '_pomoClear', '_workPauseAt', 'pomoStart', 'pomoPause'].forEach(install);
  context.S.workDraft = null; context.S.pomo.running = false; context.S.pomo.mode = 'focus';
  context.S.pomo.remainingMs = 25 * 60000;
  ok('focus cannot start without a work binding', context.pomoStart() === false && context.S.pomo.running === false);
  context.S.workDraft = { ...running, status: 'paused', elapsed_before_ms: 0, run_started_ms: 0, pauses: 0 };
  ok('bound focus starts and persists as running', context.pomoStart() === true && context.S.pomo.running && context.S.workDraft.status === 'running');
  context.pomoPause();
  ok('pause is durable and increments interruption count', !context.S.pomo.running && context.S.workDraft.status === 'paused' && context.S.workDraft.pauses === 1);
  ['_captureQuantOutput', 'workOpenCloseout'].forEach(install);
  context.S.quantLog = [{ id: 'qd_new', ts: now, answered: 6, correct: 5, scope: { topic: 'Combinatorics' } }];
  context.S.workDraft.status = 'running'; context.S.workDraft.run_started_ms = now; context.S.workDraft.quant_seen_ids = []; context.S.pomo.running = true;
  context.workOpenCloseout('abandoned');
  ok('abandon moves work to explicit closeout instead of discarding it', context.S.workDraft.status === 'closeout' && context.S.workDraft.closeout_status === 'abandoned');
  ok('closeout captures only the bound session Quant delta', context.S.workDraft.quant_output.problems === 6
    && context.S.workDraft.quant_output.quant_session_ids[0] === 'qd_new');

  console.log('\nExactly-once local lifecycle');
  install('_finalizeWorkRecord');
  context.S.workLog = [];
  const once = context._finalizeWorkRecord(valid);
  const twice = context._finalizeWorkRecord(valid);
  ok('one session id enters the local log once', once && !twice && context.S.workLog.length === 1);
  // Worklog state is written as one batch (C11-T3), so the failure is injected at storage level.
  const workingSetItem = context.localStorage.setItem;
  context.localStorage.setItem = (key, value) => { if (key === 'sd_worklog') throw new Error('quota'); workingSetItem(key, value); };
  const failedSave = context._finalizeWorkRecord({ ...valid, id: 'wl_storage_failure' });
  context.localStorage.setItem = workingSetItem;
  ok('failed local persistence cannot report a finalized session', !failedSave && context.S.workLog.length === 1);
  context.fetch = async () => { throw new Error('disk unavailable'); };
  install('_workExportPayload'); install('exportWorkRecord');
  const exported = await context.exportWorkRecord('wl_123');
  ok('failed export stays visible and retryable', !exported && context.S.workLog[0].export_state === 'error' && /disk unavailable/.test(context.S.workExport.lastError));

  console.log('\nOperational UI states');
  const topbar = { innerHTML: '' };
  context.document = { getElementById: id => id === 'topbar-pomo' ? topbar : null };
  ['_pomoFormat', '_pomoNext', '_pomoStats', '_pomoRemaining', '_pomoColor', '_pomoRing', 'renderPomo'].forEach(install);
  context.S.workDraft = null; context.S.workLog = []; context.S.pomo.running = false; context.S.pomo.remainingMs = 25 * 60000;
  context.renderPomo();
  ok('focus UI requires task binding before start', topbar.innerHTML.includes('Bind focus to work') && topbar.innerHTML.includes('Start bound focus'));
  context.S.workDraft = { ...running, status: 'closeout', closeout_status: 'completed' };
  context.renderPomo();
  ok('expired focus renders explicit output closeout', topbar.innerHTML.includes('Close out focus') && topbar.innerHTML.includes('Save &amp; export'));
  install('renderWorklogOps');
  context.S.workDraft = null; context.S.workLog = [{ ...valid, export_state: 'error', export_error: 'disk unavailable' }];
  const ops = context.renderWorklogOps();
  ok('Progress exposes record identity and retry state', ops.includes('wl_123') && ops.includes('Retry 1') && ops.includes('System/metrics/worklog.jsonl'));

  console.log('\nworklog.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
