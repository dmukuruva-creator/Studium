#!/usr/bin/env node
'use strict';

// Cycle 05 W-C2 contracts. Functions are extracted from the shipped HTML so
// fixture results cannot drift from the app's implementation.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

function grab(name) {
  const re = new RegExp('\\n(?:async )?function ' + name + '\\s*\\(');
  const i = SRC.search(re);
  if (i < 0) throw new Error('Could not find function ' + name);
  const from = i + 1;
  const rest = SRC.slice(from + 10);
  const next = rest.search(/\n(?:async )?function [A-Za-z_$]/);
  return SRC.slice(from, next < 0 ? SRC.length : from + 10 + next);
}

const context = {
  console, Date, Math, isFinite,
  WORK_LANES: ['human', 'recruiting', 'research', 'math', 'gate', 'build', 'errand'],
  S: { workLog: [], workAnalyticsPeriod: 'week', workAnalyticsLane: 'all' },
  esc: value => String(value == null ? '' : value), render: () => {},
};
vm.createContext(context);
function install(name) { vm.runInContext(grab(name), context); }

let passed = 0, failed = 0;
function ok(name, condition, detail) {
  if (condition) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (detail ? '\n         ' + detail : '')); }
}
function close(a, b) { return Math.abs(a - b) < 0.01; }

[' _worklogRollup', '_quantLogId', '_quantOutputDelta', '_captureQuantOutput'].forEach(function(name) {
  install(name.trim());
});

const base = {
  kind: 'pomodoro', status: 'completed', planned_min: 60, pauses: 0,
  task_id: '', task: 'work', project: 'P', src: 'adhoc', focus: 4,
  output: { problems: 0, correct: 0, proofs: 0, pages: 0, cards_reviewed: 0, note: '' },
  export_state: 'exported',
};
const records = [
  { ...base, id: 'wl_math_1', ts_start: '2026-08-24T08:00:00-04:00', ts_end: '2026-08-24T09:00:00-04:00', actual_min: 60, lane: 'math', est_min: 90, pauses: 1,
    output: { ...base.output, problems: 10, correct: 8, proofs: 1 } },
  { ...base, id: 'wl_math_2', ts_start: '2026-08-25T10:00:00-04:00', ts_end: '2026-08-25T10:30:00-04:00', actual_min: 30, lane: 'math', est_min: 30, focus: 2,
    output: { ...base.output, problems: 5, correct: 5 } },
  { ...base, id: 'wl_research', ts_start: '2026-08-26T15:00:00-04:00', ts_end: '2026-08-26T17:00:00-04:00', actual_min: 120, lane: 'research', est_min: 120, focus: 5, pauses: 1,
    output: { ...base.output, proofs: 2, pages: 20 } },
  { ...base, id: 'wl_abandoned', status: 'abandoned', ts_start: '2026-08-27T11:00:00-04:00', ts_end: '2026-08-27T11:20:00-04:00', actual_min: 20, lane: 'math', est_min: 25, focus: 3, pauses: 2,
    output: { ...base.output, problems: 99 } },
  { ...base, id: 'wl_pending', ts_start: '2026-08-28T09:00:00-04:00', ts_end: '2026-08-28T09:45:00-04:00', actual_min: 45, lane: 'build', est_min: 45, export_state: 'pending' },
  { ...base, id: 'wl_outside', ts_start: '2026-08-31T09:00:00-04:00', ts_end: '2026-08-31T10:00:00-04:00', actual_min: 60, lane: 'build', est_min: 60 },
];

console.log('\nRecomputable weekly rollup');
const rollup = context._worklogRollup(records, {
  start: '2026-08-24T00:00:00-04:00', end: '2026-08-31T00:00:00-04:00', exportedOnly: true,
});
ok('only exported in-range completed rows contribute output/time',
  rollup.completed === 3 && rollup.abandoned === 1 && rollup.excluded_pending === 1 && rollup.contributing_ids.length === 3);
ok('hours by lane are sums of completed focused minutes',
  close(rollup.lanes.math.hours, 1.5) && close(rollup.lanes.research.hours, 2));
ok('output/hour stays in native auditable units',
  close(rollup.lanes.math.rates.problems, 10) && close(rollup.lanes.research.rates.pages, 10));
ok('effort calibration is mean absolute proportional error', close(rollup.calibration.mean_abs_pct, 11.11));
ok('interruption rate includes completed pauses and abandoned sessions', close(rollup.interruptions.per_completed, 1));
ok('focus-by-hour uses the timestamp local hour', rollup.focus_by_hour['08'].mean === 4 && rollup.focus_by_hour['15'].mean === 5);
ok('every metric exposes contributing stable ids and formula text',
  rollup.contributing_ids.includes('wl_math_1') && /actual_min/.test(rollup.formulas.hours_by_lane));

console.log('\nQuant delta identity');
const quant = [
  { id: 'qd_old', ts: 1, answered: 4, correct: 3, scope: { topic: 'Probability' } },
  { id: 'qd_new_1', ts: 2, answered: 10, correct: 8, scope: { topic: 'Combinatorics' } },
  { id: 'qd_new_2', ts: 3, answered: 5, correct: 5, scope: { topic: 'Combinatorics' } },
];
const delta = context._quantOutputDelta(quant, ['qd_old']);
ok('only unseen Quant sessions join the focus record', delta.problems === 15 && delta.correct === 13);
ok('Quant provenance carries stable session ids and topic',
  delta.drill_topic === 'Combinatorics' && delta.quant_session_ids.join(',') === 'qd_new_1,qd_new_2');
ok('replaying the same cursor cannot double count output', context._quantOutputDelta(quant, quant.map(context._quantLogId)).problems === 0);
ok('legacy Quant rows receive a deterministic identity', context._quantLogId({ ts: 9, answered: 2, correct: 1 }) === context._quantLogId({ ts: 9, answered: 2, correct: 1 }));
const recoveredCloseout = context._captureQuantOutput({ status: 'closeout', quant_seen_ids: ['qd_old'] }, quant);
ok('refresh-recovered closeout retains the Quant join boundary', recoveredCloseout.quant_output.problems === 15
  && recoveredCloseout.quant_output.quant_session_ids[0] === 'qd_new_1');

console.log('\nOperational analytics view');
install('_worklogAnalyticsRange'); install('renderWorklogAnalytics');
context.S.workLog = records;
const rendered = context.renderWorklogAnalytics();
ok('analytics leads with native output/hour and exposes filters', rendered.includes('problems')
  && rendered.includes('hours are denominators') && rendered.includes('All lanes'));
ok('analytics exposes formula and stable-row provenance', rendered.includes('wl_math_1')
  && rendered.includes('Formulas and exclusions'));

console.log('\nworklog-analytics.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);
