# Studium — handoff

Updated 2026-12-21. The direction is in `GOALS.md`, and the live gate state is in
`.cycle/STATE.md`. History is in `.cycle/CYCLE_LOG.md` and in each cycle's `REPORT.md`. The
previous edition of this file is in git, before commit `C20-T6`.

## Run it

- **Launch:** double-click `Studium.command`. It serves this folder at
  `http://127.0.0.1:58743/studium.html` and keeps the local helper running until you quit the
  launcher. A browser bookmark on its own does not start the helper.
- **Stale window:** if a window that was already open shows an older interface, press ⌘⇧R once.
- **App bundle:** `Studium.app` is a generated copy. Build it with
  `./install_studium.sh --here --no-open` and check it with `./install_studium.sh --here --check`.
  The launcher refuses to start a stale bundle.

## In motion

- Cycle 20 passed Gate 2 on 2026-12-18. Its presentation and Worklog evidence is in `.cycle/cycles/cycle-20/REPORT.md`.
- Cycle 21 passed Gate 2 on 2026-12-19 through `/gate2`, with a recorded prediction (`.cycle/cycles/cycle-21/REPORT.md`).
- Cycle 22 passed Gate 2 on 2026-12-19 (`.cycle/cycles/cycle-22/REPORT.md`).
- Cycle 23 (daily-use readiness, card kind and rubric, attempt before feedback, evidence by course, threat review) passed Gate 2 on 2026-12-20 (`.cycle/cycles/cycle-23/REPORT.md`); additions 1, 3, 4 and 5 kept, addition 2 reverted in cycle 24.
- Cycle 24 (threat-review fixes: session token, app-only static serving and headers, no data in inline handlers, themes write safety, restore keeps AI routing, erase all data) is closed at Gate 2. T1–T6 were accepted; documented token/CSP limits remain. The five audit reports were reviewed afterwards in the cycle session and the approval stands (REPORT.md addendum). See `.cycle/cycles/cycle-24/REPORT.md`. Commits `0e0db30`..HEAD on `cycles/gre-coach-2026-10-30`.
- Cycle 25 (interaction contract and a warmer Studium, T1–T7) is produced and audited, and the audit fixes are committed ("C25 audit fixes", pins in `tests/c25-audit.test.js`). It waits at Gate 2; it is not approved.
- **Restore:** C24 Gate 2 approved the restore hardening. It refuses hostile card, bank, course and review ids before writing anything, and preserves local AI routing settings; differing backup values appear in the restore summary. Course AI permissions are restored as saved in the backup.
- **Accepted C24 token limit:** the session token stops blind and cross-site requests, not other local programs (same user, other macOS accounts, sandboxed apps with network access), and the cookie is not port-isolated. See README, Server security notes and C24 Gate 2 report.
- **Cycle 19** was closed on 2026-12-18. Its real-study pilot was not run and is now System task
  `T-0282` (window 2027-01-05 to 2027-01-31).

## Worklog and System

Focus sessions export one row each to `~/Academics/System/metrics/worklog.jsonl`. The System
cockpit (`System/cockpit/derive.py`) adds them to the week file through
`worklog_week.write_weekly_metrics`. The contract is checked in `tests/test_worklog_contract.py`:
Studium accepts every System lane (including `wellbeing`), and the Worklog section sits beside the
cockpit's own block on repeated runs.

As of 2026-12-20 the file still does not exist, so no real week has been measured.

## PDF reader

PDF.js was upgraded from 3.11.174 to 6.5.438 on 2026-12-18 (cycle 21, T1), which clears
GHSA-wgrm-67xf-hhpq (CVE-2024-4367) and every later PDF.js advisory listed on GitHub that day.
Version 6 loads as an ES module and decodes scanned images with WebAssembly decoders vendored
under `vendor/pdfjs/wasm/`; a scanned JBIG2 page renders only with them (measured, cycle 21).

## Evidence still needed

- **Real use:** a representative real week in the Worklog, and the T-0282 pilot. Synthetic tests
  cannot supply either.
- **Offline:** a launch with the network physically disconnected, covering PDF and maths.
  Automated checks only prove that no request leaves loopback.
- **Imported mathematics:** compare it with the original notes (quantifiers, subscripts, column
  order, assumptions) before relying on OCR or text extraction.
- **Live AI output:** GRE coach response quality has not been measured.
- **C24 assurance:** the five audit reports (red-team, docs, maintainer, code and security review, walkthrough) were reviewed after the first Gate 2; their fixes are in `c249b4f` with pins, 70/70 scripts pass, and a second, clean prediction was scored (gap ≈ 0.5). Broader visual, keyboard and accessibility pressure testing remains open.
- **Restricted-workspace rerun (2026-12-20):** `./install_studium.sh --here --check` passes (`2b954f116361`). `node --test tests/*.test.js` passes 55 of 58 test files; `bundle-freshness`, `launch`, and `offline` cannot complete because this environment denies temporary filesystem copies and loopback listeners (`EPERM`). The Python server suite also cannot collect several tests that require local listeners. This is an execution-environment limitation; the earlier full C24 run remains the cycle's recorded evidence.
- **Security limits:** C24 intentionally retains `'unsafe-inline'` in script CSP and its per-launch cookie does not isolate ports or defend against same-user processes. These are accepted residuals in C24's Gate 2 report.
- **Your decisions:** deleting the archived July bundle (`.local-archive/`) and removing the
  Quant Prep compatibility symlink.

Shipping features has not, on its own, shown any improvement in learning. Keep each course's AI
policy and the manual-first study workflow.
