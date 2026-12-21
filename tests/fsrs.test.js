#!/usr/bin/env node
// Scheduler tests — run: node tests/fsrs.test.js
//
// GOALS.md: "It is the FSRS engine behind the learning loop." The built-in shim
// (studium.html, the _fsrsLib IIFE) replaced the ts-fsrs CDN import so scheduling
// works offline. Cycle 01 pins the two behaviours the pressure test of 2026-08-26
// measured as inverted:
//
//   F1 — a lapse DISCOUNTED stability (S * 0.4) instead of collapsing it. A card at
//        an 858-day interval, failed and then answered once, was rescheduled to 883
//        days — LONGER than before the failure. Because mastery is derived from
//        retrievability, a card the user could not answer reported as mastered.
//   F2 — Hard and Good produced the same 1-day first interval, so the four-button
//        grading UI collected a distinction the engine discarded.
//
// The shim is extracted from studium.html at runtime — no copy/paste drift.

const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

// The scheduler is an IIFE, not a named function, so grab() does not apply.
function grabFsrsShim() {
  const start = SRC.indexOf('(function () {\n    var Rating = { Again: 1');
  if (start < 0) throw new Error('Could not find the _fsrsLib IIFE in studium.html');
  const end = SRC.indexOf('})();', start);
  if (end < 0) throw new Error('Could not find the end of the _fsrsLib IIFE');
  return SRC.slice(start, end + 5);
}

const window = {};
const document = { dispatchEvent: function () {} };
function CustomEvent() {}
eval(grabFsrsShim());

const L = window._fsrsLib;
if (!L) throw new Error('_fsrsLib was not defined by the extracted shim');
const R = L.Rating;
const f = L.fsrs(L.generatorParameters());

let passed = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail ? '\n         ' + detail : '')); }
}
function days(card, from) { return (new Date(card.due) - from) / 86400000; }

// Rate a fresh card `n` times at `rating`, always answering exactly when due.
function drill(n, rating) {
  let c = L.createEmptyCard(new Date('2026-01-01T00:00:00Z'));
  let t = new Date('2026-01-01T00:00:00Z');
  const seq = [];
  for (let i = 0; i < n; i++) {
    c = f.next(c, t, rating).card;
    seq.push(days(c, t));
    t = new Date(c.due);
  }
  return { card: c, at: t, intervals: seq };
}

console.log('\nF1 — a lapse must collapse stability, not discount it');

const grown = drill(8, R.Good);
const preLapse = grown.intervals[grown.intervals.length - 1];
const lapsed = f.next(grown.card, grown.at, R.Again).card;
const relearnAt = new Date(lapsed.due);
const recovered = f.next(lapsed, relearnAt, R.Good).card;
const postLapse = days(recovered, relearnAt);

ok('the 8x-Good interval is long enough for the test to mean something',
  preLapse > 180, 'pre-lapse interval was only ' + preLapse.toFixed(1) + 'd');

ok('recovery after a lapse is strictly shorter than the pre-lapse interval',
  postLapse < preLapse,
  'pre-lapse ' + preLapse.toFixed(1) + 'd -> post-lapse ' + postLapse.toFixed(1) + 'd — failing the card made it come back LATER');

ok('recovery after a lapse is measured in days, not years',
  postLapse < 365,
  'post-lapse interval was ' + postLapse.toFixed(1) + ' days');

ok('a lapse reduces stored stability',
  lapsed.stability < grown.card.stability,
  'S ' + grown.card.stability + ' -> ' + lapsed.stability);

ok('a lapse on a reviewed card increments the lapse counter',
  lapsed.lapses === grown.card.lapses + 1,
  'lapses ' + grown.card.lapses + ' -> ' + lapsed.lapses);

ok('the card still returns inside the relearn step, not days later',
  (relearnAt - grown.at) / 60000 <= 30,
  'relearn gap was ' + ((relearnAt - grown.at) / 60000).toFixed(0) + ' min');

// A lapse must not be a way to *gain* stability at any interval scale.
[2, 4, 6, 8, 10].forEach(function (n) {
  const g = drill(n, R.Good);
  const before = g.card.stability;
  const after = f.next(g.card, g.at, R.Again).card.stability;
  ok('S decreases on lapse after ' + n + ' successes', after < before,
    'S ' + before + ' -> ' + after);
});

console.log('\nF2 — the four ratings must produce four distinct, ordered first intervals');

const t0 = new Date('2026-01-01T00:00:00Z');
const first = {};
[['Again', R.Again], ['Hard', R.Hard], ['Good', R.Good], ['Easy', R.Easy]].forEach(function (p) {
  first[p[0]] = days(f.next(L.createEmptyCard(t0), t0, p[1]).card, t0);
});
console.log('    first intervals (days): ' + JSON.stringify(first, null, 0));

