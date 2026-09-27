#!/usr/bin/env node
'use strict';
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const html = fs.readFileSync(require('path').join(__dirname, '../studium.html'), 'utf8');
const script = html.match(/<script id="studium-theme">([\s\S]*?)<\/script>/)[1];
function boot(saved, dark, blocked) {
  let listener, stored = saved;
  const root = {style:{}, setAttribute:(key,value)=>{root[key]=value;}};
  const status = {textContent:''};
  const media = {matches:dark, addEventListener:(event,fn)=>{listener=fn;}};
  const ctx = {document:{documentElement:root,getElementById:()=>status},
    window:{matchMedia:()=>media},localStorage:{getItem:()=>{if(blocked)throw Error('blocked');return stored;},
      setItem:(key,value)=>{if(blocked)throw Error('blocked');stored=value;}}};
  vm.createContext(ctx);vm.runInContext(script,ctx);
  return {ctx,root,status,media,stored:()=>stored,change:()=>listener()};
}
let p=boot(null,true,false);
assert.equal(p.root['data-theme'],'paper','existing users retain Paper, regardless of OS');
p=boot('slate',false,false);
assert.equal(p.root['data-theme'],'slate','saved explicit dark applies before app startup');
assert.equal(p.root.style.colorScheme,'dark','native controls match theme');
p.ctx.setTheme('paper');assert.equal(p.stored(),'paper');assert.equal(p.root['data-theme'],'paper');
p.media.matches=true;p.change();assert.equal(p.root['data-theme'],'paper','OS changes respect explicit choice');
p.ctx.setTheme('system');assert.equal(p.root['data-theme'],'slate');
p.media.matches=false;p.change();assert.equal(p.root['data-theme'],'paper','system setting follows OS live');
p.ctx.setTheme('invalid');assert.equal(p.stored(),'system','unknown themes cannot be persisted');
p=boot('injected-value',true,false);assert.equal(p.root['data-theme'],'paper','invalid stored preference falls back');
p=boot(null,false,true);p.ctx.setTheme('slate');
assert.equal(p.root['data-theme'],'slate','storage failure never prevents theme change');
assert(p.status.textContent.includes('could not save'),'failed persistence is visible');
assert(html.indexOf('id="studium-theme"')<html.indexOf('<style>'),'preference applies before first paint');
assert(html.includes('label for="theme-choice"'),'theme select has accessible label');
console.log('themes.test.js: 14 assertions passed');
