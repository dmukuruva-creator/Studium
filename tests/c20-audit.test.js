#!/usr/bin/env node
// C20 audit pins — regression tests for the cycle-20 findings F1, F2, F3, F5, F6 and F7.
// (F4 is pinned in tests/test_worklog_wellbeing.py.) Each test encodes the expected behaviour
// and is expected to FAIL against the cycle-20 code, for the reason named in its message.
'use strict';
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { SRC, grab } = require('./_grab');
const ROOT = path.join(__dirname, '..');
let n = 0, failed = 0;
function test(name, fn) {
  try { fn(); n++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + String(e.message).split('\n')[0].slice(0, 300)); }
}

// F1 — vendor integrity. vendor/SHA256SUMS lists every vendored file, VENDOR.md included.
test('F1 vendor: every line of vendor/SHA256SUMS verifies against the file on disk', () => {
  const lines = fs.readFileSync(path.join(ROOT, 'vendor', 'SHA256SUMS'), 'utf8').split('\n').filter(Boolean);
  assert.ok(lines.length >= 40, 'SHA256SUMS lists only ' + lines.length + ' files');
  const bad = [];
  for (const line of lines) {
    const m = /^([0-9a-f]{64}) {2}\.\/(.+)$/.exec(line);
    assert.ok(m, 'malformed SHA256SUMS line: ' + line);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'vendor', m[2]))).digest('hex');
    if (actual !== m[1]) bad.push(m[2] + ' recorded ' + m[1].slice(0, 12) + ' actual ' + actual.slice(0, 12));
  }
  assert.deepStrictEqual(bad, [], 'hash mismatch: ' + bad.join('; '));
});
test('F1 vendor: OFL.txt and each package licence file exist and are non-empty', () => {
  for (const f of ['charis/OFL.txt', 'katex/LICENSE', 'pdfjs/LICENSE', 'atkinson-hyperlegible/LICENSE']) {
    const p = path.join(ROOT, 'vendor', f);
    assert.ok(fs.existsSync(p) && fs.statSync(p).size > 0, f + ' missing or empty');
  }
});

// F2 — verdict words must agree with the stored outcome (S.result.correct = score >= 2).
const verdictCtx = {}; vm.createContext(verdictCtx);
vm.runInContext(grab('_verdict') + grab('verdictHTML'), verdictCtx);
test('F2 verdict: full marks reads Correct', () => {
  assert.match(verdictCtx.verdictHTML(3, 3), /Correct/);
});
test('F2 verdict: 2 of 3 is stored as correct, so it reads "Mostly correct" and never "Partial"', () => {
  const h = verdictCtx.verdictHTML(2, 3);
  assert.doesNotMatch(h, /Partial/, 'score 2 of 3 still reads Partial: ' + h);
  assert.match(h, /Mostly correct/);
});
test('F2 verdict: 1 of 3 reads Partial', () => {
  assert.match(verdictCtx.verdictHTML(1, 3), /Partial/);
});
test('F2 verdict: 0 of 3 reads Incorrect', () => {
  assert.match(verdictCtx.verdictHTML(0, 3), /Incorrect/);
});

// F3 — openCardEditor must make the edited card the displayed card even when the Library
// section scope excludes it. Card 7 is a leech outside the Lagrange section; the Library view
// filters by S.fcFilt and indexes by S.fcIdx, both under S.sectionScope (cardInScope is stubbed
// to honour that scope so the stub is the only fake).
test('F3 openCardEditor: the edited card is the displayed card when the section scope excludes it', () => {
  const S = { tab: 'study', sectionScope: 'sec-lagrange', fcFilt: 'leeches', fcIdx: 0, fcFlipped: true,
    editingCardId: null, librarySection: 'docs', readingDoc: '', quantPaused: false,
    cards: [{ id: 1, sec: 'sec-lagrange', leech: true }, { id: 2, sec: 'sec-lagrange', leech: true }, { id: 7, sec: 'sec-other', leech: true }] };
  const ctx = { S, setTab: (id) => { S.tab = id; },
    _scopeInfo: (scope) => ({ type: 'stub', scope: scope }),
    _cardInScope: (card, scope) => { const s = scope === undefined ? S.sectionScope : scope; return s === 'all' || card.sec === s; },
    _cardPaused: () => false, isCardSuspended: () => false, isLeechCard: (c) => !!c.leech };
  vm.createContext(ctx);
  vm.runInContext(grab('_filteredCards') + grab('openCardEditor'), ctx);
  ctx.openCardEditor(7);
  const shown = ctx._filteredCards(S.fcFilt)[S.fcIdx];
  assert.ok(shown, 'no card displayed at fcIdx ' + S.fcIdx);
  assert.strictEqual(shown.id, 7, 'Library displays card ' + shown.id + ' instead of the edited card 7');
});

