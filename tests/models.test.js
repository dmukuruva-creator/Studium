#!/usr/bin/env node
// Anthropic request-shape tests — run: node tests/models.test.js
//
// Sampling parameters (temperature / top_p / top_k) were REMOVED on the Opus 4.7+
// family and on the 5 generation: sending one returns HTTP 400. Sonnet 4.6 and
// Haiku 4.5 still accept them, and grading deliberately runs at temperature 0, so
// this cannot be fixed by dropping the parameter globally — it has to be gated per
// model.
//
// Pressure test 2026-08-26, F2: all four Anthropic call sites sent temperature
// unconditionally, so the model card labelled "Most capable" (claude-opus-4-8)
// returned 400 on every request and silently fell back to a weaker model. It went
// unnoticed because the default activeModel is claude-sonnet-4-6, which accepts it.
//
// Functions are EXTRACTED from studium.html at runtime (no copy/paste drift).

const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

function grab(name) {
  const re = new RegExp('\\n(?:async )?function ' + name + '\\s*\\(');
  const i = SRC.search(re);
  if (i < 0) throw new Error('Could not find function ' + name + ' in studium.html');
  const from = i + 1;
  const rest = SRC.slice(from + 10);
  const nxt = rest.search(/\n(?:async )?function [A-Za-z_$]/);
  return SRC.slice(from, nxt < 0 ? SRC.length : from + 10 + nxt);
}

let passed = 0, failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail ? '\n         ' + detail : '')); }
}

// ── the predicate ───────────────────────────────────────────────────────────
console.log('\nmodelAcceptsSampling — which models still take temperature');

let havePredicate = true;
try { eval(grab('modelAcceptsSampling')); }
catch (e) { havePredicate = false; }
ok('modelAcceptsSampling exists', havePredicate,
  'no per-model sampling predicate in studium.html — temperature is sent unconditionally');

if (havePredicate) {
  [
    ['claude-opus-4-8',  false, 'sampling removed on the Opus 4.7/4.8 family'],
    ['claude-opus-4-7',  false, 'sampling removed on the Opus 4.7/4.8 family'],
    ['claude-opus-5',    false, 'sampling removed on the 5 generation'],
    ['claude-sonnet-5',  false, 'sampling removed on the 5 generation'],
    ['claude-fable-5',   false, 'sampling removed on the 5 generation'],
    ['claude-sonnet-4-6', true, 'Sonnet 4.6 still accepts sampling'],
    ['claude-opus-4-6',   true, 'Opus 4.6 still accepts sampling'],
    ['claude-haiku-4-5',  true, 'Haiku 4.5 still accepts sampling'],
    ['claude-haiku-4-5-20251001', true, 'dated Haiku snapshot still accepts sampling'],
  ].forEach(function (row) {
    ok(row[0] + ' -> ' + (row[1] ? 'accepts' : 'rejects'),
      modelAcceptsSampling(row[0]) === row[1], row[2]);
  });
}

// ── the actual request body apiAnthropic builds ─────────────────────────────
console.log('\napiAnthropic — the body actually put on the wire');

let sent = null;
global.fetch = async function (url, opts) {
  sent = JSON.parse(opts.body);
  return { ok: true, json: async function () { return {
    content: [{ type: 'text', text: 'hi' }],
    usage: { input_tokens: 1, output_tokens: 1 },
    stop_reason: 'end_turn',
  }; } };
};
function _sig() { return undefined; }
function extractErrMsg(e, s) { return 'HTTP ' + s; }
function toast() {}
function _schemaPayload(s) { return { name: 'x', schema: {}, unwrap: null }; }
function _schemaText(v) { return v; }
if (!havePredicate) global.modelAcceptsSampling = function () { return true; };
eval(grab('apiAnthropic'));

async function bodyFor(modelId, temperature) {
  sent = null;
  await apiAnthropic(modelId, 'sys', 'user', 100, temperature, null);
  return sent;
}

(async function () {
  const opus = await bodyFor('claude-opus-4-8', 0.7);
  ok('claude-opus-4-8 body carries NO temperature',
    !('temperature' in opus), 'body still contains temperature: ' + opus.temperature + ' — this request 400s');
  ok('claude-opus-4-8 body carries no top_p / top_k',
    !('top_p' in opus) && !('top_k' in opus));
  ok('claude-opus-4-8 request is otherwise intact',
    opus.model === 'claude-opus-4-8' && opus.max_tokens === 100 && Array.isArray(opus.messages));

  const opus5 = await bodyFor('claude-opus-5', 0);
  ok('claude-opus-5 body carries NO temperature', !('temperature' in opus5));

  const sonnet = await bodyFor('claude-sonnet-4-6', 0);
  ok('claude-sonnet-4-6 KEEPS temperature 0 (grading determinism)',
    sonnet.temperature === 0, 'temperature was dropped globally — grading is deliberately 0');

  const sonnetGen = await bodyFor('claude-sonnet-4-6', 0.7);
  ok('claude-sonnet-4-6 keeps temperature 0.7 for generation', sonnetGen.temperature === 0.7);

  const undef = await bodyFor('claude-sonnet-4-6', undefined);
  ok('an undefined temperature is still omitted', !('temperature' in undef));

  // ── the three inline streaming call sites ────────────────────────────────
  // streamGrade, streamGenerate and _visionOcrPages build their bodies as inline
  // object literals with a hard-coded `temperature:`. Those are not unit-testable
  // without stubbing the whole SSE path, so guard them at the source level: no
  // Anthropic proxy body may name temperature without consulting the predicate.
  console.log('\nsource guard — the three inline /proxy/anthropic call sites');

  const sites = [];
  const re = /\/proxy\/anthropic/g;
  let m;
  while ((m = re.exec(SRC))) {
    const line = SRC.slice(0, m.index).split('\n').length;
    const window_ = SRC.slice(m.index, m.index + 900);
    const body = window_.slice(0, window_.indexOf('signal:') > 0 ? window_.indexOf('signal:') : 900);
    if (/temperature\s*:/.test(body)) sites.push({ line: line, guarded: /modelAcceptsSampling/.test(body) });
  }
  const unguarded = sites.filter(function (s) { return !s.guarded; });
  // NOTE the limit of this check: it reads a fixed window of source after each
  // /proxy/anthropic match, so it can only see a body written as an inline literal.
  // apiAnthropic assembles its body in a variable and is invisible here — which is
  // fine, because the unit tests above put its actual request on the wire. This
  // guard exists for the three sites that cannot be reached that way.
  ok('no INLINE /proxy/anthropic body hard-codes temperature',
    unguarded.length === 0,
    unguarded.length + ' unguarded site(s) at studium.html line(s) ' + unguarded.map(function (s) { return s.line; }).join(', '));

  console.log('\nmodels.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})();
