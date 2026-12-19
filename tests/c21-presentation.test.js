#!/usr/bin/env node
// C21 presentation pins (cycle-21 PLAN T3, T6): the Learn guide renders "##" lines as headings,
// the scope picker precedes the quiz header, Settings carries no colour dots, and the legacy
// token names are gone.
'use strict';
const assert = require('assert'), vm = require('vm');
const { SRC, grab } = require('./_grab');
let n = 0, failed = 0;
function test(name, fn) {
  try { fn(); n++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + String(e.message).split('\n')[0].slice(0, 300)); }
}

// T3 — the Learn guide: a "## Heading" line renders as a heading, never as a literal "##".
const ctx = { S: { docs: [{ name: 'd' }], studyGuide: null }, SVG_ICONS: {}, studySections: () => [], empty: () => '', render: () => {} };
vm.createContext(ctx);
vm.runInContext(['esc', '_mdLite', '_mathNormalize', '_mdHeadings', '_aiRichText', 'renderLearnNew'].map((x) => grab(x)).join('\n'), ctx);
test('T3 guide: a "## Key definitions" line renders as an .md-h heading', () => {
  ctx.S.studyGuide = { sectionTitle: "Lagrange's theorem", loading: false, content: '## Overview\nCosets partition $G$.\n\n## Key definitions\n- **Coset**: $gH$.' };
  const h = ctx.renderLearnNew();
  assert.match(h, /<span class="md-h">Overview<\/span>/, h.slice(0, 400));
  assert.match(h, /<span class="md-h">Key definitions<\/span>/);
  assert.doesNotMatch(h, /##/, 'a literal ## reached the guide');
});
test('T3 guide: the section title and guide text stay escaped', () => {
  ctx.S.studyGuide = { sectionTitle: '<img src=x onerror=alert(1)>', loading: false, content: '## <b>x</b>\n<script>alert(1)</script>' };
  const h = ctx.renderLearnNew();
  assert.doesNotMatch(h, /<img src=x|<script>|<b>x<\/b>/, h);
});

// T3 — the scope box sits in DOM order before the quiz header in both renderQuiz returns.
test('T3 quiz: sectionPicker output precedes the header, never between header and question', () => {
  const body = grab('renderQuiz');
  const rets = body.match(/return warn \+[^;]+;/g) || [];
  assert.ok(rets.length >= 2, 'expected two composed returns, found ' + rets.length);
  for (const r of rets) {
    assert.ok(r.indexOf('picker') >= 0 && r.indexOf('picker') < r.indexOf('header'), 'picker after header in: ' + r);
  }
});

// T3 — Settings: the model catalogue carries no colour dots; provider is stated in words.
test('T3 settings: no colour-dot spans in renderSettings', () => {
  const body = grab('renderSettings');
  assert.doesNotMatch(body, /border-radius:50%/, 'a round dot remains');
  assert.doesNotMatch(body, /background:' \+ (?:m\.)?col/, 'a colour swatch remains');
});

test('T6 inline styles stay below the approved ceiling', () => {
  assert.ok((SRC.match(/style=/g) || []).length < 300);
  assert.doesNotMatch(SRC, /--(?:tx|mut|dim)\b/);
});

// T6 — legacy token names are gone from CSS and JS.
test('T6 tokens: no legacy names (--tx, --mut, --dim, --surf, --brd, --acc, --good, --gold …) remain', () => {
  const legacy = ['tx', 'mut', 'dim', 'surf', 'card', 'card2', 'brd', 'brd2', 'acc', 'acc-strong', 'acc-fill', 'acc-fill-h', 'on-acc', 'acc-t', 'acc-b', 'ring',
    'good', 'partial', 'warn-t', 'on-status', 'gold', 'teal', 'info', 'violet', 'warm', 'topbar', 'veil', 'radius-sm', 'radius', 'radius-lg'];
  const hits = legacy.filter((t) => new RegExp('--' + t.replace(/-/g, '\\-') + '(?![\\w-])').test(SRC));
  assert.deepStrictEqual(hits, []);
});
test('T6 tokens: the --space-* scale is used, and every defined custom property is referenced', () => {
  assert.ok((SRC.match(/var\(--space-\d\)/g) || []).length >= 40, 'space scale barely used');
  const defined = [...new Set([...SRC.matchAll(/(?:^|[{;\s])--([\w-]+)\s*:/g)].map((m) => m[1]))];
  const dead = defined.filter((t) => !new RegExp('var\\(--' + t.replace(/-/g, '\\-') + '[,)]').test(SRC) && !new RegExp("'--" + t + "'").test(SRC));
  assert.deepStrictEqual(dead, []);
});
test('T6 inline styles: fewer than 300 lines carry style="', () => {
  const lines = SRC.split('\n').filter((l) => l.includes('style="')).length;
  assert.ok(lines < 300, lines + ' lines');
});


console.log('c21-presentation.test.js: ' + n + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
