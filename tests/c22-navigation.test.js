'use strict';
const assert = require('assert');
const vm = require('vm');
const { SRC, grab, uiActionSource } = require('./_grab');
(async () => {
  assert.match(SRC, /label:'Today'/);
  assert.match(grab('renderStudyHome'), /<summary>Archived practice<\/summary>/);
  assert.match(grab('renderLibrary'), /sectionTab\('docs', 'Courses'\)/);
  const upload = grab('renderUpload');
  assert.ok(upload.indexOf('+ renderCoursesPanel()') < upload.indexOf('id="drop-zone"'));
  assert.match(SRC, /class="skip-link" href="#view"/);
  assert.match(grab('renderCards'), /id="library-reveal"/);
  assert.match(grab('renderCards'), /inert aria-hidden="true"/);
  assert.match(grab('renderSettings'), /<button type="button" class="tog/);
  const cite = { _sectionForSource: () => ({ id: 's' }), esc: s => s, jsEsc: s => s };
  vm.createContext(cite);
  vm.runInContext(uiActionSource() + grab('_srcCiteLink'), cite);
  assert.match(cite._srcCiteLink('Proof', 'doc', 's'), /^<button /);
  assert.match(grab('_pdfReady'), /import\('\.\/vendor\/pdfjs\/pdf\.mjs'\)/);
  assert.doesNotMatch(SRC, /import \* as pdfjsLib/);
  const destroyed = [], docs = {};
  const book = { docs, loading: {}, pages: {}, token: 0, leases: {}, wanted: null };
  let resolveFirst, releaseFirst;
  const ctx = {
    _greBook: book, console,
    _greBookDoc: async (form) => {
      if (docs[form]) return docs[form];
      if (form === 'first') await new Promise(resolve => { resolveFirst = resolve; });
      return docs[form] = { form, destroy: async () => destroyed.push(form) };
    }
  };
  vm.createContext(ctx);
  vm.runInContext(['_greBookCollect', '_greBookRetire', '_greBookUse'].map(name => grab(name)).join('\n'), ctx);
  const first = ctx._greBookUse('first', async doc => {
    assert.equal(doc.form, 'first');
    await new Promise(resolve => { releaseFirst = resolve; });
    assert.ok(!destroyed.includes('first'), 'a consumer still holds the document');
  });
  await ctx._greBookUse('second', async doc => assert.equal(doc.form, 'second'));
  resolveFirst();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!destroyed.includes('first'));
  releaseFirst(); await first;
  assert.deepEqual(destroyed, ['first']);
  ctx._greBookRetire();
  assert.deepEqual(destroyed, ['first', 'second']);
  assert.deepEqual(Object.keys(docs), []);
  // Both the explicit Exit control and direct Library navigation use teardown.
  let teardowns = 0, confirmed = false, rendered = 0;
  const nav = {
    S: { tab: 'study', studyIntent: 'gre', quant: { origin: 'gre' } },
    _quantTeardown() { teardowns++; nav.S.quant = null; },
    confirmStudyNavigation: () => confirmed,
    render: () => rendered++, document: { getElementById: () => null }
  };
  vm.createContext(nav);
  vm.runInContext(grab('exitQuant') + '\n' + grab('setLibrarySection'), nav);
  nav.exitQuant(); assert.equal(teardowns, 1); assert.equal(nav.S.quant, null);
  nav.S.quant = { origin: 'gre' };
  nav.setLibrarySection('docs'); assert.equal(teardowns, 1); assert.equal(nav.S.tab, 'study');
  confirmed = true; nav.setLibrarySection('docs');
  assert.equal(teardowns, 2); assert.equal(nav.S.quant, null); assert.equal(nav.S.tab, 'library');
  assert.equal(rendered, 2);
  assert.match(grab('render'), /else if \(_greBook.wanted !== null\) _greBookRetire\(\)/);
  console.log('C22 navigation, lazy local import and concurrent GRE document retirement passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
