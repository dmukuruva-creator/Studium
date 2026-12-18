# Broad study and proof recall — proposed plan

2026-09-26. A proposal for evaluation, not a claim of shipped functionality or
approval for a product cycle. Implements the direction requested by David while
preserving `../../../Academic Work/Dartmouth Coursework/26F/Documentation/26F_STUDY_WORKFLOW.md` and its September 18 amendment.

## Decision: one learning loop, optional subject criteria

Do not build a separate math mode yet. The current Review, Drill, Explain-back and
Mock Exam flows already cover the interaction shapes. The missing distinction is
what constitutes a good answer: remembering a statement, reconstructing a reason,
and applying it are different achievements. A generic correctness/completeness
rubric is insufficient to establish proof validity. KaTeX rendering and exact
answer normalization do not verify a proof.

Use a small set of task types inside existing sessions. A future "proof" preset
can select criteria without introducing a separate navigation surface or card store.
Do not reduce long arguments to dozens of disconnected clozes. Schedule compact
recall, but also require occasional full reconstruction and unfamiliar applications.

## Candidate tasks, all grounded in a named source

- **Definition / concept:** exact meaning, scope and assumptions; explain it in
  ordinary language; give an example and a boundary case. In math, explicitly
  check quantifier order and domains; paraphrase must preserve logical content.
- **Reasoning / proof / argument:** state the claim and assumptions, reconstruct
  the main steps, justify the crucial inference, identify dependencies and explain
  where an assumption matters. Accept valid alternative arguments. Distinguish
  a source mismatch from an actual logical error and an unverified claim.
- **Example / counterexample:** construct and justify an instance or explain why a
  plausible candidate fails. This probes the boundary of a definition or theory.
- **Application / transfer:** choose a relevant principle for an unfamiliar case,
  justify the choice and execute it. Keep these results separate from repetition.

Math uses hypotheses, quantifiers, lemmas and proof gaps. Sociology uses concepts,
evidence, competing explanations and limits of generalization. Philosophy uses
premises, inference, objections and replies. Quantum control uses model assumptions,
physical interpretation, derivation, units and limiting cases. These are proposed
rubric adaptations, not new subject modules or claims of evaluated effectiveness.

## 26F integration and permissions

Keep the existing weekly allocation. The workflow records 32.75 scheduled study
hours, not measured availability. Its later amendment repairs the Tuesday MATH 54
calendar error; do not reopen that already-completed scheduling task.

Use 5–10 minutes at the start of a course block for compact recall. Preserve most
of the block for independent work. Finish with one source-checked correction and
next action. Friday 08:00 is already the delayed-retest slot; Monday's existing
check-in already reviews delayed results and blockers. From October 5, follow the
existing midterm adaptation rather than creating additional sessions or late nights.
*(Dated note, 2026-10-30: the October 5–16 midterm window has closed; this paragraph is historical.)*

Current workflow: no AI-generated cards. MATH 54: no AI course work. MATH 71:
permissions unconfirmed. SOCY 002: no generated course content. Do not infer that
private AI grading is permitted just because nothing is submitted. For these
courses use self-authored prompts and self-checking against permitted sources;
MATH 54 may remain on paper with Studium limited to permitted timing/telemetry.
Verify other course permissions before enabling AI on their notes. Policy facts
here come from the September workflow, not a fresh instructor ruling.

For permitted independent study, AI feedback remains advisory: cite the note
location, show the specific missing inference and allow "cannot verify". No
formal proof checker is proposed. Never silently convert AI approval into mastery.

## Phase 0 — two-week trial, no product build

Begin with one permitted math or independent-study topic and one non-math topic.
Choose 6–10 self-authored prompts per subject covering definition, reasoning and
application. This is a trial workload cap, not an evidence-derived optimum.
Inspect the current manual authoring/import route first; if it cannot hold these
prompts without AI or cumbersome JSON, use the existing notes for the trial and
record that as a concrete product gap. Do not establish a second durable card store.

At the first attempt, record source location, task type, unaided answer and checked
result. Retest after roughly 3–7 days in an existing block, before viewing notes;
use a different application prompt to distinguish memory from transfer. A hinted
attempt is useful practice but is not an unaided success. Record corrected gaps
and one next action. Do not generate or inspect restricted course mathematics
as part of this planning task.

At Monday review, record in the existing canonical weekly record:

- Delayed unaided recall: checked correct / attempted, with delay and sample size.
- Reasoning: essential justified steps / expected steps, plus any critical logical
  gap; show separate dimensions instead of averaging away a fatal gap.
- Transfer: independently solved unfamiliar applications / attempted.
- Friction: preparation minutes, review minutes, unresolved grading disputes and
  any displaced required work. Worklog proof counts measure output, not validity.

Keep subjects and task types separate. Treat absent results as not measured.
A before/after sample informs design but cannot establish causation or generalize
across subjects. Do not compare philosophy argument scores to math proof scores
as though they were the same scale.

Continue if the review finds useful delayed retrieval with tolerable overhead and
no displaced required work. Simplify if card maintenance crowds out reasoning.
Only propose a build for observed repeat friction or an actual correctness gap.

## Phase 1 — smallest candidate implementation cycle

