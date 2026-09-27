#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const source = html.split('// ACTIVITY TELEMETRY BEGIN')[1].split('// ACTIVITY TELEMETRY END')[0];
// Strip the opening comment's suffix while evaluating production functions verbatim.
const code = source.slice(source.indexOf('\n'));
const base = new Date('2026-09-21T12:00:00Z').getTime();
let serial = 0, passed = 0;
function storage() {
  const map = new Map();
  return { map, fail: false, get length() { return map.size; }, key:i=>Array.from(map.keys())[i],
    getItem:k=>map.has(k)?map.get(k):null,
    setItem(k,v) { if(this.fail) throw Error('quota'); map.set(k,String(v)); }, removeItem:k=>map.delete(k) };
}
function fixture(store = storage()) {
  let now = base, focused = true;
  const listeners = {}, windows = {};
  class Clock extends Date { constructor(...args) { super(...(args.length?args:[now])); } static now() { return now; } }
  const c = {
    Date: Clock, Math, Set, Number, JSON, console,
    crypto:{randomUUID:()=>String(++serial)}, localStorage:store,
    S:{activityLog:[],activityPaused:false,activityError:'',progressPeriod:'all',sectionScope:'all',tab:'study',studyIntent:'drill'},
    document:{hidden:false,hasFocus:()=>focused,addEventListener:(k,f)=>{listeners[k]=f;}},
    window:{addEventListener:(k,f)=>{windows[k]=f;}}, setInterval:()=>1,
    toast:()=>{},render:()=>{},esc:String,callAI:async()=>{},streamGrade:async()=>{},streamGenerate:async()=>{},
    _scopeInfo(scope) {
      scope = scope || c.S.sectionScope;
      if(scope==='all') return {type:'all',scope,docNames:['A','B']};
      if(scope==='sec-a') return {type:'section',scope,docNames:['A'],section:{id:'sec-a',doc:'A'}};
      return {type:'document',scope,docNames:[scope]};
    },
    _attemptInScope:e=>c.S.sectionScope==='all' || (c.S.sectionScope==='sec-a'?e.sourceSectionId==='sec-a':e.sourceDoc===c.S.sectionScope),
  };
  vm.createContext(c);vm.runInContext(code,c);c._initActivityRuntime();
  return {c,store,listeners,windows,time:n=>{now=n;},advance:n=>{now+=n;},focus:b=>{focused=b;},now:()=>now};
}
function test(name, fn) { return Promise.resolve().then(fn).then(()=>{passed++;console.log('  PASS '+name);}); }
function total(c) { return c.activitySummary('all').activeMs; }
function attempt(c,pos,details={},source={sourceDoc:'A',sourceSectionId:'sec-a',question:'State the definition'}) {
 const context=c._activityContext('drill',pos);
 c._activityRecord(context,source,Object.assign({grading:'deterministic',outcome:'correct',assisted:false},details));return context;
}
(async()=>{
 await test('idle cutoff, fresh interaction and background intervals',()=>{
   const f=fixture(),c=f.c;c.activityStart('drill');f.advance(7*60000);c._activityTick();assert.equal(total(c),5*60000);
   f.listeners.input({isTrusted:true});f.advance(10000);c._activityTick();assert.equal(total(c),310000);
   c.document.hidden=true;f.listeners.visibilitychange();f.advance(60000);c._activityTick();assert.equal(total(c),310000);
   c.document.hidden=false;f.listeners.visibilitychange();f.advance(5000);c._activityTick();assert.equal(total(c),315000);
   f.focus(false);f.windows.blur();f.advance(5000);c._activityTick();assert.equal(total(c),315000);
 });
 await test('synthetic input cannot renew the idle timer',()=>{
   const f=fixture(),c=f.c;c.activityStart('drill');f.advance(290000);f.listeners.input({isTrusted:false});f.advance(20000);c._activityTick();assert.equal(total(c),300000);
 });
 await test('AI waiting excluded on resolution and rejection',async()=>{
   const f=fixture(),c=f.c;c.activityStart('drill');f.advance(10000);
   await c._activityWrapAI(async()=>{f.advance(60000);return 'done';})();
   f.advance(10000);c._activityTick();assert.equal(total(c),20000);assert.equal(c._activity.busy,0);
   await assert.rejects(c._activityWrapAI(async()=>{f.advance(60000);throw Error('offline');})());
   f.advance(5000);c._activityTick();assert.equal(total(c),25000);assert.equal(c._activity.busy,0);
 });
 await test('duplicate callbacks produce one event and no duplicated answer text',()=>{
   const f=fixture(),c=f.c;const context=attempt(c,'q1');
   c._activityRecord(context,{question:'private answer text'},{grading:'ai',outcome:'incorrect'});
   assert.equal(c.S.activityLog[0].events.length,1);assert.equal(c.activitySummary().checked,1);
   assert(!JSON.stringify(c.S.activityLog).includes('State the definition'));
   assert(!JSON.stringify(c.S.activityLog).includes('private answer text'));
 });
 await test('same-mode start reuses ID and refresh retains checkpoint',()=>{
   const f=fixture(),c=f.c;const r=c.activityStart('drill');assert.equal(c.activityStart('drill').id,r.id);
   f.advance(7000);c._activityTick();const fresh=fixture(f.store);fresh.time(f.now()+20000);fresh.c._activityRead();
   assert.equal(fresh.c.S.activityLog.length,1);assert.equal(total(fresh.c),7000);
   assert.equal(fresh.c.activitySummary().rows[0].status,'interrupted');
   assert.notEqual(fresh.c.activityStart('drill').id,r.id);
 });
 await test('independent tabs persist separate keys without losing records',()=>{
   const shared=storage(),a=fixture(shared),b=fixture(shared);
   const ar=a.c.activityStart('drill'),br=b.c.activityStart('quant');assert.notEqual(ar.id,br.id);
   a.advance(1000);a.c._activityTick();b.advance(2000);b.c._activityTick();
   a.windows.storage({key:'sd_activity_initial_'+br.id});
   assert.equal(a.c.S.activityLog.length,2);assert.strictEqual(a.c._activity.current,ar);
   a.advance(1000);attempt(a.c,'a');a.c._activityTick();b.c._activityRead();
   assert.equal(b.c.S.activityLog.length,2);assert.equal(b.c.S.activityLog.find(r=>r.id===ar.id).events.length,1);
 });
 await test('pause ends the session and prevents sessions or events',()=>{
   const f=fixture(),c=f.c;const ctx=attempt(c,'a');f.advance(1000);c.toggleActivityTracking();
   assert(c.S.activityPaused);assert.equal(c._activity.current,null);assert.equal(c.S.activityLog[0].status,'interrupted');
   f.advance(60000);assert.equal(c.activityStart('quant'),null);c._activityRecord({...ctx,id:'new'}, {},{});
   assert.equal(c.S.activityLog[0].events.length,1);assert.equal(total(c),1000);
   c.toggleActivityTracking();assert(!c.S.activityPaused);assert(c.activityStart('quant'));
 });
 await test('storage failure visible, in-memory evidence retained, retry persists',()=>{
   const f=fixture(),c=f.c;f.store.fail=true;attempt(c,'q');assert(c.S.activityError.includes('not been saved'));
   assert.equal(c.S.activityLog[0].events.length,1);assert.equal(f.store.length,0);
   f.store.fail=false;f.advance(1000);c._activityTick();assert.equal(c.S.activityError,'');
   const restored=fixture(f.store);assert.equal(restored.c.S.activityLog[0].events.length,1);
 });
 await test('one unreadable stored row is skipped and reported; valid rows still load after reload',()=>{
   const shared=storage(),f=fixture(shared),c=f.c;attempt(c,'q');c.activityEnd('completed');const old=c.S.activityLog;
   shared.setItem('sd_activity_initial_use_zz','{"truncated":');
   const reloaded=fixture(shared).c;
   assert.equal(reloaded.S.activityLog.length,1,'the valid session survives a reload');
   assert.equal(reloaded.activitySummary('all').attempts,1);
   assert(reloaded.S.activityError.includes('1 stored activity record was unreadable'));
   assert.equal(shared.getItem('sd_activity_initial_use_zz'),'{"truncated":','skipped row left untouched for recovery');
   shared.setItem('sd_activity_manifest','{');c._activityRead();
   assert(c.S.activityError.includes('could not be read'));assert.strictEqual(c.S.activityLog,old,'unreadable index keeps memory');
   // Restore admits activity through _activitySanitize: invalid and duplicate rows are dropped and counted.
   let san=c._activitySanitize([{id:'bad'},old[0],old[0]]);
   assert.equal(san.valid.length,1,'restore keeps one copy of a valid session');assert.equal(san.dropped,2,'invalid and duplicate rows are dropped');
 });
 await test('self-ratings distinct from AI and deterministic checked answers',()=>{
   const f=fixture(),c=f.c;
   attempt(c,'self',{grading:'self',outcome:'correct'});attempt(c,'ai',{grading:'ai',outcome:'incorrect',assisted:true});
   attempt(c,'cloze');attempt(c,'unknown',{grading:'unverified',outcome:'unscored',assisted:null});
   attempt(c,'guide',{kind:'resource',grading:'none',outcome:'unscored',assisted:true});
   const a=c.activitySummary();assert.equal(a.attempts,4);assert.equal(a.selfRated,1);assert.equal(a.checked,2);assert.equal(a.correct,1);assert.equal(a.assisted,1);assert.equal(a.ai,1);assert.equal(a.deterministic,1);
 });
 await test('delayed repeats require another session and 24 hours; same-session retries excluded',()=>{
   const f=fixture(),c=f.c;attempt(c,'first');f.advance(86400000);attempt(c,'same-session');assert.equal(c.activitySummary().delayed,0);
   c.activityEnd('completed');f.advance(86400000);attempt(c,'next-day');assert.equal(c.activitySummary().delayed,1);
   c.activityEnd('completed');f.advance(1000);attempt(c,'immediate');assert.equal(c.activitySummary().delayed,1);
 });
 await test('scope assigns mixed-session events without misattributing its time',()=>{
   const f=fixture(),c=f.c;attempt(c,'a');attempt(c,'b',{}, {sourceDoc:'B',sourceSectionId:'sec-b',question:'B question'});
   f.advance(1000);c.activityEnd('completed');c.S.sectionScope='A';let a=c.activitySummary();assert.equal(a.attempts,1);assert.equal(a.activeMs,0);
   c.activityStart('drill','A');f.advance(2000);c.activityEnd('completed');a=c.activitySummary();assert.equal(a.activeMs,2000);
   c.activityStart('quant');f.advance(1000);c.activityEnd('completed');assert.equal(c.activitySummary().activeMs,2000);
   c.S.sectionScope='all';assert.equal(c.activitySummary().activeMs,4000);
 });
 await test('period clips intervals at local Monday midnight and excludes future attempts',()=>{
   const f=fixture(),c=f.c;const monday=new Date(2026,8,21,0,0,0).getTime();f.time(monday-60000);
   attempt(c,'before');f.time(monday+60000);attempt(c,'after');c._activityTick();
   assert.equal(c.activitySummary('week',monday+60000).activeMs,60000);
   assert.equal(c.activitySummary('week',monday+60000).attempts,1);
   assert.equal(c.activitySummary('all',monday-30000).attempts,1);
 });
 await test('interleaved sessions classify delayed repeats in event time order',()=>{
   const shared=storage(),a=fixture(shared),b=fixture(shared);
   attempt(a.c,'day-zero');b.time(base+86400000);attempt(b.c,'day-one');
   a.time(base+3*86400000);attempt(a.c,'day-three');
   a.c._activityRead();
   assert.equal(a.c.activitySummary('all').delayed,2);
 });
 await test('a backwards clock step keeps the session valid, ordered and not double-counted',()=>{
   const shared=storage(),f=fixture(shared),c=f.c;c.activityStart('drill');
   f.advance(10000);c._activityTick();f.advance(-3000);c._activityTick();f.advance(1000);c._activityTick();
   attempt(c,'after-step');f.advance(-5000);c.activityEnd('completed');
   const r=c.S.activityLog[0];
   assert(c._activityValid(r),'record remains valid: '+JSON.stringify(r.segments));
   assert.equal(c.activitySummary('all',base+60000).activeMs,10000,'no overlapping interval is added once the clock catches up');
   assert.equal(fixture(shared).c.S.activityLog.length,1,'record is visible after reload');
 });
 await test('redo answers at reused indices are new attempts; a duplicate callback is not',()=>{
   const line=html.split('\n').find(l=>l.includes('q._activityPos = '));
   assert(line,'submit path assigns a per-question activity position');
   const f=fixture(),c=f.c;c.activityStart('drill');
   const submit=(q,qi)=>{vm.runInContext('var S_qi='+qi+';',c);vm.runInContext(line.replace('S.qi','S_qi'),Object.assign(c,{q}));c._activityRecord(c._activityContext('drill',q._activityPos),{sourceDoc:'A',question:q.question},{grading:'ai',outcome:q.ok?'correct':'incorrect'});};
   const first=[0,1,2].map(i=>({question:'Q'+i,ok:false}));first.forEach((q,i)=>{submit(q,i);f.advance(1);});
   submit(first[0],0);
   const redo=[0,1,2].map(i=>({question:'Q'+i,ok:true}));redo.forEach((q,i)=>{submit(q,i);f.advance(1);});
   const a=c.activitySummary('all');assert.equal(a.attempts,6,'3 first answers + 3 redo answers, duplicate dropped');assert.equal(a.correct,3);
 });
 await test('restore generation prevents old tab from writing into restored dataset',()=>{
   const f=fixture(),c=f.c;c.activityStart('drill');f.store.setItem('sd_activity_manifest',JSON.stringify({generation:'restored',records:[]}));
   f.advance(1000);c._activityTick();assert.equal(c._activity.current,null);assert.equal(c.S.activityLog.length,0);
 });
 console.log('activity.test.js: '+passed+' scenarios passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
