# Studium: weekly flow and navigation — revised proposal

*Pressure-tested 2026-09-27; continuation and recommended defaults approved, reaffirmed 2026-09-28. Cycle 17 was committed; cycle 18 resolves its acceptance blockers before cycle 19 weekly intake. Original proposal and council evidence: `.cycle/evals/weekly-plan-2026-09-27/`. Historical findings below describe the pre-correction code.*

## 1. Decision

Keep the simpler weekly entry point and navigation. Change the trust model and sequencing before building them.

The objective is less preparation and more useful independent study, not a larger automatically generated bank. Course › Week should organize incoming notes without replacing cumulative, mixed-topic or self-directed practice. Existing content should remain usable without AI, a prepared bank or a Worklog entry.

Remove these promises from the implementation scope:

- “Verified once, graded forever.” A generated answer is not established as correct by parsing it or finding similar text in notes. Checks and acceptance depend on source, question and grader revisions.
- Random probing as symbolic equivalence or a domain-equality test. Matching samples are evidence of agreement at those samples only.
- Silent automatic top-ups during Practice. Generation requires a clearly bounded authorization; exhausted banks must have a useful offline path.
- Skipping entire sections because their cards are stable. Card recall is not evidence of complete understanding, proof quality or transfer.
- Treating one click on “Keep as cards” as self-authorship. A saved AI question remains AI-origin material.

This follows `GOALS.md`: independent attempts, delayed retests and distinct learning measures; the 26F workflow prescribes self-authored cards and preserves substantial written reasoning. Course permissions remain authoritative. This plan does not change the calendar or add study blocks.

## 2. Evidence and cycle-17 gate

The earlier transcript reports four-screen Settings, eight home cards and a form-heavy timer. Those are prior synthetic-browser measurements, not remeasured observations in this pressure-test pass. They justify a usability hypothesis, not a learning-outcome claim.

Fresh checks against the current production functions found:

1. **Wrong-source resolution — acceptance blocker.** `_bankSectionFor` can assign a question to Course A when `sourceDoc` explicitly names Course C, because it falls back to a matching title anywhere. Missing document identity is also ambiguous when two courses have a “Definitions” section. A subsequent content hash does not repair an initially wrong attribution.
2. **Retirement can be forgotten — acceptance blocker.** A question retired as wrong is evicted first when the per-section bank fills; adding the same text later makes it eligible again. This contradicts “will not be asked again.” Store user retirement/correction decisions separately from disposable bank bodies.
3. **The cap is not a hard spending limit.** `_capCheck` permits a request with 999 of 1,000 tokens already recorded. It does not reserve the upcoming request. Either label this an approximate stop-after-usage threshold, or design reservation/reconciliation, including concurrent tabs and retries, before promising a hard ceiling. Token estimates are not dollar guarantees.

Reproductions: `.cycle/evals/weekly-plan-2026-09-27/falsifiers.js` and `code-falsifiers.json`. These are scoped checks, not a complete cycle-17 audit. Its existing report also states that the independent red-team task did not complete.

**Recommendation for Gate 2: request narrow corrections and review their evidence, not automatic approval.** Retain cycle 17's bank, rotation and metering foundations; correct identity, durable retirement and spending language/behavior before dependent work. Prove that missing/mismatched/ambiguous sources are quarantined rather than guessed; retired items remain excluded after eviction and reload; the advertised budget behavior matches tests. Keep pending review and commit decisions explicit.

(Superseded 2026-12-18: C20-T5 replaced the sidebar with text navigation; the model is a labelled top-bar button.) The sidebar's unlabelled clickable dot was the selected-model indicator in `buildSidebar`, not the attention system itself. Remove that redundant dot or give it a keyboard-accessible label; keep genuine pending-work notices reachable.

## 3. Borrow from Aleph selectively

Code inspected: `learning-platform/backend/services/grading.py`, `backend/routes/exercises.py`, and the recall/navigation components in the adjacent Aleph-Nought repository.

Borrow course/unit grouping, response types, source links and qualitative recall. Do not copy its correctness semantics as a guarantee. Its exercise route optionally requests AI feedback for **recall as well as free response**, so “only free ever needs AI” is a proposed Studium rule, not a description of Aleph. Its symbolic grader uses SymPy and process/time/input limits; failures and timeouts can become incorrect results. Studium should abstain instead.

Keep the current stack. No accounts, hosted service, cohort analytics, CAS dependency or second scheduler. Do not estimate a safe general expression grader as “about 200 lines”; parsing, numeric stability, domains, resource limits and answer semantics require separate acceptance evidence.

## 4. Weekly intake: reliable and manual-capable first

### User flow