// F5 — user-authored card text beginning with "# " is literal text in card bodies. AI and guide
// markdown headings keep their own path (_mdHeadings via richHTML / explain feedback).
const renderCtx = {}; vm.createContext(renderCtx);
vm.runInContext(['esc', '_mdLite', '_mathNormalize', '_mdHeadings', '_richText', '_stmtSplit', '_cardBodyHTML'].map((x) => grab(x)).join(''), renderCtx);
test('F5 card body: "# of Sylow 3-subgroups of S_4: 4" keeps the literal "# of Sylow" text', () => {
  const h = renderCtx._cardBodyHTML('# of Sylow 3-subgroups of S_4: 4');
  assert.doesNotMatch(h, /md-h/, 'rendered as a heading: ' + h);
  assert.match(h, /# of Sylow/);
});
test('F5 card body: "## Notes on C#" keeps the C# text', () => {
  const h = renderCtx._cardBodyHTML('## Notes on C#');
  assert.doesNotMatch(h, /md-h/, 'rendered as a heading: ' + h);
  assert.match(h, /C#/);
});

// F6 — a statement title containing math must sit inside a .math-rich node so KaTeX processes it.
// Structure checked: the stmt-kind label carries math-rich, or some open ancestor before it does.
function openTagsBefore(html, at) {
  const stack = [], re = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g; let m;
  while ((m = re.exec(html)) && m.index < at) {
    if (m[1]) stack.pop(); else if (!/\/$/.test(m[3])) stack.push(m[3]);
  }
  return stack;
}
test('F6 statement title: the kind label "Theorem ($p$-groups)." is inside a math-rich node', () => {
  const h = renderCtx._cardBodyHTML('Theorem ($p$-groups). Every p-group has nontrivial center.');
  const at = h.indexOf('<span class="stmt-kind');
  assert.ok(at >= 0, 'no stmt-kind label: ' + h);
  const own = h.slice(at, h.indexOf('>', at));
  const ancestors = openTagsBefore(h, at);
  assert.ok(/\bmath-rich\b/.test(own) || ancestors.some((t) => /\bmath-rich\b/.test(t)),
    'kind label is outside any math-rich node: ' + h.slice(0, 200));
});

// F7 — print sheet. Selectors chosen from the current markup:
//   review elapsed time: renderToday's metaHTML part 'Elapsed ' + _todayElapsedLabel(); the
//     expected hook is class "review-elapsed" on that element, hidden by the print rule.
//   exam timer: <p class="timer-text" aria-label="Elapsed time"> (renderExam, line ~9692).
//   source citation: <span class="src-cite"> from _srcCiteLink; must not be hidden.
//   Library group labels: must not be hidden; the test forbids the print rule from hiding a
//     bare text element (p, span, h2, h3) or the group/src-cite classes.
const printCss = (() => {
  const i = SRC.indexOf('@media print'); let depth = 0; const k = SRC.indexOf('{', i);
  for (let j = k; j < SRC.length; j++) { if (SRC[j] === '{') depth++; else if (SRC[j] === '}' && --depth === 0) return SRC.slice(k, j + 1); }
  return '';
})();
const hiddenInPrint = [];
for (const m of printCss.matchAll(/([^{}]+)\{[^}]*display:\s*none\s*!important/g)) hiddenInPrint.push(...m[1].split(',').map((x) => x.trim()));
test('F7 print: the review elapsed-time element is marked and hidden', () => {
  assert.match(grab('renderToday'), /review-elapsed/, 'renderToday does not mark the elapsed label with class review-elapsed');
  assert.ok(hiddenInPrint.includes('.review-elapsed'), '.review-elapsed not hidden in @media print; hidden: ' + hiddenInPrint.join(' '));
});
test('F7 print: the exam .timer-text is hidden', () => {
  assert.ok(hiddenInPrint.includes('.timer-text'), '.timer-text not hidden in @media print; hidden: ' + hiddenInPrint.join(' '));
});
test('F7 print: the source citation and Library group labels are not hidden', () => {
  assert.match(grab('_srcCiteLink'), /class="src-cite"/);
  for (const sel of ['.src-cite', '.group-label', 'p', 'span', 'h2', 'h3']) {
    assert.ok(!hiddenInPrint.includes(sel), sel + ' is hidden in @media print');
  }
});

console.log('c20-audit.test.js: ' + n + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
