#!/usr/bin/env node
'use strict';

// Cycle 03: executable contract for mastery, scope, coverage identity, and Library ratings.
// Functions are extracted from studium.html so the tests cannot drift into a second implementation.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

function grab(name) {
  const re = new RegExp('\\n(?:async )?function ' + name.replace(/[$]/g, '\\$&') + '\\s*\\(');
  const i = SRC.search(re);
  if (i < 0) throw new Error('Could not find function ' + name);
  const from = i + 1;
  const rest = SRC.slice(from + 10);
  const next = rest.search(/\n(?:async )?function [A-Za-z_$]/);
  return SRC.slice(from, next < 0 ? SRC.length : from + 10 + next);
}

const fixedNow = Date.parse('2026-08-27T12:00:00Z');
class FixedDate extends Date {
  constructor(value) { super(value === undefined ? fixedNow : value); }
  static now() { return fixedNow; }
}

const context = {
  console,
  Date: FixedDate,
  Math,
  encodeURIComponent,
  decodeURIComponent,
  S: {
    docs: [], cards: [], coverage: {}, sectionScope: 'all',
    meta: { suspendedCards: [] }, subjects: [], subjectDocKey: '', docsVersion: 1,
    fcFilt: 'all', fcIdx: 0, fcFlipped: true,
  },
  _studySectionsCache: { version: -1, value: null },
  _saveCoverage: function () {},
  saveCards: async function () { return { ok: true }; },
  render: function () {},
  toast: function () {},
};
vm.createContext(context);

function install(name) {
  try { vm.runInContext(grab(name), context); return true; }
  catch (error) { return false; }
}

let passed = 0, failed = 0;
function ok(name, condition, detail) {
  if (condition) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (detail ? '\n         ' + detail : '')); }
}

function reviewedCard(overrides) {
  const card = {
    id: 'c1', sourceDoc: 'A', sourceSection: 'Intro', sourceSectionId: 'sec-a',
    fsrs: {
      state: 2, reps: 4, lapses: 1, stability: 21,
      last_review: new FixedDate(fixedNow).toISOString(),
      due: new FixedDate(fixedNow + 21 * 86400000).toISOString(),
    },
  };
  const out = Object.assign({}, card, overrides || {});
  if (overrides && overrides.fsrs) out.fsrs = Object.assign({}, card.fsrs, overrides.fsrs);
  return out;
}

