#!/usr/bin/env node
// Cycle 12 — presentation and the moving parts: what gets shown, chosen and called.
// T1 new cards are new, not due · T2 routing honours the chosen model · T3 prices stay
// prices · T4 light Markdown on study surfaces · T5 Focus session checks AI permission.
// Functions are EXTRACTED from studium.html at runtime (no copy/paste drift).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
function grab(name) {
  const re = new RegExp('\\n(?:async )?function ' + name + '\\s*\\(');
  const i = src.search(re);
  if (i < 0) throw new Error('Could not find function ' + name + ' in studium.html');
  const from = i + 1, rest = src.slice(from + 10);
  const nxt = rest.search(/\n(?:async )?function [A-Za-z_$]|\n\/\/ ═/);
  return src.slice(from, nxt < 0 ? src.length : from + 10 + nxt);
}
function tryGrab(ctx, name) { try { vm.runInContext(grab(name), ctx); return true; } catch (e) { return false; } }

let pass = 0, fail = 0;
function t(name, cond) { if (cond) pass++; else { fail++; console.log('  FAIL: ' + name); } }

// ── T1 — a new card is new, not due ─────────────────────────────────────────
const now = Date.now();
const fresh = () => ({ due: new Date(now).toISOString(), stability: 0, difficulty: 5, reps: 0, lapses: 0, state: 0 });
function deck() {
  const cards = [{ id: 1, topic: 'a', fsrs: fresh() }, { id: 2, topic: 'b', fsrs: fresh() },
    { id: 3, topic: 'a', fsrs: { due: new Date(now - 864e5).toISOString(), reps: 3, lapses: 0, state: 2 } }];
  for (let i = 4; i <= 30; i++) cards.push({ id: i, topic: 'c', fsrs: fresh() });
  return cards;
}
function queueCtx(cards, plan) {
  const ctx = { S: { cards, meta: { dailyNewCap: 5 } }, Date, _cardsForScope: () => cards,
    examSchedulePlan: () => plan || { days: null, cap: 5, cram: false } };
  vm.createContext(ctx);
  ['fsrsIsDue', '_interleaveByTopic', 'fsrsComputeTodayQueue'].forEach(n => vm.runInContext(grab(n), ctx));
  tryGrab(ctx, '_isReviewDue'); tryGrab(ctx, '_isNewCard'); tryGrab(ctx, '_newCardsIntroducedToday');
  return ctx;
}
{
  const q = queueCtx(deck()).fsrsComputeTodayQueue();
  t('T1 queue has no duplicate cards (was 35 entries, 30 unique)', new Set(q).size === q.length);
  t('T1 new cards respect the daily cap: 1 due + 5 new = 6 (was 35)', q.length === 6);
  t('T1 the overdue reviewed card comes first', q[0] === 3);
  const cram = queueCtx(deck(), { days: 2, cap: 11, cram: true }).fsrsComputeTodayQueue();
  t('T1 cram mode still sends only reviews when some are due', cram.length === 1 && cram[0] === 3);
  const onlyNew = queueCtx(deck().filter(c => c.id !== 3), { days: 2, cap: 11, cram: true }).fsrsComputeTodayQueue();
  t('T1 cram with nothing due still introduces capped new cards', onlyNew.length === 11);
}
function recCtx(cards) {
  const ctx = { S: { cards }, Date, _cardsForScope: () => cards, _sectionsForScope: () => [],
    examSchedulePlan: () => ({ days: null }), getScopedAnalyticsInsights: () => ({ weakTopics: [] }),
    hasKey: () => false, getActiveModel: () => ({ prov: 'anthropic' }), _aiAllowedForScope: () => false,
    _protectedStoreNames: () => [] };
  vm.createContext(ctx);
  ['fsrsIsDue', 'studyModeAvailable', 'recommendSession'].forEach(n => vm.runInContext(grab(n), ctx));
  tryGrab(ctx, '_isReviewDue'); tryGrab(ctx, '_isNewCard'); tryGrab(ctx, '_newCardsIntroducedToday'); tryGrab(ctx, '_newCapRemaining');
  return ctx;
}
{
  const r = recCtx(deck().filter(c => c.id !== 3)).recommendSession();
  t('T1 an all-new deck is not described as due for "another" attempt', r.id === 'review' && !/another/.test(r.reason));
  t('T1 an all-new deck says the cards have not been reviewed yet', /not been reviewed|no review recorded/i.test(r.reason));
  const one = recCtx([{ id: 9, fsrs: { due: new Date(now - 1000).toISOString(), reps: 2, lapses: 0, state: 2 } }]).recommendSession();
  t('T1 one due card reads "1 card", not "1 cards"', /\b1 card\b/.test(one.reason) && !/1 cards/.test(one.reason));
}
t('T1 no screen count treats a brand-new card as due', !/c\.fsrs && fsrsIsDue\(c\.fsrs\)/.test(src));