1. Import notes. Suggest the known course and an explicitly recognizable week label, then let the learner confirm or correct them in one batch. Do not interpret an arbitrary number in a filename as the week. Unknown or conflicting values stay unassigned.
2. **Organize week** saves local grouping and shows its notes, existing questions and cards. This works for manual-only courses without calling a provider.
3. **Prepare practice with AI** is optional and appears only where permission allows it. Show the affected sources, model/provider, maximum calls/output allowance and estimated tokens before starting. One authorization covers that job's bounded initial calls and at most one retry per failing section; it does not authorize future top-ups.
4. **Practice** opens existing material directly. No bank-management dialog occurs on an ordinary prepared session. If there is no eligible material, offer source reading, writing a prompt, or explicitly preparing more; do not silently spend tokens or imply complete coverage.

“Once per week” means a reusable preparation result, not a promise that every week requires preparation or that no corrections will ever be needed.

### Identity, revision and recovery contract

- Week is a label/container within a term and course, not source identity. Support unassigned material, chapters/units for self-study and documents spanning multiple weeks. Keep **All weeks**, chosen weeks and cross-course due review.
- Use stable course, document, section and item IDs with source revision hashes. Names and headings are display fields. Duplicate headings, renamed files and reordered sections must not silently transfer provenance.
- Preparation is resumable: pending → preparing → ready / partial / blocked. Keep successful sections and explicit gaps. Repeated clicks, duplicate imports and two tabs must not create duplicate jobs or charges.
- Identity plus source revision, question type and generator/checker version determines reuse. Text edits invalidate affected items; changes in dependent definitions or theorem hypotheses also invalidate dependent items. If dependencies are unknown, invalidate the document's generated items conservatively.
- Check current course permission at every outbound request and before reusing an AI artifact. Revocation blocks AI use immediately; source changes during a job prevent stale results becoming current. Do not delete the learner's history when permission changes.
- Backups include course/week assignments, author edits, accepted questions, retirement decisions and history. Disposable unaccepted drafts may be excluded. Migration is additive and reversible: an old backup opens as unassigned material rather than guessed weeks. Clearing a cache must not clear user decisions.

### What the intake checker may claim

Check schema, source identity, source locator existence, response format, duplicate text, unsupported notation and the existing vagueness patterns. Exact quotation can establish where text came from, not whether a question's premise, answer or omitted hypotheses are correct. A second AI reviewer is still model assessment.

Maintain separate fields for origin (self-authored/source-derived/AI-generated), check status, source revision and any learner acceptance. Label generated material **draft, source-linked**, not verified. Quarantine rejected items outside the practice queue; expose reasons on demand without requiring per-question administration. Keep coverage gaps visible instead of generating indefinitely to hide them.

Example summary (illustrative, not measured): “Week 3 · 9 of 11 sections have practice · 2 need attention.” Expand for which sections, item origins, cost/usage and failures. Question count is not a readiness score.

## 5. Answer types and trustworthy feedback

Keep response format separate from learning purpose. A free response can test a proof, a philosophical argument, a sociological explanation or a control-system prediction; it does not automatically require AI.

| Answer type | Initial handling | Recorded evidence |
|---|---|---|
| Recall | Write or speak independently, then compare with a source-linked reference and self-rate | Self-assessed coverage, not checked correctness; optional pre-reveal confidence is separate |
| Numeric fill | Existing supported numeric literal check, with explicit tolerance; exact rational constants only after a bounded implementation/test | Compared with a particular answer-key revision; distinguish a draft key from a checked source key |
| Term / MCQ | Only explicit accepted strings/aliases or configured option IDs; no automatic semantic equivalence | Matched configured key; invalid configuration abstains |
| Explanation / proof / free response | Source/rubric comparison and self-rating; optional requested AI feedback only where allowed | Self-assessment or provisional AI assessment; never formal proof verification |
| General expression, sets, intervals, inequalities or unsupported units | Retain the answer and return **not automatically checked** | No forced wrong/correct result and no silent grading-provider call |

A stable response-type schema can be introduced early without implementing every grader. Start the pilot with recall/free responses and already-supported numeric checks. Do not generate an allegedly auto-gradable expression bank before its safe handling exists.

### Why random probing is deferred

A reproducible 20-point test found all samples agreeing for `(x²−1)/(x−1)` and `x+1`, yet at `x=1` the first is undefined and the second is 2. Floating arithmetic also evaluates `(10^16 + 1) − 10^16` as 0 rather than the exact value 1. Evidence: `numeric-falsifiers.json`.

