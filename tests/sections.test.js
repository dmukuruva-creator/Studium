#!/usr/bin/env node
// headingMatches / _looksLikeHeading unit tests — run: node tests/sections.test.js
// PDF text extraction of a real book (e.g. "The Quant Compendium") emits printed
// table-of-contents lines, ALL-CAPS running page-headers repeated on every page,
// numeric data/table rows, and code as pseudo-headings. Left unchecked, one book
// explodes into hundreds of bogus "sections" that flood every section <select>.
// These tests pin the heading detector's discipline. Functions are EXTRACTED
// from studium.html at runtime (no copy/paste drift).

const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

function grab(name) {
  // Match `async function` too: scanning for a bare '\nfunction ' walks straight past
  // an async declaration and over-captures the next function's body into this one,
  // which silently broke the extraction of _reconstructPageText (cycle 01, T5).
  const re = new RegExp('\\n(?:async )?function ' + name + '\\s*\\(');
  const i = SRC.search(re);
  if (i < 0) throw new Error('Could not find function ' + name + ' in studium.html');
  const from = i + 1;
  const rest = SRC.slice(from + 10);
  const nxt = rest.search(/\n(?:async )?function [A-Za-z_$]/);
  return SRC.slice(from, nxt < 0 ? SRC.length : from + 10 + nxt);
}

eval(grab('_looksLikeHeading'));
eval(grab('_texSectionTitle'));
eval(grab('headingMatches'));

let pass = 0, fail = 0;
function t(name, cond) { if (cond) { pass++; } else { fail++; console.log('  FAIL: ' + name); } }

// ── _looksLikeHeading: rejects the three PDF pseudo-heading classes ─────────
t('accepts a prose title', _looksLikeHeading('The Limit Order Book') === true);
t('accepts ALL-CAPS chapter title', _looksLikeHeading('CHAPTER 5. CORE TERMINOLOGY') === true);
t('rejects ToC dot-leaders (spaced)', _looksLikeHeading('Where Does the Edge Come From? . . . . . 12') === false);
t('rejects ToC dot-leaders (solid)', _looksLikeHeading('Private Equity ...... 64') === false);
t('rejects ellipsis leader', _looksLikeHeading('Commodities … 12') === false);
t('rejects pure number row', _looksLikeHeading('500') === false);
t('rejects multi-number data row', _looksLikeHeading('1500 0 1500 3000') === false);
t('rejects decimal data row', _looksLikeHeading('0.08 0.1 0.12 0.14 0.16') === false);
t('rejects assignment code', _looksLikeHeading('signal = pd.DataFrame(index=rank.index)') === false);
t('rejects import code', _looksLikeHeading('import pandas as pd , numpy as np') === false);
t('rejects code comment w/ operators', _looksLikeHeading('252 trading days ~ 12 months ; 21 trading days') === false);
t('allows short real heading', _looksLikeHeading('Adverse Selection') === true);
t('rejects too-short', _looksLikeHeading('ok') === false);

// ── Regression: column/hyphenation fragments and code lines that used to flood
//    the Study Scope dropdown of a PDF-extracted book (see screenshots 2026-07-19)
t('rejects lowercase hyphenation fragment "nance"', _looksLikeHeading('nance') === false);
t('rejects lowercase hyphenation fragment "erence"', _looksLikeHeading('erence') === false);
t('rejects mid-word fragment "ing Ladder"', _looksLikeHeading('ing Ladder') === false);
t('rejects fragment with trailing paren "perity 4)"', _looksLikeHeading('perity 4)') === false);
t('rejects relational-operator line', _looksLikeHeading('z > + 2: go short the spread') === false);
t('rejects Python block colon', _looksLikeHeading('class Trader :') === false);
t('rejects snake_case code line', _looksLikeHeading('if best_bid and best_ask :') === false);
t('rejects tokenised call punctuation', _looksLikeHeading('if buy_size > 0: orders . append ( Order )') === false);
t('rejects ≤ operator', _looksLikeHeading('if T ≤ 0 or sigma ≤ 0:') === false);
t('rejects lowercase formula fragment', _looksLikeHeading('(neutral) FV – FV + 2 (symmetric)') === false);
// ── Regression: real headings that contain ordinary English "keywords" must
//    survive — the fix must not blanket-reject for/and/in/is/or as if they were code
t('keeps heading with "and"', _looksLikeHeading('Calls and Puts') === true);
t('keeps heading with "in"', _looksLikeHeading('Linear Regression in Finance') === true);
t('keeps em-dash heading', _looksLikeHeading('Volatility Regime Detection — GARCH') === true);
t('keeps parenthetical heading', _looksLikeHeading('Pairs Trading (Statistical Arbitrage)') === true);
t('keeps colon-in-middle heading', _looksLikeHeading('Options and the Greeks: A Complete Reference') === true);

