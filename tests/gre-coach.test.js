'use strict';
const assert = require('assert');
const vm = require('vm');
const {grab} = require('./_grab');
(async () => {
  let calls = [], renders = 0, failContext = false, failPage = false, capturedPage;
  const ctx = {S: {}, getPreferredModel: () => ({prov:'anthropic', id:'claude-sonnet-5'}), hasKey: () => true,
    toast() {}, render() {renders++;}, _quantAnalytics: () => ({topics:[{topic:'Trading',acc:10}]}),
    _greAnalytics: () => ({topics:[{topic:'Limits & Derivatives',acc:25}]}),
    _quantCoachSys: () => 'QUANT COACH', document:{getElementById:()=>null}, window:{pdfjsLib:{}},
    fetch: async () => ({ok:!failContext,status:404,json:async()=>({topic:'Limits & Derivatives',reference:'LD-01: limit laws',sources:'LEBL: Basic Analysis',source:'07 Refresher/tex/GRE_Refresher_Reference.tex'})}),
    _greBookUse: async (form, work) => {if(failPage) throw new Error('offline');return work({form});},
    _pdfPageToBase64: async (doc,page)=>{capturedPage={form:doc.form,page};return 'cGFnZQ==';},
    streamGenerate: async (sys,user,max)=>{calls.push({sys,user,max});return 'Explanation';},
    esc:s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')};
  vm.createContext(ctx);
  for(const name of ['_greBookTarget','_greCoachSys','_greAIContext','quantAIExplain','_mdLite','_mathNormalize','_quantMdLite','_quantAIPanel']) vm.runInContext(grab(name),ctx);
  const make=(gre,ets=false)=>({active:true,showResult:true,lastResult:{expected:'C'},idx:0,lastGiven:'E',
    origin:gre?'gre':'quant',items:[{id:ets?'ETS-GR0568-29':'fixture',q:ets?'ETS form GR0568, question 29 — practice book PDF page 32':'Full fixture problem',a:'C',reference:'GR0568 p.32',topic:'Limits & Derivatives',tracks:gre?['gre']:[]}]});
  ctx.S.quant=make(true,true);failContext=true;await ctx.quantAIExplain();assert.equal(calls.length,0);assert.match(ctx.S.quant.aiExplain.error,/context could not load/);
  failContext=false;failPage=true;await ctx.quantAIExplain();assert.equal(calls.length,0);assert.match(ctx.S.quant.aiExplain.error,/actual GRE question page/);
  failPage=false;await ctx.quantAIExplain();
  assert.deepEqual(capturedPage,{form:'GR0568',page:32});assert.equal(calls[0].user.image,'cGFnZQ==');
  assert.match(calls[0].user.text,/question 29/);assert.match(calls[0].user.text,/LD-01/);assert.match(calls[0].user.text,/Student selected: E/);
  assert.match(calls[0].sys,/GRE Mathematics Subject Test/);assert.match(calls[0].sys,/counterexample/);assert.match(calls[0].sys,/hypotheses/);
  assert.match(calls[0].user.text,/Limits & Derivatives \(25%\)/);assert(!/Trading|Firms|QUANT COACH/.test(calls[0].sys+calls[0].user.text));
  // C25 audit D16: the note is provider-neutral; the model name belongs in Settings.
  assert.match(ctx._quantAIPanel(ctx.S.quant),/Sent to the model only when you ask/);assert(!/Sonnet|Anthropic/.test(ctx._quantAIPanel(ctx.S.quant)));
  ctx.S.quant=make(true);await ctx.quantAIExplain();assert.equal(calls[1].user.image,'');assert.match(calls[1].user.text,/Full fixture problem/);
  ctx.S.quant=make(false);await ctx.quantAIExplain();assert.equal(calls[2].sys,'QUANT COACH');assert.match(calls[2].user,/Trading/);
  ctx.S.quant=make(true);ctx.S.quant.showResult=false;await ctx.quantAIExplain();assert.equal(calls.length,3);
  ctx.S.quant=make(true,true);ctx.S.quant.items[0].id='ETS-GR3768-29';await ctx.quantAIExplain();assert.equal(calls.length,3);
  // A question switch during context retrieval must not make a provider request.
  ctx.S.quant=make(true,true);let releaseContext;const originalContext=ctx._greAIContext;
  ctx._greAIContext=()=>new Promise(resolve=>releaseContext=resolve);
  const early=ctx.quantAIExplain();ctx.S.quant.idx=1;releaseContext({greContext:true,text:'late',image:'x'});await early;assert.equal(calls.length,3);
  ctx._greAIContext=originalContext;
  // Duplicate clicks and late streaming results must not overwrite another question.
  ctx.S.quant=make(false);let release;ctx.streamGenerate=()=>new Promise(resolve=>release=resolve);
  const pending=ctx.quantAIExplain();await ctx.quantAIExplain();ctx.S.quant.idx=1;const before=renders;release('stale');await pending;assert.equal(renders,before);
  const html=ctx._quantMdLite('An unmatched "quote\n\nAnother line\n\nLater "word');assert(!html.includes('<strong style="color:var(--accent)">'));
  console.log('GRE coach: actual page identity, local context, routing, failures, gates, stale requests and markup passed');

  let body, sent=0, fallbacks=0, failure=false;
  const transport={S:{cfg:{autoFallback:true}},VOLATILE_MARK:'<volatile>',getPreferredModel:()=>({id:'claude-sonnet-5',prov:'anthropic'}),
    isModelDead:()=>false,hasKey:()=>true,_announceRoute(){},_reserveUsage:async()=>1,_sig(){},modelAcceptsSampling:()=>true,
    fetch:async(url,opts)=>{assert.equal(url,'/proxy/anthropic');sent++;body=JSON.parse(opts.body);return {ok:!failure,status:503,json:async()=>({})};},
    _readSSE:async()=> 'response',_logStream:(id,task,sys,user,text)=>text,extractErrMsg:()=> 'unavailable',
    isFatal:()=>false,shouldFallback:()=>true,callAI:async()=>{fallbacks++;return 'fallback';}};
  vm.createContext(transport);
  for(const n of ['_splitVolatile','_flatUser','_anthropicUserContent','streamGenerate'])vm.runInContext(grab(n),transport);
  const payload={greContext:true,text:'Question 29 + reference',image:'cGFnZQ=='};
  await transport.streamGenerate('GRE',payload,3000,()=>{});
  assert.equal(body.model,'claude-sonnet-5');assert.equal(body.messages[0].content[0].text,payload.text);
  assert.equal(body.messages[0].content[1].source.data,payload.image);assert.equal(body.messages[0].content[1].source.media_type,'image/jpeg');
  assert.equal(transport._flatUser(payload),payload.text);
  failure=true;await assert.rejects(()=>transport.streamGenerate('GRE',payload,3000,()=>{}),/unavailable/);assert.equal(fallbacks,0);
  const count=sent;transport.getPreferredModel=()=>({id:'other',prov:'openai'});
  await assert.rejects(()=>transport.streamGenerate('GRE',payload,3000,()=>{}),/approved/);assert.equal(sent,count);
  console.log('GRE transport: image and text reach Anthropic, approved model enforced, failures never fall back');
})().catch(e=>{console.error(e);process.exitCode=1;});
