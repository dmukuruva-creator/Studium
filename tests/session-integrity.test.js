#!/usr/bin/env node
'use strict';
// Cycle 09 falsifiers for the 2026-09-26 adversarial findings A2–A5. Each runs the
// production activity block together with the real call site pulled from studium.html.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const block = html.split('// ACTIVITY TELEMETRY BEGIN')[1].split('// ACTIVITY TELEMETRY END')[0];
const code = block.slice(block.indexOf('\n'));
function grab(name) {
  const a = html.search(new RegExp('\\n(?:async )?function ' + name + '\\(')) + 1;
  const b = html.slice(a + 10).search(/\n(?:async )?function /);
  return html.slice(a, a + 10 + b);
}
let serial = 0, passed = 0;
function storage() {
  const map = new Map();
  return { map, fail: false, get length() { return map.size; }, key: i => Array.from(map.keys())[i],
    getItem: k => map.has(k) ? map.get(k) : null,
    setItem(k, v) { if (this.fail) throw Error('quota'); map.set(k, String(v)); }, removeItem: k => map.delete(k) };
}
function fixture(store = storage(), extra = {}) {
  let now = new Date('2026-09-26T12:00:00Z').getTime();
  const listeners = {}, elements = {};
  class Clock extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  const c = Object.assign({
    Date: Clock, Math, Set, Number, JSON, String, Promise, console,
    crypto: { randomUUID: () => String(++serial) }, localStorage: store,
    S: { activityLog: [], activityPaused: false, activityError: '', progressPeriod: 'all', sectionScope: 'all', tab: 'study', studyIntent: 'drill' },
    document: { hidden: false, hasFocus: () => true, addEventListener: (k, f) => { listeners[k] = f; }, getElementById: id => elements[id] || null },
    window: { addEventListener() {} }, setInterval: () => 1,
    toast() {}, render() {}, esc: String, callAI: async () => {}, streamGrade: async () => {}, streamGenerate: async () => {},
    _scopeInfo(scope) {
      scope = scope || 'all';
      if (scope === 'all') return { type: 'all', scope, docNames: ['A'] };
      return { type: 'section', scope, docNames: ['A'], section: { id: scope, doc: 'A' } };
    },
    _attemptInScope: () => true,
    studySections: () => [{ title: 'Compactness', id: 'sec-compact', doc: 'A' }],
  }, extra);
  vm.createContext(c); vm.runInContext(code, c); c._initActivityRuntime();
  return { c, store, listeners, elements, advance: n => { now += n; } };
}
function status(c, id) { return c.S.activityLog.find(r => r.id === id).status; }
function test(name, fn) { return Promise.resolve().then(fn).then(() => { passed++; console.log('  PASS ' + name); }); }

