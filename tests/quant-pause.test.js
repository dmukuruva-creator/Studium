#!/usr/bin/env node
'use strict';
// C16 — Quant pause. Quant-derived cards leave every review path while paused, and pausing
// never touches their FSRS state, suspensions, banks or logs (David, 2026-09-27).
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const { grab, cardTaskSource } = require('./_grab');
const html = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

const TODAY = new Date().toISOString();
function cards() {
  return [
    { id: 1, front: 'Define a group', back: '…', fsrs: null },
    { id: 2, front: 'Lagrange', back: '…', fsrs: { reps: 3, due: 'past' } },
    { id: 3, front: 'P(HH | ≥1H)', back: '1/3', note: 'From quant drill: problems.json [P12]', fsrs: { reps: 2, due: 'past' } },
    { id: 4, front: 'E[max 2d6]', back: '161/36', origin: 'quant', fsrs: null, introducedAt: TODAY },
    { id: 5, front: 'Old quant, suspended', back: 'x', origin: 'quant', suspended: true, fsrs: { reps: 1, due: 'past' } },
  ];
}
function fixture(paused) {
  const store = {}, toasts = [];
  const c = {
    S: { cards: cards(), quantPaused: paused, fcFilt: 'all', meta: {}, quant: null },
    toasts, store, upserts: [],
    _cardInScope: () => true, _scopeInfo: () => ({ type: 'all' }),
    _isNewCard: (x) => !x.fsrs || !x.fsrs.reps,
    fsrsIsDue: (f) => f.due === 'past',
    fsrsIsMastered: () => false, isLeechCard: () => false,
    examSchedulePlan: () => ({ days: null, cap: 10, cram: false }),
    _interleaveByTopic: (xs) => xs,
    lsSet: (k, v) => { store[k] = v; }, render: () => {}, toast: (m) => toasts.push(m),
    _protectedStoreNames: () => [], getScopedAnalyticsInsights: () => ({ weakTopics: [] }),
    studyModeAvailable: () => false, _sectionsForScope: () => [], hasKey: () => false,
    getActiveModel: () => ({ prov: 'none' }), _aiAllowedForScope: () => false,
    _upsertReviewCard: (d) => c.upserts.push(d),
  };
  vm.createContext(c);
  ['isCardSuspended', '_isQuantCard', '_cardPaused', 'setQuantPaused', '_cardsForScope', '_filteredCards',
   '_isReviewDue', '_newCardsIntroducedToday', '_newCapRemaining', 'fsrsComputeTodayQueue', 'recommendSession',
   'quantAddMissedToReview'].forEach((n) => vm.runInContext(grab(n), c));
  return c;
}
const ids = (xs) => xs.map((x) => x.id ?? x).sort();
let n = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }

test('both legacy note prefix and origin stamp mark a quant card', () => {
  const c = fixture(true);
  assert.deepEqual(c.S.cards.filter(c._isQuantCard).map((x) => x.id), [3, 4, 5]);
});
test('paused: quant cards leave scope, today queue and due/new filter', () => {
  const c = fixture(true);
  assert.deepEqual(ids(c._cardsForScope()), [1, 2]);
  assert.deepEqual(ids(c.fsrsComputeTodayQueue()), [1, 2]);
  assert.deepEqual(ids(c._filteredCards('due')), [1, 2]);
  assert.deepEqual(ids(c._filteredCards('all')), [1, 2]);
});
test('paused: a quant card introduced today does not spend the daily new-card cap', () => {
  assert.equal(fixture(true)._newCapRemaining(), 10);
  assert.equal(fixture(false)._newCapRemaining(), 9);
});
test('paused: Library lists quant cards only under their own filter; suspended count excludes them', () => {
  const c = fixture(true);
  assert.deepEqual(ids(c._filteredCards('paused')), [3, 4, 5]);
  assert.deepEqual(ids(c._filteredCards('suspended')), []);
});
test('paused: a scope whose only due cards are quant does not recommend review or name Quant', () => {
  const c = fixture(true);
  c.S.cards = c.S.cards.filter(c._isQuantCard);
  const rec = c.recommendSession();
  assert.equal(rec.id, 'library');
  assert.doesNotMatch(rec.reason, /quant/i);
});
test('active: quant cards are ordinary review cards again', () => {
  const c = fixture(false);
  assert.deepEqual(ids(c._cardsForScope()), [1, 2, 3, 4]);
  assert.equal(c.recommendSession().id, 'review');
  assert.doesNotMatch(fixture(false).recommendSession.toString(), /Quant practice/);
});
test('pause → resume leaves FSRS fields and suspensions exactly as they were', () => {
  const c = fixture(false), before = JSON.stringify(c.S.cards);
  c.setQuantPaused(true); c.fsrsComputeTodayQueue(); c._filteredCards('paused'); c.setQuantPaused(false);
  assert.equal(JSON.stringify(c.S.cards), before);
  assert.equal(c.isCardSuspended(c.S.cards.find((x) => x.id === 5)), true, 'resume must not unsuspend');
  assert.equal(c.store.sd_quantpaused, false);
});
test('leaving pause resets a Library view that was showing paused cards', () => {
  const c = fixture(true); c.S.fcFilt = 'paused'; c.setQuantPaused(false);
  assert.equal(c.S.fcFilt, 'all');
});
test('missed drill items: stamped origin quant when active, refused while paused', () => {
  const on = fixture(false); on.S.quant = { bankName: 'b', missed: { k: { q: 'q', a: 'a', id: 'P1' } } };
  on.quantAddMissedToReview();
  assert.equal(on.upserts.length, 1); assert.equal(on.upserts[0].origin, 'quant');
  const off = fixture(true); off.S.quant = { bankName: 'b', missed: { k: { q: 'q', a: 'a' } } };
  off.quantAddMissedToReview();
  assert.equal(off.upserts.length, 0); assert.match(off.toasts[0], /paused/);
  assert.equal(Object.keys(off.S.quant.missed).length, 1, 'missed items are kept for later');
});
test('default is paused: boot treats an absent setting as paused, only an explicit false resumes', () => {
  assert.match(html, /S\.quantPaused\s*=\s*lsGet\('sd_quantpaused'\) !== false;/);
  assert.match(html, /quantPaused: true,/);
});
test('while paused, Study home hides the Quant tile but keeps one path to it', () => {
  const src = grab('renderStudyHome');
  assert.match(src, /d\[0\] !== 'quant' && d\[0\] !== 'gre'/);
  assert.match(src, /Archived practice/);
  assert.match(src, /goStudyIntent\(\\'quant\\'\)/);
  assert.match(src, /setQuantPaused\(false\)/);
});


