'use strict';
// Practice-book split view and drill typography (cycle gre-viewer-2026-10-30).
const assert = require('assert');
const vm = require('vm');
const {grab, SRC, uiActionSource} = require('./_grab');
let checks = 0;
const ok = (c, m) => { assert(c, m); checks++; };
const eq = (a, b, m) => { assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m); checks++; };

const store = {};
const ctx = {
  S: {}, lsGet: k => store[k], lsSet: (k, v) => { store[k] = v; }, render() {},
  esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  _fmtMMSS: () => '1:00', _mathNormalize: s => String(s), _quantConfidenceLabel: s => s,
  _quantAIPanel: () => '', _quantTopicHint: () => 'hint',
  document: { getElementById: () => null }, Date, Math, JSON,
};
vm.createContext(ctx);
vm.runInContext(uiActionSource(), ctx);
for (const n of ['_greBookTarget', '_greItemHeading', '_greBookHidden', 'renderGREBookPanel',
  '_quantAttrib', '_quantReference', '_greQuestionLink', 'renderQuantActive']) vm.runInContext(grab(n), ctx);
const run = js => vm.runInContext(js, ctx);

const ets = { id: 'ETS-GR0568-32', q: 'ETS form GR0568, question 32 — practice book PDF page 36 (Abstract Algebra: binary operations). Work it on paper from the PDF, then enter the letter A–E.',
  a: 'C', topic: 'Abstract Algebra', difficulty: 'Medium', tracks: ['gre', 'algebra'], companies: ['ETS GR0568'], source: 'ETS GR0568', reference: 'GR0568 p.36' };
const ets2 = { ...ets, id: 'ETS-GR0568-33', reference: 'GR0568 p.37' };
const authored = { id: 'GRE-HX-01', q: 'What is $\\int_0^1 x\\,dx$?', a: 'B', topic: 'Integration', difficulty: 'Hard', tracks: ['gre', 'calculus'] };
const quant = { id: 'Q1', q: '47 * 53', a: '2491', topic: 'Arithmetic' };
ctx.ets = ets; ctx.ets2 = ets2; ctx.authored = authored; ctx.quant = quant;

// Targets: only the two drill books, from the item's own pointer.
eq(run('_greBookTarget(ets)'), { form: 'GR0568', page: 36 }, 'ETS item → its form and page');
ok(run("_greBookTarget({id:'ETS-GR3768-01',reference:'GR3768 p.10'})") === null, 'reserved form never targeted');
ok(run("_greBookTarget({id:'ETS-GR1768-01',reference:'GR1768 p.10'})") === null, 'reserved twin never targeted');
ok(run('_greBookTarget(authored)') === null && run('_greBookTarget(quant)') === null, 'no book for authored or Quant items');
ok(run("_greBookTarget({id:'ETS-GR0568-01',reference:'no page'})") === null, 'malformed reference → no book');

// Panel: the question's own page only — no paging controls (red-team F2/F3), no reserved form.
let panel = run("renderGREBookPanel(ets, {form:'GR0568', page:36})");
ok(/GR0568 · page 36/.test(panel) && /data-page="36"/.test(panel), 'panel shows the question page');
ok(!/gre-book-prev|gre-book-next|greBookTurn/.test(panel), 'no page-turn controls (they only reached scratch paper and stole focus)');
ok(!/GR3768|GR1768|GR1268/.test(panel), 'panel never names a reserved form');
panel = run("renderGREBookPanel(ets2, {form:'GR0568', page:37})");
ok(/data-page="37"/.test(panel), 'the next question opens on its own page');

// Memory and stale failures (red-team F1/F4).
const draw = grab('drawGREBook');
ok(/GRE_BOOK_CACHE_MAX/.test(draw) && /var GRE_BOOK_CACHE_MAX = ([1-8]);/.test(SRC), 'page cache is capped at ≤ 8 pages');
ok(/split\(':'\)\.slice\(2\)/.test(draw), 'pages at other widths are evicted');
ok(/catch \(e\) \{\s*if \(tok !== _greBook\.token\) return;/.test(draw), 'a stale failure cannot overwrite a newer page');

// Headings: ETS pointers become a compact heading, not a serif paragraph of instructions.
eq(run('_greItemHeading(ets)').title, 'GR0568 · Question 32', 'heading title');
ok(/Abstract Algebra — binary operations/.test(run('_greItemHeading(ets)').sub), 'heading carries topic and subtopic');
ok(run('_greItemHeading(authored)') === null, 'authored items keep their full math text');

// Chips: each label once (ETS items carry the form as both firm and source).
const chips = run('_quantAttrib(ets)');
eq((chips.match(/ETS GR0568/g) || []).length, 1, 'form chip appears once');
ok(/qz-chip is-medium/.test(chips) && !/style="font-family/.test(chips), 'chips use classes, not inline type');

// Drill view: split only for ETS items with the panel shown.
const sess = it => ({ items: [it], idx: 0, stats: {}, answered: 0, correct: 0, streakCur: 0, mode: 'learn', startTime: Date.now(), maxItems: 0 });
ctx.S.greBookHidden = false; ctx.S.quant = sess(ets);
let html = run('renderQuantActive()');
ok(/class="qz-split"/.test(html) && /gre-book-canvas/.test(html), 'ETS item → split view with the book');
ok(/class="qz-q-plain"/.test(html) && !/class="math-rich qz-q"/.test(html), 'ETS prompt is a sans heading');
ok(!/font-size:9\.5px|font-size:10\.5px|font-size:12\.5px|border-radius:7px/.test(html), 'no ad-hoc label sizes or radius left in the drill');
ctx.S.greBookHidden = true;
html = run('renderQuantActive()');
ok(!/qz-split/.test(html) && /Show practice book/.test(html), 'hidden panel → single column with a show button');
ctx.S.greBookHidden = false; ctx.S.quant = sess(authored);
html = run('renderQuantActive()');
ok(!/qz-split/.test(html) && /class="math-rich qz-q"/.test(html), 'authored item → no book, serif math prompt');
ctx.S.quant = sess(quant);
html = run('renderQuantActive()');
ok(!/qz-split|qz-letters/.test(html) && /inputmode="decimal"/.test(html), 'Quant item unchanged in behaviour');

// Neither drill view carries inline type or a literal radius any more.
for (const fn of ['renderQuantActive', 'renderQuantSummary']) {
  const src = grab(fn);
  ok(!/font-size:\d|font:\s*\d|font-family:/.test(src), fn + ': no inline font sizes or families');
  ok(!/border-radius:\d/.test(src), fn + ': no literal border radius');
}

// Layout rules exist and stack on narrow windows.
ok(/\.qz-split\{display:grid;grid-template-columns:minmax\(0,430px\) minmax\(0,1fr\)/.test(SRC), 'split grid defined');
ok(/@media\(max-width:1000px\)\{\.qz-split\{grid-template-columns:1fr\}/.test(SRC), 'split stacks under 1000px');

console.log('gre-viewer.test.js: ' + checks + ' checks passed');
