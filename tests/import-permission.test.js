'use strict';
// Production entry points, synthetic PDFs, no provider traffic.
const assert = require('assert');
const vm = require('vm');
const { webcrypto } = require('crypto');
const { grab } = require('./_grab');
const funcs = ['_fileFingerprint', '_docForFile', '_docTitle', '_docShingles', '_docSameDocument', '_docUniqueName', '_docModified', '_docImportDecision', '_forgetDocCourse', '_applyDocImports', '_docCourse', '_docAiAllowed', '_aiAllowedForDocs', '_aiDenied', '_isPlainObject', '_normalizeExtractWarnings', '_recordExtractWarnings', '_importSummary', 'handleFiles', 'genQuiz'];
let ocr = 0, activity = 0;
const c = { crypto: webcrypto, Uint8Array, S: { cfg: { visionOcr: true }, docs: [], subjects: [{ ai: 'allowed', docNames: ['lecture.pdf'] }] },
  extractFile: async () => '# Kant\nNew philosophical material',
  _parseBadExtract: text => ({ clean: text, badPages: [2], total: 2 }),
  hasKey: () => true, getActiveModel: () => ({ prov: 'anthropic' }),
  _visionOcrPages: async () => { ocr++; return {}; },
  setDocs: docs => { c.S.docs = docs; }, saveDocs() {}, lsSet() {}, render() {}, toast() {},
  _scopeInfo: () => ({ docNames: ['lecture.pdf', 'manual.md'] }), activityStart: () => { activity++; }, activityEnd() {},
};
vm.createContext(c); vm.runInContext(funcs.map(n => grab(n)).join('\n'), c);
const file = bytes => ({ name: 'lecture.pdf', lastModified: 2, arrayBuffer: async () => Uint8Array.from(bytes).buffer });
(async () => {
  const a = file([1, 2, 3]), b = file([4, 5, 6]);
  const fingerprint = await c._fileFingerprint(a);
  assert.match(fingerprint, /^[a-f0-9]{64}$/);
  c.S.docs = [{ name: 'lecture.pdf', content: '# Groups\nA group has inverses', sourceFingerprint: fingerprint }];
  await c.handleFiles([b]);
  assert.equal(ocr, 0, 'same filename, different bytes must not transmit images');
  assert.equal(c.S.docs.length, 2, 'different document is retained separately');
  const added = c.S.docs[1];
  assert.equal(c._docAiAllowed(added.name), false);
  await c.handleFiles([b]);
  assert.equal(ocr, 0, 'known but unassigned file remains local');
  c.S.subjects[0].docNames.push(added.name);
  await c.handleFiles([b]);
  assert.equal(ocr, 1, 'exact file assigned to allowed course can use OCR on re-import');
  assert.equal(c.S.docs.length, 2, 'OCR retry preserves resolved document identity');
  await c.handleFiles([a]);
  assert.equal(ocr, 2, 'existing permitted exact file remains usable');
  c.crypto = {};
  await c.handleFiles([a]);
  assert.equal(ocr, 2, 'missing fingerprint support fails closed');
  await c.genQuiz();
  assert.equal(activity, 0, 'mixed-scope quiz denied before starting session or generating');
  console.log('import-permission.test.js: 10 passed, 0 failed');
})().catch(e => { console.error(e); process.exitCode = 1; });
