#!/usr/bin/env node
'use strict';
const assert = require('assert'), vm = require('vm');
const { grab, cardTaskSource, uiActionSource } = require('./_grab');
const S = {docs:[], cards:[], fcFilt:'all', fcIdx:0, fcFlipped:false};
let selection='', saved=true;
const ctx={S, _cardInScope:c=>!c.outside, isCardSuspended:c=>!!c.suspended,
 _isNewCard:c=>!c.fsrs || !c.fsrs.reps, _isReviewDue:c=>!!(c.fsrs && c.fsrs.reps && c.fsrs.due),
 fsrsIsMastered:c=>!!c.mastered, isLeechCard:c=>!!c.leech,
 render:()=>{}, rateCard:async()=>saved, window:{getSelection:()=>selection},
 sectionPicker:()=>'', _cardsForScope:()=>S.cards.filter(c=>!c.suspended && !c.outside),
 _aiAllowedForScope:()=>false, hasKey:()=>false, getActiveModel:()=>({prov:'none'}),
 _scopeInfo:()=>({label:'All material'}), masteryRuleText:()=>'', esc:String,
 empty:(icon,title,detail)=>title+detail, SVG_ICONS:{cards:''}, badge:()=>'', _mathNormalize:String};
vm.createContext(ctx);
vm.runInContext(cardTaskSource(),ctx);
vm.runInContext(uiActionSource(),ctx);
['_isQuantCard','_cardPaused','_filteredCards','rateLibraryCard','flipCard','renderCards'].forEach(n=>vm.runInContext(grab(n),ctx));
(async()=>{
 assert(ctx.renderCards().includes('New card'), 'authoring available without documents');
 S.cards=[{id:1,front:'First',back:'Answer'}, {id:2,front:'Second',back:'Answer'},
  {id:3,fsrs:{reps:1,due:true}}, {id:4,fsrs:{reps:1,due:false}},
  {id:5,suspended:true},{id:6,outside:true}];
 assert.deepEqual(Array.from(ctx._filteredCards('due'),c=>c.id),[1,2,3]);
 assert(ctx.renderCards().includes('First'),'card-only library renders cards');
 await ctx.rateLibraryCard(3); assert.equal(S.fcIdx,1,'rating advances retained card');
 saved=false; await ctx.rateLibraryCard(3); assert.equal(S.fcIdx,1,'failed save keeps selection');
 saved=true; S.cards=S.cards.slice(0,2); S.fcIdx=1;
 await ctx.rateLibraryCard(3); assert.equal(S.fcIdx,0,'last card wraps');
 S.fcIdx=0; ctx.rateCard=async()=>{S.cards.shift();return true;};
 await ctx.rateLibraryCard(3); assert.equal(S.fcIdx,0,'removed card selects shifted successor');
 S.fcIdx=9; assert(ctx.renderCards().includes('Second')); assert.equal(S.fcIdx,0,'stale index clamped');
 ctx.flipCard({target:{closest:()=>true}}); assert.equal(S.fcFlipped,false,'equation click does not flip');
 selection='selected proof';ctx.flipCard({target:{closest:()=>false}});assert.equal(S.fcFlipped,false,'selecting text does not flip');
 selection='';ctx.flipCard({target:{closest:()=>false}}); assert.equal(S.fcFlipped,true,'ordinary click reveals');
 ctx.flipCard(); assert.equal(S.fcFlipped,false,'keyboard flip remains available');
 console.log('card-selection.test.js: 13 checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
