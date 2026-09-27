#!/usr/bin/env node
'use strict';
const assert = require('assert'), vm = require('vm');
const {grab} = require('./_grab');
let layouts=0, mapUpdates=0, draws=0;
const canvas={parentNode:null,style:{},getContext:()=>({scale(){}})};
const container={clientWidth:240};canvas.parentNode=container;
const ctx={window:{devicePixelRatio:2},document:{getElementById:id=>id==='cmap-live'?container:null,querySelectorAll:()=>[{}]},
 updateMapSize:()=>mapUpdates++,_mathLayout:()=>layouts++,lmDraw:()=>draws++,
 LM:{canvas,W:480,H:420,dpr:1,nodes:[{x:120,y:100}],paused:true,sel:'n1',zoom:{x:5,y:6,k:2}}};
vm.createContext(ctx);['lmResize','refreshStudyLayout'].forEach(n=>vm.runInContext(grab(n),ctx));
const originalCanvas=ctx.LM.canvas,originalZoom=ctx.LM.zoom;
ctx.refreshStudyLayout();
assert.equal(mapUpdates,1);assert.equal(layouts,1);assert.equal(draws,1);
assert.strictEqual(ctx.LM.canvas,originalCanvas,'resize preserves canvas and listeners');
assert.strictEqual(ctx.LM.zoom,originalZoom,'resize preserves zoom state');
assert.equal(ctx.LM.paused,true);assert.equal(ctx.LM.sel,'n1');
assert.equal(ctx.LM.nodes[0].x,60);assert.equal(canvas.width,480);
ctx.refreshStudyLayout();assert.equal(draws,1,'unchanged dimensions do not rebuild canvas');
console.log('responsive-layout.test.js: 10 checks passed');
