'use strict';
const assert = require('assert');
const vm = require('vm');
const { grab, uiActionSource } = require('./_grab');
async function run(response, numeric = null) {
  const attempts = [], cards = [];
  const c = { S: {}, render() {}, _tryNumericGrade: () => numeric, gradeCloze: () => null,
    streamGrade: async () => { if (response instanceof Error) throw response; return JSON.stringify(response); },
    pj: JSON.parse, _recordQuizAttempt: (...a) => attempts.push(a), _autoAddMissedCard: (...a) => cards.push(a) };
  vm.createContext(c); vm.runInContext(grab('_scoreExam'), c);
  const q = { id: 'q', question: 'Explain compactness', answer: 'Reference', topic: 'Topology' };
  const me = { startTime: 0, endTime: 1000, questions: [q], answers: [{ q, answer: 'My preserved answer' }] };
  await c._scoreExam(me);
  Object.assign(c, {esc:String, _mathNormalize:String, badge:()=>'', _sourceTextForQuestion:()=>''});
  // C20-T4: the report renders through the shared content-component helpers.
  for (const n of ['_verdict','verdictHTML','_strengthWord','metaHTML','_mdHeadings','_richText','richHTML','promptHTML','attemptHTML','referenceHTML','answerPairHTML','noteHTML','_stmtSplit','_cardBodyHTML']) vm.runInContext(grab(n),c);
  c.S.mockExam=me; c.S.examExpandedIdx=0;
  vm.runInContext(uiActionSource() + grab('renderExamReport'),c);
  const rendered=c.renderExamReport();
  if(me.report.ungraded) { assert.match(rendered,/Not graded/); assert.doesNotMatch(rendered,/Review errors/); }
  return { me, attempts, cards };
}
(async () => {
  for (const response of [new Error('Daily cap reached'), new Error('Offline'), {}, {score: '3'}, {score: 5}]) {
    const { me, attempts, cards } = await run(response);
    assert.equal(me.report.ungraded, 1); assert.equal(me.report.max, 0);
    assert.equal(me.report.items[0].answer, 'My preserved answer');
    assert.equal(attempts.length, 0); assert.equal(cards.length, 0);
  }
  const correct = await run({score: 3});
  assert.equal(correct.me.report.score, 3); assert.equal(correct.attempts.length, 1);
  const wrong = await run(null, {score: 0});
  assert.equal(wrong.cards.length, 1); assert.equal(wrong.me.report.max, 3);
  console.log('exam-ungraded: 7 scenarios passed');
})().catch(e => { console.error(e); process.exit(1); });
