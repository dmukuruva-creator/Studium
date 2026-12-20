'use strict';
const assert=require('assert'),vm=require('vm');
const {grab,cardTaskSource}=require('./_grab');
function setup(){
 const fields={},messages=[];
 const c={S:{docs:[{name:'a',weeks:['3']},{name:'b',weeks:['3']},{name:'other',weeks:['4']}],subjects:[{id:'m',name:'Math',docNames:['a','b','other']}],cards:[],sectionScope:'wk:m:3',weekView:'wk:m:3'},
  document:{getElementById:id=>fields[id]||null},fields,messages,window:{},render(){},toast:m=>messages.push(m),confirm:()=>true,
  esc:s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),_mathNormalize:s=>s,
  studySections:()=>[],activeSubjects:()=>c.S.subjects,_sectionForSource:()=>null,_cardsProtectedToast:()=>false,
  saveCards:async()=>({ok:true})};
 vm.createContext(c);
 vm.runInContext(cardTaskSource(),c);
 ['_weekLabels','_weekName','_weekScopeInfo','_scopeInfo','_docCourse','_cardInScope','_newSelfCard','_selfCardDuplicate','renderNewCardForm','openNewCard','updateNewCardPreview','saveNewCard','closeNewCard','_returnToWeekAfterCard'].forEach(n=>vm.runInContext(grab(n),c));
 return c;
}
function fill(c,values){for(const [k,v] of Object.entries(values))c.fields['new-'+k]={value:v,focus(){}};c.updateNewCardPreview();}
(async()=>{
 const c=setup(),html=c.renderNewCardForm();
 assert(!html.includes('value="other"'),'weekly authoring offers only this week documents');
 fill(c,{front:'State the definition',back:'A precise reference',note:'My note',doc:'',course:'m',locator:'Definition 2'});
 await c.saveNewCard();assert.equal(c.S.cards.length,0);assert.equal(c.S.newCardDraft.front,'State the definition');
 fill(c,{doc:'other'});await c.saveNewCard();assert.equal(c.S.cards.length,0,'outside-week source rejected even if forged');
 fill(c,{doc:'b'});
 let rerender=c.renderNewCardForm();assert(rerender.includes('State the definition</textarea>'));assert(rerender.includes('<strong>Front:</strong> State the definition'),'retained preview is rendered immediately');assert(rerender.includes('value="Definition 2"'));assert(rerender.includes('value="b" selected'));
 c.closeNewCard();assert(c.S.newCardDraft);assert(c.renderNewCardForm().includes('State the definition</textarea>'));
 c.saveCards=async()=>({ok:false});await c.saveNewCard();assert.equal(c.S.cards.length,0);assert.equal(c.S.newCardDraft.back,'A precise reference');assert(!c.messages.some(m=>m.startsWith('Card added')));
 c.saveCards=async()=>({ok:true});await c.saveNewCard();assert.equal(c.S.cards.length,1);assert.equal(c.S.newCardDraft,null);assert(c._cardInScope(c.S.cards[0],'wk:m:3'),'saved card enters week via document membership');
 const moved=c;moved.S.sectionScope='wk:m:3';moved.renderNewCardForm();moved.S.sectionScope='wk:m:4';moved.S.weekView='wk:m:4';moved.render=()=>moved.renderNewCardForm();moved.openNewCard();assert.equal(moved.S.newCardDraft.weekScope,'wk:m:4');assert.equal(moved.S.newCardDraft.doc,'other','untouched new form follows the newly opened week');
 const staleView=setup();staleView.S.sectionScope='wk:m:4';staleView.renderNewCardForm();assert.equal(staleView.S.newCardDraft.weekScope,'wk:m:4','current scope wins over an old week view');
 const sourceOnly=setup();sourceOnly.renderNewCardForm();fill(sourceOnly,{doc:'b'});sourceOnly.S.sectionScope='wk:m:4';sourceOnly.S.weekView='wk:m:4';sourceOnly.render=()=>sourceOnly.renderNewCardForm();sourceOnly.openNewCard();assert.equal(sourceOnly.S.newCardDraft.weekScope,'wk:m:3');assert.equal(sourceOnly.S.newCardDraft.doc,'b','intentional source-only edit is retained');
 const inFlight=setup();inFlight.renderNewCardForm();fill(inFlight,{front:'First draft',back:'Original reference',doc:'a',course:'m'});
 let finish;inFlight.saveCards=()=>new Promise(r=>finish=r);const saving=inFlight.saveNewCard();await inFlight.saveNewCard();assert.equal(inFlight.S.cards.length,1,'double click cannot add duplicate during durable save');fill(inFlight,{back:'Edited during save'});finish({ok:true});await saving;assert.equal(inFlight.S.newCardDraft.back,'Edited during save','new edits survive completion');
 inFlight.closeNewCard(true);assert.equal(inFlight.S.newCardDraft,null);
 console.log('weekly-authoring: scoped source, retained drafts, durable save and in-flight edits passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
