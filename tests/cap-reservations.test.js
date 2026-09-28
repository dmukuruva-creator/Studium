'use strict';
const assert = require('assert'), vm = require('vm');
const { economySource, grab } = require('./_grab');
const store = {};
let tail = Promise.resolve();
const locks = { request: (_name, fn) => { const p = tail.then(fn); tail = p.catch(() => {}); return p; } };
function tab() {
  const c = { S: {usageLog: [], cfg: {dailyTokenCap: 10000, usage: {}, autoFallback: true}}, Date, Math,
    navigator: { locks }, lsGet: k => store[k] ? JSON.parse(store[k]) : null,
    lsSet: (k,v) => { store[k] = JSON.stringify(v); return true; } };
  vm.createContext(c); vm.runInContext(economySource(), c); return c;
}
(async () => {
  const a = tab(), b = tab(), model = {id:'m',prov:'anthropic'};
  const results = await Promise.allSettled(Array.from({length:20},(_,i) => (i%2?a:b)._reserveUsage(model,'grading','', '',1000)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,10,'parallel tabs cannot reserve beyond cap');
  a._syncUsageLog(); assert.equal(a._usageToday().total,10000);
  await a._settleUsage('m','grading',{in:0,out:100},results[0].value);
  b._syncUsageLog(); assert.equal(b._usageToday().total,9100);
  await assert.rejects(b._reserveUsage(model,'grading','','',1000), /cap/);
  a.lsSet = () => false; a.S.cfg.dailyTokenCap = 20000;
  await assert.rejects(a._reserveUsage(model,'grading','','',5000),/could not be saved/);
  a._syncUsageLog(); assert.equal(a._usageToday().total,14100,'failed write keeps in-memory reservation');
  const astra = tab(); astra.S.cfg.dailyTokenCap = 100000;
  const id = await astra._reserveUsage({id:'gpt-6-astra'},'grading','','',800);
  assert.equal(astra.S.usageLog.find(r=>r.id===id).out,4896);
  const noLocks=tab(); noLocks.navigator={};
  await assert.rejects(noLocks._reserveUsage(model,'grading','','',1),/Web Locks/);
  const corrupt=tab(); corrupt.localStorage={getItem:()=>'{broken'};
  await assert.rejects(corrupt._reserveUsage(model,'grading','','',1),/read safely/);
  // A billed response whose parsing fails retains its reservation; fallback must reserve again.
  const c=tab(); c.S.cfg.dailyTokenCap=2100; store.sd_usagelog='[]'; c.S.usageLog=[];
  const models=[{id:'a',prov:'anthropic',name:'A'},{id:'b',prov:'anthropic',name:'B'}]; let sends=0;
  Object.assign(c,{MODELS:models,getModelTryList:()=>['a','b'],hasKey:()=>true,isModelDead:()=>false,
    withRetry:fn=>fn(),apiAnthropic:async()=>{sends++;throw Error('No tool_use block');},
    isFatal:()=>false,shouldFallback:()=>true,saveCfg(){},toast(){}});
  vm.runInContext(grab('callAI'),c);
  await assert.rejects(c.callAI('','',1500),/cap/); assert.equal(sends,1);
  assert.equal(c._usageToday().total,1500);
  console.log('cap-reservations: concurrency, settlement, quota, reasoning, fallback and fail-closed checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
