#!/usr/bin/env node
// Offline wire fixtures: no credentials, network or paid completions.
const fs = require('fs');
const vm = require('vm');
const assert = require('assert/strict');
const source = fs.readFileSync('studium.html', 'utf8');
const { grab } = require('./_grab');
let sent, selected;
const ctx = { console, Set, AbortController, TextDecoder, Uint8Array,
  S: { cfg: { autoFallback:false, activeModel:'gpt-6-sol' } },
  fetch: async (url, opts) => { sent = { url, body:JSON.parse(opts.body) }; return {ok:true, json:async()=>({choices:[{message:{content:'answer'}}],content:[{type:'text',text:'answer'}],candidates:[{content:{parts:[{thought:true,text:'hidden'},{text:'answer'}]}}]})}; },
  gradePayload:()=>({sys:'system',user:'user',max:100}),
  lsSet:()=>{}, _sig:()=>undefined, toast:()=>{}, pj:JSON.parse, extractErrMsg:()=>'',
  hasKey:()=>true, isModelDead:()=>false, getPreferredModel:()=>selected, _announceRoute:()=>{},
  _readSSE:async()=> 'answer', isFatal:()=>false,
  _schemaPayload:s=>({name:'fixture',schema:s.schema}), _schemaText:x=>x,
  window:{pdfjsLib:{getDocument:()=>({promise:Promise.resolve({})})}},
  _pdfPageToBase64:async()=> 'fixture', URL,
};
vm.createContext(ctx);
const registry = source.slice(source.indexOf('const MODELS = ['),source.indexOf('// Sampling parameters'));
vm.runInContext(registry + '\nthis.registry=MODELS; this.aliases=MODEL_ID_ALIASES;',ctx);
vm.runInContext(source.slice(source.indexOf('var ROTATE_AT_TOKENS'), source.indexOf("function _estTokens")), ctx);
for(const name of ['_estTokens','_splitVolatile','_flatUser','_anthropicUserContent','_anthropicUsage','_openaiUsage','_googleUsage','_logUsage','_logStream','_usageToday','_capCheck','_syncUsageLog','_reserveUsage', '_settleUsage','modelAcceptsSampling','openAIRequest','_googleSchema','apiOpenAI','apiGoogle','apiAnthropic','streamGrade','streamGenerate','_pdfDocOptions','_pdfReady','_pdfOpen','_visionOcrPages']) vm.runInContext(grab(name),ctx);
(async()=>{
  for(const id of ['gpt-6-sol','gpt-6-luna','gpt-6-astra']) {
    selected={id,prov:'openai'};
    const check=()=>{
      assert.equal(sent.url,'/proxy/openai');
      assert.equal(sent.body.model,id);
      assert(!('max_tokens' in sent.body));
      assert(sent.body.max_completion_tokens > 0);
      assert.equal(sent.body.reasoning_effort,id==='gpt-6-astra'?'low':'none');
      assert.equal('temperature' in sent.body,id!=='gpt-6-astra');
    };
    await ctx.apiOpenAI(id,'system','user',100,0);check();
    await ctx.streamGrade('system','user',()=>{});check();assert(sent.body.stream);
    await ctx.streamGenerate('system','user',100,()=>{});check();assert(sent.body.stream);
    const ocr=await ctx._visionOcrPages({arrayBuffer:async()=>new ArrayBuffer(1)},[1]);check();
    assert.equal(ocr[1],'answer');assert.equal(sent.body.messages[0].content[0].type,'image_url');
  }
  for(const id of ['claude-sonnet-5','claude-opus-5-5','claude-fable-5-1','claude-haiku-4-5-20251001']) {
    selected={id,prov:'anthropic'};
    const check=()=>assert.equal('temperature' in sent.body,id.includes('haiku'));
    await ctx.apiAnthropic(id,'system','user',100,0);check();
    await ctx.streamGrade('system','user',()=>{});check();
    await ctx.streamGenerate('system','user',100,()=>{});check();
    await ctx._visionOcrPages({arrayBuffer:async()=>new ArrayBuffer(1)},[1]);check();
  }
  for(const id of ['gemini-3.8-flash','gemini-3.5-flash-lite','gemini-3.1-pro-preview','gemini-2.5-pro']) {
    const result=await ctx.apiGoogle(id,'system','user',100,0);
    assert.equal(result.text,'answer');
    assert.equal('temperature' in sent.body.generationConfig,id==='gemini-2.5-pro');
    assert(!('responseMimeType' in sent.body.generationConfig));
  }
  const originalFetch=ctx.fetch;
  ctx.fetch=async(url,opts)=>{
    sent={url,body:JSON.parse(opts.body)};
    return {ok:true,json:async()=>({choices:[{message:{content:'{"answer":"ok"}'}}],content:[{type:'tool_use',input:{answer:'ok'}}],candidates:[{content:{parts:[{text:'{"answer":"ok"}'}]}}]})};
  };
  const schema={schema:{type:'object',properties:{answer:{type:'string'}},required:['answer']}};
  await ctx.apiOpenAI('gpt-6-sol','system','user',100,0,schema);
  assert.equal(sent.body.response_format.type,'json_schema');
  await ctx.apiAnthropic('claude-sonnet-5','system','user',100,0,schema);
  assert.equal(sent.body.tool_choice.type,'tool');
  await ctx.apiGoogle('gemini-3.8-flash','system','user',100,0,schema);
  assert.equal(sent.body.generationConfig.responseMimeType,'application/json');
  assert.equal(sent.body.generationConfig.responseSchema.type,'object');
  ctx.fetch=async()=>({ok:true,json:async()=>({choices:[{message:{content:null,refusal:'Refused'}}]})});
  await assert.rejects(()=>ctx.apiOpenAI('gpt-6-sol','system','user',100,0),/Refused/);
  ctx.fetch=originalFetch;
  assert.equal(ctx.aliases['gpt-4o-mini'],'gpt-6-luna');
  assert.equal(ctx.aliases['claude-sonnet-4-6'],'claude-sonnet-5');
  assert(ctx.registry.find(m=>m.id==='gemini-3.1-pro-preview').optIn);
  assert(ctx.registry.find(m=>m.id==='gpt-6-astra').optIn);
  console.log('model-transport: 36 provider requests and migration/preview fixtures passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
