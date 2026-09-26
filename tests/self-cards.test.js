#!/usr/bin/env node
// C08-T2 — a self-authored card is an ordinary FSRS card, scoped to its course, never AI-made.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
function grab(name) {
  const at = src.indexOf('\nfunction ' + name + '(');
  assert(at >= 0, 'missing ' + name);
  return src.slice(at + 1, at + 1 + src.slice(at + 1).search(/\n(async )?function |\n\/\/ /));
}
let passed = 0; const ok = (c, m) => { assert(c, m); passed++; console.log('  PASS ' + m); };
const S = { docs: [{ name: 'topology.md' }], subjects: [{ id: 'm54', name: 'MATH 54', docNames: ['topology.md'], ai: 'manual' }, { id: 'socy', name: 'SOCY 2', docNames: [], ai: 'manual' }], cards: [], sectionScope: 'all' };
const ctx = { S, fsrsLib: () => ({ createEmptyCard: () => ({ reps: 0, state: 0 }) }),
  _sectionForSource: () => null,
  _scopeInfo: scope => scope === 'subj:socy' ? { type: 'subject', scope, docNames: [] } : scope === 'subj:m54' ? { type: 'subject', scope, docNames: ['topology.md'] } : { type: 'all', scope: 'all', docNames: ['topology.md'] } };
vm.createContext(ctx);
['_docCourse', '_newSelfCard', '_cardInScope', '_selfCardDuplicate'].forEach(n => vm.runInContext(grab(n), ctx));

const fromDoc = ctx._newSelfCard({ front: ' State the tube lemma. ', back: 'For compact $Y$…', doc: 'topology.md', locator: 'Munkres §26' }, 1);
ok(fromDoc.authored === 'self' && fromDoc.front === 'State the tube lemma.', 'marked self-authored, text trimmed');
ok(fromDoc.fsrs && fromDoc.fsrs.reps === 0, 'enters FSRS as a new card, due now');
ok(fromDoc.courseId === 'm54', 'course follows the source document');
ok(fromDoc.sourceLocator === 'Munkres §26' && fromDoc.sourceSection === '', 'free-text source kept; no guessed section');
const noDoc = ctx._newSelfCard({ front: 'Define meritocracy.', back: 'Stratification by merit.', course: 'socy' }, 2);
ok(noDoc.courseId === 'socy' && noDoc.sourceDoc === '', 'a card can belong to a course with no imported notes (SOCY route)');
ok(ctx._cardInScope(noDoc, 'subj:socy'), 'and it appears when that course is the study scope');
ok(!ctx._cardInScope(noDoc, 'subj:m54'), 'and not in another course');
ok(ctx._cardInScope(fromDoc, 'subj:m54'), 'a document-sourced self card appears in its course');
ok(!/callAI|fetch|stream/.test(grab('saveNewCard') + grab('_newSelfCard') + grab('renderNewCardForm')), 'the authoring path contains no AI or network call');
const existing = [{ front: 'What is α?' }, { front: "Compute $f'(x)$" }, { front: '$\\mathbb{Z}/n$' }];
ok(!ctx._selfCardDuplicate(existing, 'What is β?') && !ctx._selfCardDuplicate(existing, 'Compute $f(x)$') && !ctx._selfCardDuplicate(existing, '$\\mathbb{Z}^n$'), 'F8: cards differing only in maths or Greek letters are not duplicates');
ok(ctx._selfCardDuplicate(existing, '  what is   α? '), 'F8: the same front, differently spaced or cased, is a duplicate');
console.log('self-cards.test.js: ' + passed + ' passed, 0 failed');
