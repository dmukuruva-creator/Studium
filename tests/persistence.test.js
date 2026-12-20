#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

function block(from, to) {
  const start = SRC.indexOf(from);
  const end = SRC.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error('Could not extract persistence block');
  return SRC.slice(start, end);
}

const storage = new Map();
const localStorage = {
  getItem: key => storage.has(key) ? storage.get(key) : null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
};
const context = {
  console,
  localStorage,
  structuredClone,
  setTimeout,
  clearTimeout,
  toast: function () {},
  S: { docs: [], cards: [], cmap: null, hist: [] },
};
vm.createContext(context);
vm.runInContext(block('function lsGet(', 'const KEYCHAIN_FIELDS'), context);

function fakeDb(initial, options) {
  const live = new Map(Object.entries(initial || {}));
  const trace = [];
  let txNumber = 0;
  return {
    live,
    trace,
    transaction(store) {
      txNumber++;
      const thisTx = txNumber;
      const staged = new Map(live);
      const requests = [];
      const tx = {
        error: null,
        aborted: false,
        objectStore() {
          return {
            clear() {
              const req = {};
              requests.push(req);
              staged.clear();
              return req;
            },
            put(item) {
              const req = { error: null };
              requests.push(req);
              staged.set(String(item.id == null ? item.name : item.id), structuredClone(item));
              return req;
            },
            add(item) { return this.put(item); },
          };
        },
        abort() {
          if (tx.aborted) return;
          tx.aborted = true;
          tx.error = tx.error || new Error('injected abort');
          setTimeout(() => { if (tx.onabort) tx.onabort(); }, 0);
        },
      };
      trace.push('start-' + thisTx);
      setTimeout(() => {
        if (options && options.failTransaction === thisTx) {
          const req = requests[requests.length - 1];
          req.error = new Error('injected request failure');
          tx.error = req.error;
          if (req.onerror) req.onerror();
          return;
        }
        if (tx.aborted) return;
        live.clear();
        staged.forEach((value, key) => live.set(key, value));
        trace.push('commit-' + thisTx);
        if (tx.oncomplete) tx.oncomplete();
      }, options && options.delayFor ? options.delayFor(thisTx) : 0);
      return tx;
    },
  };
}

let passed = 0;
let failed = 0;
function ok(name, condition, detail) {
  if (condition) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (detail ? '\n         ' + detail : '')); }
}

(async function () {
  console.log('\nAtomic replacement');
  const aborting = fakeDb({ old: { id: 'old', value: 1 } }, { failTransaction: 1 });
  context._db = aborting;
  let rejected = false;
  try { await context._dbReplaceAll('cards', [{ id: 'new', value: 2 }]); }
  catch (error) { rejected = /injected/.test(error.message); }
  ok('request/transaction failure rejects', rejected);
  ok('aborted replace preserves the complete prior snapshot',
    aborting.live.size === 1 && aborting.live.get('old').value === 1 && !aborting.live.has('new'),
    JSON.stringify([...aborting.live.entries()]));

  console.log('\nSerialized snapshots');
  context._idbWriteQueues = {};
  const queued = fakeDb({}, { delayFor: n => n === 1 ? 30 : 0 });
  context._db = queued;
  const first = context._idbSaveDocs([{ name: 'first', value: 1 }]);
  const second = context._idbSaveDocs([{ name: 'second', value: 2 }]);
  await Promise.all([first, second]);
  ok('the second transaction starts only after the first commits',
    queued.trace.join(',') === 'start-1,commit-1,start-2,commit-2', queued.trace.join(','));
  ok('the newest snapshot is durable',
    queued.live.size === 1 && queued.live.get('second').value === 2, JSON.stringify([...queued.live.entries()]));

  console.log('\nFallback marker');
  storage.clear();
  context._idbWriteQueues = {};
  context._db = fakeDb({ old: { name: 'old' } }, { failTransaction: 1 });
  const result = await context._saveWithFallback('docs', 'sd_docs', [{ name: 'latest' }], context._idbSaveDocs);
  ok('failed IndexedDB save uses local fallback', result.ok && result.backend === 'localStorage');
  ok('fallback state is marked for the next load', context._idbFallbackActive('docs') === true);
  ok('fallback contains the attempted latest snapshot', JSON.parse(storage.get('sd_docs'))[0].name === 'latest');

  console.log('\nReview-event isolation');
  context.S = { cards: [{ id: 'c1', fsrs: { reps: 1 } }], todayActive: false };
  let cardSaved = false, rendered = false;
  context.fsrsLib = () => ({
    Rating: { Again: 1, Hard: 2, Good: 3, Easy: 4 },
    createEmptyCard: () => ({}), generatorParameters: () => ({}),
    fsrs: () => ({ next: () => ({ card: { reps: 2, lapses: 0, state: 2 } }) }),
  });
  context.fsrsLapses = () => 0;
  context._leechLapses = () => 0;
  context._isNewCard = (c) => !c.fsrs || !c.fsrs.reps;
  context._dbAddReview = async () => { throw new Error('review store unavailable'); };
  context.saveCards = async () => { cardSaved = true; return { ok: true }; };
  context.saveCardRow = async (card) => { cardSaved = !!card && card.id === 'c1' && card.fsrs.reps === 2; return { ok: true }; };
  context.recordStreak = () => {};
  context.render = () => { rendered = true; };
  vm.runInContext(require('./_grab').cardTaskSource(), context);
  vm.runInContext(block('async function rateCard(', 'async function rephraseLeechCard('), context);
  await context.rateCard('c1', 3);
  ok('review-store failure does not block the primary card save', cardSaved);
  ok('review-store failure does not interrupt the rating flow', rendered && context.S.cards[0].fsrs.reps === 2);

  // C21-T5: a rating writes one row, not the whole store.
  console.log('\nSingle-card save');
  vm.runInContext(block('function saveCardRow(', '\n}\n') + '\n}', context);
  let fullSaves = 0;
  context.saveCards = async () => { fullSaves++; return { ok: true, backend: 'full' }; };
  context._idbWriteQueues = {};
  context._idbUnavailable = {};
  storage.clear();
  context._db = fakeDb({ a: { id: 'a', v: 1 }, b: { id: 'b', v: 1 } });
  const row = await context.saveCardRow({ id: 'a', v: 2 });
  ok('a rated card is written as one row', row.ok && row.backend === 'indexedDB' && fullSaves === 0, JSON.stringify(row));
  ok('the other cards are untouched (no clear)', context._db.live.get('a').v === 2 && context._db.live.get('b').v === 1,
    JSON.stringify([...context._db.live.entries()]));
  context._db = fakeDb({ a: { id: 'a', v: 1 } }, { failTransaction: 1 });
  await context.saveCardRow({ id: 'a', v: 3 });
  ok('a failed row write falls back to the full save', fullSaves === 1);
  context._db = fakeDb({ a: { id: 'a', v: 1 } });
  storage.set('sd_idb_fallback_cards', 'true');
  await context.saveCardRow({ id: 'a', v: 4 });
  ok('localStorage fallback mode always does the full save', fullSaves === 2 && context._db.live.get('a').v === 1);
  storage.clear();
  context._idbUnavailable = { cards: 'read' };
  await context.saveCardRow({ id: 'a', v: 5 });
  ok('a protected store goes through the full save (which refuses)', fullSaves === 3 && context._db.live.get('a').v === 1);
  context._idbUnavailable = {};

  console.log('\npersistence.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(function (error) {
  console.error(error);
  process.exit(1);
});