// ── headingMatches: end-to-end on Quant-Compendium-like extracted text ──────
const sample = [
  'The Limit Order Book',
  'CHAPTER 4. HIGH-FREQUENCY TRADING AND MARKET MICROSTRUCTURE',
  'x 300 ← BEST ASK',
  'BID (BUY) SIDE',
  'CHAPTER 4. HIGH-FREQUENCY TRADING AND MARKET MICROSTRUCTURE',
  '500',
  '1100',
  '1500 0 1500 3000',
  'The Square-Root Law of Market Impact',
  'CHAPTER 4. HIGH-FREQUENCY TRADING AND MARKET MICROSTRUCTURE',
  '0.08 0.1 0.12 0.14 0.16 0.18 0.2',
  'import pandas as pd , numpy as np',
  '# 252 trading days ~ 12 months ; 21 trading days ~ 1 month',
  'signal = pd . DataFrame (0.0 , index = rank . index)',
  'CHAPTER 4. HIGH-FREQUENCY TRADING AND MARKET MICROSTRUCTURE',
  'CHAPTER 5. CORE TERMINOLOGY',
  'Performance Metrics',
].join('\n');

const secs = headingMatches(sample);
const titles = secs.map(function (s) { return s.title; });

t('no data/code/ToC survives', !titles.some(function (x) {
  return /^\d[\d\s.]*$/.test(x) || /[=~]/.test(x) || /\.{3,}|(?:\.\s){2,}/.test(x);
}));
t('running page-header collapses to one', titles.filter(function (x) {
  return x === 'CHAPTER 4. HIGH-FREQUENCY TRADING AND MARKET MICROSTRUCTURE';
}).length === 1);
// Only markdown / numbered / "Chapter X" / ALL-CAPS lines are headings by
// design; mixed-case prose lines are body text, not headings.
t('real chapter headings kept', titles.indexOf('CHAPTER 5. CORE TERMINOLOGY') >= 0
  && titles.indexOf('BID (BUY) SIDE') >= 0);
t('section count is sane (not a flood)', secs.length <= 5);

// ── Regression: normal markdown headings are untouched ─────────────────────
const md = headingMatches('# Intro\nsome text\n## Details\nmore\n## Details\neven more');
t('markdown headings still parse', md.length === 3 && md[0].title === 'Intro' && md[1].level === 2);
t('markdown dup <=3x kept (not a page-header)', md.filter(function (s) { return s.title === 'Details'; }).length === 2);

// ── C08-T4: numbered list items are not sections; .tex markers are ─────────
const lecture = ['# L04: Subgroups', '', '## Subgroups', 'A subset H is a subgroup iff:', '', '1.  $H\\neq\\varnothing$, and',
  '2.  $G$ is abelian if and only if $H$ is;', '3.  Closure under products.', '', '## Kernels', 'Text.'].join('\n');
const lt = headingMatches(lecture).map(function (s) { return s.title; });
t('markdown lecture: list items are not headings', lt.join('|') === 'L04: Subgroups|Subgroups|Kernels');
const plainNumbered = ['1. Introduction', 'Body.', '2. $x^2$ is even when x is even,', '3. Main Results'].join('\n');
const pt = headingMatches(plainNumbered).map(function (s) { return s.title; });
t('plain text: numbered headings kept, maths/comma lines rejected', pt.join('|') === 'Introduction|Main Results');
const tex = ['\\documentclass{article}', '% SECTION: READING', 'Read D&F 2.3.', '% SECTION: CORE', '\\subsection*{Cyclic groups}', 'A group is cyclic if...',
  '\\subsection*{Subgroups generated by a subset}', 'Text.', '% SECTION: QUESTIONS', 'Q1.'].join('\n');
const tx = headingMatches(tex);
t('.tex: % SECTION markers and \\subsection* give real titles', tx.map(function (s) { return s.title; }).join('|') === 'Reading|Core|Cyclic groups|Subgroups generated by a subset|Questions');
t('.tex: subsections nest under their marker', tx[2].level === 2 && tx[1].level === 1);

// ── Red-team F7 (cycle 08 audit) ────────────────────────────────────────────
const texHard = ['\\section{Groups}\\label{sec:g}', 'a', '\\section{The group $\\mathbb{Z}/n\\mathbb{Z}$}', 'b', '\\section{Cosets} % lecture 4', 'c'].join('\n');
t('F7: \\section with \\label, braced maths or a trailing comment', headingMatches(texHard).map(function (s) { return s.title; }).join('|') === 'Groups|The group $\\mathbb{Z}/n\\mathbb{Z}$|Cosets');
const mdChapters = ['# Course notes', 'intro', 'CHAPTER 1 GROUPS', 'text', '## Section', 'x'].join('\n');
t('F7: ALL-CAPS chapter lines still split a markdown doc', headingMatches(mdChapters).some(function (s) { return s.title === 'CHAPTER 1 GROUPS'; }));
const pdfOneHash = ['1. Introduction', 'Body.', '# Sylow subgroups and their counts', '2. Applications'].join('\n');
t('F7: one "#" row in PDF text does not disable numbered headings', headingMatches(pdfOneHash).map(function (s) { return s.title; }).indexOf('Applications') >= 0);
t('F7: lower-case "% SECTION:" prose in a .md is not a heading', headingMatches('% SECTION: grading weights 20%\ntext').length === 0);

console.log('\nsections.test.js: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
