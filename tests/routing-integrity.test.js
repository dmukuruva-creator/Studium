#!/usr/bin/env node
// No network or credentials: adversarial routing fixtures.
'use strict';
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const { economySource } = require('./_grab');
const src = fs.readFileSync('studium.html', 'utf8');
function grab(name) {
  const at = src.search(new RegExp('\\n(?:async )?function ' + name + '\\(')) + 1;
  assert(at > 0, name);
  const end = src.slice(at + 10).search(/\n(?:async )?function /);
  return src.slice(at, at + 10 + end);
}
let passed = 0;
function ok(value, message) { assert(value, message); passed++; }
const chosen = {id:'chosen', prov:'anthropic', name:'Chosen', tier:'Fast'};
const backup = {id:'backup', prov:'anthropic', name:'Backup', tier:'Fast'};
const ctx = { S:{cfg:{activeModel:'chosen',autoFallback:false}}, MODELS:[chosen,backup],
  _liveModelIds:{}, _deadModels:new Set(), hasKey:()=>true, saveCfg:()=>{}, toast:()=>{}, render:()=>{},
  getActiveModel:()=>chosen, getPreferredModel:()=>chosen,
  fetch:async()=>({ok:true,json:async()=>({models:['backup']})}),
  gradePayload:()=>({sys:'s',user:'u',max:10}), console,
};
vm.createContext(ctx);
vm.runInContext(economySource(), ctx);
for(const n of ['modelRole','getModelPriority','_tierRank','_fallbackCandidates','validateModels','isModelDead','streamGenerate','streamGrade','isFatal','shouldFallback']) vm.runInContext(grab(n),ctx);
(async()=>{
  await ctx.validateModels();
  ok(ctx.S.cfg.activeModel==='chosen','validation preserves explicit model when fallback is disabled');
  ok(ctx.isModelDead(chosen),'unavailable model is still marked unavailable');
  let requests=0;
  ctx.fetch=async()=>{requests++;throw Error('should not send');};
  await assert.rejects(()=>ctx.streamGenerate('s','u',10,()=>{}), /unavailable/);
  await assert.rejects(()=>ctx.streamGrade({},'a',()=>{}), /unavailable/);
  ok(requests===0,'dead selection never sends streaming requests');
  ctx._deadModels.clear();ctx.S.cfg.autoFallback=true;
  let fallbacks=0;
  ctx.callAI=async()=>{fallbacks++;return 'unexpected';};
  ctx._announceRoute=()=>{};ctx.modelAcceptsSampling=()=>true;ctx._sig=()=>undefined;
  ctx.extractErrMsg=()=> 'Unexpected token in JSON';
  ctx.fetch=async()=>({ok:false,status:400,json:async()=>({})});
  await assert.rejects(()=>ctx.streamGenerate('s','u',10,()=>{}), /Unexpected token/);
  await assert.rejects(()=>ctx.streamGrade({},'a',()=>{}), /Unexpected token/);
  ok(fallbacks===0,'malformed stream responses do not charge another request');
  ctx.S.cfg.routingMode='hybrid';
  ok(ctx.getModelPriority(chosen,'insight') < ctx.getModelPriority({id:'local',prov:'openai-compatible'},'insight'),'insight fallback order agrees with analysis and grading');
  ok(!/keep notes on this machine/.test(src),'endpoint preference makes no unsupported machine-local promise');
  ok(/not a price guarantee/.test(src),'catalogue tier is not presented as exact pricing');
  console.log('routing-integrity.test.js: '+passed+' passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