// ── Red-team findings (2026-09-27), each pinned ──
function extra(c) {
  c.rated = []; c.rateCard = (id, r) => { c.rated.push([id, r]); return true; };
  c.saveCards = () => {}; c._stampSourceIdentity = (d) => d; c.fsrsLib = () => null;
  c._normalizeFront = (f) => String(f).trim().toLowerCase();
  c.document = { getElementById: (id) => ({ 'edit-front': { value: 'Front' }, 'edit-back': { value: 'Back' }, 'edit-note': { value: 'my own note now' } })[id] || null };
  vm.runInContext(cardTaskSource(), c);
  ['rateLibraryCard', 'saveCardEdit', '_upsertReviewCard'].forEach((n) => vm.runInContext(grab(n), c));
  return c;
}
test('A1 a paused card in the Library "paused" filter cannot be rated', () => {
  const c = extra(fixture(true)); c.S.fcFilt = 'paused'; c.S.fcIdx = 0; c.S.fcFlipped = true;
  const r = c.rateLibraryCard(3);
  assert.equal(r && typeof r.then === 'function' ? 'promise' : r, 'promise');
  return r.then((v) => { assert.equal(v, false); assert.equal(c.rated.length, 0); });
});
test('A1 its rating buttons render disabled with a read-only note', () => {
  const src = grab('renderCards');
  assert.match(src, /S\.fcFlipped && !isCardSuspended\(fc\) && !_cardPaused\(fc\) \? '' : ' disabled'/);
  assert.match(src, /Quant is paused · read only/);
});
test('A2 editing away a legacy quant note keeps the card quant (and paused)', () => {
  const c = extra(fixture(true)); c.S.editingCardId = 3; c.saveCardEdit(3);
  const card = c.S.cards.find((x) => x.id === 3);
  assert.equal(card.note, 'my own note now'); assert.equal(card.origin, 'quant');
  assert.equal(c._cardPaused(card), true);
});
test('A2 rephrasing a legacy quant leech stamps its origin too', () => {
  assert.match(grab('rephraseLeechCard'), /_isQuantCard\(c\) \? \{ origin: 'quant' \} : \{\}/);
});
test('A3 a duplicate added from another mode does not reschedule a paused card', () => {
  const c = extra(fixture(true)); const before = JSON.stringify(c.S.cards.find((x) => x.id === 3).fsrs);
  c._upsertReviewCard({ front: 'P(HH | ≥1H)', back: '1/3' });
  assert.equal(JSON.stringify(c.S.cards.find((x) => x.id === 3).fsrs), before);
  assert.match(c.toasts.join(' '), /paused quant card/);
});
test('A4 pausing mid-session drops unreached quant cards, keeps reached ones and non-cards', () => {
  const c = fixture(false); c.S.todayActive = true; c.S.todayIdx = 1;
  c.S.todayQ = [{ type: 'card', id: 3 }, { type: 'card', id: 2 }, { type: 'card', id: 4 }, { type: 'quiz' }, { type: 'card', id: 1 }];
  c.setQuantPaused(true);
  assert.deepEqual(c.S.todayQ.map((x) => x.id || x.type), [3, 2, 'quiz', 1]);
});
test('Library tab count matches the All chip while paused', () => {
  assert.match(html, /sectionTab\('cards', 'Flashcards' \+ \(function\(n\) \{ return n \? ' ' \+ n : ''; \}\)\(S\.cards\.filter\(function\(c\) \{ return !_cardPaused\(c\); \}\)\.length\)\)/);
});

test('paused: Quant prep raises no attention items (interview countdown, drill momentum, speed gates)', () => {
  const c = { S: { cards: [], quantPaused: true, nextInterview: { date: 'x' } }, isCardSuspended: () => false, _cardPaused: () => false,
    _isReviewDue: () => false, _prepCountdown: () => ({ days: 0, label: 'Interview' }), _prepPerf: () => ({ daysSince: 9 }),
    _speedPerf: () => ({ zetamac: { last: 1 } }), _prepToday: () => ({ week: { n: 1 } }), _speedTarget: (k) => (k === 'zetamac' ? 40 : null) };
  vm.createContext(c); vm.runInContext(grab('_attentionItems'), c);
  assert.deepEqual(c._attentionItems(1).map((i) => i.key), []);
  c.S.quantPaused = false;
  assert.deepEqual(c._attentionItems(1).map((i) => i.key).sort(), ['drill', 'exam', 'speed-zetamac']);
});
(async () => {
  for (const [name, fn] of queue) { await fn(); n++; console.log('  PASS ' + name); }
  console.log('quant-pause.test.js: ' + n + ' passed, 0 failed');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
