#!/usr/bin/env node
'use strict';

// Cycle 05 W-C2 contracts. Functions are extracted from the shipped HTML so
// fixture results cannot drift from the app's implementation.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

const { grab } = require('./_grab');

const context = {
  console, Date, Math, isFinite,
  WORK_LANES: ['human', 'recruiting', 'research', 'math', 'gate', 'build', 'errand', 'wellbeing'],
  WORK_NON_OUTPUT_LANES: ['wellbeing'],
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

['_worklogRollup', '_quantLogId', '_quantOutputDelta', '_captureQuantOutput'].forEach(install);

// F18. The app writes ts_start with toISOString(), i.e. always UTC with a Z suffix,
// so fixtures must carry that shape. `hourKey` is how the app is now specified to
// bin: parse the instant, take the machine-local hour. Deriving the expected key the
// same way keeps these assertions true under any runner timezone while still
// falsifying the old raw-string-slice implementation.
function hourKey(ts) { return ('0' + new Date(ts).getHours()).slice(-2); }

const base = {
  kind: 'pomodoro', status: 'completed', planned_min: 60, pauses: 0,
  task_id: '', task: 'work', project: 'P', src: 'adhoc', focus: 4,
  output: { problems: 0, correct: 0, proofs: 0, pages: 0, cards_reviewed: 0, note: '' },
  export_state: 'exported',
};
const records = [
  // Z shape (as the app emits): 2026-08-24T12:00Z is 08:00 in America/New_York.
  { ...base, id: 'wl_math_1', ts_start: '2026-08-24T12:00:00.000Z', ts_end: '2026-08-24T13:00:00.000Z', actual_min: 60, lane: 'math', est_min: 90, pauses: 1,
    output: { ...base.output, problems: 10, correct: 8, proofs: 1 } },
  { ...base, id: 'wl_math_2', ts_start: '2026-08-25T14:00:00.000Z', ts_end: '2026-08-25T14:30:00.000Z', actual_min: 30, lane: 'math', est_min: 30, focus: 2,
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
ok('focus-by-hour bins a Z timestamp and an offset timestamp by their local hour',
  rollup.focus_by_hour[hourKey('2026-08-24T12:00:00.000Z')].mean === 4
  && rollup.focus_by_hour[hourKey('2026-08-26T15:00:00-04:00')].mean === 5);
ok('every metric exposes contributing stable ids and formula text',
  rollup.contributing_ids.includes('wl_math_1') && /actual_min/.test(rollup.formulas.hours_by_lane));

// F28. 50 min is 0.8333 h, displayed as 0.83; 10 problems over it is 12.05/hour
// rounded-of-rounded and 12.00/hour exact. Matches tests/test_worklog_week.py.
const roundingRollup = context._worklogRollup([
  { ...base, id: 'wl_round', ts_start: '2026-08-24T12:00:00.000Z', ts_end: '2026-08-24T12:50:00.000Z', actual_min: 50, lane: 'math', est_min: 50,
    output: { ...base.output, problems: 10 } },
], { exportedOnly: true });
ok('rates divide by exact hours, not by the rounded display figure',
  roundingRollup.lanes.math.hours === 0.83
  && roundingRollup.rates.problems === 12
  && roundingRollup.lanes.math.rates.problems === 12);

// C20 audit F4: wellbeing hours show in the lane table but stay out of output/hour, matching
// worklog_week.NON_OUTPUT_LANES and tests/test_worklog_wellbeing.py.
const wellRollup = context._worklogRollup([
  { ...base, id: 'wl_wmath', ts_start: '2026-08-24T12:00:00.000Z', ts_end: '2026-08-24T13:00:00.000Z', actual_min: 60, lane: 'math', est_min: 60,
    output: { ...base.output, problems: 10 } },
  { ...base, id: 'wl_walk', ts_start: '2026-08-24T14:00:00.000Z', ts_end: '2026-08-24T16:00:00.000Z', actual_min: 120, lane: 'wellbeing', est_min: 120,
    output: { ...base.output, problems: 0 } },
], { exportedOnly: true });
ok('wellbeing hours are listed but excluded from output/hour', wellRollup.lanes.wellbeing.hours === 2
  && wellRollup.rates.problems === 10);

console.log('\nTimestamp attribution (F18)');
const sameInstant = context._worklogRollup([
  { ...base, id: 'wl_zulu', ts_start: '2026-08-26T13:00:00.000Z', ts_end: '2026-08-26T14:00:00.000Z', actual_min: 60, lane: 'math', est_min: 60 },
  { ...base, id: 'wl_offset', ts_start: '2026-08-26T09:00:00-04:00', ts_end: '2026-08-26T10:00:00-04:00', actual_min: 60, lane: 'math', est_min: 60 },
], { exportedOnly: true });
ok('Z and -04:00 encodings of one instant share a single focus bin',
  Object.keys(sameInstant.focus_by_hour).length === 1
  && Object.values(sameInstant.focus_by_hour)[0].count === 2);

// 2026-08-25T00:00Z is 20:00 on 2026-08-24 in America/New_York -- the boundary case
// where the UTC string slice ('00') and the local hour ('20') diverge.
const lateTs = '2026-08-25T00:00:00.000Z';
const lateRollup = context._worklogRollup([
  { ...base, id: 'wl_late', ts_start: lateTs, ts_end: '2026-08-25T01:00:00.000Z', actual_min: 60, lane: 'math', est_min: 60 },
], { exportedOnly: true });
ok('a 20:00-local session bins by its local hour, not the UTC string slice',
  lateRollup.focus_by_hour[hourKey(lateTs)] !== undefined
  && (hourKey(lateTs) === lateTs.slice(11, 13) || lateRollup.focus_by_hour[lateTs.slice(11, 13)] === undefined));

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
install('_worklogAnalyticsRange'); install('metaHTML'); install('renderWorklogAnalytics');
context.S.workLog = records;
// Fixture rows are dated 2026-08; the default 'week' window follows the wall clock,
// so pin the period or this check silently rots into the empty state.
context.S.workAnalyticsPeriod = 'all';
const rendered = context.renderWorklogAnalytics();
ok('analytics leads with native output/hour and exposes filters', rendered.includes('problems')
  && rendered.includes('hours are denominators') && rendered.includes('All lanes'));
ok('analytics exposes formula and stable-row provenance', rendered.includes('wl_math_1')
  && rendered.includes('Formulas and exclusions'));

console.log('\nworklog-analytics.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);
