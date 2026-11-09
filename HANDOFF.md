# Studium — handoff

Updated 2026-10-30 (GRE sections); earlier sections dated 2026-09-28. Product direction: `GOALS.md`. Study proposal:
`docs/PLAN_Study.md`. Private task register: `TASK.md`.

## Run the current app

Double-click `Studium.command` to serve this folder at
`http://127.0.0.1:58743/studium.html`. A browser shortcut alone does not start the
local helper. If an already-open Edge app still shows an older interface, use
⌘⇧R once; current static responses require cache revalidation.

A generated `Studium.app` is a separate copy. Build with
`./install_studium.sh --here --no-open`, then verify with
`./install_studium.sh --here --check`. The launcher refuses a stale bundle.
The July bundle in `.local-archive/2026-09-26/` is historical; do not launch it.

## Current capabilities and review state

Studium supports general study through Study / Library / Progress: self-authored
cards, source-scoped review, permitted AI modes, a read-only note reader,
local activity metrics, FSRS and Worklog. Courses without AI permission remain
manual-only. Create a course and assign notes before enabling AI where allowed.
Settings contains appearance and model-routing controls.

Committed cycles 08–14 include import identity, course permissions, self-authored
cards, session accounting, storage recovery, card/routing presentation and cache
revalidation. Earlier wording that placed this work on unmerged cycle branches,
or said no runtime code had changed, is obsolete.

For the live review gate use `.cycle/STATE.md`. Cycles 15–17 are committed. Cycle 18
closes source attribution, durable rejection, token reservations and audit findings, including
ungraded exams, OCR permission and restoring cap settings. Evidence and limits are in
`.cycle/cycles/cycle-18/REPORT.md`. Cycle 19 adds course/week confirmation, week coverage, finite manual practice and bounded
optional preparation. Engineering verification is in `.cycle/cycles/cycle-19/REPORT.md`;
The corrective pass pins request allowances to the preview, prevents unsaved bank material
from appearing ready, and retains in-session card drafts with validated week sources. Drafts
do not survive browser reload. The representative real-study pilot remains unmeasured. Navigation consolidation is next (20).

## Evidence still needed

- A representative real Worklog week and weekly consumption remain unproven;
  synthetic tests cannot supply actual study-use evidence.
- Physical network-disconnected launch/PDF/math verification remains distinct
  from automated offline-asset checks.
- Evaluate imported mathematics against original notes before relying on OCR or
  extracted quantifiers, subscripts, column order and assumptions.
- Historical cycle 06 review and deletion of the archived July bundle remain
  human decisions. Pending engineering is recorded in `.cycle/BACKLOG.md`.

No improvement in learning outcomes has been measured merely by shipping these
features. Keep the manual-first 26F study workflow and each course's AI policy.

## GRE — current (2026-10-30)
Practise in **Study → GRE Mathematics** (module 2026-10-29; practice-book split view 2026-10-30). Hardening 2026-10-30 (`docs/PRESSURE_TEST_2026-10-30.md`, cycle `hardening-2026-10-30`): server bank roots confined (realpath; dotfiles refused), reserved keys and static dot-paths refused, GRE history durable and merged, exposure exported append-only to `05 Logs/form_exposure.csv`. The section below is the superseded 10-20 route.

## GRE completion — 2026-10-20 (superseded route)
Quant home now offers **Load / refresh GRE practice**. Load the 132-item ETS pointer bank, filter a topic, and choose **15-min GRE repair**. Open the question page, work independently, select A–E and Submit. End after 4–6 items, review, then recheck later with unseen items. Guide and refresher links are on the GRE card. Reserved diagnostics stay separate; use the canonical score_form.py. Automated verification passed; browser smoke unavailable in this session. See `.cycle/cycles/gre-2026-10-20/REPORT.md`.

## GRE book recovery — 2026-10-30
A blank book with “Failed to fetch” was traced to an absent local helper; restarting it returned both drill PDFs with HTTP 200. The launcher now keeps the helper alive until the launcher is quit, rather than treating the browser launch process exiting as proof that the window closed. Quit the Studium launcher (or Ctrl-C in its terminal) to stop its helper. The viewer offers Retry page and explains how to restore the helper.

## GRE coach correction — 2026-10-30
Verify & explain now uses a GRE Mathematics tutor, actual current ETS page image, matching topic excerpt from `07 Refresher/tex/GRE_Refresher_Reference.tex`, and GRE-only accuracy history. User approved sharing this context with Anthropic Sonnet 5 on button clicks. No cross-provider fallback; select Sonnet 5 for generation. Missing page/context fails before sending. Explanations emphasize definitions, assumptions, justified steps, choice analysis and cited refresher entries; recorded grades are unchanged. 56 regression scripts plus JS/Python lint pass. Live model-response quality and browser rendering were not measured. See `.cycle/cycles/gre-coach-2026-10-30/REPORT.md`.
