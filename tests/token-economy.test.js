#!/usr/bin/env node
'use strict';
// C17 — token economy. Each test maps to a "fails if" line in .cycle/cycles/cycle-17/PLAN.md.
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const { grab } = require('./_grab');
const html = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const CONSTS = html.slice(html.indexOf('var ROTATE_AT_TOKENS'), html.indexOf('function _estTokens'))
  + html.slice(html.indexOf('var VAGUE_PATTERNS'), html.indexOf('function _anchorNamedIn'));
const HELPERS = ['_estTokens', '_hashText', '_bankKey', '_splitVolatile', '_flatUser', '_anthropicUserContent', '_rotationPick',
  '_bankEntry', '_bankEligible', '_bankAvailable', '_bankTake', '_bankMarkServed', '_bankSectionFor', '_bankAdd', '_bankOldestIndex',
  '_bankTrimTotal', '_batchPlan', '_anthropicUsage', '_openaiUsage', '_googleUsage', '_logUsage', '_logStream', '_usageToday',
  '_capCheck', '_economyModel', 'getModelTryList', 'genQuiz', '_generateBankQuestions', '_anchorNamedIn', '_vagueReasons', '_questionProvenance',
  '_bankFind', '_bankRetire', '_bankRecordOutcome', '_retiredExamples', '_bankShortfall', '_qbankSanitize',
  '_qidOf', '_qRetired', '_qretiredSanitize', '_syncUsageLog', '_reserveUsage', '_settleUsage'];
const DAY = 864e5, NOW = Date.UTC(2026, 8, 27, 12);

function sec(doc, id, title, words, allowed) {
  return { doc, id, title, path: title, content: (title + ' ').repeat(words), _allowed: allowed !== false };
}
function fixture(extra) {
  const store = {};
  const MODELS = [
    { id: 'claude-sonnet-5', prov: 'anthropic', name: 'Claude Sonnet 5', tier: 'Balanced' },
    { id: 'claude-haiku-4-5-20251001', prov: 'anthropic', name: 'Claude Haiku 4.5', tier: 'Fast' },
    { id: 'claude-fable-5-1', prov: 'anthropic', name: 'Claude Fable 5.1', tier: 'Fast', optIn: true },
    { id: 'gpt-6-sol', prov: 'openai', name: 'GPT-6 Sol', tier: 'Balanced' },
    { id: 'gpt-6-luna', prov: 'openai', name: 'GPT-6 Luna', tier: 'Fast' },
    { id: 'qwen3.5-32b', prov: 'openai-compatible', name: 'Qwen', tier: 'Free' },
  ];
  const c = Object.assign({
    S: { qbank: {}, qretired: {}, usageLog: [], cfg: { activeModel: 'claude-sonnet-5', genEconomy: true, dailyTokenCap: 0, autoFallback: false } },
    MODELS, store, Date, Math, JSON, Number, String, Object, Array, Error,
    lsSet: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
    lsGet: (k) => (store[k] === undefined ? null : JSON.parse(JSON.stringify(store[k]))),
    _aiDenied: () => false, _scopeInfo: () => ({ docNames: [] }), hasKey: () => true, isModelDead: () => false,
    getActiveModel: () => MODELS.find((m) => m.id === c.S.cfg.activeModel),
    _docAiAllowed: (doc) => !/manual/.test(doc),
    contextText: (t) => t,
  }, extra || {});
  vm.createContext(c);
  vm.runInContext(CONSTS, c);
  HELPERS.forEach((n) => vm.runInContext(grab(n), c));
  return c;
}
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

