'use strict';
// Hardening 2026-10-30 (docs/PRESSURE_TEST_2026-10-30.md): practice-history durability (P3, P9),
// bank wiring (P5, P8) and the GRE logs bridge (P4, P6). Each block reproduces a red-team demo.
const assert = require('assert');
const vm = require('vm');
const {grab} = require('./_grab');
let checks = 0;
const ok = (c, m) => { assert(c, m); checks++; };
const eq = (a, b, m) => { assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m); checks++; };

const store = {};
const posted = [];
const ctx = {
  S: { quantLog: [], quantItemStats: {}, quantBanks: [], quantFilters: {} },
  lsGet: k => (k in store ? JSON.parse(store[k]) : null),
  lsSet: (k, v) => { store[k] = JSON.stringify(v); return true; },
  toast: m => { ctx.lastToast = m; }, render() {}, recordStreak() {}, activityEnd() {},
  _normalizeCloze: s => String(s),
  fetch: async (url, opts) => {
    if (url === '/gre/exposure') { posted.push(JSON.parse(opts.body)); return { ok: true, status: 200 }; }
    return { ok: true, json: async () => ctx.nextBank };
  },
  Date, Math, JSON, Set, Promise, setTimeout,
};
vm.createContext(ctx);
for (const n of ['_trimQuantLog', '_mergeQuantLog', '_mergeItemStats', '_quantMergeFromStorage', '_greExposureRecords',
  '_greExposureQueue', '_greExposureFlush', '_greBackupPrefs', '_applyGREPrefs', 'saveQuantLog', 'logQuantSession',
  '_quantLogOnPageHide', '_quantItemKey', '_sameBankContent', 'importQuantProblemBank', '_failText', '_plainError', 'parseQuantBank',
  '_quantItemFromObject', '_quantList', '_quantRawEntryCount', 'saveQuantBanks', '_quantLogId', '_quantOutputDelta', '_isGREBank', '_isGRESession', 'resetQuantLog']) {
  vm.runInContext(grab(n), ctx);
}
vm.runInContext('var _greExposureBusy = false;', ctx);
const run = js => vm.runInContext(js, ctx);
const gre = (i, ts) => ({ id: 'qd_17618' + String(i).padStart(8, '0') + '_' + i, ts: ts || i, bank: 'GRE Mathematics · Pacing set · ETS practice', answered: 1, correct: 1 });
const qnt = (i, ts) => ({ id: 'qd_17619' + String(i).padStart(8, '0') + '_' + i, ts: ts || 10000 + i, bank: 'Quant Prep Problem Bank', answered: 1, correct: 1 });

