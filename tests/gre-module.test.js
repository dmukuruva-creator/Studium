'use strict';
// GRE module (cycle gre-module-2026-10-29): bank routing, set composition, item caps,
// analytics separation, opt-in gating and the materials allowlist surface.
const assert = require('assert');
const vm = require('vm');
const {grab, uiActionSource} = require('./_grab');
let checks = 0;
const ok = (c, m) => { assert(c, m); checks++; };
const eq = (a, b, m) => { assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m); checks++; };

const mk = (id, topic, area, difficulty) => ({ id, q: id, a: 'C', topic, difficulty, tracks: ['gre', area] });
const ets = [];
const etsTopics = [['Integration', 'calculus'], ['Series', 'calculus'], ['Linear Algebra', 'algebra'], ['Abstract Algebra', 'algebra'],
  ['Real Analysis', 'additional'], ['Probability & Statistics', 'additional']];
etsTopics.forEach(([tp, ar], k) => { for (let i = 0; i < 4; i++) ets.push(mk(`ETS-GR0568-${k}${i}`, tp, ar, i === 0 ? 'Hard' : 'Medium')); });
const authored = [mk('GRE-HX-01', 'Integration', 'calculus', 'Hard'), mk('GRE-HX-09', 'Linear Algebra', 'algebra', 'Hard')];
const quantBank = { id: 1, name: 'Quant Prep Problem Bank', items: Array.from({length: 500}, (_, i) => ({ id: 'Q' + i, q: 'q' + i, a: '1', topic: 'Integration' })), sourcePath: '/x/problems.json' };
const greBank = { id: 2, name: 'GRE Mathematics · ETS practice', items: ets, sourcePath: '/x/06 Problem Bank/gre_bank.jsonl' };
const auBank = { id: 3, name: 'GRE Mathematics · authored (opt-in)', items: authored, sourcePath: '/x/06 Problem Bank/gre_bank_authored.jsonl' };

let started = null, toasts = [], store = {};
const ctx = {
  S: { quantBanks: [quantBank, greBank], quantItemStats: {}, quantLog: [], studyIntent: 'gre' },
  lsGet: k => store[k], lsSet: (k, v) => { store[k] = v; },
  toast: m => toasts.push(m), render() {}, confirm: () => true,
  esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  _startQuantSession: (bank, items, mode, sec, extra) => { started = { bank, items, mode, sec, extra }; },
  loadGREBank: async () => {}, importQuantProblemBank: async () => { ctx.S.quantBanks.push(auBank); },
  startQuantDrill: () => { throw new Error('quant drill must not start from the GRE module'); },
  Date, Math, JSON,
};
vm.createContext(ctx);
vm.runInContext(uiActionSource(), ctx);
for (const n of ['_isGREBank', '_quantItemKey', '_normalizeCloze', '_greEtsBank', '_greAuthoredBank', '_greAuthoredOptIn', '_greItems', '_greArea',
  '_greTopics', '_greExamDate', 'setGREExamDate', '_greDaysLeft', '_greGuidance', '_greFreshFirst', '_grePacingSample', 'startGREDrill',
  'greRepeat', '_quantPrimaryBank', 'startQuantWeakTopic', '_quantCapReached', 'toggleGREAuthored', 'renderGREHome', '_greHomeBanner',
  'studyModeDefinitions', '_isGRELogEntry', 'greLoadEtsBank', '_quantPickNext', 'resetQuantLog', 'renderGREProgress', '_greAnalytics', '_quantAnalytics', '_quantSkillScore', '_quantTrend', '_quantPriority']) {
  try { vm.runInContext(grab(n), ctx); } catch (e) { if (n !== '_normalizeCloze') throw e; }
}
for (const v of ['GRE_ETS_FILE', 'GRE_AUTHORED_FILE', 'GRE_DEFAULT_EXAM', 'GRE_AREA_ORDER', 'GRE_TOPIC_ORDER', 'GRE_MATERIALS', 'GRE_KINDS']) {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'studium.html'), 'utf8');
  const m = new RegExp('var ' + v + ' = ([\\s\\S]*?);\\n(?=var |function |async )').exec(src);
  ok(m, 'constant ' + v); vm.runInContext('var ' + v + ' = ' + m[1] + ';', ctx);
}
if (typeof ctx._normalizeCloze !== 'function') ctx._normalizeCloze = s => String(s);
const run = js => vm.runInContext(js, ctx);

