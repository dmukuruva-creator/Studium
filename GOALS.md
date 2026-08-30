# GOALS — Studium

## Mission

A local study app that turns notes into quizzes, flashcards and concept maps, and that
**drills the Quant Prep library**. It is the FSRS engine behind the learning loop. Furthermore, it aids in recall, concept mapping and critical analysis of concepts within their broader contexts. The goal is to foster a deep understanding of a concept and effectively solve problems

## Done criteria

- The Worklog module ships: hours by lane, output/hour, focus-by-hour, effort calibration.
- Its exports feed `System/metrics/` one way, on a schedule, without hand-copying.
- The card store question is settled and only one system holds cards.

## Non-goals

- **Holding goals, plans, or canonical history.** Studium is an *instrument*. The System
  store owns truth; Studium feeds it one way and never becomes a second source.
- Re-implementing spaced repetition anywhere else once it owns cards.

## Quality bars

- Parses `System/tasks/TODAY.md` in its frozen format (PT-8) — do not restyle that file.
- Analytics that cannot be traced to a file are not analytics.

## Standing constraints

- Plan of record: `docs/PLAN_Worklog.md`.
- Rule 6: one canonical store per fact. Studium's numbers are telemetry, not history.

> RATIFIED <2026-08-25> — David

> Triage Meeting Notes w/ Sarah Olson dated 28-08-2026

