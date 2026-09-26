#!/usr/bin/env node
// C08-T1 — importing a document never silently loses another one.
// Rule (David, Gate 1): identical → keep one; same document updated → keep the newer file;
// different documents sharing a filename → keep both. Synthetic notes only.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const start = src.indexOf('// ── Document identity on import (C08-T1) ──');
const end = src.indexOf('async function handleFiles(files) {', start);
const ctx = {}; vm.createContext(ctx); vm.runInContext(src.slice(start, end), ctx);
let passed = 0;
const ok = (c, m) => { assert(c, m); passed++; console.log('  PASS ' + m); };

const algebra = '# L03: Matrix groups; quaternions\n\n## Matrix groups\nA field is a set with two operations.';
const algebraV2 = algebra + '\n\n## The quaternion group\nEight elements.';
const metric = '# L03: Continuous mappings between metric spaces\n\n## Continuity\nA map is continuous if preimages of open sets are open.';
const doc = (name, content, t) => ({ name, content, addedAt: t, sourceModified: t });

let r = ctx._applyDocImports([doc('l03.md', algebra, 100)], [doc('l03.md', metric, 200)]);
ok(r.docs.length === 2, 'same filename, different lecture (MATH 71 vs MATH 73 L03): both kept');
ok(r.docs[0].content === algebra, 'the existing lecture is untouched');
ok(r.docs[1].name === 'l03 — L03: Continuous mappings between metric spaces.md', 'the incoming one is named after its title: ' + r.docs[1].name);
ok(r.docs[1].originalName === 'l03.md', 'the original filename is kept on the record');

r = ctx._applyDocImports([doc('l03.md', algebra, 100)], [doc('l03.md', algebraV2, 200)]);
ok(r.docs.length === 1 && r.docs[0].content === algebraV2, 'same lecture, newer file: replaced by the newer version');
ok(r.docs[0].name === 'l03.md', 'an update keeps the name, so cards stay linked');

r = ctx._applyDocImports([doc('l03.md', algebraV2, 300)], [doc('l03.md', algebra, 200)]);
ok(r.docs.length === 1 && r.docs[0].content === algebraV2, 'an older copy never replaces a newer one');
ok(/older/.test(r.notes[0]), 'and the user is told why');

r = ctx._applyDocImports([doc('l03.md', algebra, 100)], [doc('l03.md', algebra, 500)]);
ok(r.docs.length === 1 && /kept one copy/.test(r.notes[0]), 'identical content: one copy kept');

const plain1 = 'the cosets of a subgroup partition the group and each coset has the same size as the subgroup so the order divides';
r = ctx._applyDocImports([doc('notes.txt', plain1, 100)], [doc('notes.txt', plain1 + ' the order of the group', 200)]);
ok(r.docs.length === 1, 'no headings: mostly-the-same text is treated as an update');
r = ctx._applyDocImports([doc('notes.txt', plain1, 100)], [doc('notes.txt', 'stratification ranks categories of people in a hierarchy and meritocracy ranks by merit', 200)]);
ok(r.docs.length === 2, 'no headings: unrelated text is kept as a second document');

r = ctx._applyDocImports([doc('l03.md', algebra, 100)], [doc('l03.md', metric, 200), doc('l03.md', '# L03: Measure\n\nOuter measure.', 300)]);
ok(r.docs.length === 3 && new Set(r.docs.map(d => d.name)).size === 3, 'three courses\' l03.md in one batch: three distinct documents');
ok(ctx._docTitle('\\documentclass{article}\n\\section{Groups}\ntext') === 'Groups', 'LaTeX \\section gives the title for .tex imports');
ok(ctx._docUniqueName('l03.md', '$Q_8$ **and** friends', []) === 'l03 — Q8 and friends.md', 'maths and markdown are stripped from generated names');

// Red-team F2: a generic shared heading is not identity.
const m71 = '# Lecture 3\n\nCosets partition a group and Lagrange gives divisibility of orders.';
const m54 = '# Lecture 3\n\nA space is compact when every open cover admits a finite subcover.';
r = ctx._applyDocImports([doc('l03.md', m71, 100)], [doc('l03.md', m54, 900)]);
ok(r.docs.length === 2 && r.docs[0].content === m71, 'F2: same generic heading, different text: both kept, nothing overwritten');
// Red-team F3: a removed document's course entry does not transfer to a new file of that name.
ctx.S = { subjects: [{ id: 'm71', docNames: ['l05.md'], ai: 'allowed' }] };
r = ctx._applyDocImports([], [doc('l05.md', m54, 100)]);
ok(ctx.S.subjects[0].docNames.length === 0, 'F3: a fresh import never inherits a stale course assignment');
console.log('doc-identity.test.js: ' + passed + ' passed, 0 failed');
