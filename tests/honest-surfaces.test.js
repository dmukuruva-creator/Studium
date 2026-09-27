#!/usr/bin/env node
'use strict';
// Cycle 11 falsifiers: T1 no invitation to work that won't be saved, T3 Worklog writes all
// three keys or none, T5 leech remediation acknowledges (David's ruling, 2026-09-26).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const { grab } = require('./_grab');
let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.error('  FAIL ' + name + '\n         ' + (e && e.message)); }
}
function assert(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function ctx(extra) {
  const c = Object.assign({ console, Date, Math, JSON, String, Number, Object, Array, toast(m) { c.toasts.push(m); }, toasts: [], render() {} }, extra);
  vm.createContext(c);
  return c;
}
function load(c, names) { names.forEach(n => { const g = grab(n); if (g) vm.runInContext(g, c); }); }

console.log('\nC11-T1 — no invitation to work that will not be saved');
function studyCtx(unavailable) {
  const c = ctx({
    _idbUnavailable: unavailable, STORE_LABELS: { docs: 'documents', cards: 'cards', cmap: 'concept map', hist: 'answer history' },
    _cardsForScope: () => [], examSchedulePlan: () => ({ days: null }), getScopedAnalyticsInsights: () => ({}),
    studyModeAvailable: () => false, _sectionsForScope: () => [], hasKey: () => false, getActiveModel: () => ({ prov: 'x' }),
    _aiAllowedForScope: () => false, S: { cards: [], newCardOpen: false }, document: { getElementById: () => null },
  });
  load(c, ['_isNewCard', '_isReviewDue', '_newCardsIntroducedToday', '_newCapRemaining', 'recommendSession', 'openNewCard', 'saveNewCard', '_protectedStoreNames', '_cardsProtectedToast']);
  return c;
}
t('cards unreadable → the suggestion is to reload, not to add material', () => {
  const r = studyCtx({ cards: 'read' }).recommendSession();
  assert(r.id === 'reload' && !/add your notes|add or select/i.test(r.reason), JSON.stringify(r));
});
t('healthy state keeps the existing suggestion', () => {
  const r = studyCtx({}).recommendSession();
  assert(r.id === 'library', JSON.stringify(r));
});
t('New card will not open while cards are protected', () => {
  const c = studyCtx({ cards: 'read' });
  c.openNewCard();
  assert(c.S.newCardOpen === false && c.toasts.length === 1);
});
t('a new card is refused before it is accepted into memory', () => {
  const c = studyCtx({ cards: 'restore' });
  c.document.getElementById = id => ({ value: id === 'new-front' ? 'F' : 'B' });
  c._newSelfCard = f => ({ id: 1, front: f.front, back: f.back }); c._selfCardDuplicate = () => false; c.saveCards = () => { throw Error('saved'); };
  c.saveNewCard();
  assert(c.S.cards.length === 0, 'card accepted');
});

t('audit11-2: paste import is refused while documents are protected', () => {
  const c = studyCtx({ docs: 'read' });
  load(c, ['addPaste']);
  let read = false;
  c.document.getElementById = () => { read = true; return { value: 'x' }; };
  c.addPaste();
  assert(!read && c.toasts.length === 1, 'paste fields were read / accepted');
});
t('audit11-4: a blocked card rating does not append to the review journal', () => {
  const body = grab('rateCard');
  assert(/_idbUnavailable\.cards/.test(body), 'rateCard appends reviews regardless of card protection');
});
t('audit11-6: the storage listener is registered before loadState', () => {
  const init = SRC.slice(SRC.indexOf("document.addEventListener('DOMContentLoaded'"));
  assert(init.indexOf("addEventListener('storage'") < init.indexOf('await loadState()'), 'listener registered after load');
});
t('audit11-1: _saveWorkState refuses while a restore owns the Worklog keys', () => {
  const { c, store } = workCtx(null);
  c._localRestoreProtected = () => true;
  assert(c._saveWorkState() === false && store.get('sd_worklog') === '"old-log"');
});

console.log('\nC11-T3 — Worklog writes all three keys or none');
function workCtx(failKey) {
  const store = new Map([['sd_worklog', '"old-log"'], ['sd_workdraft', '"old-draft"'], ['sd_workexport', '"old-export"']]);
  const c = ctx({
    localStorage: { getItem: k => store.has(k) ? store.get(k) : null, removeItem: k => store.delete(k),
      setItem(k, v) { if (k === failKey) throw Error('quota'); store.set(k, v); } },
    lsSet(k, v) { try { c.localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    S: { workLog: [{ id: 'wl_1', export_state: 'pending' }], workDraft: { id: 'wl_d' }, workExport: { pending: 0, lastError: '' } },
  });
  load(c, ['_saveWorkState', '_writeLocalBatch']);
  return { c, store };
}
t('a failure on the second key leaves all three at their previous values', () => {
  const { c, store } = workCtx('sd_workdraft');
  const ok = c._saveWorkState();
  assert(ok === false, 'reported success');
  assert(store.get('sd_worklog') === '"old-log"' && store.get('sd_workdraft') === '"old-draft"' && store.get('sd_workexport') === '"old-export"',
    JSON.stringify([...store]));
});
t('a healthy save writes all three and reports success', () => {
  const { c, store } = workCtx(null);
  assert(c._saveWorkState() === true && JSON.parse(store.get('sd_workexport')).pending === 1);
});

console.log('\nC11-T5 — leech remediation acknowledges');
function leechCtx() {
  const c = ctx({ isCardSuspended: c2 => !!c2.suspended });
  load(c, ['fsrsLapses', 'isLeechCard', '_leechLapses']);
  return c;
}
const card = (lapses, ack) => ({ fsrs: { lapses }, leechAckLapses: ack });
t('a rephrased leech is no longer a leech; history is kept', () => {
  const c = leechCtx();
  assert(c.isLeechCard(card(4)) === true);
  const acked = card(4, 4);
  assert(c.isLeechCard(acked) === false && acked.fsrs.lapses === 4);
});
t('four new lapses after the acknowledgement make it a leech again', () => {
  const c = leechCtx();
  assert(c.isLeechCard(card(7, 4)) === false && c.isLeechCard(card(8, 4)) === true);
});
t('an acknowledgement larger than the lapses (reset card) never goes negative', () => {
  const c = leechCtx();
  assert(c.isLeechCard(card(4, 9)) === false && c.isLeechCard(card(0)) === false);
});
t('rephrasing records the acknowledgement at the current lapse count', () => {
  const body = grab('rephraseLeechCard');
  assert(/leechAckLapses:\s*fsrsLapses\(c\)/.test(body), 'rephrase does not record leechAckLapses');
});
// Cycle 13 removed the write-only card.leech flag: leech status now derives only from _leechLapses.
t('rating stores no separate leech flag and never uses raw lapses', () => {
  const writes = /\.leech\s*=|[{,]\s*leech\s*:/;
  assert(!writes.test(grab('rateCard')) && !writes.test(grab('rephraseLeechCard')), 'a leech flag is written');
  assert(!/fsrsLapses\(updated\)\s*>=\s*4/.test(grab('rateCard')), 'rateCard uses raw lapses');
});

console.log('\nhonest-surfaces.test.js: ' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