1. **Manual-first entry and policy setting.** Add or repair self-authored,
   source-linked prompts in the existing Library. Manual-only sessions must make
   zero AI calls, including background generation and grading. Default unknown
   course permissions to manual; setting permission requires a user choice.
2. **Task metadata and criteria.** Optional kind, source locator and rubric on the
   existing item model. Old cards remain valid. Present one task at a time within
   existing flows; no extra top-level tab or parallel scheduler.
3. **Attempt before feedback.** Reveal source/rubric after submission; record
   assistance and verification status. Self-rating stays available. An unverified
   model judgment cannot silently set a successful review rating.
4. **Durable evidence.** Store task type, source identity, assistance, outcome,
   timestamp and verification provenance with attempts; include them in validated
   backup/restore. Show small per-subject summaries in Progress. Define a versioned,
   idempotent one-way weekly export before adding fields to System consumers.
5. **Acceptance checks.** Fixtures cover missing hypotheses, reversed quantifiers,
   circular reasoning, valid alternative proof, reasonable competing interpretation,
   unsupported source citation and manual-only zero-call behavior. Include legacy
   backup compatibility, FSRS integrity and existing lint/tests. Human source review
   is required to evaluate feedback quality; prompt snapshots alone prove little.

Before trusting PDF-derived proofs, test extraction of a small permitted source
against the original: symbols, subscripts, quantifiers, assumptions and reading
order. Prefer verified text input if extraction fails. Do not expand into an OCR
project unless that failure blocks actual use.

## Evidence boundary

The broad promise is improved learning, but Studium has not established that it
improves outcomes in every subject. In a classroom abstract-algebra study, testing
and worked-example groups performed similarly on semester exams, while testing
showed a later retention advantage. This supports a measured trial alongside
worked examples and substantial problem solving, not replacing them with cards:
[Muzsnay et al., 2024](https://link.springer.com/article/10.1007/s10212-024-00869-8).

## Deferred

Separate math mode, automated theorem proving, universal mastery score, new term
planner, automatic course-content generation and quant-specific expansion.
Revisit only when the pilot produces a reason. Existing runtime behavior remains
unchanged by this plan; the old summer roadmap is historical data, not 26F dispatch.

## Pressure test — a "temperature" or "difficulty" setting (2026-09-26)

Request: let David set a temperature or difficulty level so questions and recall checks probe
deeper — for example, explaining a proof in depth. Verdict first: **the goal is valid, the
proposed controls are not.** Probe *which kind of understanding* is tested, not how hard.

- 🔴 **"Temperature" is the wrong lever.** It changes sampling randomness, not depth, and the
  default models refuse it: Claude Sonnet 5 / Opus 5.5 / Fable 5.1 accept no sampling parameters
  (`studium.html` `modelAcceptsSampling`), and GPT-6 allows temperature only at
  `reasoning_effort: none` ([OpenAI migration guide](https://developers.openai.com/api/docs/guides/latest-model)).
- 🟠 **A difficulty knob collides with what already ships.** Quiz and exam generation already
  request a fixed Bloom mix (~40% recall / 35% apply / 25% analyze) and tag each question
  (`studium.html` quiz and exam `bloomInstr`); the "Rigorous Examiner" persona raises grading
  strictness; a struggled question triggers a targeted follow-up. A slider would relabel these.
- 🟠 **Prompted difficulty is not calibrated difficulty.** Single-prompt generation "often fails
  to consistently satisfy specified feature constraints, resulting in items that deviate from the
  target difficulty level" ([arXiv 2605.19316](https://arxiv.org/abs/2605.19316)); LLMs can hit
  requested Bloom levels "when prompted with adequate information", but with "significant
  variance" across models, and "automated evaluation is not on par with human evaluation"
  ([Scaria et al., arXiv 2408.04394](https://arxiv.org/abs/2408.04394)). A "hard" label would be
  a request, not a measurement — it must never be reported as a difficulty score.
- ✅ **What is valid: dimension-targeted probing.** For proofs there is a published assessment
  model with three local and four holistic dimensions — meaning of terms and statements, logical
  status, justification of claims, higher-level ideas, modular structure, transfer of the general
  method, illustration with examples ([Mejía-Ramos et al., 2012, *Educ. Stud. Math.* 79, 3–18](https://eric.ed.gov/?id=EJ948400)).
  Outside mathematics, "why" and self-explanation prompts rate moderate utility and practice
  testing high ([Dunlosky et al., 2013](https://pubmed.ncbi.nlm.nih.gov/26173288/)) — the same
  move for a sociology argument or a quantum-control derivation.
- 🟡 **It converges with this plan.** The candidate task types above (definition, reasoning/proof,
  example/counterexample, application) are a coarse version of those dimensions.

**Smallest useful form (candidate cycle 09, not cycle 08):** one optional **Focus** choice on
Practice recall and Explain from memory — *Mixed* (default, today's behaviour) · *Meaning &
statements* · *Justify a step* · *Structure & key idea* · *Apply or counterexample* — each
changing the generation instruction and the grading rubric, with the chosen focus stored on the
attempt so results are reported per dimension, never as one difficulty score. AI-allowed courses
only. **Do not build:** a temperature control, a numeric difficulty slider, or model-judged
"mastery of proofs". Build only if the Phase 0 pilot shows the Mixed questions stay too shallow.