ok('Again < Hard', first.Again < first.Hard, first.Again + ' vs ' + first.Hard);
ok('Hard < Good', first.Hard < first.Good,
  'Hard and Good both schedule ' + first.Hard + 'd — the rating is collected and discarded');
ok('Good < Easy', first.Good < first.Easy, first.Good + ' vs ' + first.Easy);
ok('all four are distinct', new Set(Object.values(first)).size === 4, JSON.stringify(first));

console.log('\nThe sub-day relearn step must survive the F2 fix');
// Cycle 01 code-review caught this: flooring intervalDays at 1 to make the four
// FIRST intervals distinct also pushed a struggling card in RELEARNING out to a
// full day, when it should return in ~10 minutes. The two must not be conflated.
(function () {
  let c = L.createEmptyCard(t0);
  c = f.next(c, t0, R.Again).card;                    // new card, failed
  const at = new Date(c.due);
  const hard = f.next(c, at, R.Hard).card;            // struggling, rated Hard
  const mins = (new Date(hard.due) - at) / 60000;
  ok('Hard during relearning returns in minutes, not a day',
    mins <= 60, 'came back in ' + mins.toFixed(0) + ' min');
  ok('scheduled_days records the honest 0 for a sub-day step',
    hard.scheduled_days === 0, 'scheduled_days = ' + hard.scheduled_days);
  // After a real lapse, Hard must land well below the pre-lapse interval and below
  // what Good would give. An absolute day-count here would be arbitrary — the point
  // is the ordering, not a magic number.
  const g = drill(6, R.Good);
  const pre = g.intervals[g.intervals.length - 1];
  const lapsed = f.next(g.card, g.at, R.Again).card;
  const lat = new Date(lapsed.due);
  const reHard = days(f.next(lapsed, lat, R.Hard).card, lat);
  const reGood = days(f.next(lapsed, lat, R.Good).card, lat);
  ok('post-lapse Hard is far below the pre-lapse interval',
    reHard < pre / 4, 'pre-lapse ' + pre + 'd, post-lapse Hard ' + reHard.toFixed(1) + 'd');
  ok('post-lapse Hard is shorter than post-lapse Good',
    reHard < reGood, 'Hard ' + reHard.toFixed(1) + 'd vs Good ' + reGood.toFixed(1) + 'd');
})();

console.log('\nF1 across the LATE-ANSWER regime (red-team, cycle 01)');
// The first version of this suite only ever answered exactly at `due` — the single
// regime the fix handled. Answering late drives retrievability down, which inflated
// FSRS's post-lapse bonus until sForget exceeded S and the lapse became a no-op.
// Sweep warm-up length x lateness and assert the invariant everywhere, not at a point.
(function () {
  const violations = [];
  const noops = [];
  for (let n = 1; n <= 10; n++) {
    for (const late of [0, 1, 7, 30, 90, 365, 730, 5000]) {
      const g = drill(n, R.Good);
      const pre = g.intervals[g.intervals.length - 1];
      const at = new Date(g.at.getTime() + late * 86400000);
      const before = g.card.stability;
      const lapsed = f.next(g.card, at, R.Again).card;
      if (!(lapsed.stability < before)) noops.push('n=' + n + ' late=' + late + 'd S=' + before);
      const lat = new Date(lapsed.due);
      const post = days(f.next(lapsed, lat, R.Good).card, lat);
      // PLAN.md T1 wrote the fail condition as `post >= pre`. That is unachievable at
      // the floor: intervals are whole days, so a 2-day card cannot recover to "1.9
      // days" — it recovers to 2, and stability having genuinely fallen (2.31 -> 0.85)
      // is invisible in the rounded number. The criterion is therefore split: never
      // LONGER anywhere, and strictly shorter wherever rounding leaves room (pre >= 4).
      if (post > pre) violations.push('LONGER n=' + n + ' late=' + late + 'd: ' + pre + 'd -> ' + post.toFixed(1) + 'd');
      else if (pre >= 4 && post >= pre) violations.push('NOT SHORTER n=' + n + ' late=' + late + 'd: ' + pre + 'd -> ' + post.toFixed(1) + 'd');
    }
  }
  ok('a lapse strictly reduces stability at EVERY lateness',
    noops.length === 0, noops.length + ' no-op lapse(es), e.g. ' + noops.slice(0, 3).join(' | '));
  ok('recovery never exceeds the pre-lapse interval, and shortens it above the rounding floor',
    violations.length === 0,
    violations.length + ' violation(s) of T1\'s fail condition, e.g. ' + violations.slice(0, 3).join(' | '));
})();

