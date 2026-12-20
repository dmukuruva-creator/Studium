#!/usr/bin/env node
// C20-T5 — chrome and print. The presentation standard allows no emoji or pictographs, no icon
// rail, and requires a print sheet; the Leech "Edit" button must reach the card editor.
'use strict';
const assert = require('assert'), vm = require('vm');
const { SRC, grab, uiActionSource } = require('./_grab');
let n = 0, failed = 0;
function test(name, fn) {
  try { fn(); n++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + String(e.message).split('\n')[0].slice(0, 200)); }
}

// Emoji and pictograph ranges. Arrows U+2190–U+2193 (← ↑ → ↓) are typographic punctuation and
// stay; ∎ (U+220E, end of proof) is a mathematical operator, not a pictograph.
function pictograph(cp) {
  return (cp >= 0x1F000 && cp <= 0x1FAFF) || (cp >= 0x2600 && cp <= 0x27BF) || (cp >= 0x2300 && cp <= 0x23FF)
    || (cp >= 0x2460 && cp <= 0x24FF) || (cp >= 0x25A0 && cp <= 0x25FF) || (cp >= 0x2B00 && cp <= 0x2BFF)
    || cp === 0xFE0F || cp === 0x200D || (cp >= 0x2194 && cp <= 0x21FF) || (cp >= 0x2900 && cp <= 0x297F);
}
test('no emoji or pictograph code points in studium.html, literal or escaped', () => {
  const hits = [];
  for (const ch of SRC) { const cp = ch.codePointAt(0); if (pictograph(cp)) hits.push(ch + ' U+' + cp.toString(16).toUpperCase()); }
  for (const m of SRC.matchAll(/\\u\{([0-9a-fA-F]{4,6})\}|\\u([0-9a-fA-F]{4})|&#x([0-9a-fA-F]{2,6});|&#(\d{3,7});/g)) {
    const cp = m[4] ? parseInt(m[4], 10) : parseInt(m[1] || m[2] || m[3], 16);
    if (pictograph(cp)) hits.push(m[0]);
  }
  assert.deepStrictEqual(hits, [], 'pictographs: ' + hits.slice(0, 8).join(', '));
});
test('no decorative inline SVG icon sets; the icon rail is gone', () => {
  const svgs = SRC.match(/<svg\b/g) || [];
  // The only SVG left is the Pomodoro dial, which draws time remaining (data, not an icon).
  assert.ok(svgs.length <= 1, svgs.length + ' <svg> tags');
  assert.doesNotMatch(SRC, /TAB_ICONS|id="sidebar"|function buildSidebar/);
});
test('text navigation: Study · Library · Progress · Settings through setTab, current place marked', () => {
  const ctx = { S: { tab: 'library' }, TABS: [{ id: 'study', label: 'Study' }, { id: 'library', label: 'Library' }, { id: 'progress', label: 'Progress' }],
    _attentionItems: () => [{ tab: 'study' }], esc: String, el: { innerHTML: '' } };
  ctx.document = { getElementById: (id) => id === 'nav' ? ctx.el : null };
  vm.createContext(ctx); vm.runInContext(uiActionSource() + grab('buildNav'), ctx); ctx.buildNav();
  const h = ctx.el.innerHTML;
  ['Study', 'Library', 'Progress', 'Settings'].forEach((w) => assert.match(h, new RegExp('>' + w + '(<|$)')));
  assert.match(h, /data-act="setTab" data-args="\["library"\]" aria-current="page"/);
  assert.match(h, /<span class="nav-count" aria-hidden="true">1<\/span>/);
  assert.match(SRC, /<nav id="nav" aria-label="Primary">/);
});
test('the timer chip is plain text: mode and time, no ring', () => {
  const src = grab('renderPomo');
  assert.match(src, /'<span class="pomo-mode-lbl">' \+ POMO_MODES\[S\.pomo\.mode\] \+ '<\/span>'/);
  assert.doesNotMatch(src.split('var panel')[0], /_pomoRing\(/);
});

// Print sheet (DESIGN_SPEC §6).
const printBlocks = [...SRC.matchAll(/@media print\s*\{/g)];
test('a print block exists', () => assert.ok(printBlocks.length >= 1));
const printCss = (() => {
  const i = SRC.indexOf('@media print'); let depth = 0, k = SRC.indexOf('{', i);
  for (let j = k; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) return SRC.slice(k, j + 1); }
  return '';
})();
test('print hides navigation, the top bar, timers and buttons', () => {
  const hidden = /([^{}]+)\{[^}]*display:\s*none\s*!important/g; const sel = [];
  for (const m of printCss.matchAll(hidden)) sel.push(...m[1].split(',').map((x) => x.trim()));
  ['#topbar', '#nav', 'button', '.pomo-panel'].forEach((s) => assert.ok(sel.includes(s), s + ' not hidden in print: ' + sel.join(' ')));
});
test('print is black on white, serif, full width, with @page margins and no clipped scroller', () => {
  assert.match(printCss, /@page\s*\{[^}]*margin:\s*18mm/);
  assert.match(printCss, /--bg:\s*#fff/i); assert.match(printCss, /--text:\s*#000/i);
  assert.match(printCss, /overflow:\s*visible/); assert.match(printCss, /#view\{[^}]*max-width:\s*none/);
  assert.match(printCss, /break-inside:\s*avoid/); assert.match(printCss, /content-visibility:\s*visible/);
});

// The Leech panel's Edit button called setTab('cards'), which is not a tab id (02-navigation-ia
// §2.2), so the editor never opened. Every literal setTab target must be a real tab.
test('every literal setTab target is a real tab id', () => {
  const ids = new Set(['study', 'library', 'progress', 'settings']);
  const bad = [...SRC.matchAll(/setTab\(\\?'([\w-]+)\\?'\)/g)].map((m) => m[1]).filter((id) => !ids.has(id));
  assert.deepStrictEqual(bad, [], 'unknown tab ids: ' + bad.join(', '));
});
test('Leech Edit opens the Library card editor on that card', () => {
  assert.match(grab('renderToday'), /_act\('openCardEditor', \[fc\.id\]\) \+ '>Edit<\/button>'/);
  const cards = [{ id: 1 }, { id: 2 }, { id: 7 }];
  const S = { tab: 'study', fcFilt: 'due', fcIdx: 0, fcFlipped: true, editingCardId: null, librarySection: 'docs', readingDoc: 'x' };
  const ctx = { S, _filteredCards: (f) => f === 'all' ? cards : [], setTab: (id) => { S.tab = id; } };
  vm.createContext(ctx); vm.runInContext(grab('openCardEditor'), ctx); ctx.openCardEditor(7);
  assert.strictEqual(S.tab, 'library'); assert.strictEqual(S.librarySection, 'cards');
  assert.strictEqual(S.fcFilt, 'all'); assert.strictEqual(S.fcIdx, 2); assert.strictEqual(S.editingCardId, 7);
  // Declining to leave an active session restores the Library state untouched.
  const S2 = { tab: 'study', fcFilt: 'due', fcIdx: 3, fcFlipped: true, editingCardId: null, librarySection: 'docs', readingDoc: '' };
  const ctx2 = { S: S2, _filteredCards: () => cards, setTab: () => {} };
  vm.createContext(ctx2); vm.runInContext(grab('openCardEditor'), ctx2); ctx2.openCardEditor(2);
  assert.strictEqual(S2.editingCardId, null); assert.strictEqual(S2.fcFilt, 'due'); assert.strictEqual(S2.librarySection, 'docs');
});

console.log('chrome-print.test.js: ' + n + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
