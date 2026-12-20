#!/usr/bin/env node
'use strict';
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const source = fs.readFileSync(require('path').join(__dirname, '../studium.html'), 'utf8');
const { grab, uiActionSource } = require('./_grab');
let cards = [], sections = [], keyed = false, days = null, weak = [], confirms = 0, aiOk = true;
const ctx = {
 S: {tab:'study', studyIntent:'drill', docs:[], queue:[], ans:'', result:null},
 _cardsForScope:()=>cards, _sectionsForScope:()=>sections, fsrsIsDue:c=>c.due,
 hasKey:()=>keyed, _aiAllowedForScope:()=>aiOk, getActiveModel:()=>({prov:'test'}), examSchedulePlan:()=>({days}),
 getScopedAnalyticsInsights:()=>({weakTopics:weak}), esc:x=>String(x),
 sectionPicker:()=>'<select aria-label="Scope"></select>', render:()=>{},
 document:{getElementById:()=>null}, confirm:()=>{confirms++;return false;},
 _quantTeardown:()=>{}, _miniStat:(v,l)=>'<div class="metric">'+v+' '+l+'</div>',
 activitySummary:()=>({sessions:0,activeMs:0,attempts:0,checked:0,correct:0,selfRated:0,assisted:0,delayed:0}),
 renderActivityLog:()=>'<p>activity rows</p>', renderStats:()=>'<p>legacy analytics</p>',
 fsrsAvgRetention:()=>null, renderWorklogAnalytics:()=>'<p>worklog</p>',renderWorklogOps:()=>'',
 _courseEvidence:()=>[], _courseEvidenceHTML:()=>'<p>evidence by course</p>',
};
vm.createContext(ctx);
vm.runInContext(uiActionSource(),ctx);
['_isNewCard','_isReviewDue','_newCardsIntroducedToday','_newCapRemaining','studyModeDefinitions','studyModeAvailable','studyModeUnavailableReason','recommendSession','_studyIntentGo','renderStudyHome','renderProgress','setProgressView','setProgressPeriod','confirmStudyNavigation','setTab'].forEach(n=>vm.runInContext(grab(n),ctx));
assert.equal(ctx.recommendSession().id,'library','cold start points to reachable Library');
cards=[{fsrs:{reps:1,due:true}}];
assert.equal(ctx.recommendSession().id,'review','card-only due review needs no documents or key');
cards=[]; sections=[{id:'a'}]; days=-3; keyed=true;
assert.equal(ctx.recommendSession().id,'drill','expired exams do not trigger timed test');
days=3; assert.equal(ctx.recommendSession().id,'exam');
keyed=false; assert.equal(ctx.recommendSession().id,'library','no key: recall generation (quiz and cloze) is unavailable, so do not recommend it');
assert(ctx.recommendSession().reason.includes('provider key'),'no-key reason says what is missing');
assert.equal(ctx.studyModeAvailable('drill'),false,'drill is unavailable without a key (genQuiz and genCloze both require one)');
days=0; keyed=true; assert.notEqual(ctx.recommendSession().id,'exam','exam day itself does not recommend a practice test');
days=1; assert(ctx.recommendSession().reason.includes('in 1 day.'),'singular day');
keyed=true; days=null; aiOk=false;
assert.equal(ctx.studyModeAvailable('drill'),false,'manual-only course: AI recall is unavailable even with a key');
assert.equal(ctx.recommendSession().id,'library','manual-only course: recommend self-authored review, not an AI mode');
assert(ctx.recommendSession().reason.includes('manual only'),'manual-only reason names the course setting');
assert(ctx.studyModeUnavailableReason('drill').includes('AI is off'));
aiOk=true; keyed=false;
assert(ctx.studyModeUnavailableReason('drill').includes('Settings'));
keyed=true; sections=[];
assert(ctx.studyModeUnavailableReason('drill').includes('notes'));
sections=[{id:'a'}];
weak=[{topic:'Proof assumptions',accuracy:20}];
assert(ctx.recommendSession().reason.includes('Recorded attempts'));
let home=ctx.renderStudyHome();
assert.equal((home.match(/<details\b/g) || []).length, (home.match(/<\/details>/g) || []).length, 'native disclosure markup balances');
assert(home.includes('<summary>Archived practice</summary>'));
assert(home.includes('Explain from memory') && home.includes('AI required'));
assert(!home.includes('never studied this material.') || home.includes('do not mean'));
ctx.S.progressView='overview';let overview=ctx.renderProgress();
assert.equal((overview.match(/class="metric"/g)||[]).length,4);
assert(overview.includes('Not measured') && overview.includes('No usage recorded'));
assert(!overview.includes('Generate daily study plan'));
// The Overview's next-action button must perform the action its heading names (was a
// generic "Choose a study session" under an "Open Library" heading).
cards=[]; sections=[]; overview=ctx.renderProgress();
assert(overview.includes(`${ctx._act('studyIntent',[ctx.recommendSession().id])}>${ctx.recommendSession().cta}</button>`),'Progress next action button matches its heading');
ctx.S.progressView='learning';assert(ctx.renderProgress().includes('all time for this scope'));
ctx.S.progressView='worklog';assert(ctx.renderProgress().includes('own period and workflow lanes'));
ctx.S.ans='unfinished proof';ctx.setTab('progress');
assert.equal(ctx.S.tab,'study','cancel leaves navigation and answer untouched');assert.equal(confirms,1);
ctx.S.ans='';ctx.setTab('progress');assert.equal(ctx.S.tab,'progress');
vm.runInContext(grab('_calendarDaysUntil'),ctx);
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const shift=n=>{const d=new Date();d.setDate(d.getDate()+n);return iso(d);};
assert.equal(ctx._calendarDaysUntil(shift(-1)),-1,'yesterday is -1, never -0');
assert(!Object.is(ctx._calendarDaysUntil(shift(-1)),-0));
assert.equal(ctx._calendarDaysUntil(shift(0)),0,'exam day is 0, not 1');
assert.equal(ctx._calendarDaysUntil(shift(7)),7);
assert.equal(ctx._calendarDaysUntil('not a date'),null);
console.log('study-ui.test.js: recommendation, mode labels, Progress and navigation checks passed');
