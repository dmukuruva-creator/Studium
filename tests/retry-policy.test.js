#!/usr/bin/env node
// C08-T6 — a bad model response costs at most two calls, not one per keyed model;
// an outage still falls back; a manual-only refusal never retries or falls back.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
function grab(name) {
  const at = src.search(new RegExp('\\n(async )?function ' + name + '\\('));
  assert(at >= 0, 'missing ' + name);
  const next = src.slice(at + 1).search(/\n(async )?function |\n\/\/ ═/);
  return src.slice(at + 1, at + 1 + next);
}
let passed = 0; const ok = (c, m) => { assert(c, m); passed++; console.log('  PASS ' + m); };

let calls = [], behaviour = () => ({ text: '[]' });
const ctx = {
  S: { cfg: { activeModel: 'a', autoFallback: true, usage: {} } },
  MODELS: [{ id: 'a', prov: 'anthropic', name: 'A' }, { id: 'o', prov: 'openai', name: 'O' }, { id: 'g', prov: 'google', name: 'G' }],
  hasKey: () => true, saveCfg: () => {}, toast: () => {}, console: { warn: () => {} },
  getModelTryList: () => ['a', 'o', 'g'], getModel: id => ctx.MODELS.find(m => m.id === id), isModelDead: () => false, setTimeout: (f) => f(),
};
const call = prov => async () => { calls.push(prov); const r = behaviour(prov); if (r instanceof Error) throw r; return r; };
Object.assign(ctx, { apiAnthropic: call('anthropic'), apiOpenAI: call('openai'), apiGoogle: call('google'), apiOpenAICompatible: call('compat'), streamGenerate: async () => { calls.push('stream'); return 'x'; } });
vm.createContext(ctx);
['isFatal', 'shouldFallback', 'isRetryable', 'withRetry', 'callAI', 'genStructured', '_routeNote'].forEach(n => vm.runInContext(grab(n), ctx));

(async () => {
  behaviour = () => new Error("Unexpected token '#', \"## Guide\" is not valid JSON");
  calls = []; await ctx.genStructured({ sys: 's', user: 'u', schema: { type: 'array' }, parse: JSON.parse }).catch(() => {});
  ok(calls.length <= 2, 'malformed response body: ' + calls.length + ' calls (was up to 8)');
  ok(calls.every(c => c === 'anthropic'), 'and no other provider is tried');

  behaviour = () => ({ text: 'not json at all' });
  calls = []; await ctx.genStructured({ sys: 's', user: 'u', schema: { type: 'array' }, parse: JSON.parse }).catch(() => {});
  ok(calls.length === 2, 'unparseable text: schema attempt + one plain retry = 2 calls');

  behaviour = p => p === 'anthropic' ? new Error('529 overloaded') : { text: '[1]' };
  calls = []; const out = await ctx.callAI('s', 'u');
  ok(out === '[1]' && calls.includes('openai'), 'an overloaded provider still falls back (' + calls.join(',') + ')');

  behaviour = () => new Error('Not sent: this request contained notes or cards from a manual-only course.');
  calls = []; await ctx.genStructured({ sys: 's', user: 'u', schema: { type: 'array' }, parse: JSON.parse }).catch(e => { ok(/manual-only/.test(e.message), 'the manual-only refusal reaches the user'); });
  ok(calls.length === 1, 'a manual-only refusal is final: 1 attempt, no retry, no fallback');

  behaviour = p => p === 'anthropic' ? new Error('model not_found') : { text: 'ok' };
  calls = []; ok(await ctx.callAI('s', 'u') === 'ok', 'a missing model still falls back');
  // Red-team F4: transport failures whose bodies dropped the status still fall back.
  for (const msg of ['[Errno 8] nodename nor servname provided, or not known', 'Internal server error', 'model: claude-retired-1', 'SSL: CERTIFICATE_VERIFY_FAILED']) {
    behaviour = p => p === 'anthropic' ? new Error(msg) : { text: 'ok' };
    calls = []; ok(await ctx.callAI('s', 'u') === 'ok', 'F4: falls back on "' + msg.slice(0, 32) + '"');
  }
  console.log('retry-policy.test.js: ' + passed + ' passed, 0 failed');
})().catch(e => { console.error(e); process.exit(1); });
