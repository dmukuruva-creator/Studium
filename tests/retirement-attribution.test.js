'use strict';
const assert = require('assert');
const vm = require('vm');
const { grab } = require('./_grab');
const names = ['_hashText', '_qidOf', '_qRetired', '_qretiredSanitize', '_bankFind', '_bankRetire', 'saveQretired', '_bankEligible', '_bankSectionFor', 'flagQ'];
function tab(store) {
  const messages = [];
  const c = { S: { qretired: {}, qbank: {}, queue: [], qi: 0 }, BANK_REUSE_DAYS: 3,
    localStorage: { getItem: k => store[k] || null },
    lsGet: k => store[k] ? JSON.parse(store[k]) : null,
    lsSet: (k, v) => { store[k] = JSON.stringify(v); return true; },
    toast: msg => messages.push(msg), messages, saveQbank: () => {}, deleteQ: () => {} };
  vm.createContext(c); names.forEach(n => vm.runInContext(grab(n), c)); return c;
}
(async () => {
const shared = {}, a = tab(shared), b = tab(shared);
for (const [c, question] of [[a, 'State Fermat’s theorem.'], [b, 'Define a group.']]) {
  c._bankRetire('', c._qidOf({ question }), 'unclear', 1, question);
  assert.strictEqual(await c.saveQretired(), true);
}
assert.equal(Object.keys(JSON.parse(shared.sd_qretired)).length, 2, 'stale tab preserves earlier retirement');
assert(a._qRetired(a._qidOf({ question: 'Define a group' })), 'open tab sees other tab decision');
for (const question of ["State Fermat's theorem", 'State  Fermat’s theorem.', 'State\nFermat’s theorem.', 'State\u00a0Fermat’s theorem.']) {
  assert(a._qRetired(a._qidOf({ question })), 'cosmetic variant remains retired: ' + question);
}
// Old bank IDs and retirement IDs still work after canonicalization changes.
const legacy = tab({ sd_qretired: JSON.stringify({ old: { reason: 'wrong', question: 'Define  a ring.', at: 1 } }) });
assert(!legacy._bankEligible({ qid: 'legacy-hash', q: { question: 'Define a ring' } }, Date.now()));
const section = { id: 'child', doc: 'algebra', title: 'Cosets', path: 'Groups / Cosets' };
for (const q of [{ sourceSectionId: 'parent' }, { sourceSection: 'Groups' }, { sourceDoc: 'other' }, { sourceSectionId: 'child', sourceSection: 'Groups' }]) {
  assert.strictEqual(a._bankSectionFor(q, [section]), null, 'conflicting source must stay quarantined');
}
assert.strictEqual(a._bankSectionFor({}, [section]), section);
assert.strictEqual(a._bankSectionFor({ sourceSectionId: 'child', sourceSection: 'Cosets', sourceDoc: 'algebra' }, [section]), section);
const blocked = tab({}); blocked.lsSet = () => false;
blocked.S.queue = [{ question: 'Unsaved flag' }]; await blocked.flagQ('unclear');
assert.match(blocked.messages[0], /could not be saved/);
assert.doesNotMatch(blocked.messages[0], /will not be asked again/);
const unreadable = tab({}); unreadable.localStorage.getItem = () => { throw Error('blocked'); };
let writes = 0; unreadable.lsSet = () => { writes++; return true; };
assert.strictEqual(await unreadable.saveQretired(), false); assert.equal(writes, 0);
console.log('PASS retirement persistence, legacy/cosmetic variants, attribution contradictions, and storage failure honesty');

})().catch(e => { console.error(e); process.exitCode = 1; });
