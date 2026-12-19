# Studium — handoff

Updated 2026-12-18. The direction is in `GOALS.md`, and the live gate state is in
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
- Cycle 21 (PDF.js upgrade, remaining surfaces, performance, tokens) is produced (commits `df3cff9`..`cda7039`) and in audit; Gate 2 follows. Live status: `.cycle/STATE.md`. Performance evidence: `.cycle/evals/c21-perf/BASELINE.md`.
- Cycle 22 is planned for navigation, including the Today home, Library courses, grouped settings, timer and Archived practice for Quant and GRE (D5).
- **Cycle 19** was closed on 2026-12-18. Its real-study pilot was not run and is now System task
  `T-0282` (window 2027-01-05 to 2027-01-31).

## Worklog and System

Focus sessions export one row each to `~/Academics/System/metrics/worklog.jsonl`. The System
cockpit (`System/cockpit/derive.py`) adds them to the week file through
`worklog_week.write_weekly_metrics`. The contract is checked in `tests/test_worklog_contract.py`:
Studium accepts every System lane (including `wellbeing`), and the Worklog section sits beside the
cockpit's own block on repeated runs.

As of 2026-12-18 the file does not exist, so no real week has been measured.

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
- **Your decisions:** deleting the archived July bundle (`.local-archive/`) and removing the
  Quant Prep compatibility symlink.

Shipping features has not, on its own, shown any improvement in learning. Keep each course's AI
policy and the manual-first study workflow.
