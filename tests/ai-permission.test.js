#!/usr/bin/env node
// C08-T3 — a manual-only course's notes and cards never reach an AI provider.
// Exercises the transport guard every /proxy request passes through, in each provider shape,
// plus course persistence across imports. Synthetic notes only.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');
const block = src.slice(src.indexOf('function activeSubjects() {'), src.indexOf('function createCourse() {'));
let passed = 0; const ok = (c, m) => { assert(c, m); passed++; console.log('  PASS ' + m); };

const topology = 'A topological space is compact if every open cover of the space has a finite subcover.\nThe continuous image of a compact space is compact, by pulling back an open cover.';
const algebra = 'A subgroup N of G is normal if gNg^{-1} = N for every g in G, equivalently gN = Ng for all g.\nKernels of homomorphisms are always normal subgroups.';
const S = {
  docs: [{ name: 'topology.md', content: topology }, { name: 'algebra.md', content: algebra }, { name: 'loose.md', content: 'An unassigned note about metric spaces and the triangle inequality for distances.' }],
  subjects: [{ id: 'm54', name: 'MATH 54', docNames: ['topology.md'], ai: 'manual' }, { id: 'm71', name: 'MATH 71', docNames: ['algebra.md'], ai: 'allowed' }],
  cards: [{ id: 1, authored: 'self', courseId: 'm54', front: 'State the tube lemma precisely.', back: 'For compact Y, an open set containing x0 × Y contains a tube W × Y.' }],
  sectionScope: 'all',
};
const sent = [];
const ctx = { S, window: { fetch: async (url, init) => { sent.push(url); return { ok: true }; } }, JSON, String, Array, Object, Math, Promise, Error,
  _scopeInfo: scope => scope === 'subj:m71' ? { docNames: ['algebra.md'] } : scope === 'subj:m54' ? { docNames: ['topology.md'] } : { docNames: S.docs.map(d => d.name) } };
vm.createContext(ctx); vm.runInContext(block, ctx); ctx._installAiGuard();
const fetch = ctx.window.fetch;
const post = (url, body) => fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(() => 'sent', e => 'blocked: ' + e.message);

(async () => {
  ok(ctx._docAiAllowed('algebra.md') && !ctx._docAiAllowed('topology.md') && !ctx._docAiAllowed('loose.md'), 'allowed / manual / no-course documents classified');
  ok(ctx._aiAllowedForScope('subj:m71') && !ctx._aiAllowedForScope('subj:m54') && !ctx._aiAllowedForScope('all'), 'a scope is AI-allowed only if every document in it is');

  const line = topology.split('\n')[0];
  let r = await post('/proxy/anthropic', { system: [{ type: 'text', text: 'tutor' }], messages: [{ role: 'user', content: 'Notes:\n' + line }] });
  ok(r.startsWith('blocked'), 'Anthropic request carrying manual-only notes is refused');
  r = await post('/proxy/openai', { messages: [{ role: 'system', content: 'x' }, { role: 'user', content: line.replace(/ /g, '   ') }] });
  ok(r.startsWith('blocked'), 'OpenAI shape, whitespace changed: still refused');
  r = await post('/proxy/google', { contents: [{ role: 'user', parts: [{ text: 'Context: ' + topology.split('\n')[1] }] }] });
  ok(r.startsWith('blocked'), 'Gemini shape (a fallback provider): refused');
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: 'Rephrase: State the tube lemma precisely.' }] });
  ok(r.startsWith('blocked'), 'a self-authored card from a manual-only course is refused');
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: S.docs[2].content }] });
  ok(r.startsWith('blocked'), 'a document in no course is manual only');
  ok(sent.length === 0, 'zero requests left the app for any of the refused calls');

  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: algebra }] });
  ok(r === 'sent' && sent.length === 1, 'an AI-allowed course\'s notes are sent normally');
  r = await fetch('/keychain/status', { method: 'GET' }).then(() => 'sent');
  ok(r === 'sent' && sent.length === 2, 'non-AI requests are untouched');

  S.docs.push({ name: 'new-lecture.md', content: 'fresh import' });
  ok(ctx.activeSubjects().length === 2 && ctx.activeSubjects()[0].docNames[0] === 'topology.md', 'importing a new document keeps every course (no more doc-set invalidation)');
  const header = '> Prepared notes for personal study; not a lecture transcript. Sources cited per statement.';
  S.docs[0].content = header + '\n' + topology; S.docs[1].content = header + '\n' + algebra;
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: S.docs[1].content }] });
  ok(r === 'sent', 'a header shared by every export does not block the AI-allowed course');
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: header + '\n' + topology.split('\n')[1] }] });
  ok(r.startsWith('blocked'), 'but the manual-only course\'s own text is still refused');
  S.subjects[1].ai = 'manual';
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: algebra }] });
  ok(r.startsWith('blocked'), 'switching a course back to manual only takes effect immediately');

  // Red-team F1 / F6 (cycle 08 audit): the guard must hold for short lines, unsampled lines,
  // reworded line starts, uninspectable bodies and AI-made cards of a manual-only course.
  S.subjects[1].ai = 'allowed';
  const shortLines = ['Def: X compact if every open cover', 'has a finite subcover of X.', 'Thm: closed subsets of compact', 'spaces are compact, always.'].join('\n');
  S.docs.push({ name: 'short.md', content: shortLines }); S.subjects[0].docNames.push('short.md'); S.docsVersion = 2;
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: 'Section:\n' + shortLines }] });
  ok(r.startsWith('blocked'), 'F1: a note made only of short lines is refused');
  const long = Array.from({ length: 100 }, (_, i) => 'Line ' + i + ' of the manual note states lemma ' + i + ' about nets converging in space X').join('\n');
  S.docs.push({ name: 'long.md', content: long }); S.subjects[0].docNames.push('long.md'); S.docsVersion = 3;
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: long.split('\n')[37] }] });
  ok(r.startsWith('blocked'), 'F1: any single line of a long manual note is refused, not just sampled ones');
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: '**Theorem 3.** ' + topology.split('\n')[1].replace('The ', '') }] });
  ok(r.startsWith('blocked'), 'F1: a reworded or relabelled line start is still refused');
  r = await fetch('/proxy/anthropic').then(() => 'sent', e => 'blocked');
  ok(r === 'blocked', 'F1: a /proxy request whose body cannot be inspected is refused');
  S.cards.push({ id: 2, front: 'What does the tube lemma say about compact factors?', back: 'Open sets containing a slice contain a tube around it.', sourceDoc: 'topology.md' });
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: 'Rephrase: What does the tube lemma say about compact factors?' }] });
  ok(r.startsWith('blocked'), 'F6: an AI-generated card of a manual-only course is refused');
  S.cards.push({ id: 3, front: 'Sylow I?', back: 'p-Sylow exist', courseId: 'm54', authored: 'self' });
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: 'Rephrase: Sylow I? / p-Sylow exist' }] });
  ok(r.startsWith('blocked'), 'F1/A6: a two-word card from a manual-only course is refused');
  r = await post('/proxy/anthropic', { messages: [{ role: 'user', content: 'Grade my answer: kernels of homomorphisms are always normal subgroups because conjugates fix the identity.' }] });
  ok(r === 'sent', 'an allowed course\'s own text still goes through (no over-blocking)');
  console.log('ai-permission.test.js: ' + passed + ' passed, 0 failed');
})().catch(e => { console.error(e); process.exit(1); });
