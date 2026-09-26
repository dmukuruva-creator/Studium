# HANDOFF — Studium live state

*Read after the workspace `CLAUDE.md` and this repo's `README.md`. Durable facts live in
`README.md` and `GOALS.md`; this file carries only what is **in motion**. Trim entries as they
resolve. Dates absolute. Created 2026-08-03.*

---

## Status

**Instrument only.** It feeds `System/metrics/` one way and never holds goals or
canonical history (rule 6).

## Cycle state

**Cycle 01 was approved at Gate 2 on 2026-08-26.** It fixed F1 (a lapse lengthened the interval
instead of collapsing stability) and F2 (`temperature` sent to Anthropic models that reject it),
and added `tests/fsrs.test.js` + `tests/models.test.js`. The verified baseline is 228 assertions
plus lint and server-security checks. Findings and cycle evidence:
`docs/PRESSURE_TEST_2026-08-26.md`; `.cycle/cycles/cycle-01/REPORT.md`.

**Cycle 02 was approved at Gate 2 on 2026-08-27.** The integrity slice is complete and verified: atomic
persistence, complete restore, canonical local origin, owned launcher lifecycle,
atomic/fingerprinted app builds, and truthful diagnostics. Baseline is now 280 JS assertions plus
lint, server-security, ruff, and shell checks. The audit evidence, drift report, residual risks,
and approval record live in `.cycle/cycles/cycle-02/REPORT.md`.

**Cycle 03 was approved at Gate 2 on 2026-08-27.** Its six learning-semantics tasks are produced and adversarially audited:
Library and Today share FSRS ratings; mastery has one explicit rule; coverage has stable source
identity and conservative migration; document/subject/section scope is shared; metric provenance
is visible. The final baseline is 310 JS assertions plus lint, server-security, ruff, shell syntax,
and diff hygiene. Evidence and drift recommendations: `.cycle/cycles/cycle-03/REPORT.md`.

**Cycle 04 was approved at Gate 2 on 2026-08-27.** W-C1 is produced and adversarially audited: task-bound durable
Pomodoro records, strict read-only PT-8 dispatch binding, and one-way idempotent JSONL export.
The final baseline is 334 JavaScript assertions plus lint, both Python suites, Ruff, shell/diff
hygiene, and the isolated launcher/package suite. Evidence: `.cycle/cycles/cycle-04/REPORT.md`.
**That 334 figure no longer reproduces — see the pressure-test block below (F20).**

## 🔴 Pressure test, 2026-08-29 — `docs/PRESSURE_TEST_2026-08-29.md` (F18–F28)

Three things this file said, that measurement contradicts:

1. **F18 — the Worklog's numbers cannot be trusted, and no cycle has noticed.** `studium.html:8189`
   writes every timestamp as `toISOString()`, i.e. UTC; `worklog_week.py:95` bins focus-by-hour off
   a raw `ts_start[11:13]` string slice and calls it *"local"* (`:206`), and `:68` takes the day off
   the UTC `.date()`. On EDT every focus bin is shifted **+4 h** (the 07:00 block reports as 11:00) and every
   session starting at or after **20:00 local lands on the next day**, cutting the 19:00–21:30
   evening block in half and moving Sunday-evening work into the next week. Both analytics suites
   fixture `-04:00`; the app emits only `Z`. Fix before the first real week — F23 means there is
   nothing to migrate yet, and that stops being true the moment the Worklog runs once.
2. **F20 — the baseline is 325 self-reported assertions across 12 counting suites, plus
   `cache.test.js` green-but-uncounted, plus one suite red — not 334 green.**
   `tests/worklog.test.js` aborts on
   `ReferenceError: _captureQuantOutput is not defined` after 18 of its 26 assertions: cycle 05 broke a
   Gate-2-approved cycle-04 suite. `.cycle/STATE.md` corrected.
3. **F23 — GOALS done-criterion #2 has produced zero bytes.** `System/metrics/worklog.jsonl` does
   not exist; `System/metrics/` still holds only `.gitkeep` and the `week-33.md` bootstrap, in ISO
   week 35. Cycles 04–05 built the whole export path and not one session has gone through it.

Also open: F21 (weekly write crashes on a zero-minute completed session), F22 (ActivityWatch
"coverage" exceeds 100% for any offline work), F24 (the double-clickable `Studium.app` is a
2026-07-25 build carrying F1 and F2), F25 (`phase: PRODUCE` never expires), F27 (four CDN
dependencies in a "never exposed to the internet" app). All parked in `.cycle/BACKLOG.md`.

## In motion

- **Sequenced plan (🟡 proposal, binds nothing):**
  [`../26X-Planning/DEE_STUDIUM_ROADMAP_2026-08-29.md`](../26X-Planning/DEE_STUDIUM_ROADMAP_2026-08-29.md)
  §2 — the order the F18–F28 register should be worked in, and the one conditional that decides it:
  **F18's urgency is entirely downstream of T-0182.** If the Worklog does not go into service in 26F
  there are no rows to corrupt; if it does, F18 lands first. Also §2.2 on closing cycle 05
  (T-0191).

- **🔴 F19 — five approved cycles are uncommitted, and this is now the top risk in the repo.**
  `git log` HEAD is `7afd964`, which **predates cycle 01**. `.cycle/` (every plan, report and
  ruling), the ratified `GOALS.md`, `worklog_week.py`, `studium_launcher.sh` and 11 test files are
  *untracked*; `studium.html`, `studium_server.py` and six others are modified. Cycles 01–04 were
  Gate-2 approved on 08-26/08-27 and none of it is in a commit — one `git clean -fd` takes the
  decision record with it, and there is no per-cycle boundary to bisect or revert to. Commit before
  cycle 05 continues. Tracked as T-0093.
- **The uncommitted-work claim in this file was wrong.** It read "~1,650 uncommitted lines from
  the Quant-Drill session — 19 days uncommitted." Measured 2026-08-26 before cycle 01:
  24 insertions / 363 deletions across 4 files, plus untracked `.cycle/` and `GOALS.md`. The
  two `studium_server.py` hunks in that set are the 2026-08-03 `~/Desktop` → `~/Academics`
  repath, still uncommitted — and they turned `/open-tracker` from a dead 404 into a live
  handler that opens the retired `26X_Tracker.xlsx` (F16, rule 6).

**Cycle 05 is in production.** David approved the exact six-task W-C2 plan and all five assumptions
with “approve and start work.” Scope is recomputable analytics, Quant output joining, scheduled
weekly consumption, optional aggregate-only ActivityWatch reconciliation, and tracker retargeting.

## Blocked on

- **Operational input:** the current real `System/tasks/TODAY.md` is dated 2026-08-26 and uses the
  pre-PT-8 checkbox form without stable IDs/metadata. Studium correctly refuses it until `/today`
  refreshes the canonical dispatch; ad-hoc binding remains available.

The single-card-store decision is no longer blocked. Canonical `TASKS.md` T-0167 records
“CONFIRMED: Studium” on 2026-08-08 and kills the Anki deck task. `GOALS.md` still carries that
already-satisfied wording because it is human-owned and was not rewritten by this cycle.