(async () => {
  // P3a: 5 GRE sets then 300 Quant sets — every GRE set survives (red-team demo1 lost all 5).
  ctx.S.quantLog = [1, 2, 3, 4, 5].map(i => gre(i)).concat(Array.from({length: 300}, (_, i) => qnt(i)));
  ctx.S.quantLog = run('_trimQuantLog(S.quantLog)');
  eq(ctx.S.quantLog.filter(s => /^GRE/.test(s.bank)).length, 5, 'Quant use cannot evict GRE history');
  ctx.S.quantLog = Array.from({length: 305}, (_, i) => qnt(i));
  eq(run('_trimQuantLog(S.quantLog)').length, 300, 'each kind is still capped at 300');

  // P3b: window A saves a GRE set, window B (stale) saves a Quant set — both survive the merge.
  ctx.S.quantLog = [qnt(1)];
  run('_quantMergeFromStorage')({ key: 'sd_quantlog', newValue: JSON.stringify([gre(7)]) });
  eq(ctx.S.quantLog.map(s => s.id).sort(), [gre(7).id, qnt(1).id].sort(), 'another window\'s set is merged, not overwritten');
  ok(!run('_quantMergeFromStorage')({ key: 'sd_other', newValue: '[]' }), 'unrelated keys are ignored');
  ctx.S.quantItemStats = { 'id:A': { seen: 3, lastTs: 5 } };
  run('_quantMergeFromStorage')({ key: 'sd_quantitemstats', newValue: JSON.stringify({ 'id:A': { seen: 1, lastTs: 9 }, 'id:B': { seen: 2 } }) });
  eq([ctx.S.quantItemStats['id:A'].seen, ctx.S.quantItemStats['id:B'].seen], [3, 2], 'item memory keeps the larger count');

  // P3c: restoring an older backup keeps sets and item memory recorded since.
  const merged = run('_mergeQuantLog')([gre(1), gre(9)], [gre(1)]);
  eq(merged.map(s => s.id), [gre(1).id, gre(9).id], 'restore merges by id; newer set survives');
  ok(run('_mergeQuantLog')([{ ts: 3, bank: 'X' }], [{ ts: 3, bank: 'X' }]).length === 1, 'id-less legacy sets de-duplicate by ts+bank');

  // P3d + P4: a set open at page close is logged as partial, with item records and exposure export.
  ctx.S.quantLog = []; posted.length = 0;
  ctx.S.quant = { active: true, origin: 'gre', bankName: 'GRE Mathematics · Hard stretch · ETS practice', answered: 2, skipped: 1, correct: 1,
    startTime: Date.now() - 60000, scope: { topic: '' }, items: [],
    attempts: [ { idx: 0, id: 'ETS-GR0568-32', topic: 'Abstract Algebra', answer: 'C', correct: true, ms: 1000, confidence: 'sure' },
                { idx: 1, id: 'ETS-GR9768-05', topic: 'Limits', answer: 'B', correct: false, ms: 1000, confidence: 'unsure' },
                { idx: 2, id: 'GRE-HX-01', topic: 'Integration', skipped: true, ms: 500 } ] };
  run('_quantLogOnPageHide()');
  const entry = ctx.S.quantLog[ctx.S.quantLog.length - 1];
  ok(entry && entry.partial === true && ctx.S.quant.logged === true, 'mid-set close logs a partial set once');
  eq(entry.items.map(i => [i.id, i.answer, i.correct, i.skipped]), [['ETS-GR0568-32', 'C', true, false], ['ETS-GR9768-05', 'B', false, false], ['GRE-HX-01', '', false, true]], 'GRE sets keep item records');
  run('_quantLogOnPageHide()');
  eq(ctx.S.quantLog.length, 1, 'a second pagehide does not log again');
  await new Promise(r => setTimeout(r, 10));
  eq(posted.map(p => [p.form, p.items]), [['GR0568', [32]], ['GR9768', [5]]], 'exposure posted per form, authored items excluded');
  ok(posted.every(p => p.set_id === entry.id && /^\d{4}-\d{2}-\d{2}$/.test(p.date)), 'exposure carries the set id and a local date');
  eq(JSON.parse(store.sd_greexposurepending || '[]').length, 0, 'sent exposure leaves the retry queue');
  eq(run("_greExposureRecords({id:'qd_1_1', ts: 0, items:[{id:'ETS-GR3768-01'},{id:'ETS-GR0568-07'},{id:'ETS-GR0568-07'}]})").map(r => [r.form, r.items]),
     [['GR0568', [7]]], 'reserved forms never exported; duplicates collapse');

  // Audit A2: a log problem (409) keeps the record queued and warns; an invalid record (422) is dropped.
  const realFetch = ctx.fetch;
  ctx.lsSet('sd_greexposurepending', [{ set_id: 'qd_1761840000000_9', date: '2026-10-30', form: 'GR0568', items: [1] }]);
  ctx.fetch = async () => ({ ok: false, status: 409 }); ctx.lastToast = '';
  run('_greExposureFlush()'); await new Promise(r => setTimeout(r, 10));
  ok(JSON.parse(store.sd_greexposurepending).length === 1 && /stays queued/.test(ctx.lastToast), '409 keeps the record queued and says so');
  ctx.fetch = async () => ({ ok: false, status: 422 });
  run('_greExposureFlush()'); await new Promise(r => setTimeout(r, 10));
  ok(JSON.parse(store.sd_greexposurepending).length === 0, '422 (invalid record) is dropped');
  ctx.fetch = realFetch;

  // Audit F2: a GRE set started from the Quant card (origin 'quant') still records items and exposure.
  posted.length = 0;
  ctx.S.quant = { active: true, origin: 'quant', bankName: 'GRE Mathematics · ETS practice', answered: 2, skipped: 0, correct: 1, startTime: Date.now() - 1000,
    attempts: [ { id: 'ETS-GR9768-07', answer: 'A', correct: true }, { id: 'ETS-GR9768-08', answer: 'B', correct: false } ] };
  run('logQuantSession(S.quant)'); await new Promise(r => setTimeout(r, 10));
  ok(Array.isArray(ctx.S.quantLog[ctx.S.quantLog.length - 1].items) && posted.length === 1 && posted[0].form === 'GR9768', 'Quant-card GRE set reaches the bridge');
  // Audit F3: pagehide ends the session, so a restored page cannot lose the remainder.
  ctx.S.quant = { active: true, origin: 'gre', bankName: 'GRE Mathematics · Pacing set · ETS practice', answered: 1, skipped: 0, correct: 1, startTime: Date.now(), attempts: [ { id: 'ETS-GR0568-01', answer: 'A', correct: true } ] };
  vm.runInContext('var _quantTimer = null;', ctx);
  run('_quantLogOnPageHide()');
  ok(ctx.S.quant.active === false && ctx.S.quant.finished === true, 'pagehide ends the logged set');
  // Audit F8: a Quant reset sticks against another window's stale copy; GRE sets survive.
  ctx.confirm = () => true; ctx.saveQuantLog = () => {};
  ctx.S.quantLog = [qnt(1, 100), gre(2, 101)];
  run('resetQuantLog()');
  run('_quantMergeFromStorage')({ key: 'sd_quantlog', newValue: JSON.stringify([qnt(1, 100), gre(2, 101)]) });
  eq(ctx.S.quantLog.map(s => s.bank.slice(0, 3)), ['GRE'], 'reset Quant set is not pulled back from another window');
  ctx.lsSet('sd_quantlogresetat', 0);
  // Audit F11: same name/size/ids but a different answer is a different bank.
  ok(!run("_sameBankContent({name:'B',items:[{id:'a',a:'1'},{id:'b',a:'2'}]},{name:'B',items:[{id:'a',a:'1'},{id:'b',a:'3'}]})"), 'different content is not deduplicated');

  // P6 (decided: keep and document): GRE sets ride the Worklog output delta.
  const delta = run('_quantOutputDelta')([gre(3), qnt(4)], []);
  ok(delta.quant_session_ids.includes(gre(3).id) && delta.quant_session_ids.includes(qnt(4).id), 'GRE and Quant set ids both reach the Worklog record');

  // P9: GRE settings round-trip through a backup.
  ctx.lsSet('sd_greauthored', { on: true, ts: '2026-10-29T12:00:00Z' }); ctx.lsSet('sd_greexamdate', '2026-11-21'); ctx.lsSet('sd_grebookhidden', true);
  const prefs = run('_greBackupPrefs()');
  for (const k of Object.keys(store)) delete store[k];
  run('_applyGREPrefs')(prefs);
  eq([ctx.lsGet('sd_greauthored').on, ctx.lsGet('sd_greexamdate'), ctx.lsGet('sd_grebookhidden')], [true, '2026-11-21', true], 'opt-in record, exam date and panel setting restored');
  run('_applyGREPrefs')({ examDate: 'not-a-date', authored: 'yes' });
  eq(ctx.lsGet('sd_greexamdate'), '2026-11-21', 'malformed backup settings are ignored');
  ctx.lsSet('sd_greexamdate', '');
  const clearedPrefs = run('_greBackupPrefs()');
  eq(clearedPrefs.examDate, '', 'backup preserves explicitly cleared date');
  ctx.lsSet('sd_greexamdate', '2026-11-21'); ctx.S.greExamDate = '2026-11-21';
  run('_applyGREPrefs')(clearedPrefs);
  eq([ctx.lsGet('sd_greexamdate'), ctx.S.greExamDate], ['', ''], 'explicit cleared date overwrites existing profile and memory');

  // P5: the authored bank refuses to import without the GRE opt-in.
  ctx.S.quantBanks = []; ctx.lastToast = '';
  ctx.nextBank = { ok: true, name: 'gre_bank_authored.jsonl', path: '/x/gre_bank_authored.jsonl', text: '{"id":"GRE-HX-01","q":"q","a":"A","tracks":["gre"]}\n' };
  await run("importQuantProblemBank('x')");
  ok(ctx.S.quantBanks.length === 0 && /opt-in/.test(ctx.lastToast), 'authored import refused without opt-in');

  // P8: a second spelling of the same bank replaces the first instead of duplicating it.
  ctx.S.quantBanks = [{ id: 1, name: 'Quant Prep Problem Bank', sourcePath: '/legacy/problems.json', items: [{ id: 'a', q: '1', a: '1' }, { id: 'b', q: '2', a: '2' }, { id: 'c', q: '3', a: '3' }] }];
  ctx.nextBank = { ok: true, name: 'problems.json', path: '/real/problems.json', text: '[{"id":"a","q":"1","a":"1"},{"id":"b","q":"2","a":"2"},{"id":"c","q":"3","a":"3"}]' };
  await run("importQuantProblemBank('problems.json')");
  eq(ctx.S.quantBanks.map(b => b.sourcePath), ['/real/problems.json'], 'duplicate spelling collapses to one bank');

  console.log('hardening.test.js: ' + checks + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