(async () => {
  // ── A2: asynchronous exam grading ends only its own session ──
  function examFixture() {
    let release, reject;
    const f = fixture(undefined, {
      _tryNumericGrade: () => null, pj: JSON.parse, _recordQuizAttempt() {}, _autoAddMissedCard() {},
    });
    f.c.streamGrade = () => new Promise((res, rej) => { release = res; reject = rej; });
    vm.runInContext(grab('_scoreExam'), f.c);
    const me = { startTime: 0, endTime: 1000, questions: [{ question: 'x' }], answers: [{ q: { question: 'x' }, answer: 'a' }] };
    return { f, me, release: v => release(v), reject: e => reject(e) };
  }
  await test('A2 late grading success does not complete a newer session', async () => {
    const { f, me, release } = examFixture(), c = f.c;
    const exam = c.activityStart('exam');
    const p = c._scoreExam(me);
    f.advance(1000); const review = c.activityStart('review');   // navigation while grading
    release('{"score":3}'); await p;
    assert.equal(c._activity.current && c._activity.current.id, review.id, 'newer session must stay open');
    assert.equal(status(c, review.id), 'active');
    assert.equal(status(c, exam.id), 'completed', 'the submitted exam is the one completed');
  });
  await test('A2 late grading failure does not complete a newer session', async () => {
    const { f, me, reject } = examFixture(), c = f.c;
    c.activityStart('exam');
    const p = c._scoreExam(me);
    const review = c.activityStart('review');
    reject(Error('offline')); await p;
    assert.equal(status(c, review.id), 'active');
  });
  await test('A2 grading with no navigation completes the exam', async () => {
    const { f, me, release } = examFixture(), c = f.c;
    const exam = c.activityStart('exam');
    const p = c._scoreExam(me); release('{"score":1}'); await p;
    assert.equal(status(c, exam.id), 'completed'); assert.equal(c._activity.current, null);
  });
  await test('A2 grading started with no exam session touches nothing', async () => {
    const { f, me, release } = examFixture(), c = f.c;
    const p = c._scoreExam(me);
    const review = c.activityStart('review');
    release('{"score":3}'); await p;
    assert.equal(status(c, review.id), 'active');
  });
  await test('A2 activityFinish never alters a session still active in another tab', () => {
    const f = fixture(), c = f.c;
    c.S.activityLog.push({ id: 'use_other', status: 'active' });
    c.activityFinish('use_other', 'completed');
    assert.equal(c.S.activityLog[0].status, 'active');
  });

  // ── A3: a finished practice batch is completed, not interrupted ──
  function drillFixture(queueLength) {
    const f = fixture(undefined, { finalizeCurrentSession() {}, _hintShown: false });
    f.c.genQuiz = () => { f.c.activityEnd('interrupted'); f.c.activityStart('drill'); };  // mirrors genQuiz's entry
    vm.runInContext(grab('nextQ'), f.c);
    Object.assign(f.c.S, { queue: Array.from({ length: queueLength }, () => ({})), qi: queueLength - 1, ans: '', result: null, missedQOffer: null });
    return f;
  }
  await test('A3 answering the last question completes the batch', () => {
    const f = drillFixture(3), c = f.c;
    const batch = c.activityStart('drill');
    c.S.qi = 0;
    for (let i = 0; i < 3; i++) { c.S.result = { score: 3 }; c.nextQ(); }
    assert.equal(status(c, batch.id), 'completed');
    assert.notEqual(c._activity.current.id, batch.id, 'the next batch is a new session');
  });
  await test('A3 reaching the end without an answer does not claim completion', () => {
    const f = drillFixture(3), c = f.c;
    const batch = c.activityStart('drill');
    c.nextQ();
    assert.equal(status(c, batch.id), 'interrupted');
  });
  await test('A3 advancing mid-batch keeps the session open', () => {
    const f = drillFixture(3), c = f.c;
    const batch = c.activityStart('drill');
    c.S.qi = 0; c.S.result = { score: 3 }; c.nextQ();
    assert.equal(c._activity.current.id, batch.id); assert.equal(status(c, batch.id), 'active');
  });

  await test('A3 a skipped earlier question prevents a completed batch claim', () => {
    const f = drillFixture(2), c = f.c;
    vm.runInContext(grab('skipQ'), c);
    c.S.queue = [{}, {}]; c.S.qi = 0;
    const batch = c.activityStart('drill');
    c.skipQ(); c.S.result = { score: 3 }; c.nextQ();
    assert.equal(status(c, batch.id), 'interrupted');
  });

  // ── A4: writing/revealing starts a session; viewing does not ──
  await test('A4 drafting an explanation then leaving is recorded', () => {
    const f = fixture(), c = f.c;
    f.elements['eb-section'] = { value: 'Compactness' };
    f.listeners.input({ isTrusted: true, target: { id: 'eb-text', value: 'A space is compact when every open cover…' } });
    assert(c._activity.current, 'typing must open a session');
    assert.equal(c._activity.current.mode, 'explain');
    assert.equal(c._activity.current.sectionId, 'sec-compact');
    f.advance(40000); c._activityTick();
    const id = c._activity.current.id;
    c.activityEnd('interrupted');                                   // leaves without submitting
    assert.equal(c.S.activityLog.length, 1);
    assert.equal(status(c, id), 'interrupted');
    assert.equal(c.activitySummary('all').activeMs, 40000);
    assert(!JSON.stringify(c.S.activityLog).includes('open cover'), 'draft text never enters telemetry');
  });
  await test('A4 submission reuses the drafting session', () => {
    const f = fixture(), c = f.c;
    f.elements['eb-section'] = { value: 'Compactness' };
    f.listeners.input({ isTrusted: true, target: { id: 'eb-text', value: 'draft' } });
    const draft = c._activity.current.id;
    assert.equal(c._activityContext('explain', 'explain:1', 'sec-compact').sessionId, draft);
  });
  await test('A4 viewing, empty input, synthetic input and other fields record nothing', () => {
    const f = fixture(), c = f.c;
    c._activityViewChanged();
    f.listeners.input({ isTrusted: true, target: { id: 'eb-text', value: '   ' } });
    f.listeners.input({ isTrusted: false, target: { id: 'eb-text', value: 'scripted' } });
    f.listeners.input({ isTrusted: true, target: { id: 'paste-text', value: 'notes' } });
    f.listeners.keydown({ isTrusted: true, target: { id: 'eb-text', value: 'x' } });
    assert.equal(c._activity.current, null); assert.equal(c.S.activityLog.length, 0);
  });
  await test('A4 typing a problem opens a solve session; paused logging opens nothing', () => {
    const f = fixture(), c = f.c;
    f.listeners.input({ isTrusted: true, target: { id: 'solve-in', value: 'Show that x^2 ≥ 0' } });
    assert.equal(c._activity.current.mode, 'solve');
    const g = fixture(); g.c.activityEnd('interrupted'); g.c.S.activityPaused = true;
    g.listeners.input({ isTrusted: true, target: { id: 'solve-in', value: 'x' } });
    assert.equal(g.c._activity.current, null);
  });
  await test('A4 revealing a library card opens a review session', () => {
    const f = fixture(), c = f.c;
    vm.runInContext('function flipCard() {' + html.split('function flipCard() {')[1].split('\n')[0], c);
    c.S.fcFlipped = false; c.flipCard();
    assert.equal(c._activity.current.mode, 'review');
    const id = c._activity.current.id; c.flipCard(); c.flipCard();
    assert.equal(c._activity.current.id, id, 're-flipping reuses the session');
  });

  // ── A5: read warnings and write errors have independent lifetimes ──
  await test('A5 a successful write keeps an unreadable-record warning', () => {
    const store = storage();
    store.setItem('sd_activity_initial_use_corrupt', '{');
    const f = fixture(store), c = f.c;
    assert.match(c.S.activityError, /1 stored activity record was unreadable/);
    c.activityStart('drill');
    assert.match(c.S.activityError, /unreadable/, 'write must not hide the read warning');
    assert.equal(store.getItem('sd_activity_initial_use_corrupt'), '{', 'the bad row is left untouched');
  });
  await test('A5 only a clean re-read clears the read warning', () => {
    const store = storage();
    store.setItem('sd_activity_initial_use_corrupt', '{');
    const f = fixture(store), c = f.c;
    store.removeItem('sd_activity_initial_use_corrupt'); c._activityRead();
    assert.equal(c.S.activityError, '');
  });
  await test('A5 a read does not hide an unsaved write', () => {
    const f = fixture(), c = f.c;
    f.store.fail = true; c.activityStart('drill');
    assert.match(c.S.activityError, /has not been saved/);
    c._activityRead();
    assert.match(c.S.activityError, /has not been saved/, 'read must not hide the write error');
    f.store.fail = false; c._activityTick();
    assert.equal(c.S.activityError, '');
  });
  await test('A5 both problems are reported together', () => {
    const store = storage();
    store.setItem('sd_activity_initial_use_corrupt', '{');
    const f = fixture(store), c = f.c;
    store.fail = true; c.activityStart('drill');
    assert.match(c.S.activityError, /has not been saved.*unreadable/);
  });
  await test('A5 toggling tracking does not clear a read warning', () => {
    const store = storage();
    store.setItem('sd_activity_initial_use_corrupt', '{');
    const f = fixture(store), c = f.c;
    c.toggleActivityTracking();
    assert.match(c.S.activityError, /unreadable/);
  });

  await test('A5 enumeration failures retain memory and show a persistent warning', () => {
    const f = fixture(), c = f.c;
    c.activityStart('drill'); const id = c.S.activityLog[0].id;
    f.store.key = () => { throw Error('storage unavailable'); };
    assert.doesNotThrow(() => c._activityRead());
    assert.equal(c.S.activityLog[0].id, id);
    assert.match(c.S.activityError, /could not be read/);
    c._activityTick(); assert.match(c.S.activityError, /could not be read/);
  });
  await test('A5 invalid manifest record collection cannot masquerade as empty history', () => {
    const f = fixture(), c = f.c;
    f.store.setItem('sd_activity_manifest', JSON.stringify({ generation:'initial', records:{} }));
    c._activityRead(); assert.match(c.S.activityError, /could not be read/);
  });

  console.log('session-integrity.test.js: ' + passed + ' passed, 0 failed');
})().catch(e => { console.error('FAIL', e && e.stack || e); console.log('session-integrity.test.js: ' + passed + ' passed, 1 failed'); process.exitCode = 1; });