// ── T3: request shape ──
test('T3 volatile tail is sent after the notes, and only the notes carry cache_control', () => {
  const c = fixture();
  const blocks = c._anthropicUserContent('NOTES' + c.VOLATILE_MARK + 'Generate exactly 5 questions.');
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].text, 'NOTES'); assert.deepEqual(blocks[0].cache_control, { type: 'ephemeral' });
  assert.equal(blocks[1].text, 'Generate exactly 5 questions.'); assert.equal(blocks[1].cache_control, undefined);
  assert.equal(c._flatUser('NOTES' + c.VOLATILE_MARK + 'TAIL'), 'NOTES\n\nTAIL');
});
test('T3 a message without the marker is byte-identical to the pre-C17 request', () => {
  const c = fixture();
  assert.equal(JSON.stringify(c._anthropicUserContent('plain')), JSON.stringify([{ type: 'text', text: 'plain', cache_control: { type: 'ephemeral' } }]));
  assert.equal(c._flatUser('plain'), 'plain');
});
test('T3 the system prompt is stable: count, hints and flagged examples live in the volatile tail', () => {
  const src = grab('_generateBankQuestions');
  const sysDef = src.slice(src.indexOf('var sys ='), src.indexOf('var user ='));
  assert.doesNotMatch(sysDef, /weakHint|coverageHint|topicConstraint|avoidHint|o\.need|count/);
  assert.match(src, /contextText\(o\.text\)\s*\+ VOLATILE_MARK \+ 'Generate exactly ' \+ o\.need \+ ' questions\.' \+ weakHint \+ coverageHint \+ topicConstraint \+ avoidHint/);
  assert.match(grab('genQuiz'), /text: plan\.text, need: plan\.need, maxOut: plan\.maxOut/);
});
test('T3 usage normalisers keep provider-reported cache fields', () => {
  const c = fixture();
  assert.deepEqual(JSON.parse(JSON.stringify(c._anthropicUsage({ input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 4000, cache_creation_input_tokens: 10 }))), { in: 100, out: 50, cacheRead: 4000, cacheWrite: 10 });
  assert.deepEqual(JSON.parse(JSON.stringify(c._openaiUsage({ prompt_tokens: 5000, completion_tokens: 70, prompt_tokens_details: { cached_tokens: 4096 } }))), { in: 904, out: 70, cacheRead: 4096, cacheWrite: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(c._googleUsage({ promptTokenCount: 3000, candidatesTokenCount: 40, cachedContentTokenCount: 2048 }))), { in: 952, out: 40, cacheRead: 2048, cacheWrite: 0 });
});
test('T3 every provider response path reports usage; streamed calls are logged as estimates', () => {
  ['apiAnthropic', 'apiOpenAI', 'apiGoogle', 'apiOpenAICompatible'].forEach((n) => assert.match(grab(n), /usage: _(anthropic|openai|google)Usage\(/, n));
  assert.match(grab('callAI'), /_settleUsage\(mid, task, result\.usage/);
  const g = grab('streamGenerate'), r = grab('streamGrade');
  assert.equal((g.match(/_logStream\(model\.id, _streamTask/g) || []).length, 2);
  assert.equal((r.match(/_logStream\(model\.id, _streamTask/g) || []).length, 2);
  const c = fixture(); c._logStream('m', 'grading', 'abcd', 'efgh', 'xxxxxxxx');
  assert.equal(c.S.usageLog[0].est, true); assert.equal(c.S.usageLog[0].out, 2);
});

// ── T1: rotation ──
test('T1 a batch never exceeds its token budget (unless one section alone does)', () => {
  const c = fixture();
  const secs = Array.from({ length: 12 }, (_, i) => sec('math.md', 's' + i, 'S' + i, 400 + i * 50));
  const pick = c._rotationPick(secs, { budget: 6000 });
  const used = pick.reduce((n, s) => n + c._estTokens(s.content) + 20, 0);
  assert.ok(pick.length >= 1 && used <= 6000, used);
  const huge = [sec('m.md', 'h', 'Huge', 9000)];
  assert.equal(c._rotationPick(huge, { budget: 6000 }).length, 1, 'a single oversize section still yields a batch');
});
test('T1 priority: least-quizzed first, then weak, then due cards, then least recently served', () => {
  const c = fixture();
  const a = sec('d', 'a', 'A', 10), b = sec('d', 'b', 'B', 10), d = sec('d', 'd', 'D', 10), e = sec('d', 'e', 'E', 10);
  const cov = { a: 3, b: 0, d: 0, e: 0 };
  const order = c._rotationPick([a, b, d, e], { budget: 100000, coverage: (s) => cov[s.id], weak: { d: true }, due: (s) => (s.id === 'e' ? 5 : 0), served: () => 0 });
  assert.deepEqual(order.map((s) => s.id), ['d', 'e', 'b', 'a']);
});
test('T1 repeated batches rotate through every section instead of repeating the same ones', () => {
  const c = fixture();
  const secs = Array.from({ length: 10 }, (_, i) => sec('math.md', 's' + i, 'S' + i, 900));
  const cov = {}, seen = new Set();
  for (let batch = 0; batch < 10 && seen.size < secs.length; batch++) {
    c._rotationPick(secs, { budget: 6000, coverage: (s) => cov[s.id] || 0 }).forEach((s) => { seen.add(s.id); cov[s.id] = (cov[s.id] || 0) + 1; });
  }
  assert.equal(seen.size, 10);
});
test('T1 manual-only sections never enter a batch; small scopes are not rotated', () => {
  const c = fixture();
  const secs = [sec('math.md', 'a', 'A', 8000), sec('manual-phil.md', 'p', 'P', 8000), sec('math.md', 'b', 'B', 8000)];
  const big = { text: secs.map((s) => s.content).join('\n'), sections: secs };
  // P is the most urgent section by every rotation signal, so only the permission filter keeps it out.
  const plan = c._batchPlan(big, 5, NOW, { rotation: { budget: 6000, coverage: (s) => (s.id === 'p' ? 0 : 9), weak: { p: true }, due: (s) => (s.id === 'p' ? 9 : 0) } });
  assert.ok(plan.rotated);
  assert.ok(plan.totalSections === 2, 'manual-only sections are not even candidates');
  assert.ok(plan.sections.every((s) => s.doc !== 'manual-phil.md'));
  assert.doesNotMatch(plan.text, /P P P/);
  const small = { text: 'short', sections: [sec('math.md', 'x', 'X', 30)] };
  assert.equal(c._batchPlan(small, 5, NOW).rotated, false);
});
test('T5 the on-screen estimate is computed from exactly the text that is sent', () => {
  const c = fixture();
  const secs = Array.from({ length: 6 }, (_, i) => sec('math.md', 's' + i, 'S' + i, 2500));
  const plan = c._batchPlan({ text: secs.map((s) => s.content).join(''), sections: secs }, 6, NOW, { rotation: { budget: 6000 } });
  assert.equal(plan.estIn, c._estTokens(plan.text) + 700);
  assert.match(grab('genQuiz'), /text: plan\.text, need: plan\.need, maxOut: plan\.maxOut/, 'genQuiz sends exactly the planned text and ceiling');
  assert.match(grab('_generateBankQuestions'), /contextText\(o\.text\)/); assert.match(grab('_generateBankQuestions'), /max: o\.maxOut/);
});

test('T1 on equal priority, batches interleave documents instead of draining one course first', () => {
  const c = fixture();
  const secs = ['m', 'p', 'e'].flatMap((d) => [0, 1, 2].map((i) => sec(d + '.md', d + i, d + i, 10)));
  assert.deepEqual(c._rotationPick(secs, { budget: 100000 }).slice(0, 3).map((s) => s.doc), ['m.md', 'p.md', 'e.md']);
});

// ── T2: bank ──
test('T2 generated questions are banked under their section, deduplicated and capped', () => {
  const c = fixture();
  const s1 = sec('math.md', 'a', 'Groups', 50), s2 = sec('math.md', 'b', 'Rings', 50);
  c._bankAdd([{ question: 'Define a group', answer: 'x', sourceSection: 'Groups', sourceDoc: 'math.md' },
    { question: 'define a GROUP ', answer: 'dup', sourceSection: 'Groups', sourceDoc: 'math.md' },
    { question: 'Define a ring', answer: 'y', sourceSection: 'Rings' }], [s1, s2], NOW);
  assert.equal(c.S.qbank['math.md|a'].items.length, 1); assert.equal(c.S.qbank['math.md|b'].items.length, 1);
  const many = Array.from({ length: 40 }, (_, i) => ({ question: 'Q' + i, answer: 'a', sourceSection: 'Groups' }));
  c._bankAdd(many, [s1, s2], NOW);
  assert.equal(c.S.qbank['math.md|a'].items.length, c.BANK_PER_SECTION);
});
test('T2 a fully banked batch makes no provider call', async () => {
  let calls = 0;
  const s1 = sec('math.md', 'a', 'Groups', 50);
  const c = fixture(gqStubs(() => { calls++; return []; }, s1));
  c._bankAdd([1, 2, 3, 4].map((i) => ({ question: 'Q' + i, answer: 'a', sourceSection: 'Groups' })), [s1], NOW - 10 * DAY);
  await c.genQuiz();
  assert.equal(calls, 0);
  assert.equal(c.S.queue.length, 3); assert.equal(c.S.lastBatch.fromBank, 3); assert.equal(c.S.lastBatch.generated, 0);
});
test('T2 an empty bank calls once, for the shortfall only, via the economy task, then banks the result', async () => {
  let seen = null;
  const s1 = sec('math.md', 'a', 'Groups', 50);
  const c = fixture(gqStubs((opts) => { seen = opts; return [{ question: 'New1', answer: 'a', sourceSection: 'Groups' }, { question: 'New2', answer: 'b', sourceSection: 'Groups' }]; }, s1));
  c._bankAdd([{ question: 'Old', answer: 'a', sourceSection: 'Groups' }], [s1], NOW - 10 * DAY);
  await c.genQuiz();
  assert.equal(seen.task, 'question-gen');
  assert.match(seen.user, /Generate exactly 2 questions\./);
  assert.ok(seen.user.indexOf(c.VOLATILE_MARK) > seen.user.indexOf('Study material'));
  assert.equal(c.S.queue.length, 3);
  assert.equal(c.S.qbank['math.md|a'].items.length, 3);
  assert.ok(c.S.qbank['math.md|a'].items.every((it) => it.servedAt > 0), 'everything shown is marked served');
});
test('T2 spacing: a question shown today is not re-served until 3 days later', () => {
  const c = fixture();
  const s1 = sec('math.md', 'a', 'Groups', 50);
  const refs = c._bankAdd([{ question: 'Q', answer: 'a', sourceSection: 'Groups' }], [s1], NOW);
  c._bankMarkServed(refs, NOW);
  assert.equal(c._bankTake([s1], 5, NOW + 2 * DAY).length, 0);
  assert.equal(c._bankTake([s1], 5, NOW + 3 * DAY).length, 1);
});
test('T2 editing a section invalidates its bank (no stale question is served)', () => {
  const c = fixture();
  const s1 = sec('math.md', 'a', 'Groups', 50);
  c._bankAdd([{ question: 'Q', answer: 'a', sourceSection: 'Groups' }], [s1], NOW);
  const edited = Object.assign({}, s1, { content: s1.content + ' now with a corrected definition' });
  assert.equal(c._bankTake([edited], 5, NOW).length, 0);
  assert.equal(c._bankAvailable(edited, NOW), 0);
});
test('T2 the bank is a cache: excluded from backups', () => {
  const fields = html.slice(html.indexOf('var BACKUP_ARRAY_FIELDS'), html.indexOf('function _isPlainObject'));
  assert.doesNotMatch(fields, /qbank|usageLog/);
});

test('audit S2: a damaged stored bank loads as clean entries only and never crashes', () => {
  const c = fixture(); vm.runInContext(grab('_qbankSanitize'), c);
  const good = { hash: 'h', items: [{ qid: 'q1', q: { question: 'Q', answer: 'A' }, addedAt: 1, servedAt: 0 }] };
  const clean = c._qbankSanitize({ ok: good, noItems: { hash: 'h' }, badItems: { hash: 'h', items: [null, { qid: 3 }, { qid: 'x', q: {} }] }, nul: null });
  assert.deepEqual(Object.keys(clean), ['ok']);
  assert.deepEqual(JSON.parse(JSON.stringify(c._qbankSanitize([1, 2]))), {});
  assert.match(html, /S\.qbank\s*= _qbankSanitize\(lsGet\('sd_qbank'\)\);/);
});
test('audit S1: vision OCR checks the cap before sending and logs real usage', () => {
  const src = grab('_visionOcrPages');
  assert.ok(src.indexOf('_reserveUsage(') > 0 && src.indexOf('_reserveUsage(') < src.indexOf("fetch('/proxy/"));
  assert.match(src, /_settleUsage\(model\.id, 'vision', _anthropicUsage\(d\.usage\)/);
  assert.match(src, /_settleUsage\(model\.id, 'vision', _openaiUsage\(d2\.usage\)/);
});
test('audit: every /proxy request site is metered (cap before send)', () => {
  const sites = ['apiAnthropic', 'apiOpenAI', 'apiGoogle', 'apiOpenAICompatible'];
  // the api* functions are only reached through callAI, which checks the cap first
  const refs = html.split(/\n/).filter((l) => /\bapi(Anthropic|OpenAI|Google|OpenAICompatible)\(/.test(l) && !/^(async )?function /.test(l.trim()));
  refs.forEach((l) => assert.match(l, /return api|model\.prov ===|else result = await api/, 'api* called outside callAI: ' + l.trim().slice(0, 80)));
  const proxyFns = ['streamGenerate', 'streamGrade', '_visionOcrPages'].concat(sites);
  const count = (html.match(/fetch\('\/proxy\//g) || []).length;
  const covered = proxyFns.reduce((n, f) => n + (grab(f).match(/fetch\('\/proxy\//g) || []).length, 0);
  assert.equal(covered, count, 'a /proxy fetch exists outside the metered functions');
});

// ── Rework R1–R5: anchored questions, vagueness gate, feedback loop, prepared banks ──
test('R3 vague questions are recognised; anchored or specific ones pass', () => {
  const c = fixture();
  ['Prove this theorem using cosets.', 'State the proposition above.', 'What does equation (3) imply?', 'According to the notes, what is a social fact?',
    'Prove the theorem.', 'Explain the following definition in your own words.'].forEach((q) => assert.ok(c._vagueReasons({ question: q }).length, q));
  ['State the definition of a normal subgroup.', "State Lagrange's theorem and prove it using cosets.", 'Prove the theorem of Lagrange for finite groups.',
    "Explain Durkheim's concept of a social fact.", 'Define a Hilbert space.'].forEach((q) => assert.deepEqual(Array.from(c._vagueReasons({ question: q })), [], q));
  assert.deepEqual(Array.from(c._vagueReasons({ question: 'Prove this theorem: every subgroup of a cyclic group is cyclic (Proposition 4.3).', anchor: 'Proposition 4.3' })), [], 'the anchor named in the question clears it');
  assert.ok(c._vagueReasons({ question: 'Prove this theorem.', anchor: 'Theorem' }).length, 'a generic anchor word does not count as naming it');
});
test('R3 vague questions are discarded before banking and never served', async () => {
  const s1 = sec('math.md', 'a', 'Groups', 50);
  const c = fixture(gqStubs(() => [{ question: 'Prove this theorem.', answer: 'x', sourceSection: 'Groups' }, { question: 'Define a group.', answer: 'y', sourceSection: 'Groups', anchor: 'Definition 1.1' }], s1));
  await c.genQuiz();
  assert.equal(c.S.queue.length, 1); assert.equal(c.S.queue[0].question, 'Define a group.');
  assert.equal(c.S.lastBatch.discarded, 1);
  assert.deepEqual(c.S.qbank['math.md|a'].items.map((i) => i.q.question), ['Define a group.']);
  assert.equal(c.S.qbank['math.md|a'].items[0].q.anchor, 'Definition 1.1');
});
test('R2 the stable prompt demands self-contained, anchored questions', () => {
  const src = grab('_generateBankQuestions');
  assert.match(src, /Every question must be self-contained: name what it tests exactly as the notes name it/);
  assert.match(src, /"anchor" field/); assert.match(src, /\['hint','topic','sourceSection','sourceDoc','anchor'\]/);
  assert.match(html, /anchor: \{ type: 'string' \}/);
});
test('R1 provenance shows course · section path · anchor', () => {
  const c = fixture({ _docCourse: (d) => (d === 'math.md' ? { name: 'MATH 71' } : null), _sectionForSource: () => ({ path: 'Groups / Cosets' }) });
  assert.deepEqual(Array.from(c._questionProvenance({ sourceDoc: 'math.md', sourceSection: 'Cosets', anchor: 'Theorem 3.2 (Lagrange)' })), ['MATH 71', 'Groups / Cosets', 'Theorem 3.2 (Lagrange)']);
  assert.match(grab('renderQuiz'), /_questionProvenance\(q\)/);
  assert.match(grab('renderQuiz'), /flagQ\(\\'vague\\'\)/); assert.match(grab('renderQuiz'), /flagQ\(\\'wrong\\'\)/);
});
test('R4 a flagged question is retired for good and quoted to the next generation as a pattern to avoid', async () => {
  const s1 = sec('math.md', 'a', 'Groups', 50);
  let seenUser = '';
  const c = fixture(gqStubs((o) => { seenUser = o.user; return [{ question: 'Define a coset.', answer: 'a', sourceSection: 'Groups' }]; }, s1));
  const refs = c._bankAdd([{ question: 'What does this lemma say?', answer: 'x', sourceSection: 'Groups' }], [s1], NOW - 10 * DAY);
  c._bankRetire(refs[0].key, refs[0].qid, 'vague', NOW);
  assert.equal(c._bankTake([s1], 5, NOW).length, 0, 'retired questions are never served');
  await c.genQuiz();
  assert.match(seenUser.split(c.VOLATILE_MARK)[1], /flagged these earlier questions[^]*\(vague\) What does this lemma say\?/);
  c._bankAdd([{ question: 'What does this lemma say?', answer: 'x', sourceSection: 'Groups' }], [s1], NOW);
  assert.ok(c._bankFind(refs[0].key, refs[0].qid).retired, 're-generating the same text does not revive it');
  assert.match(grab('flagQ'), /_bankRetire\(q\.bankKey \|\| '', _qidOf\(q\), reason/);
});
test('R4 answers update per-question seen/correct counts', () => {
  const c = fixture(); const s1 = sec('math.md', 'a', 'Groups', 50);
  const r = c._bankAdd([{ question: 'Q', answer: 'a', sourceSection: 'Groups' }], [s1], NOW)[0];
  c._bankRecordOutcome(r.key, r.qid, 3); c._bankRecordOutcome(r.key, r.qid, 0);
  const it = c._bankFind(r.key, r.qid); assert.equal(it.seen, 2); assert.equal(it.correct, 1);
  assert.match(grab('_recordQuizAttempt'), /_bankRecordOutcome\(q\.bankKey, q\.bankQid, result\.score\)/);
});
test('R4 eviction removes retired questions before live ones', () => {
  const c = fixture(); const s1 = sec('math.md', 'a', 'Groups', 50);
  const refs = c._bankAdd(Array.from({ length: 24 }, (_, i) => ({ question: 'Q' + i, answer: 'a', sourceSection: 'Groups' })), [s1], NOW);
  c._bankRetire(refs[10].key, refs[10].qid, 'wrong', NOW);
  c._bankAdd([{ question: 'Q-new', answer: 'a', sourceSection: 'Groups' }], [s1], NOW + 1);
  assert.equal(c._bankFind(refs[10].key, refs[10].qid), undefined, 'the retired one was evicted');
  assert.ok(c._bankFind(refs[0].key, refs[0].qid), 'older live questions stay');
});
test('R5 prepare bank targets only sections short of 6, asks first, stops at the call limit and on an empty result', () => {
  const c = fixture(); const s1 = sec('math.md', 'a', 'A', 50), s2 = sec('math.md', 'b', 'B', 50);
  c._bankAdd(Array.from({ length: 6 }, (_, i) => ({ question: 'A' + i, answer: 'a', sourceSection: 'A' })), [s1, s2], NOW - 10 * DAY);
  assert.deepEqual(c._bankShortfall([s1, s2], NOW).map((x) => [x.s.id, x.need]), [['b', 6]]);
  const src = grab('prepareBank');
  assert.ok(src.indexOf('confirm(') < src.indexOf('_generateBankQuestions('), 'asks before spending');
  assert.match(src, /for \(var i = 0; i < PREPARE_MAX_CALLS; i\+\+\)/);
  assert.match(src, /if \(!got\.fresh\.length\) break;/);
  assert.match(src, /_docAiAllowed\(s\.doc\)/, 'manual-only sections are never prepared');
});

// ── T4: economy ──
test('T4 economy picks the Fast tier of the same provider, never opt-in, never cross-provider', () => {
  const c = fixture();
  assert.equal(c._economyModel().id, 'claude-haiku-4-5-20251001');
  c.S.cfg.activeModel = 'gpt-6-sol'; assert.equal(c._economyModel().id, 'gpt-6-luna');
  c.hasKey = (p) => p !== 'openai'; assert.equal(c._economyModel().id, 'gpt-6-sol', 'no key for the fast tier: keep the selected model, do not jump provider');
});
test('T4 a local model stays local; the Selected setting disables economy', () => {
  const c = fixture();
  c.S.cfg.activeModel = 'qwen3.5-32b'; assert.equal(c._economyModel().id, 'qwen3.5-32b');
  c.S.cfg.activeModel = 'claude-sonnet-5'; c.S.cfg.genEconomy = false; assert.equal(c._economyModel().id, 'claude-sonnet-5');
});
test('T4 only question generation is re-routed; grading keeps the selected model first', () => {
  const c = fixture();
  assert.equal(c.getModelTryList('question-gen')[0], 'claude-haiku-4-5-20251001');
  assert.equal(c.getModelTryList('grading')[0], 'claude-sonnet-5');
  assert.equal(c.getModelTryList('generation')[0], 'claude-sonnet-5');
  ['_generateBankQuestions', 'genCards', 'genCloze', '_generateWeakTopicQs'].forEach((n) => assert.match(grab(n), /task: 'question-gen'/, n));
  assert.doesNotMatch(grab('streamGrade'), /question-gen/);
});

// ── T5: cap ──
test('T5 the daily cap refuses before anything is sent, and counts every token kind', () => {
  const c = fixture();
  c.S.cfg.dailyTokenCap = 1000;
  c._logUsage('m', 'x', { in: 400, out: 100, cacheRead: 300, cacheWrite: 100 }, false);
  assert.doesNotThrow(() => c._capCheck());
  c._logUsage('m', 'x', { in: 100 }, false);
  assert.throws(() => c._capCheck(), (e) => e.capReached && /Nothing was sent/.test(e.message));
  c.S.cfg.dailyTokenCap = 0; assert.doesNotThrow(() => c._capCheck(), 'cap 0 = off');
});
test('T5 callAI and both streaming paths check the cap before any request', () => {
  const call = grab('callAI'); assert.ok(call.indexOf('_reserveUsage(') > 0 && call.indexOf('_reserveUsage(') < call.indexOf('apiAnthropic('));
  const gen = grab('streamGenerate'); assert.ok(gen.indexOf('_reserveUsage(') > 0 && gen.indexOf('_reserveUsage(') < gen.indexOf('fetch('));
  const gr = grab('streamGrade'); assert.ok(gr.indexOf('_reserveUsage(') > 0 && gr.indexOf('_reserveUsage(') < gr.indexOf('fetch('));
});
test('T5 yesterday does not count against today; the ledger is bounded', () => {
  const c = fixture();
  c.S.usageLog = [{ ts: Date.now() - 2 * DAY, in: 999999, out: 0, cacheRead: 0, cacheWrite: 0 }];
  assert.equal(c._usageToday().total, 0);
  for (let i = 0; i < 520; i++) c._logUsage('m', 'x', { in: 1 }, false);
  assert.equal(c.S.usageLog.length, 520); // retain every current-day row
});

// ── C18: cycle-17 acceptance blockers (docs/PLAN_WEEKLY_FLOW_AND_NAVIGATION.md §2) ──
test('C18-T1 an explicit sourceDoc never falls back to another document', () => {
  const c = fixture(); const a = sec('Course A', 'a', 'Definitions', 20), b = sec('Course B', 'b', 'Definitions', 20);
  assert.equal(c._bankSectionFor({ sourceDoc: 'Course C', sourceSection: 'Definitions' }, [a, b]), null);
  assert.equal(c._bankSectionFor({ sourceDoc: 'Course C', sourceSection: 'Definitions' }, [a]), null, 'even a one-section batch');
  assert.equal(c._bankSectionFor({ sourceDoc: 'Course B', sourceSection: 'Definitions' }, [a, b]).id, 'b');
});
test('C18-T1 a missing sourceDoc with an ambiguous title is quarantined, not guessed', () => {
  const c = fixture(); const a = sec('Course A', 'a', 'Definitions', 20), b = sec('Course B', 'b', 'Definitions', 20), u = sec('Course A', 'u', 'Units', 20);
  assert.equal(c._bankSectionFor({ sourceSection: 'Definitions' }, [a, b]), null);
  assert.equal(c._bankSectionFor({ sourceSection: 'Units' }, [a, b, u]).id, 'u', 'a unique title is fine');
  assert.equal(c._bankSectionFor({ sourceSection: 'Nowhere' }, [a, b]), null);
  assert.equal(c._bankSectionFor({ sourceSection: 'Nowhere' }, [a]), null, 'a singleton cannot override an explicit conflicting title');
});
test('C18-T1 a sourceSectionId outside this batch is not trusted', () => {
  const c = fixture(); const a = sec('Course A', 'a', 'Definitions', 20), b = sec('Course B', 'b', 'Definitions', 20);
  assert.equal(c._bankSectionFor({ sourceDoc: 'Course A', sourceSectionId: 'a', sourceSection: 'x' }, [a, b]), null);
  assert.equal(c._bankSectionFor({ sourceDoc: 'Course A', sourceSectionId: 'zzz', sourceSection: 'Definitions' }, [a, b]), null);
  assert.equal(c._bankSectionFor({ sourceDoc: 'Course A', sourceSectionId: 'b', sourceSection: 'Definitions' }, [a, b]), null, 'id and doc disagree');
});
test('C18-T1 quarantined questions are still shown, marked unverified, and counted', async () => {
  const a = sec('Course A', 'a', 'Definitions', 50);
  const c = fixture(gqStubs(() => [
    { question: 'Define a group homomorphism.', answer: 'x', sourceSection: 'Definitions', sourceDoc: 'Course A' },
    { question: 'Define a ring homomorphism.', answer: 'y', sourceSection: 'Definitions', sourceDoc: 'Course Z' }], a));
  await c.genQuiz();
  assert.equal(c.S.queue.length, 2);
  const bad = c.S.queue.find((q) => /ring/.test(q.question));
  assert.ok(!bad.bankKey && bad.sourceUnverified === true);
  assert.equal(c.S.lastBatch.unattributed, 1);
  assert.equal(Object.values(c.S.qbank).reduce((n, e) => n + e.items.length, 0), 1);
  assert.ok(c._questionProvenance(bad).indexOf('source unverified') >= 0);
});
test('C18-T2 a retired question stays retired after eviction and re-generation', () => {
  const c = fixture(); const s1 = sec('math.md', 'a', 'Groups', 50);
  const q = { question: 'Retired synthetic question', answer: 'a', sourceSection: 'Groups' };
  const ref = c._bankAdd([q], [s1], NOW)[0];
  c._bankRetire(ref.key, ref.qid, 'wrong', NOW, q.question);
  for (let i = 0; i < 30; i++) c._bankAdd([{ question: 'Other ' + i, answer: 'a', sourceSection: 'Groups' }], [s1], NOW + 1 + i);
  assert.equal(c._bankFind(ref.key, ref.qid), undefined, 'evicted from the bank');
  const again = c._bankAdd([q], [s1], NOW + 100);
  assert.equal(again.length, 0, 'not re-admitted');
  assert.equal(c._bankFind(ref.key, ref.qid), undefined);
  assert.ok(c._qRetired(ref.qid));
});
test('C18-T2 retirement survives clearing the bank and a reload, and feeds the avoid-list', () => {
  const c = fixture(); const s1 = sec('math.md', 'a', 'Groups', 50);
  const q = { question: 'What does this lemma say?', answer: 'x', sourceSection: 'Groups' };
  const ref = c._bankAdd([q], [s1], NOW)[0];
  c._bankRetire(ref.key, ref.qid, 'vague', NOW, q.question);
  c.S.qbank = {};
  assert.equal(c._retiredExamples([s1], 3)[0].question, q.question, 'avoid-list outlives the bank');
  c.lsSet('sd_qretired', c.S.qretired);
  const reloaded = c._qretiredSanitize(c.lsGet('sd_qretired'));
  assert.ok(reloaded[ref.qid] && reloaded[ref.qid].reason === 'vague');
  assert.deepEqual(JSON.parse(JSON.stringify(c._qretiredSanitize({ x: null, y: { reason: 1 }, z: [] }))), {});
  assert.match(html, /S\.qretired\s*= _qretiredSanitize\(lsGet\('sd_qretired'\)\);/);
  assert.doesNotMatch(grab('clearQbank'), /qretired/);
});
test('C18-T2 flagging an unbanked question still records the decision', () => {
  const src = grab('flagQ');
  assert.match(src, /_bankRetire\(q\.bankKey \|\| '', _qidOf\(q\), reason, Date\.now\(\), q\.question\)/);
  assert.match(src, /saveQretired\(\)/);
});
test('C18-T2 retirements are in backups and merged on restore, never dropped', () => {
  assert.match(grab('_makeBackupData'), /qretired: Object\.assign/);
  assert.match(grab('_normalizeBackupData'), /qretired: data\.qretired === undefined \? null : _qretiredSanitize\(data\.qretired\)/);
  assert.match(html, /var qretiredMerged = Object\.assign\(\{\}, data\.qretired/);
  assert.match(html, /'sd_qretired'/);
});
test('C18-T3 the cap counts the upcoming call: one token left refuses a real call', () => {
  const c = fixture(); c.S.cfg.dailyTokenCap = 1000;
  c._logUsage('m', 'x', { in: 999 }, false);
  assert.throws(() => c._capCheck(Date.now(), 500), (e) => e.capReached && /would pass/.test(e.message));
  assert.doesNotThrow(() => c._capCheck(Date.now(), 1));
  c._logUsage('m', 'x', { in: 1 }, false);
  assert.throws(() => c._capCheck(Date.now(), 0), (e) => e.capReached && /reached/.test(e.message));
});
test('C18-T3 every call site passes its estimate', () => {
  assert.match(grab('callAI'), /await _reserveUsage\(/);
  assert.match(grab('streamGenerate'), /await _reserveUsage\(/);
  assert.match(grab('streamGrade'), /await _reserveUsage\(/);
  assert.match(grab('_visionOcrPages'), /await _reserveUsage\(/);
});
test('C18-T3 a second tab is counted, and one tab never erases another\'s rows', () => {
  const c = fixture(); c.S.cfg.dailyTokenCap = 1000;
  c._logUsage('m', 'tab1', { in: 100 }, false);
  // Another tab appends directly to storage; this tab's memory is stale.
  const stored = c.lsGet('sd_usagelog'); stored.push({ ts: Date.now(), model: 'm', task: 'tab2', in: 850, out: 0, cacheRead: 0, cacheWrite: 0, est: false }); c.lsSet('sd_usagelog', stored);
  assert.throws(() => c._capCheck(Date.now(), 100), (e) => e.capReached, 'the other tab\'s 850 tokens count');
  c._logUsage('m', 'tab1', { in: 1 }, false);
  assert.deepEqual(c.lsGet('sd_usagelog').map((r) => r.task), ['tab1', 'tab2', 'tab1']);
});
test('C18-T2 a decision restored from backup excludes a bank copy that was never marked', () => {
  const c = fixture(); const s1 = sec('math.md', 'a', 'Groups', 50);
  const ref = c._bankAdd([{ question: 'Restored decision', answer: 'a', sourceSection: 'Groups' }], [s1], NOW - 10 * DAY)[0];
  c.S.qretired[ref.qid] = { reason: 'wrong', question: 'Restored decision', key: ref.key, at: NOW };
  assert.equal(c._bankTake([s1], 5, NOW).length, 0);
  assert.equal(c._bankAvailable(s1, NOW), 0);
});
test('C18-T2 a regenerated retired question is not shown in the new set', async () => {
  const a = sec('math.md', 'a', 'Groups', 50);
  const c = fixture(gqStubs(() => [{ question: 'Flagged before', answer: 'x', sourceSection: 'Groups' }, { question: 'Fresh one', answer: 'y', sourceSection: 'Groups' }], a));
  c.S.qretired[c._qidOf({ question: 'Flagged before' })] = { reason: 'vague', question: 'Flagged before', key: '', at: NOW };
  await c.genQuiz();
  assert.deepEqual(c.S.queue.map((q) => q.question), ['Fresh one']);
});
test('C18-T3 logging appends to storage even when this tab never re-read it', () => {
  const c = fixture();
  c._logUsage('m', 'tab1', { in: 1 }, false);
  const stored = c.lsGet('sd_usagelog'); stored.push({ ts: Date.now(), model: 'm', task: 'tab2', in: 5, out: 0, cacheRead: 0, cacheWrite: 0, est: false }); c.lsSet('sd_usagelog', stored);
  c._logUsage('m', 'tab1', { in: 1 }, false);
  assert.deepEqual(c.lsGet('sd_usagelog').map((r) => r.task), ['tab1', 'tab2', 'tab1']);
});
test('C18-T3 Settings states the contract honestly', () => {
  const src = grab('_tokenEconomySettings');
  assert.match(src, /estimate/); assert.doesNotMatch(src, /nothing is sent/i);
});
// C20-T5: the icon sidebar (and its model dot) became text navigation; the active-model
// indicator now lives only in the top bar, still a labelled, focusable button.
test('C18-T4 the active-model indicator is a labelled, focusable button', () => {
  const src = grab('rebuildTopbar');
  assert.doesNotMatch(src, /<div title="Active: /);
  // C25-T4: the indicator became the status line; it is still a labelled button to Settings.
  assert.match(src, /<button type="button" class="tb-model" title="' \+ esc\(status\.detail\) \+ ' Open Settings to change it\." aria-label="' \+ esc\(status\.text \+ '\. ' \+ status\.detail\) \+ ' Open Settings\."/);
});

function gqStubs(onGenerate, section) {
  const ctx = { label: 'MATH 71', text: section.content, sections: [section] };
  return {
    S: { docs: [{ name: 'math.md' }], qbank: {}, qretired: {}, usageLog: [], queue: [], cfg: { activeModel: 'claude-sonnet-5', genEconomy: true, dailyTokenCap: 0 }, tab: 'study', cards: [] },
    activityStart: () => {}, activityEnd: () => {}, studyContext: () => ctx, quizQuestionCount: () => 3,
    startAnalyticsSession: () => {}, getScopedAnalyticsInsights: () => ({ weakTopics: [] }), _rotationOpts: () => ({}),
    _undercoveredSections: () => [], _personaSys: () => '', showSpin: () => {}, hideSpin: () => {}, render: () => {}, toast: () => {},
    genStructured: async (opts) => onGenerate(opts), JSON_SCHEMAS: { quizList: {} }, validItems: (x) => x, unwrapStructuredOutput: (x) => x, pj: (x) => x,
    _validateAndFixSections: (x) => x, saveQbank: () => {}, saveQretired: () => {}, _hintShown: false, _docCourse: () => null, _sectionForSource: () => null,
  };
}

(async () => {
  let n = 0;
  for (const [name, fn] of tests) {
    await fn(); n++; console.log('  PASS ' + name);
  }
  console.log('token-economy.test.js: ' + n + ' passed, 0 failed');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
