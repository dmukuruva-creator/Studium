#!/usr/bin/env node
'use strict';
// C16 — alignment and rendering pins. Static: the repo has no browser dependency, so the
// geometric check (same-row heights, centres, overflow at 1440/390 in both themes) lives in
// .cycle/cycles/cycle-16/ui-geometry.py. These pins keep each measured defect from returning.
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const { grab } = require('./_grab');
const html = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
let n = 0;
function test(name, fn) { fn(); n++; console.log('  PASS ' + name); }

test('no hex alpha glued onto var() — invalid CSS that silently drops the declaration', () => {
  assert.doesNotMatch(html, /var\(--[\w-]+\)[0-9a-fA-F]{2}\b/);
});
test('model lock is a corner badge, not a full-card overlay over the text', () => {
  const src = grab('renderSettings');
  assert.match(src, /class="mc-lock"/);
  assert.doesNotMatch(src, /position:absolute;inset:0;display:flex;align-items:center;justify-content:center/);
  assert.doesNotMatch(src, /color:' \+ \(isAct \? m\.col/, 'selected title uses text colour, not the catalogue colour');
});
test('no stray &nbsp; text node before a badge inside a flex row', () => {
  assert.doesNotMatch(html, /&nbsp;<span class="bdg/);
});
test('review source line carries no extra indent', () => {
  // C20-T3: nothing renders below 13 px, so the review source line moved from 12 to 13 px.
  assert.match(html, /\.card-src\{font-family:var\(--sans\);font-size:13px;color:var\(--text-2\)\}/);
  assert.doesNotMatch(html, /color:var\(--text-2\);margin-left:6px">Source: /);
});
test('flashcard controls: four ratings in one group, labelled nav on either side', () => {
  const src = grab('renderCards');
  const rate = src.split('<div class="fc-rate">')[1].split("</div>'")[0];
  assert.equal((rate.match(/class="rating-btn /g) || []).length, 4);
  assert.match(src, /fc-nav-btn fc-prev" aria-label="Previous card"/);
  assert.match(src, /fc-nav-btn fc-next" aria-label="Next card"/);
});
test('one control-height scale; rows with inputs stretch their buttons', () => {
  assert.match(html, /\.btn\{justify-content:center;min-height:36px\}\.btn-sm\{min-height:30px\}/);
  assert.match(html, /\.row:has\(>\.inp\)>\.btn/);
  assert.match(html, /\.card-controls \.rating-btn\{justify-content:center;min-height:44px/);
  assert.match(html, /\.card-controls \.fc-nav-btn\{min-width:44px;min-height:44px/);
});
test('mobile: tabs and filter chips stay on one scrollable line; ratings get their own row', () => {
  const mobile = html.slice(html.indexOf('/* C16 — alignment pass'));
  assert.match(mobile, /\.progress-tabs,\.seg-tabs,\.fc-filters\{flex-wrap:nowrap!important;overflow-x:auto/);
  assert.match(mobile, /\.card-controls \.fc-rate\{order:-1;flex:1 1 100%\}/);
});
// C20-T3: the gold underline under titles was decorative chrome (gold as a second accent);
// headers now share one serif title style and carry no underline rule at all.
test('page headers share one title style and no decorative underline', () => {
  assert.doesNotMatch(html, /\.study-heading \.ph::after\{/);
  assert.match(html, /\.ph\{font-family:var\(--serif\);font-size:var\(--fs-h1\)/);
});
test('stat tiles: numbers share one style; a word value is set smaller and muted', () => {
  const c = { esc: (s) => String(s) }; vm.createContext(c); vm.runInContext(grab('_miniStat'), c);
  // C21-T2: the tile is a .figure; a word value carries .is-word, which the stylesheet sets
  // smaller and in the secondary ink.
  assert.match(c._miniStat('0 min', 'x', 'var(--text)'), /class="figure-n">0 min</);
  assert.match(c._miniStat('Not measured', 'x', 'var(--text)'), /class="figure-n is-word">Not measured</);
  assert.match(html, /\.figure-n\.is-word\{font-size:var\(--fs-small\);[^}]*color:var\(--text-2\)\}/);
  assert.match(c._miniStat('—', 'x', 'var(--text)'), /class="figure-n">—</, 'a dash is a value, not a word');
  assert.doesNotMatch(html, /_miniStat\(Math\.round\(a\.activeMs \/ 60000\) \+ ' min','Active app time','var\(--accent\)'\)/);
});
test('destructive Remove on documents is outlined, not a filled warning button', () => {
  assert.match(html, /class="btn bg btn-sm btn-danger"' \+ _act\('removeDoc'/);
  assert.doesNotMatch(html, /class="btn bno btn-sm"' \+ _act\('removeDoc'/);
});
test('Progress period sits in a card matching the scope card, tops aligned', () => {
  assert.match(html, /\.progress-filters\{align-items:stretch\}\.progress-filters>\*\{margin:0!important\}/);
  // C21-T3/T6: both paddings come from the --space-* scale; the scope card is .scope-box.
  assert.match(html, /\.progress-filters>\.study-label\{[^}]*padding:var\(--space-3\) var\(--space-4\)/);
  assert.match(html, /\.scope-box\{padding:var\(--space-3\) var\(--space-4\)\}/, 'scope card padding the period card mirrors');
  assert.match(grab('sectionPicker'), /<div class="card scope-box">/);
});

test('disabled rating buttons look disabled and do not lift on hover', () => {
  assert.match(html, /\.rating-btn:hover:not\(:disabled\)\{/);
  assert.match(html, /\.rating-btn:disabled\{opacity:\.45;cursor:not-allowed\}/);
});

test('every dropdown uses one themed chevron at the text inset; compact dropdowns a smaller one', () => {
  assert.match(html, /select\.inp\{-webkit-appearance:none;appearance:none;height:42px;background-image:var\(--chev\);[^}]*background-position:right 14px center;[^}]*padding-right:40px!important/);
  assert.match(html, /select\.inp\[style\*="height:3"\],select\.inp\.compact-control\{background-position:right 9px center/);
  assert.match(html, /:root\{--chev:url\(/); assert.match(html, /:root\[data-theme="slate"\]\{--chev:url\(/);
  assert.doesNotMatch(html, /<select[^>]*style="[^"]*background/, 'an inline background would wipe the chevron');
});
test('Quant section links are pills; top-bar model pill is a legible button matching the timer height', () => {
  assert.match(grab('renderQuantHome'), /<a class="seg-link" href="#/);
  assert.match(html, /class="tb-model" title="' \+ esc\(status\.detail\)/);  // C25-T4: status line
  assert.match(html, /\.tb-model\{[^}]*min-height:30px[^}]*color:var\(--text\)/);
  assert.match(html, /\.pomo-chip\{min-height:30px\}/);
});

console.log('ui-alignment.test.js: ' + n + ' passed, 0 failed');