// ── T2 — routing honours the chosen model and never escalates cost ──────────
const mstart = src.indexOf('const MODELS = ['), mend = src.indexOf('];', mstart) + 2;
function routeCtx(cfg) {
  const ctx = { S: { cfg: Object.assign({ autoFallback: true, routingMode: 'hybrid' }, cfg) }, _deadModels: new Set() };
  vm.createContext(ctx);
  vm.runInContext(src.slice(mstart, mend).replace('const MODELS', 'var MODELS'), ctx);
  ['hasKeyValue', 'hasKey', 'getModel', 'getActiveModel', 'modelRole', 'getModelPriority', '_tierRank', '_fallbackCandidates', 'getModelTryList', 'isModelDead', '_routeNote', 'getPreferredModel']
    .forEach(n => tryGrab(ctx, n));
  return ctx;
}
const local = { openaiCompatibleBaseUrl: 'http://127.0.0.1:11434/v1', openaiCompatibleKey: 'x' };
{
  const b2 = routeCtx(Object.assign({ anthropicKey: '__saved__', activeModel: 'claude-sonnet-5' }, local));
  const l = b2.getModelTryList('generation');
  t('T2 hybrid generation tries the chosen model first (was gpt-oss-120b)', l[0] === 'claude-sonnet-5');
  t('T2 getPreferredModel returns the chosen model', b2.getPreferredModel('generation').id === 'claude-sonnet-5');

  const c = routeCtx({ anthropicKey: '__saved__', openaiKey: '__saved__', activeModel: 'gpt-6-luna' });
  const cl = c.getModelTryList('grading');
  t('T2 grading tries the chosen model first', cl[0] === 'gpt-6-luna');
  t('T2 a Fast model never falls back to a Powerful one (was …> claude-opus-5-5)', cl.indexOf('claude-opus-5-5') < 0);
  t('T2 a Fast model never falls back to a Balanced one', cl.indexOf('claude-sonnet-5') < 0 && cl.indexOf('gpt-6-sol') < 0);
  t('T2 same-tier fallback is available', cl.indexOf('claude-haiku-4-5-20251001') > 0);

  const d2 = routeCtx(Object.assign({ anthropicKey: '__saved__', activeModel: 'qwen3.5-32b', routingMode: 'quality' }, local));
  const dl = d2.getModelTryList('generation');
  t('T2 a local active model is tried first even in quality mode', dl[0] === 'qwen3.5-32b');
  t('T2 a local active model never falls back to a cloud provider', dl.every(id => /gpt-oss|gemma|qwen/.test(id)));

  const opus = routeCtx({ anthropicKey: '__saved__', googleKey: '__saved__', activeModel: 'claude-opus-5-5' });
  const ol = opus.getModelTryList('grading');
  t('T2 no Powerful or opt-in model is an automatic fallback', ol.slice(1).every(id => ['claude-fable-5-1', 'gemini-2.5-pro', 'gemini-3.1-pro-preview'].indexOf(id) < 0));
  t('T2 fallbacks prefer the same provider first', ol[1] === 'claude-sonnet-5');

  const off = routeCtx({ anthropicKey: '__saved__', activeModel: 'claude-sonnet-5', autoFallback: false });
  t('T2 fallback off → only the chosen model', off.getModelTryList('generation').join() === 'claude-sonnet-5');
}
t('T2 the fallback toast is not the unconditional "unavailable" claim', !/unavailable \\u2014 fell back to/.test(src));
t('T2 Settings shows the real fallback order', /fbOrder = getModelTryList\(/.test(src));
t('T2 auto-fallback help no longer claims generation is routed to local first', !/routes bulk generation/.test(src));
t('T2 no routing mode claims "No network calls"', !/No network calls/.test(src));
t('T2 noKeyWarn names every provider option', /function noKeyWarn[^]*?Google[^]*?local/i.test(grab('noKeyWarn')));

// ── T3 — dollar signs next to numbers stay dollars ─────────────────────────
// ── T4 — light Markdown on study surfaces ──────────────────────────────────
{
  const ctx = {}; vm.createContext(ctx);
  ['esc', '_mathNormalize'].forEach(n => vm.runInContext(grab(n), ctx));
  tryGrab(ctx, '_mdLite');
  const N = s => ctx._mathNormalize(s);
  const price = N('A call costs $5 and a put $10.');
  t('T3 "$5 … $10" leaves no bare $ for KaTeX to pair', !/(^|[^>])\$/.test(price.replace(/<span class="tex-literal">\$<\/span>/g, '')));
  t('T3 the prices still read as $5 and $10', price.replace(/<[^>]+>/g, '') === 'A call costs $5 and a put $10.');
  t('T3 $x_1$ is still math', N('see $x_1$ here') === 'see $x_1$ here');
  t('T3 $f:\\R\\to\\R$ is still math', N('Let $f:\\R\\to\\R$ be') === 'Let $f:\\R\\to\\R$ be');
  t('T3 display $$…$$ is still math', N('$$\\int_0^1 x\\,dx$$') === '$$\\int_0^1 x\\,dx$$');
  t('T3 "costs $3.50, i.e. $x$" keeps the math and the price', (() => { const o = N('costs $3.50, i.e. $x$'); return /\$x\$/.test(o) && /tex-literal">\$<\/span>3\.50/.test(o); })());

  t('T4 **bold** renders', N('**Key idea:** use the MGF.') === '<strong>Key idea:</strong> use the MGF.');
  t('T4 *italic* renders', N('be *continuous* here') === 'be <em>continuous</em> here');
  t('T4 asterisks inside math are untouched', N('$a*b*c$') === '$a*b*c$');
  t('T4 arithmetic 2*3*4 is untouched', N('compute 2*3*4 now') === 'compute 2*3*4 now');
  t('T4 HTML stays escaped under Markdown', N('**<script>x</script>**') === '<strong>&lt;script&gt;x&lt;/script&gt;</strong>');
  const list = N('Steps:\n- first\n- second');
  t('T4 bullet lines become list rows', (list.match(/class="md-li"/g) || []).length === 2 && list.indexOf('- first') < 0);
  const ol = N('1. one\n2. two');
  t('T4 numbered lines keep their numbers', /md-li[^>]*>[^<]*<span[^>]*>1\./.test(ol) && /2\./.test(ol));
  t('T4 inline code is still literal', N('`**x**`') === '<code>**x**</code>');
}
t('T4 the note reader routes through the shared pass', /math-rich[^\n]*_mathNormalize\(x\.content\)/.test(src));

// ── Audit pins (cycle 12 red-team, 2026-09-26) — each was demonstrated on the pre-fix tree ──
{
  const ctx = {}; vm.createContext(ctx);
  ['esc', '_mathNormalize'].forEach(n => vm.runInContext(grab(n), ctx));
  tryGrab(ctx, '_mdLite');
  const N = s => ctx._mathNormalize(s);
  const wrapped = N('non-unique --- $(1\\,2\\,3)=(1\\,3)(1\\,2)=\n(1\\,2)(1\\,3)$, and more.');
  t('RT1 inline math wrapped across one line break stays math', /\$\(1\\,2\\,3\)=\(1\\,3\)\(1\\,2\)=\n\(1\\,2\)\(1\\,3\)\$/.test(wrapped) && wrapped.indexOf('tex-literal') < 0);
  t('RT1 a blank line still ends inline math', N('a $x\n\ny$ b').indexOf('tex-literal') >= 0);
  const sim = N('$\\sim$3M people $\\div$ $\\sim$3 per household');
  t('RT2 $\\sim$3M: TeX followed by a digit is still math', (sim.match(/\$\\sim\$/g) || []).length === 2 && sim.indexOf('tex-literal') < 0);
  t('RT2 "$ 2$" with a leading space is still math (bank format)', N('area is $ 2$ units') === 'area is $ 2$ units');
  t('RT2 "$ f(x)=x^2 $" is still math', N('let $ f(x)=x^2 $ hold') === 'let $ f(x)=x^2 $ hold');
  t('RT2 the price case is still fixed', N('costs $5/$10 each').indexOf('$5/$10') < 0);
  t('RT7 x**2 + y**2 is not bold', N('x**2 + y**2 = 1') === 'x**2 + y**2 = 1');
  const url = N('\\url{https://a.com/**x**}');
  t('RT8 Markdown never rewrites inside a link', /href="https:\/\/a\.com\/\*\*x\*\*"/.test(url));
  t('RT8 a year at line start is not a numbered list item', N('2026. It was a year').indexOf('md-li') < 0);
}
{
  function routeRun(cfg, behave) {
    const toasts = [], calls = [];
    const ctx = { S: { cfg: Object.assign({ autoFallback: true, routingMode: 'hybrid', usage: {} }, cfg) }, _deadModels: new Set(),
      saveCfg: () => {}, toast: m => toasts.push(m), console: { warn: () => {} }, setTimeout: f => f() };
    vm.createContext(ctx);
    vm.runInContext(src.slice(mstart, mend).replace('const MODELS', 'var MODELS'), ctx);
    ['hasKeyValue', 'hasKey', 'getModel', 'getActiveModel', 'modelRole', 'getModelPriority', '_tierRank', '_fallbackCandidates', 'getModelTryList',
     'isModelDead', 'isFatal', 'shouldFallback', 'isRetryable', 'withRetry', 'callAI', '_routeNote'].forEach(n => tryGrab(ctx, n));
    const api = async (id) => { calls.push(id); const r = behave(id); if (r instanceof Error) throw r; return { text: 'ok', tok: 0 }; };
    Object.assign(ctx, { apiAnthropic: api, apiOpenAI: api, apiGoogle: api, apiOpenAICompatible: api });
    return { ctx, toasts, calls };
  }
  const keyless = routeRun({ openaiKey: '__saved__', activeModel: 'claude-sonnet-5' }, () => null);
  keyless.run = keyless.ctx.callAI('s', 'u', 10, 0, undefined, 'grading');
  const bad = routeRun({ openaiKey: '__saved__', activeModel: 'claude-sonnet-5' }, id => id === 'gpt-6-sol' ? new Error('HTTP 503 overloaded') : null);
  bad.run = bad.ctx.callAI('s', 'u', 10, 0, undefined, 'grading').catch(() => {});
  const failFirst = routeRun({ anthropicKey: '__saved__', activeModel: 'claude-sonnet-5' }, id => id === 'claude-sonnet-5' ? new Error('HTTP 529 overloaded') : null);
  failFirst.run = failFirst.ctx.callAI('s', 'u', 10, 0, undefined, 'grading').catch(() => {});
  module.exports.routePins = Promise.all([keyless.run, bad.run, failFirst.run]).then(() => {
    t('RT3 a keyless chosen model is not skipped silently', keyless.toasts.some(m => /Claude Sonnet 5/.test(m) && /no (API )?key/i.test(m)));
    t('RT4 the toast never blames a model that was not called', !bad.toasts.some(m => /Claude Sonnet 5 failed/.test(m)));
    t('RT4 a real failure of the chosen model is named with its own error', failFirst.toasts.some(m => /Claude Sonnet 5 failed \(HTTP 529/.test(m)));
  });
}
{
  async function deadSwitch(active, keys, dead) {
    const toasts = [];
    const ctx = { S: { cfg: Object.assign({ activeModel: active, autoFallback: true }, keys) }, _deadModels: new Set(), _liveModelIds: {},
      saveCfg: () => {}, toast: m => toasts.push(m), render: () => {} };
    vm.createContext(ctx);
    vm.runInContext(src.slice(mstart, mend).replace('const MODELS', 'var MODELS'), ctx);
    ['hasKeyValue', 'hasKey', 'getModel', 'getActiveModel', 'modelRole', '_tierRank', '_fallbackCandidates', 'validateModels'].forEach(n => tryGrab(ctx, n));
    ctx.fetch = async (url) => { const prov = url.split('/').pop(); return { ok: true, json: async () => ({ models: ctx.MODELS.filter(m => m.prov === prov && dead.indexOf(m.id) < 0).map(m => m.id) }) }; };
    await ctx.validateModels();
    return ctx.S.cfg.activeModel;
  }
  module.exports.deadPins = (async () => {
    const tierOf = id => (src.slice(mstart, mend).match(new RegExp("id:'" + id.replace(/\./g, '\\.') + "'[^}]*tier:'(\\w+)'")) || [])[1];
    const rank = { Free: 0, Fast: 1, Balanced: 2, Powerful: 3 };
    const a = await deadSwitch('claude-haiku-4-5-20251001', { anthropicKey: '__saved__' }, ['claude-haiku-4-5-20251001', 'claude-haiku-4-5']);
    t('RT5 a dead Fast model is never auto-switched to a dearer tier', rank[tierOf(a)] <= rank.Fast);
    const b = await deadSwitch('gpt-6-luna', { anthropicKey: '__saved__', openaiKey: '__saved__' }, ['gpt-6-luna']);
    t('RT5 dead GPT-6 Luna does not switch to Sonnet', b !== 'claude-sonnet-5' && rank[tierOf(b)] <= rank.Fast);
    const c = await deadSwitch('claude-sonnet-5', { anthropicKey: '__saved__' }, ['claude-sonnet-5', 'claude-haiku-4-5-20251001', 'claude-haiku-4-5']);
    t('RT5 no auto-switch to a Powerful model', c !== 'claude-opus-5-5');
  })();
}
{
  // RT6 — the new-card cap is daily: cards first rated today count against it.
  const today = new Date().toISOString();
  const cards = [];
  for (let i = 1; i <= 3; i++) cards.push({ id: 100 + i, topic: 'x', introducedAt: today, fsrs: { due: new Date(now + 864e5).toISOString(), reps: 1, lapses: 0, state: 2 } });
  for (let i = 1; i <= 10; i++) cards.push({ id: i, topic: 'x', fsrs: fresh() });
  const q = queueCtx(cards);
  const out = q.fsrsComputeTodayQueue();
  t('RT6 3 introduced today + cap 5 → only 2 more new cards', out.length === 2);
  t('RT6 rating a new card stamps introducedAt', /introducedAt/.test(grab('rateCard')));
}

// ── /code-review pins (2026-09-26) ──
{
  const today = new Date().toISOString(), cards = [];
  for (let i = 1; i <= 10; i++) cards.push({ id: 200 + i, introducedAt: today, fsrs: { due: new Date(now + 3 * 864e5).toISOString(), reps: 1, lapses: 0, state: 2 } });
  for (let i = 1; i <= 4; i++) cards.push({ id: i, fsrs: fresh() });
  const ctx = recCtx(cards); ctx.examSchedulePlan = () => ({ days: null, cap: 10 });
  const r = ctx.recommendSession();
  t('CR1 daily new-card allowance used up → no "Review cards" into an empty session', r.id !== 'review');
  t('CR1 review mode is unavailable when nothing is due and no new allowance remains', ctx.studyModeAvailable('review') === false);
  ctx.examSchedulePlan = () => ({ days: null, cap: 12 });
  t('CR1 with allowance left, new cards are offered again', ctx.recommendSession().id === 'review');
}
t('CR2 Settings warns when local-first fallbacks are set but the chosen model is cloud', /localFirstCloudWarn|keep notes on this machine/.test(src) && /cur === 'offline' && modelRole\(am\) !== 'local'/.test(src));
t('CR3 getPreferredModel does not announce a substitute before any request', !/toast\(/.test(grab('getPreferredModel')));
t('CR3 a route note never claims an answer before one arrived', !/answered by/.test(grab('_routeNote')) && /using/.test(grab('_routeNote')));
t('CR3 callAI skips a model already marked unavailable', /isModelDead\(model\)/.test(grab('callAI')));

// ── T5 — the Focus session checks AI permission first and says what it dropped ─
(async () => {
  function sessionCtx(aiOk, genFails) {
    let gen = 0;
    const ctx = {
      S: { docs: [{ name: 'd' }], todayQ: [], cfg: {} }, FOCUS_SIZES: { quick: 8, standard: 16, deep: 30 },
      fsrsComputeTodayQueue: () => ['c1', 'c2'], render: () => {}, hasKey: () => true, getActiveModel: () => ({ prov: 'anthropic' }),
      getScopedAnalyticsInsights: () => ({ weakTopics: [{ topic: 'x' }] }), _sectionsForScope: () => [{ id: 's' }],
      _aiAllowedForScope: () => aiOk, _generateWeakTopicQs: async () => { gen++; if (genFails) throw new Error('refused'); return [{ type: 'quiz', q: {} }]; },
      _todayBuildMixedQueue: (a, b) => a.concat(b), Date,
    };
    vm.createContext(ctx);
    vm.runInContext(grab('startTodaySession'), ctx);
    return { ctx, calls: () => gen };
  }
  const manual = sessionCtx(false, false); await manual.ctx.startTodaySession('quick');
  t('T5 manual-only scope: no question generation is attempted', manual.calls() === 0);
  t('T5 manual-only scope: the session says why there are no questions', /manual only|AI is off/i.test(manual.ctx.S.todayNotice || ''));
  const failed = sessionCtx(true, true); await failed.ctx.startTodaySession('quick');
  t('T5 a failed generation is reported, not swallowed', /not generated/i.test(failed.ctx.S.todayNotice || ''));
  t('T5 a failed generation still leaves the card session', failed.ctx.S.todayQ.length === 2);
  const ok = sessionCtx(true, false); await ok.ctx.startTodaySession('quick');
  t('T5 allowed scope: questions are mixed in as before, no notice', ok.calls() === 1 && ok.ctx.S.todayQ.length === 3 && !ok.ctx.S.todayNotice);
  t('T5 the notice is declared and rendered', /todayNotice\s*:/.test(src) && /S\.todayNotice/.test(grab('renderToday')));

  const keylessSession = sessionCtx(true, false); keylessSession.ctx.hasKey = () => false; await keylessSession.ctx.startTodaySession('quick');
  t('RT9 no key for the chosen model: the session says so instead of dropping questions silently', /no (API )?key/i.test(keylessSession.ctx.S.todayNotice || ''));
  await module.exports.routePins; await module.exports.deadPins;
  console.log('presentation.test.js: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