(async function () {
  console.log('\nExplicit mastery boundaries');
  context.MASTERY_RULE = { minReviews: 4, minStabilityDays: 21, maxLapseRatio: 0.25, minRetentionPct: 90 };
  ['isCardSuspended', 'fsrsLapses', '_leechLapses', 'isLeechCard', 'fsrsRetentionPct', 'fsrsIsDue', 'fsrsIsMastered'].forEach(install);
  ok('the approved threshold is mastered', context.fsrsIsMastered(reviewedCard()) === true);
  ok('one fresh Good is not mastered', context.fsrsIsMastered(reviewedCard({ fsrs: { reps: 1 } })) === false);
  ok('stability below 21 days is not mastered', context.fsrsIsMastered(reviewedCard({ fsrs: { stability: 20 } })) === false);
  ok('lapse ratio above 25% is not mastered', context.fsrsIsMastered(reviewedCard({ fsrs: { lapses: 2 } })) === false);
  ok('an overdue card is not mastered even if its other fields are inconsistent', context.fsrsIsMastered(reviewedCard({ fsrs: { due: new FixedDate(fixedNow - 1).toISOString() } })) === false);
  ok('a corrupt card with no valid due date is not mastered', context.fsrsIsMastered(reviewedCard({ fsrs: { due: 'not-a-date' } })) === false);
  ok('suspended cards are not mastered', context.fsrsIsMastered(reviewedCard({ suspended: true })) === false);
  ok('leeches are not mastered', context.fsrsIsMastered(reviewedCard({ fsrs: { reps: 8, lapses: 4 } })) === false);

  console.log('\nStable coverage identity and migration');
  const haveStable = ['_stableHash', '_stableSectionId', '_coverageKey', '_migrateCoverageIdentity', '_coverageForSection'].every(install);
  ok('stable section identity helpers exist', haveStable);
  if (haveStable) {
    const a = { id: context._stableSectionId('A', 'Intro', 0), doc: 'A', title: 'Intro', path: 'Intro' };
    const b = { id: context._stableSectionId('B', 'Intro', 0), doc: 'B', title: 'Intro', path: 'Intro' };
    ok('equal headings in different documents have different keys', context._coverageKey(a) !== context._coverageKey(b));
    context.headingMatches = () => [{ index: 0, rawLen: 0, level: 1, title: 'Intro' }];
    install('studySections');
    context.S.docs = [{ name: 'A', content: 'A notes' }, { name: 'B', content: 'B notes' }];
    context.S.docsVersion = 10; context._studySectionsCache = { version: -1, value: null };
    const firstOrderId = context.studySections().find(s => s.doc === 'A').id;
    context.S.docs = [context.S.docs[1], context.S.docs[0]];
    context.S.docsVersion = 11;
    const secondOrderId = context.studySections().find(s => s.doc === 'A').id;
    ok('reordering documents does not change section identity', firstOrderId === secondOrderId);
    context.studySections = () => [a, b, { id: context._stableSectionId('A', 'Only', 0), doc: 'A', title: 'Only', path: 'Only' }];
    context.S.coverage = { Intro: { quizzed: 3, carded: 1 }, Only: { quizzed: 2, carded: 0 } };
    const migration = context._migrateCoverageIdentity();
    ok('unambiguous title coverage migrates to a stable key', context._coverageForSection(context.studySections()[2]).quizzed === 2);
    ok('ambiguous title coverage remains preserved and flagged', context.S.coverage.Intro.quizzed === 3 && migration.ambiguous.includes('Intro'));
    context.S.coverage.Orphaned = { quizzed: 7, carded: 2 };
    const orphanMigration = context._migrateCoverageIdentity();
    ok('orphaned legacy coverage remains preserved and flagged', context.S.coverage.Orphaned.quizzed === 7 && orphanMigration.ambiguous.includes('Orphaned'));
  }

  console.log('\nOne scope and filter contract');
  context.activeSubjects = () => [];
  const haveScope = ['_scopeInfo', '_sectionsForScope', '_sectionForSource', '_cardInScope', '_cardsForScope', '_filteredCards'].every(install);
  ok('shared scope/filter helpers exist', haveScope);
  if (haveScope) {
    context.studySections = () => [
      { id: 'sec-a', doc: 'A', title: 'Intro', path: 'Intro' },
      { id: 'sec-b', doc: 'B', title: 'Intro', path: 'Intro' },
    ];
    context.S.sectionScope = 'doc:' + encodeURIComponent('A');
    context.S.cards = [
      reviewedCard({ id: 'a-mastered' }),
      reviewedCard({ id: 'a-leech', fsrs: { reps: 12, lapses: 4 } }),
      reviewedCard({ id: 'a-suspended', suspended: true }),
      reviewedCard({ id: 'b-mastered', sourceDoc: 'B', sourceSectionId: 'sec-b' }),
    ];
    const scoped = context._cardsForScope();
    ok('document scope excludes unrelated and suspended cards', scoped.length === 2 && scoped.every(c => c.sourceDoc === 'A'));
    ok('leeches remain in the eligible denominator as unmet work', scoped.some(c => c.id === 'a-leech') && !context.fsrsIsMastered(scoped.find(c => c.id === 'a-leech')));
    ok('all/mastered/active filters share the same scoped population',
      context._filteredCards('all').length === 2 && context._filteredCards('mastered').length === 1 && context._filteredCards('active').length === 1);
    context.S.sectionScope = 'sec-a';
    ok('section scope uses stable source identity rather than a duplicate title',
      context._cardsForScope().length === 2 && context._cardsForScope().every(c => c.sourceSectionId === 'sec-a'));
    context.S.subjects = [{ id: 'subject-a', name: 'Subject A', docNames: ['A'] }];
    context.S.subjectDocKey = 'A|B';
    install('activeSubjects');
    context.S.sectionScope = 'subj:subject-a';
    ok('subject scope resolves to the same document population', context._cardsForScope().length === 2);
    install('_stampSourceIdentity');
    const stamped = context._stampSourceIdentity({ sourceDoc: 'B', sourceSection: 'Intro' });
    ok('new items with duplicate headings receive the matching document identity',
      stamped.sourceDoc === 'B' && stamped.sourceSectionId === 'sec-b');
    install('_buildMissedCardData');
    const missed = context._buildMissedCardData({ question: 'Q', answer: 'A', topic: 'T', sourceDoc: 'B', sourceSection: 'Intro', sourceSectionId: 'sec-b' }, {});
    ok('missed-question cards preserve stable source provenance', missed.sourceDoc === 'B' && missed.sourceSectionId === 'sec-b');
    install('_attemptInScope');
    install('_historyInScope');
    context.S.hist = [
      { question: 'A miss', score: 0, sourceDoc: 'A', sourceSection: 'Intro', sourceSectionId: 'sec-a' },
      { question: 'B miss', score: 0, sourceDoc: 'B', sourceSection: 'Intro', sourceSectionId: 'sec-b' },
    ];
    context.S.sectionScope = 'doc:' + encodeURIComponent('A');
    ok('recent and redo history use the selected scope', context._historyInScope().map(h => h.question).join(',') === 'A miss');
  }

  console.log('\nLibrary ratings use FSRS');
  context.S.sectionScope = 'all';
  context.S.cards = [reviewedCard({ id: 'library-card', mastered: false })];
  context.S.fcFilt = 'all'; context.S.fcIdx = 0; context.S.fcFlipped = true;
  let ratings = [];
  context.rateCard = async function (id, rating) { ratings.push([id, rating]); return true; };
  install('rateLibraryCard');
  const haveLibraryRating = typeof context.rateLibraryCard === 'function';
  ok('Library exposes a shared FSRS rating action', haveLibraryRating);
  if (haveLibraryRating) {
    for (const rating of [1, 2, 3, 4]) await context.rateLibraryCard(rating);
    ok('all four Library ratings reach the scheduler', ratings.map(x => x[1]).join(',') === '1,2,3,4');
    ok('Library rating does not mutate the legacy mastered flag', context.S.cards[0].mastered === false);
  }

  console.log('\nReadiness provenance');
  const haveReadiness = install('_retentionSummary') && install('computeReadiness') && install('readinessProvenanceHTML');
  ok('readiness implementation exposes recomputable inputs', haveReadiness);
  if (haveReadiness && haveScope && haveStable) {
    const secA = { id: 'sec-a', doc: 'A', title: 'Intro', path: 'Intro' };
    context.studySections = () => [secA, { id: 'sec-a2', doc: 'A', title: 'Next', path: 'Next' }];
    context.S.sectionScope = 'doc:' + encodeURIComponent('A');
    context.S.coverage = { [context._coverageKey(secA)]: { quizzed: 1, carded: 0 } };
    context.S.cards = [1, 2, 3, 4, 5].map(i => reviewedCard({ id: 'a' + i }));
    context.S.cards.push(reviewedCard({ id: 'outside', sourceDoc: 'B', sourceSectionId: 'sec-b' }));
    context.getScopedAnalyticsInsights = () => ({ weakTopics: [] });
    const readiness = context.computeReadiness();
    ok('readiness reports coverage and card numerators/denominators', readiness && readiness.coverageDone === 1 && readiness.coverageTotal === 2 && readiness.masteredCards === 5 && readiness.eligibleCards === 5);
    ok('unrelated cards cannot change scoped readiness', readiness && readiness.retentionCount === 5);
    context.esc = value => String(value);
    context.masteryRuleText = () => 'explicit mastery rule';
    const provenance = context.readinessProvenanceHTML(readiness);
    ok('rendered provenance exposes scope, formula, and both denominators',
      provenance.includes('A') && provenance.includes('Coverage 1/2') && provenance.includes('5/5 eligible cards') && provenance.includes('explicit mastery rule'));
  }

  console.log('\nlearning-semantics.test.js: ' + passed + ' passed, ' + failed + ' failed\n');
  process.exit(failed ? 1 : 0);
})().catch(function (error) {
  console.error(error);
  process.exit(1);
});
