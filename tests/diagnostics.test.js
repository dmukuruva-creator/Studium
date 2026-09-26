#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'studium_server.py'), 'utf8');

function grab(name) {
  const re = new RegExp('\\n(?:async )?function ' + name + '\\s*\\(');
  const i = SRC.search(re);
  if (i < 0) throw new Error('Could not find function ' + name);
  const from = i + 1;
  const rest = SRC.slice(from + 10);
  const next = rest.search(/\n(?:async )?function [A-Za-z_$]/);
  return SRC.slice(from, next < 0 ? SRC.length : from + 10 + next);
}

let passed = 0;
let failed = 0;
function ok(name, condition, detail) {
  if (condition) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (detail ? '\n         ' + detail : '')); }
}

async function validationCase(fetchImpl) {
  const context = {
    console,
    Set,
    MODELS: [{ id: 'active', prov: 'anthropic', name: 'Active' }, { id: 'fallback', prov: 'openai', name: 'Fallback' }],
    S: { cfg: { activeModel: 'active' } },
    _liveModelIds: { anthropic: new Set(['stale']) },
    _deadModels: new Set(),
    hasKey: prov => prov === 'anthropic',
    fetch: fetchImpl,
    saveCfg: function () {}, toast: function () {}, render: function () {},
  };
  vm.createContext(context);
  vm.runInContext('function isModelDead(m) { return _deadModels.has(m.id); }\n' + grab('validateModels'), context);
  return { context, result: await context.validateModels() };
}

(async function () {
  console.log('\nProvider validation states');
  const unauthorized = await validationCase(async () => ({ ok: false, status: 401 }));
  ok('HTTP failure is returned to the caller', unauthorized.result.providers.anthropic.state === 'failed' && unauthorized.result.providers.anthropic.detail === 'HTTP 401');
  ok('failed provider check clears stale live IDs', !unauthorized.context._liveModelIds.anthropic);
  const serverError = await validationCase(async () => ({ ok: false, status: 500 }));
  ok('provider HTTP 500 is returned to the caller', serverError.result.providers.anthropic.state === 'failed' && serverError.result.providers.anthropic.detail === 'HTTP 500');

  const offline = await validationCase(async () => { throw new Error('offline'); });
  ok('network exception is explicitly unverified', offline.result.providers.anthropic.state === 'unverified' && /offline/.test(offline.result.providers.anthropic.detail));

  const live = await validationCase(async () => ({ ok: true, status: 200, json: async () => ({ models: ['active'] }) }));
  ok('successful provider response is live-validated', live.result.providers.anthropic.state === 'ok' && live.result.providers.anthropic.count === 1);
  ok('successful live list does not mark present active model dead', !live.context._deadModels.has('active'));

  const partial = await validationCase(async () => ({ ok: true, json: async () => ({ models: ['other'], complete: false }) }));
  ok('partial provider list does not declare active model unavailable', partial.result.providers.anthropic.state === 'unverified' && !partial.context._deadModels.has('active'));

  console.log('\nThrown offline grader');
  const diagnosticsContext = {
    console,
    S: { diag: null, docs: [], cards: [], quantBanks: [], hist: [], cfg: {} },
    render: function () {},
    fetch: async () => ({ ok: true, status: 200 }),
    hasKey: function () { return false; },
    validateModels: async () => ({ providers: { anthropic: { state: 'skipped', detail: 'not configured' } } }),
    getActiveModel: () => ({ id: 'active', name: 'Active', prov: 'anthropic' }),
    isModelDead: () => false,
    navigator: { storage: { estimate: async () => ({ usage: 0, quota: 1024 }) } },
    isCardSuspended: () => false, fsrsIsDue: () => false,
    gradeCloze: () => { throw new Error('grader exploded'); },
  };
  vm.createContext(diagnosticsContext);
  vm.runInContext(grab('runDiagnostics'), diagnosticsContext);
  await diagnosticsContext.runDiagnostics();
  const grader = diagnosticsContext.S.diag.checks.find(check => check.label === 'Offline graders self-test');
  const active = diagnosticsContext.S.diag.checks.find(check => check.label === 'Active model');
  ok('exception before the first assertion is red, not 0/0 green', grader.state === 'bad' && /0\/0 passing — threw/.test(grader.detail), grader.detail);
  ok('unconfigured provider renders active model unverified', active.state === 'warn' && /unverified/.test(active.detail), active.detail);

  console.log('\nClaims match behavior');
  ok('settings no longer claims diagnostics make no API calls', !SRC.includes('no API calls, nothing leaves your machine'));
  ok('settings discloses live provider model-list calls', SRC.includes('Live model validation contacts the model-list API'));
  ok('server rejects non-2xx upstream model lists', SERVER_SRC.includes('Provider model list returned HTTP'));

  console.log('\ndiagnostics.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(function (error) {
  console.error(error);
  process.exit(1);
});