Polynomial identity-testing guarantees need specified polynomial degree, sample set and arithmetic assumptions; they do not justify a blanket equivalence claim for the proposed functions, floating tolerance and domain matching. See [Vadhan, Polynomial Identity Testing, §2.1](https://people.seas.harvard.edu/~salil/cs225/spring09/lecnotes/VolI-24Feb2009.pdf).

A later optional checker may offer **sampled agreement**, **counterexample candidate** or **inconclusive**. A trusted automatic equivalence result would require a separately bounded class, such as exact low-degree polynomial normalization, with explicit domains and resource limits. No `eval`, arbitrary calls or unbounded exponent/factorial work. Any future numerical experiment needs reproducible seeds, finite-value checks and an abstention path; it must not feed checked-correct metrics by default.

## 6. Navigation, notes and timer

### Navigation and home

Use **Today · Courses · Progress**, Settings at the bottom. Courses contains Week/Unit › Notes / Practice / Cards, plus Unassigned and all-weeks/custom scopes. Keep self-study and cumulative exam practice first-class; do not fabricate a week for everything. Quant remains paused as currently configured, and all existing tools retain a reachable home.

Today has three regions, not three tall stacks: due review, compact current-material rows, and one suggested next action. A recommendation explains the scope and evidence behind it; no due work is a valid result. It must respect course permission, available questions, daily-new limits, actual model availability and depleted budgets. Avoid repeating the due-review CTA as a second identical recommendation.

Three task verbs are reasonable: **Review** (scheduled cards), **Practice** (questions), **Understand** (reading, explanation and comparison). Label Understand's result as assistance, not acquired mastery. A timed toggle sets Practice's timing and feedback policy before starting; do not change exposure/grading semantics mid-session.

### Notes and question problems

Notes remain readable normally. During an unaided Practice attempt, start with reference material hidden. Offer **Use reference / I'm stuck** at any time; record reference exposure and mark the attempt assisted. Do not force fake text to unlock help. Revealing a hint, answer or source is exposure; merely having a pane open elsewhere is not evidence of successful retrieval.

Desktop: resizable notes pane. Mobile: labelled drawer with focus return. Preserve draft, cursor and scroll position when resizing, switching themes or opening notes. Keep wide equations scrollable and their keyboard navigation independent of card navigation.

Use one always-reachable **Question issue** control, including before an answer. Its small menu distinguishes unclear wording, suspected wrong key and source mismatch. Exclude reported items from the active queue and allow undo. A corrected question gets a new revision; keep old attempts linked to the old revision, flagged as affected instead of silently rewriting scores or continuing a “mastered” claim.

### Settings and model routing

Four groups can be separate panels: General; AI; Courses & data; Integrations. Retain course permissions on the course page, backed by the same setting as any global overview. Do not bury them solely in Settings.

Replace the grid with a labelled model select showing provider, capability and availability, plus optional comparison details. Show selected model separately from the **effective generation model** (economy mode can choose another) and fallback policy. A compatible endpoint may be remote or charged. Hide advanced routing controls, not the fact that a different model/provider may receive the next request. Preserve existing diagnostics and backup entry points.

Use task completion and keyboard reachability as acceptance criteria. Treat “one screen” as a target at stated viewport/text size, not a universal rule that sacrifices zoom or accessibility.

### Timer and Worklog

Default to a plain local focus timer. Worklog binding/export is opt-in per session, with a remembered preference; preserve an existing running bound session on upgrade. Helper/task-list errors must not block plain focus.

Keep the meanings separate: timer history records timer use; Studium activity logging records observed app interaction; Worklog exports the opted-in task session to System. Turning off Worklog does not disable all study metrics, and turning off usage logging must not be overridden by the timer redesign. Explain these distinctions in Data settings. Never retroactively create task records, double-count a timer and activity event as two study sessions, or infer learning from elapsed time.

## 7. Revised sequence and falsifiable gates

Cycle numbers remain proposed until the current gate is resolved. Do not implement the old cycle-18 scope as a single combined rewrite.

### 18 — resolve cycle 17 acceptance blockers

Correct source resolution and durable retirement; specify budget semantics; complete the missing independent runtime audit. **Fails if:** a mismatched source is accepted, a retired question returns after eviction/reload/restore, or a request violates the stated spending contract. Approval and commit remain David's decisions.

### 19 — smallest useful weekly intake

1. Editable course/week/unit assignment, including unassigned/multiweek material, without AI calls.
2. Stable source identity and additive migration; keep previous study scopes and records usable.
3. Reuse current/manual questions; optional bounded, resumable generation only for permitted changed sources. Persist source/check versions and rejection decisions now; general output caching waits.
4. Readiness summary with gaps and a direct Practice action; no silent top-up.
5. Trial one actual week across available course types, including a manual-only course.

**Done when:** import/confirm → open material → practice works without a provider; unchanged imports spend no tokens; interruption/retry preserves successes; edited dependencies invalidate affected drafts; repeated/two-tab clicks do not duplicate jobs.
**Fails if:** unknown source identity is guessed, manual-only text reaches a provider, week grouping loses an old card/history record, or a misleading “ready” claim hides missing sections.

### 20 — navigation, notes and plain timer

1. Today/Courses/Progress and compact home regions, retaining mixed/all-weeks scopes.
2. Three verbs with timed Practice; preserve cold-versus-assisted evidence and existing sessions.
3. Contextual notes and Question issue/undo, using versioned item identity.
4. Four Settings panels and truthful selected/effective-model presentation.
5. Plain timer plus opt-in Worklog, preserving pending exports and user logging choices.

**Done when:** a prepared course/session starts in at most two navigation actions; timer starts in one action after opening its panel; all current features remain reachable by keyboard; normal mobile widths/200% zoom do not hide controls; drafts and math survive layout changes.
**Fails if:** decluttering removes course permissions, cumulative practice, recovery/backup, a pending Worklog entry or a valid no-AI route.

### 21 — bounded grading, only if the pilot identifies a need

1. Measure unsupported-answer frequency before selecting the next answer class.
2. Specify exact accepted grammar, units/domains/tolerance and abstention behavior.
3. Implement only that bounded class with resource limits and adversarial fixtures.
4. Keep self-rating, provisional AI feedback and deterministic key-matching distinct in metrics.

**Fails if:** domain-hole, cancellation, malformed-input, complex/real-domain or resource-exhaustion fixtures receive false correctness; a parser failure becomes a wrong verdict; or sampling is labelled proof of equivalence. General symbolic grading is not a committed deliverable.

### 22 — optional reusable outputs and deliberate card creation

1. Cache permitted explanations/solutions using source/dependency revisions, exact problem, prompt/rubric/grader version and model identity, not model tier alone.
2. Invalidate old grading when the answer key or rubric changes; new exposure records remain new attempts even if feedback text is reused.
3. Offer a learner-written card draft, or an explicitly AI-origin saved item where policy permits; require deliberate confirmation and deduplicate links to existing cards.

**Fails if:** clearing a cache deletes author decisions; a corrected key serves stale feedback; an AI question is relabelled self-authored; or stable cards suppress cumulative reasoning/transfer practice. FSRS remains a scheduler, not a section-mastery oracle.

## 8. Recommendations on the five decisions

1. **Course/week:** prefill and confirm; preserve uncertainty/unassigned state and allow units or cumulative material.
2. **Types:** introduce a future-compatible type schema, but pilot recall/free plus existing numeric checks. General expression grading waits.
3. **Failed checks:** quarantine with visible coverage gaps; permit one explicitly budgeted retry. No silent deletion or required per-item review queue.
4. **Timed test:** a toggle inside Practice, configured before starting, with test-time feedback/exposure rules preserved.
5. **Cycle 17:** request the narrow corrections in §2 and independent acceptance evidence before deciding approval. C17 was subsequently approved; C18 carries these corrections.

## 9. Pilot measures: emitted by actual use

Reuse the existing local activity and provider-usage ledgers rather than creating a second analytics pipeline. Proposed event additions are metadata only: intake/job/source-revision IDs, start/resume/finish status, active setup time, ready/blocked section counts, cache reuse, model/provider usage with actual/estimated provenance, explicit issue/revision events, attempt type and reference exposure. Do not put note or answer text into generic telemetry. Honor pause/export/delete settings and deduplicate rerenders/retries; unfinished work is not completed work.

Assess inside the existing weekly review, without creating another appointment:

- **Friction:** active setup time per course/week, navigation actions to start, issue/correction burden, interruptions recovered and unexplained blocked starts.
- **Coverage:** sections with usable material versus selected sections, plus explicit gaps. Counts are not knowledge.
- **Spending:** actual reported and estimated tokens separately; requests/retries; cached versus new outputs. Record dollars only with known applicable pricing.
- **Learning:** delayed unaided recall, source/rubric-checked reasoning and transfer separately; self-ratings and AI scores remain labelled. Distinguish a repeated item from a new application.

Compare with an observed baseline; do not invent before-values. Proposed success: reduced preparation burden with no displaced substantive coursework and no observed decline in delayed checks. A small single-user pilot is a decision aid, not causal proof of learning gains. If automation adds correction work, stop expanding it.

## 10. Boundaries

No dependency/stack change; no accounts, hosted backend or duplicated planner; no automatic proof correctness; no source-content transmission without course permission; no hidden spending; no overwrite of historical evidence or human-owned goals. Notes can be consulted through an explicit assisted path. Review gates remain intact.
