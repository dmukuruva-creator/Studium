'use strict';
const assert=require('assert'), vm=require('vm');
const {grab,SRC}=require('./_grab');
const names=['_weekLabels','_inferWeeks','_inferWeekCourse','_weekScope','_weekScopeInfo','_weekName','_courseWeeks','_scopeInfo','_sectionsForScope','_weekMaterial','_weekQuestions','_weekPrepKey','_weekPrepAttempts','_weekPrepPrompt','_weekPreparationPlan','_weekSourceCurrent','prepareWeek','startWeekPractice','rateWeekPractice','revealWeekPractice','_docTitle','_hashText','_bankKey','_bankEntry','_qidOf','_qRetired','_bankSectionFor','_bankAdd','_bankOldestIndex','_bankTrimTotal','_qbankSanitize','_vagueReasons','validItems','unwrapStructuredOutput'];
function setup() {
 const store={}, sections=[{id:'s1',doc:'MATH 71 Week 3.md',title:'Groups',path:'Groups',content:'A group has an associative binary operation, identity, and inverses.'},{id:'s2',doc:'SOCY Week 3.md',title:'Norms',path:'Norms',content:'Norms are social expectations.'}];
 const model={id:'test',name:'Fixture',prov:'test'}, calls=[],events=[];
 const c={S:{docs:sections.map(s=>({name:s.doc,content:s.content,weeks:['3']})),subjects:[{id:'math',name:'MATH 71',docNames:[sections[0].doc],ai:'allowed'},{id:'soc',name:'SOCY',docNames:[sections[1].doc],ai:'manual'}],cards:[],qbank:{},qretired:{},sectionScope:'all',weekPrepPreview:null,weekPreparing:false},
  BANK_PER_SECTION:24,BANK_TOTAL:1500,MODELS:[model],sections,calls,events,store,
  studySections:()=>sections, activeSubjects:()=>c.S.subjects, _docAiAllowed:n=>n===sections[0].doc,
  _aiAllowedForDocs:ns=>ns.length>0&&ns.every(n=>c._docAiAllowed(n)),_aiAllowedForScope:sc=>c._aiAllowedForDocs(c._scopeInfo(sc).docNames),
  _cardPaused:()=>false,isCardSuspended:()=>false,_cardInScope:()=>false,_cardsForScope:()=>[],_estTokens:t=>Math.ceil(t.length/4),
  getPreferredModel:()=>model,hasKey:()=>true,isModelDead:()=>false,render(){},toast(){},confirmStudyNavigation:()=>true,
  localStorage:{getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v;},removeItem:k=>{delete store[k];}},
  lsGet:k=>store[k]?JSON.parse(store[k]):null,_protectedStoreNames:()=>[],_localRestoreProtected:()=>false,
  navigator:{locks:{request:async(_n,_o,fn)=>fn({})}},
  _lsSetOrThrow:(k,v)=>{store[k]=JSON.stringify(v);},pj:JSON.parse,saveQbank:()=>{store.sd_qbank=JSON.stringify(c.S.qbank);return true;},
  callAI:async(...args)=>{calls.push(args);let s=sections[0];return JSON.stringify([{question:'Define a group and state its axioms.',answer:'Associativity, identity, inverses.',sourceDoc:s.doc,sourceSection:s.title,sourceSectionId:s.id}]);},
  activityStart(){},activityEnd:s=>events.push(s),_activityContext:()=>({}),_activityRecord:(_c,_q,d)=>events.push(d)};
 store.sd_subjects=JSON.stringify(c.S.subjects);store.sd_docs=JSON.stringify(c.S.docs);
 vm.createContext(c);vm.runInContext(SRC.slice(SRC.indexOf('var VAGUE_PATTERNS'),SRC.indexOf('function _anchorNamedIn')),c);names.forEach(n=>vm.runInContext(grab(n),c));return c;
}
(async()=>{
 const c=setup();
 for(const name of ['lecture 3.md','notes 2026-09-28.md','Week 3 Week 4.md','Week 3-4.md']) assert.equal(c._inferWeeks({name,content:''}).length,0,name);
 assert.equal(c._inferWeeks({name:'Wk03.md',content:'# Week 3'})[0],'3');
 assert.equal(c._inferWeeks({name:'Unit 2.md',content:''})[0],'Unit 2');
 assert.equal(c._inferWeeks({name:'Week 3.md',content:'# Week 4'}).length,0);
 assert.equal(c._inferWeekCourse({name:'MATH 71 Week 3.md',content:''}),'math');
 assert.equal(c._inferWeekCourse({name:'MATH 710.md',content:''}),'');
 const scope=c._weekScope('math','3'); c.S.weekView=scope;
 assert.equal(c._scopeInfo(scope).docNames.length,1);
 assert.equal(c._sectionsForScope(scope)[0].id,'s1');
 assert.equal(c._scopeInfo('wk:missing:3').docNames.length,0,'invalid week never expands to all notes');
 delete c.S.docs[0].weeks;
 assert.equal(c._scopeInfo(scope).docNames.length,0);assert.equal(c._scopeInfo(c._weekScope('math','')).docNames.length,1);
 c.S.docs[0].weeks=['3','4'];assert.equal(c._scopeInfo(c._weekScope('math','4')).docNames.length,1);
 c.store.sd_docs=JSON.stringify(c.S.docs);
 c.S.weekPrepPreview=c._weekPreparationPlan(scope);assert.equal(c.S.weekPrepPreview.calls,2);
 await c.prepareWeek();assert.equal(c.calls.length,1,'first valid response needs no retry');
 assert.equal(c.calls[0][6].singleAttempt,true);assert.equal(c.calls[0][6].modelId,'test');
 c.S.qbank[c._bankKey(c.sections[0])].items[0].servedAt=Date.now();
 c.S.weekPrepPreview=c._weekPreparationPlan(scope);assert.equal(c.S.weekPrepPreview.calls,0,'cooldown does not create a gap');
 await c.prepareWeek();assert.equal(c.calls.length,1,'unchanged week is free');
 c.startWeekPractice();assert.equal(c.S.sectionScope,'all','opening a week must not narrow the due-review scope');c.S.weekPractice.answer='An independent attempt';c.revealWeekPractice(false);c.rateWeekPractice(true);
 assert.equal(c.events.filter(x=>x.grading==='self').length,1);assert.equal(c.events.at(-1),'completed');assert.equal(c.calls.length,1,'saved practice makes no provider request');
 const fail=setup();fail.callAI=async()=>{fail.calls.push(1);throw Error('Bad response');};
 fail.S.weekPrepPreview=fail._weekPreparationPlan(scope);await fail.prepareWeek();assert.equal(fail.calls.length,2);
 fail.S.weekPrepPreview=fail._weekPreparationPlan(scope);assert.equal(fail.S.weekPrepPreview.calls,0,'quarantined sections preview no automatic retry allowance');await fail.prepareWeek();assert.equal(fail.calls.length,2,'quarantined revision cannot loop spending');assert.equal(fail._weekMaterial(scope)[0].questions.length,0);
 fail.S.weekPrepPreview=fail._weekPreparationPlan(scope,true);assert.equal(fail.S.weekPrepPreview.calls,2);await fail.prepareWeek();assert.equal(fail.calls.length,4,'new explicit retry budget permits only two additional calls');
 const denied=setup();denied.S.weekPrepPreview=denied._weekPreparationPlan(denied._weekScope('soc','3'));await denied.prepareWeek();assert.equal(denied.calls.length,0);
 const changed=setup();changed.S.weekPrepPreview=changed._weekPreparationPlan(scope);changed.sections[0].content+=' Edited';await changed.prepareWeek();assert.equal(changed.calls.length,0,'preview bound to source revision');
 const stale=setup();stale.S.weekPrepPreview=stale._weekPreparationPlan(scope);stale.callAI=async()=>{stale.sections[0].content+=' Edited';return '[]';};await stale.prepareWeek();assert.equal(Object.keys(stale.S.qbank).length,0,'response to old source never banked');
 const revoked=setup();revoked.S.weekPrepPreview=revoked._weekPreparationPlan(scope);revoked.store.sd_subjects=JSON.stringify([{id:'math',ai:'manual',docNames:[revoked.sections[0].doc]}]);await revoked.prepareWeek();assert.equal(revoked.calls.length,0,'stale tab respects durable permission revocation');
 const edited=setup();edited.S.weekPrepPreview=edited._weekPreparationPlan(scope);edited.store.sd_docs=JSON.stringify([{name:edited.sections[0].doc,content:'Changed in another tab',weeks:['3']}]);await edited.prepareWeek();assert.equal(edited.calls.length,0,'stale tab cannot transmit old notes');
 const locked=setup();locked.navigator.locks.request=async(_n,_o,fn)=>fn(null);locked.S.weekPrepPreview=locked._weekPreparationPlan(scope);await locked.prepareWeek();assert.equal(locked.calls.length,0);
 const cap=setup();cap.callAI=async()=>{let e=Error('cap');e.capReached=true;throw e;};cap.S.weekPrepPreview=cap._weekPreparationPlan(scope);await cap.prepareWeek();assert.equal(cap._weekPrepAttempts(cap.sections[0]),0,'unsent capped request retains retry allowance');
 const budget=setup();budget.store[budget._weekPrepKey(budget.sections[0])]=JSON.stringify({attempts:1});budget.S.weekPrepPreview=budget._weekPreparationPlan(scope);assert.equal(budget.S.weekPrepPreview.calls,1);delete budget.store[budget._weekPrepKey(budget.sections[0])];budget.callAI=async()=>{budget.calls.push(1);throw Error('Bad response');};await budget.prepareWeek();assert.equal(budget.calls.length,0,'a reset allowance cannot enlarge an already reviewed budget');
 const unsaved=setup();unsaved.S.weekPrepPreview=unsaved._weekPreparationPlan(scope);unsaved.saveQbank=()=>false;await unsaved.prepareWeek();assert.equal(unsaved._weekMaterial(scope)[0].questions.length,0,'unsaved generation cannot claim saved readiness');
 console.log('weekly-flow: inference, scopes, finite manual practice, bounded preparation and recovery passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