(async () => {
  // Routing: Quant's primary bank is never the GRE bank, even when the GRE bank is larger.
  ctx.S.quantBanks = [ { ...quantBank, items: quantBank.items.slice(0, 10) }, greBank ];
  eq(run('_quantPrimaryBank()').name, 'Quant Prep Problem Bank', 'Quant must not pick the GRE bank');
  ctx.S.quantBanks = [quantBank, greBank];
  // Inside the GRE mode, a topic repair stays in GRE items even though the Quant bank is larger.
  started = null; run("startQuantWeakTopic('Integration')"); await new Promise(r => setTimeout(r, 0));
  ok(started && started.extra.origin === 'gre', 'GRE weak-topic repair runs as a GRE session');
  ok(started.items.every(it => it.tracks.includes('gre')), 'no Quant items in a GRE repair');
  ok(started.items.every(it => it.topic === 'Integration'), 'repair is scoped to its topic');
  eq(started.extra.maxItems, Math.min(6, started.items.length), 'repair cap = min(6, items on the topic)');
  ok(started.items.length === 4 && started.extra.maxItems === 4, 'a 4-item topic gives a 4-item set (no recycling)');
  eq([started.mode, started.sec], ['timed', 900], 'repair is a 15-minute timed set');

  // Hard stretch: only Hard items, ETS only while the opt-in is off.
  await run("startGREDrill('hard')");
  ok(started.items.length === 6 && started.items.every(it => it.difficulty === 'Hard' && /^ETS-/.test(it.id)), 'hard = ETS Hard items only');
  // Pacing: 10 items at 5 / 2 / 2 (+1), from the 50/25/25 split.
  await run("startGREDrill('pacing')");
  const areas = started.items.map(it => it.tracks[1]);
  eq(started.items.length, 10, 'pacing set has 10 items');
  ok(areas.filter(a => a === 'calculus').length === 5, 'half the pacing set is calculus');
  ok(areas.filter(a => a === 'algebra').length >= 2 && areas.filter(a => a === 'additional').length >= 2, 'algebra and additional each ≥ 2');
  // Over many draws the odd slot must land in both Algebra and Additional (50/25/25 on average), never only one.
  const extraTo = { algebra: 0, additional: 0 };
  for (let k = 0; k < 60; k++) {
    const s = run('_grePacingSample(_greItems(), 10)').map(it => it.tracks[1]);
    ok(s.filter(a => a === 'calculus').length === 5 && s.length === 10, 'each draw is 10 with 5 calculus');
    extraTo[s.filter(a => a === 'algebra').length === 3 ? 'algebra' : 'additional']++;
  }
  ok(extraTo.algebra > 0 && extraTo.additional > 0, 'odd slot is not fixed to one area: ' + JSON.stringify(extraTo));
  eq([started.sec, started.extra.maxItems], [1560, 10], '26 minutes, capped at 10');
  // Repair without a topic refuses rather than drilling everything.
  started = null; toasts = []; await run("startGREDrill('repair',{topic:''})");
  ok(started === null && toasts.length === 1, 'repair needs a topic');
  // greRepeat replays the last launcher.
  await run("startGREDrill('learn',{topic:'Series'})"); started = null; await run('greRepeat()');
  ok(started && started.mode === 'learn' && started.items.every(it => it.topic === 'Series'), 'greRepeat replays the last set');

  // Authored items: absent until the explicit opt-in, then included.
  ok(!run('_greItems()').some(it => /^GRE-HX/.test(it.id)), 'authored items excluded by default');
  await run('toggleGREAuthored(true)');
  ok(store.sd_greauthored && store.sd_greauthored.on === true && store.sd_greauthored.ts, 'opt-in is recorded with a timestamp');
  ok(run('_greItems()').some(it => /^GRE-HX/.test(it.id)), 'authored items included after opt-in');
  await run('toggleGREAuthored(false)');
  ok(!run('_greItems()').some(it => /^GRE-HX/.test(it.id)), 'opt-out removes them again');
  ctx.confirm = () => false; await run('toggleGREAuthored(true)');
  ok(store.sd_greauthored.on === false, 'declining the §4 confirmation leaves the opt-in off');

  // Item cap.
  ok(run('_quantCapReached({maxItems:10,answered:9,skipped:1})'), 'cap reached at answered + skipped');
  ok(!run('_quantCapReached({maxItems:0,answered:99})'), 'no cap when maxItems is unset (Quant sessions)');

  // Countdown and guidance.
  store.sd_greexamdate = undefined; ctx.S.greExamDate = undefined;
  eq(run('_greExamDate()'), '', 'no invented default exam date');
  eq(run('_greDaysLeft()'), null, 'no countdown until a date is set');
  run("setGREExamDate('2026-10-31')");
  eq(run("_greDaysLeft('2026-10-29T15:00:00')"), 2, 'two days before');
  eq(run("_greDaysLeft('2026-10-31T23:00:00')"), 0, 'exam day');
  ok(/Taper/.test(run('_greGuidance(1)')) && /No new practice/.test(run('_greGuidance(0)')), 'day-aware guidance');
  run("setGREExamDate('not-a-date')"); eq(run('_greExamDate()'), '2026-10-31', 'invalid dates are ignored');

  // Mode and materials surface.
  ok(run('studyModeDefinitions()').some(d => d[0] === 'gre'), 'GRE is a Study mode');
  const home = run('renderGREHome()');
  ['start', 'reference', 'notes', 'protocol', 'scoring', 'attempts', 'GR9768', 'GR0568'].forEach(n => ok(home.includes('name=' + n + '"'), 'material ' + n));
  ok(!/name=GR(3768|1768|1268)/.test(home), 'reserved forms never linked');
  ok(!/startQuantDrill/.test(home), 'GRE home never starts a Quant drill');

  // Red-team F1: a topic with fewer items than the cap gives a shorter set, never repeats.
  ctx.S.quantBanks = [quantBank, { ...greBank, items: ets.concat([mk('ETS-GR9768-17', 'Numerical Analysis', 'additional', 'Medium')]) }];
  await run("startGREDrill('repair',{topic:'Numerical Analysis'})");
  eq([started.items.length, started.extra.maxItems], [1, 1], 'one-item topic → one-item set');
  await run("startGREDrill('learn')");
  eq(started.extra.maxItems, started.items.length, 'untimed learn ends after each item once');
  ctx.S.quantBanks = [quantBank, greBank];
  // Red-team F2: GRE sets walk their prepared (freshest-first) order.
  ok(started.extra.ordered === true, 'GRE sets are ordered');
  eq(run('_quantPickNext({ordered:true, idx:0, items:[1,2,3,4], stats:{1:{sessionSeen:1}}})'), 2, 'ordered pick skips seen, keeps order');
  // Red-team F4: with only the GRE bank loaded, Quant has no primary bank.
  ctx.S.quantBanks = [greBank]; ok(run('_quantPrimaryBank()') === null, 'Quant never falls back to the GRE bank'); ctx.S.quantBanks = [quantBank, greBank];
  // Red-team F7: impossible dates are refused.
  run("setGREExamDate('2026-02-30')"); eq(run('_greExamDate()'), '2026-10-31', 'impossible date refused');
  run("setGREExamDate('2026-11-07')"); eq(run('_greExamDate()'), '2026-11-07', 'real date accepted'); run("setGREExamDate('2026-10-31')");
  // Red-team F7: a failed authored import leaves the opt-in off.
  ctx.S.quantBanks = [quantBank, greBank]; ctx.confirm = () => true;
  const realImport = ctx.importQuantProblemBank; ctx.importQuantProblemBank = async () => {};
  await run('toggleGREAuthored(true)'); ok(store.sd_greauthored.on === false, 'failed import → opt-in off'); ctx.importQuantProblemBank = realImport;

  // Analytics separation: GRE progress sees only GRE sets; Quant analytics never see them.
  ctx.S.quantLog = [
    { ts: Date.now(), bank: 'GRE Mathematics · Pacing set · ETS practice', answered: 4, correct: 1, byTopic: { 'Real Analysis': { seen: 4, correct: 1 } } },
    { ts: Date.now(), bank: 'Quant Prep Problem Bank', answered: 5, correct: 5, byTopic: { 'Probability': { seen: 5, correct: 5 } } },
  ];
  eq(run('_greAnalytics()').topics.map(r => r.topic), ['Real Analysis'], 'GRE analytics = GRE sets only');
  eq(run('_quantAnalytics()').topics.map(r => r.topic), ['Probability'], 'Quant analytics exclude GRE sets');
  ok(/Repair first/.test(run('renderGREProgress()')) && /1 set/.test(run('renderGREProgress()')), 'progress card renders GRE history');

  // Red-team F3: Quant's reset keeps GRE history.
  ctx.saveQuantLog = () => {}; ctx.confirm = () => true;
  run('resetQuantLog()');
  eq(ctx.S.quantLog.map(s => s.bank), ['GRE Mathematics · Pacing set · ETS practice'], 'Quant reset keeps GRE sets');

  // Log separation: GRE sets are recognised by bank name.
  ok(run("_isGRELogEntry({bank:'GRE Mathematics · Pacing set · ETS practice'})") && !run("_isGRELogEntry({bank:'Quant Prep Problem Bank'})"), 'log entries separate');

  console.log('gre-module.test.js: ' + checks + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
