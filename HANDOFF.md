# Studium — handoff

Updated 2026-09-26. Current direction: `GOALS.md`; proposed study improvements:
`docs/PLAN_Study.md`; private triage: `TASK.md`. Prior handoff is archived under
`docs/archive/2026-09-26/` and is not a current bug register.

## Current state

Studium is a general study instrument; quant remains supported. The guided IA,
FSRS, source-scoped practice and Worklog implementation exist. No runtime code was
changed in this cleanup. No learning improvement or real-world Worklog completion
has been measured here.

**Cycle 07 (usage logging, Progress redesign, mode labels, current models) is at Gate 2** —
`.cycle/cycles/cycle-07/REPORT.md`; five tasks done, C07-T5 partial, uncommitted. `GOALS.md` in the
tree is agent-written and needs David's ruling before the gate closes.

Cycles 01–05 are recorded approved. Cycle 06 remains at Gate 2 in
`.cycle/STATE.md`; this cleanup neither opens a new build cycle nor records approval.
The old root `Studium.app` and caches were moved intact to
`.local-archive/2026-09-26/`. Launch current source with `Studium.command`.
Rebuild a current bundle with `./install_studium.sh --here` if needed.

## Remaining evidence and risks

- Worklog JSONL absent at the canonical default path on 2026-09-26; a real week and
  weekly consumption remain unproven. Do not restate stale dispatch dates as current.
- Physical network-down verification remains outstanding.
- Storage recovery, PDF fidelity, leech handling and provider improvements remain
  parked in `.cycle/BACKLOG.md`; current prioritization is in `TASK.md`.
- 26F workflow permits no AI card-generation routine. MATH 54 disallows AI course
  work; MATH 71 permissions remain unconfirmed; SOCY disallows generated course
  content. Use policy-compatible manual practice and verify permissions per course.

Cleanup is reversible; user notes, browser stores, keys and System files were not
modified. The private task and cycle records remain gitignored.