console.log('\nCorrupted card state must not poison the store (red-team F-3)');
(function () {
  const cases = [
    ['negative stability',   { stability: -5, last_review: t0.toISOString(), state: 2 }],
    ['unparseable review',   { stability: 4, last_review: 'sometime', state: 2 }],
    ['object review',        { stability: 4, last_review: {}, state: 2 }],
    ['string stability',     { stability: '858', last_review: t0.toISOString(), state: 2 }],
    ['absurd stability',     { stability: 1e300, last_review: t0.toISOString(), state: 2 }],
    ['NaN stability',        { stability: NaN, last_review: t0.toISOString(), state: 2 }],
  ];
  const bad = [];
  cases.forEach(function (c) {
    [R.Again, R.Good].forEach(function (rating) {
      let out;
      try { out = f.next(Object.assign(L.createEmptyCard(t0), c[1]), new Date('2026-06-01T00:00:00Z'), rating).card; }
      catch (e) { bad.push(c[0] + ' threw: ' + e.message); return; }
      if (!isFinite(out.stability) || out.stability <= 0) bad.push(c[0] + ' -> stability ' + out.stability);
      if (isNaN(new Date(out.due).getTime())) bad.push(c[0] + ' -> Invalid Date');
    });
  });
  ok('no corrupted input yields NaN stability, a bad Date, or a throw',
    bad.length === 0, bad.join(' | '));
})();

console.log('\nInvariants that must survive the fix');

ok('Good intervals grow monotonically', drill(8, R.Good).intervals.every(function (v, i, a) { return i === 0 || v > a[i - 1]; }),
  JSON.stringify(drill(8, R.Good).intervals));
ok('difficulty stays inside [1,10]', (function () {
  const c = drill(12, R.Easy).card, c2 = drill(12, R.Again).card;
  return c.difficulty >= 1 && c.difficulty <= 10 && c2.difficulty >= 1 && c2.difficulty <= 10;
})(), 'difficulty escaped its clamp');
ok('a first-ever Again still returns 1 day after one Good', (function () {
  let c = L.createEmptyCard(t0);
  c = f.next(c, t0, R.Again).card;
  const t = new Date(c.due);
  return Math.round(days(f.next(c, t, R.Good).card, t)) === 1;
})(), 'the new-card relearn path regressed');
ok('stability never goes non-positive', (function () {
  let c = L.createEmptyCard(t0), t = t0;
  for (let i = 0; i < 20; i++) { c = f.next(c, t, i % 3 === 0 ? R.Again : R.Good).card; t = new Date(c.due); if (!(c.stability > 0)) return false; }
  return true;
})(), 'stability hit zero or below under an alternating schedule');

// C25-T2: an undone rating restores the card's FSRS state exactly. rateCard keeps the card's JSON
// from before the rating and _cardRestoreFromSnapshot puts it back; every FSRS field must come
// back as the same bytes, for a new card and for a reviewed one with a lapse. (d6a650e: there was
// no undo and no _cardRestoreFromSnapshot.)
(function () {
  let restore;
  try { restore = new Function(require('./_grab').grab('_cardRestoreFromSnapshot') + '\nreturn _cardRestoreFromSnapshot;')(); }
  catch (e) { ok('C25-T2 an undone rating restores the FSRS fields byte-for-byte', false, e.message); return; }
  const at = new Date('2026-03-01T09:00:00Z');
  let reviewed = L.createEmptyCard(at);
  reviewed = f.next(reviewed, at, R.Good).card;
  reviewed = f.next(reviewed, new Date(reviewed.due), R.Again).card;
  [['a new card', { id: 1, front: 'q', fsrs: L.createEmptyCard(at) }], ['a lapsed card', { id: 2, front: 'p', fsrs: reviewed }]].forEach(function (pair) {
    const card = pair[1], before = JSON.stringify(card);
    const rated = Object.assign({}, card, { fsrs: f.next(card.fsrs, new Date(card.fsrs.due), R.Easy).card, introducedAt: 'x' });
    const back = restore([{ id: 9 }, rated], before).find(function (c) { return c.id === card.id; });
    ok('C25-T2 undo restores ' + pair[0] + ' byte-for-byte', JSON.stringify(back) === before && JSON.stringify(back.fsrs) === JSON.stringify(card.fsrs),
      JSON.stringify(back.fsrs) + ' vs ' + JSON.stringify(card.fsrs));
    ok('C25-T2 the rating changed ' + pair[0] + ' before the undo', JSON.stringify(rated.fsrs) !== JSON.stringify(card.fsrs));
  });
})();

console.log('\nfsrs.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);
