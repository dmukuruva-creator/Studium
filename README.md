# Studium

Local, AI-optional study app for recall, understanding and application across subjects.
Quant preparation is one supported workflow. Current direction: [GOALS.md](GOALS.md);
proposed proof-aware and general study improvements: [study plan](docs/PLAN_Study.md).

The top-bar timer starts a focus block in one click. When the block ends, **Log this block** asks
what it was for (a task from today's list, if there is one, or an ad-hoc task, with lane and
project, and an optional **Estimate (minutes)**, recorded as `est_min` when given); **Do not log**
ends it without a record. Its focus length is set under **Options**, in
whole minutes from 1 to 180 (default 25); a running block keeps the length it started with. Completed and abandoned focus sessions are kept locally, remain visible in
Progress, and are exported idempotently to the canonical System metrics JSONL file. Studium reads task identity but never edits the task store.

## Study a week

Import notes in **Library → Courses** (a pasted note needs no title; its first line names it).
When the open week or chosen course, or the only course you have, makes the course clear and
that course is manual only, the import is filed there at once and **Make a card** starts a card
with that source and course. Filing into a course that allows AI makes the notes AI-eligible, so
that is never done silently: the organise step stays, and the course is marked "AI allowed" in it.
Otherwise confirm the suggested course and week. Cards made one after another from the same note
keep that note as their source; after each save, **Back to the note** returns to it, and
Cmd+Enter or Ctrl+Enter saves the card form. Each import
ends with one confirmation stating how many documents were imported and, if any, how many PDF
pages read poorly; the details stay in the Library warning.
Blank weeks stay unassigned; unit labels and documents spanning several weeks are supported.
Open a week beneath its course to see notes, saved material and named coverage gaps.
**Practice saved material** needs no provider: attempt, check the reference and self-rate.
Self-ratings are logged separately from checked correctness; they do not establish proof validity.

For an AI-allowed course, **Prepare week with AI…** previews sources, the effective model and a
maximum request/token allowance. Only gaps are prepared. Successful sections survive partial
failure; exhausted sections need a new, explicitly confirmed retry budget. No background top-ups.
The existing full-library/course/document/section scopes remain available for cumulative study.

## Run locally

Studium must be served over HTTP (not opened as `file://`) so PDF.js and API calls work correctly.

**Core study features work offline.** KaTeX, PDF.js, the Atkinson Hyperlegible font and the Charis SIL text face are
vendored under `vendor/` and loaded by relative path, so math rendering and PDF import work
offline, behind a captive portal, and during a CDN outage. See `vendor/VENDOR.md` for versions,
licences and checksums. Optional AI features send their permitted input to the configured provider or compatible
endpoint; remote providers need a network connection. Provider availability checks may also
contact configured providers. A compatible endpoint is not necessarily local.

**Option A — double-click**

1. Double-click `Studium.command` in this folder.
2. The app opens in your browser at `http://127.0.0.1:58743/studium.html`.

**Option B — terminal**

```bash
cd /path/to/Studium
python3 studium_server.py
```

Then open [http://127.0.0.1:58743/studium.html](http://127.0.0.1:58743/studium.html).

**Option C — install as macOS app**

```bash
./install_studium.sh
```

This copies the app to `~/Applications/Studium.app`.

The installer builds and health-checks a temporary bundle before replacing an existing app. Use
`./install_studium.sh --check` to verify that an installed bundle still matches its stamped source
hashes, or `./install_studium.sh --target /path/to/folder` to choose a destination.

**Option D — build a self-contained app right here (double-click)**

Double-click **`Build Studium App.command`**. It bundles `studium.html` +
`studium_server.py` into a single `Studium.app` *in this folder* — double-click that
to run. The server binds `127.0.0.1`, keys stay in macOS Keychain, and study data is stored
in your browser. Optional AI requests send the permitted input to the configured provider.
No Docker or background daemon is required.

### Server security notes

The server listens on `127.0.0.1` only and refuses requests whose `Host` or `Origin` is not its
own address.

**Session token.** Each launch draws a new random token. The app page (`studium.html`, or
`index.html` in the bundle) sets it as a cookie (`studium_token`, `HttpOnly`,
`SameSite=Strict`), and every API route (`/proxy/`, `/keychain/`, `/models/`, `/quant/`, `/gre/`,
`/tasks/`, `/worklog/`, `/open-…`) answers 403 without it. Only `/health` stays open, for the
launcher's readiness check. After a restart, reload the page to pick up the new token.

What the token does and does not stop:

- It stops blind requests (for example `curl` with no cookie) and cross-site requests from web
  pages open in the browser.
- It does not stop other local programs. The page, and with it the cookie, is handed to any
  request for `/studium.html` with `Host: 127.0.0.1:58743` and no `Origin`. That includes
  programs run by you, programs run by other macOS accounts on this Mac, and sandboxed apps that
  have network access: any of them can fetch the page, read the cookie and call the API like the
  app does.
- Cookies are not isolated by port, so the browser also sends the token to any other service on
  `127.0.0.1` that it visits, whatever the port.

A stronger way to deliver the token is a decision pending for David (Gate 2); it has not been
designed.

**Only the app is served.** Static serving is an allowlist: the app page and every regular file
under `vendor/` (not only the files the page loads). The path is decoded once, and the file checked
is the file served. Everything else in the folder (`TASK.md`, `HANDOFF.md`, the server
source, `tests/`, `docs/`, `Studium.app/`) answers 404, no directory is ever listed, dot paths
are refused, and a symlink cannot lead out of `vendor/`.

**Headers.** Every response carries `X-Content-Type-Options: nosniff` and
`X-Frame-Options: DENY`. HTML responses also carry this Content-Security-Policy:

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:;
object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
```

`connect-src 'self'` means page script cannot send data to any other host; AI calls go through
the local proxy. Scripts still need `'unsafe-inline'` because the app's handlers are inline. The
PDF.js decoders for scanned pages (JBIG2, JPEG 2000) are WebAssembly and run in the PDF.js
worker, so the policy needs no `'wasm-unsafe-eval'` (checked in a browser on 2026-12-20).

**Theme capture.** Writes to `Quant_Themes.tex` happen one at a time and replace the file
atomically, so concurrent captures are all kept and a crash cannot leave a truncated file. A
theme name is written on one line.

### Which surface am I looking at?

The source launcher and a generated app bundle run different copies of the code; each says
which it is on its first line of output:

| Surface | Runs | First-run line | Can it go stale? |
|---|---|---|---|
| `Studium.command` | `studium.html` in **this folder**, live | `Studium: SOURCE build — running studium.html directly from …` | No. It always runs the current source. |
| `Studium.app` | its **own copy**, frozen at build time | `Studium: PACKAGED build <timestamp> — verified current against …` | Yes — so it now checks. |

A packaged bundle records the source directory and file hashes it was built from. At launch
it re-checks them and **refuses to start** if the source has changed since, naming what
changed and how to rebuild. A bundle whose source tree is no longer present is *not* blocked
(an installed app on a machine without the repo is legitimate); it says staleness could not be
checked.

To run a stale bundle anyway, once: `STUDIUM_ALLOW_STALE=1 open /path/to/Studium.app`.
To see a bundle's status without launching it: `./install_studium.sh --check --target <dir>`.

> `.local-archive/2026-09-26/Studium.app` is an obsolete July bundle kept for David's deletion
> decision. Do not launch it.

## Start a study session

1. Open **Library → Flashcards → New card** to write a card, or import notes in Library.
   Self-authored cards do not require notes or an API key.
2. Choose a study scope. **Today** explains its suggested next action; expand the mode
   chooser for alternatives and the specific reason any mode is unavailable.
3. Use **Due / new** for scheduled reviews and unreviewed cards, or **All** to browse. Ratings update
   scheduling and advance the Library selection. In Review, Space reveals and 1 to 4 rate. Undo
   reverses the latest undoable action (a rating, a card deletion or a suspension) for 8 seconds;
   a deletion's Undo survives leaving the view. Each is saved before it is confirmed: a rating,
   deletion or suspension that could not be saved changes nothing, offers no undo and says so in
   place, with Retry. A rating that could not be saved is not counted: the card keeps its
   schedule. The
   session summary says which cards moved between new, learning and review, when the next card
   is due, and one next step. The streak is still recorded and kept in backups but not shown.
   A card may optionally carry a **task kind** (definition, proof, example or counterexample,
   application), a **rubric** and a **source** locator (for example a section and page). A card
   with a kind or a rubric is a task: its reference, rubric and source stay hidden until you submit
   an attempt, in Review, in the Library and in a week's practice. You may mark the attempt as
   assisted and, after the reveal, as checked against the reference; the rating remains yours.
   Cards with neither keep the classic reveal.
4. Use `$…$` or `\(…\)` for inline mathematics and `$$…$$` or `\[…\]` for display equations.
   Long equations scroll horizontally; focus one to scroll with arrow keys. Complex notation
   should be delimited explicitly. Unsupported LaTeX remains visible for checking.
5. **Progress → Learning** includes **Evidence by course**: for each course, the share of delayed
   reviews (made at least one day after the card's previous review or answer reveal, and not
   marked as assisted) rated Hard or better, attempts by task kind, and the share verified. Cards
   whose course was deleted are counted under "No course". These are self-reported counts, not a
   mastery score.
6. Choose **Settings → Appearance** for Paper, Night, or Follow system. Paper uses a warm ramp
   (Linen); `PAPER_RAMP` in the theme script selects one of two candidates, Vellum or Oat. Review routing and
   course permissions before using AI. Export a backup from Settings to keep a separate copy.

## Set up on another computer

Studium is self-contained — no install step, no database, no cloud account. To run
it on a different Mac:

1. **Copy the project folder** to the other Mac (AirDrop / USB / cloud sync), or
   clone it:
   ```bash
   git clone https://github.com/dmukuruva-creator/Studium.git
   cd Studium
   ```
2. **Make sure Python 3 is available.** Check with `python3 --version`. If it's
   missing, install it from [python.org](https://www.python.org/downloads/) or with
   Homebrew (`brew install python`). No other dependencies are needed — Studium uses
   only the Python standard library.
3. **Launch it** with any option above (double-click `Studium.command`, or
   `Build Studium App.command` for a standalone app, or `python3 studium_server.py`).
4. **Re-enter your API keys** in Settings on the new machine. Keys live in that Mac's
   **Keychain** and are never copied with the project files, so they don't transfer —
   paste them again (see [Use AI models](#use-ai-models) below).
5. Your uploaded notes, flashcards, and concept maps are stored in the **browser** on
   each machine (IndexedDB), so they also stay local and don't travel with the folder.

### Erase all data

**Settings → Erase all data** (the last section) removes everything Studium keeps in this
browser: the documents, cards, concept map, answer history and review journal (IndexedDB), and
every `sd_` localStorage key (courses, settings, drill and focus logs, Worklog drafts, activity
records). Type `ERASE` in capital letters and press **Erase all data**; any other text erases
nothing. It cannot be undone.

- The section offers **Download backup** first, but does not require it: you can erase without
  a backup.
- Nothing on the local server is touched: API keys stay in the Keychain, and the files the
  helper writes (`Quant_Themes.tex`, the GRE exposure log, `worklog.jsonl`) are unchanged.
- The page reloads afterwards. Any other open Studium tab stops saving and reloads too, so it
  cannot write its old data back.
- If part of the browser storage cannot be cleared, the page still reloads and a notice names
  what may still hold data until an erase succeeds. Clearing the site's data in the browser
  settings also removes it.

> **Windows / Linux:** not currently supported. Studium stores API keys in macOS
> Keychain through the `security` command, which only exists on macOS. The static
> app and local server are otherwise plain Python, but key storage (and therefore the
> AI features) won't work off macOS without code changes.

## Use AI models

1. Open **Settings** (top navigation).
2. Paste API keys for the providers you use:
   - **Anthropic** — [console.anthropic.com](https://console.anthropic.com) (Claude models)
   - **OpenAI** — [platform.openai.com](https://platform.openai.com) (GPT-6 models)
   - **Google** — [aistudio.google.com](https://aistudio.google.com) (Gemini)
   - **OpenAI-compatible** — use a provider such as OpenRouter
3. Click a model card to select it. Locked models unlock once their provider key is saved.

Your chosen model always answers first when it has a key. With auto-fallback on, a failure tries
another keyed model at the same or a lower cost tier (a local model falls back only to local
ones), and a notice names which model answered and why. The routing setting orders those
fallbacks only.

### Models (catalog verified 2026-09-26; details in [docs/MODELS.md](docs/MODELS.md))
- **Balanced defaults:** Claude Sonnet 5, GPT-6 Sol, Gemini 3.8 Flash — everyday explanations and feedback.
- **Fast / lower cost:** Claude Haiku 4.5, GPT-6 Luna, Gemini 3.5 Flash-Lite — quick practice and summaries.
- **Complex reasoning:** Claude Opus 5.5. Opt-in only (never picked by automatic fallback): Claude Fable 5.1,
  GPT-6 Astra, Gemini 3.1 Pro (Preview). Gemini 2.5 Pro stays as a legacy choice for existing selections.
- **OpenAI-compatible hosts:** GPT-OSS 120b, Gemma 3 27b, Qwen3.5 32b — pricing depends on the host.

Older saved selections (Claude 4.x, GPT-4o/mini, Gemini 2.x Flash) migrate to the equivalent current model.
Respect each course's AI policy; AI feedback is a model assessment, not ground truth.

### Courses and AI permission

The top bar shows what happens to the material in front of you: **AI off for this course**,
**AI on · asks before sending** (an AI-allowed course and a key for the chosen model), or **On
this Mac**; the model itself is named in Settings.

Each course has an identity colour (one of eight muted hues, assigned in creation order and
changeable beside the course), shown as a thin rule, a dot and a chip next to its name.

Library › **Courses · AI permission**: create a course, assign documents to it, and set it to
**AI: manual only** (the default) or **AI: allowed** — only where that course's policy permits
AI for personal study. Documents in no course are manual only. A manual-only course's notes and
cards are never sent to a provider: its AI modes show as unavailable, and every outgoing AI
request is checked and refused if it carries that text, including provider fallbacks. Vision OCR
runs only for PDFs already in an AI-allowed course.

**After updating:** existing documents start in no course, so AI modes are off until you create
courses and allow AI where permitted. Review, **New card** (write your own cards, no AI), the
read-only note reader (**Read** on any document) and Quant practice work regardless.

Importing a file whose name is already in the Library keeps one copy if it is identical, keeps
the newer file if it is an updated version of the same notes, and otherwise keeps both — the new
one named after its title. `.tex` notes split on `\section` and `% SECTION:` markers.

API keys are saved in **macOS Keychain** and reused automatically. The OpenAI-compatible base URL is stored locally in this browser.

The folder launcher and bundled app share the same owned-process launcher. It uses the canonical
`127.0.0.1` origin, stops only a helper whose PID and working directory it can verify, and removes
that helper when the launched browser window closes.

## Worklog paths

By default the local helper reads `~/Academics/System/tasks/TODAY.md` plus its sibling `TASKS.md`
and writes `~/Academics/System/metrics/worklog.jsonl`. The paths are fixed server-side and bounded
by their configured roots; browser requests cannot provide a filesystem path. Portable overrides:

```bash
STUDIUM_TASKS_ROOT=/path/to/System/tasks \
STUDIUM_TODAY=/path/to/System/tasks/TODAY.md \
STUDIUM_TASK_STORE=/path/to/System/tasks/TASKS.md \
STUDIUM_METRICS_ROOT=/path/to/System/metrics \
STUDIUM_WORKLOG=/path/to/System/metrics/worklog.jsonl \
STUDIUM_QUANT_PREP_BANK_DIR=/path/to/Quant\ Prep/Problem\ Bank \
STUDIUM_QUANT_PROBLEM_BANK=/path/to/one/extra/bank/folder \
python3 studium_server.py
```

`STUDIUM_QUANT_PREP_BANK_DIR` is where a bare bank name such as `problems.json` is read (default: the Quant Prep
`Problem Bank/` folder); `STUDIUM_QUANT_PROBLEM_BANK` adds one more allowed bank folder. Environment variables
apply to source-mode launches only; a double-clicked `Studium.app` uses the defaults.

If there is no `TODAY.md`, nothing is shown and Log this block offers ad-hoc binding. If it is
stale or does not match the frozen stable-ID format, Log this block says the list could not be
read and leaves ad-hoc binding available. Failed exports stay pending with a Retry control; they
are never reported as exported before the JSONL append is flushed.

### Operational environment settings

| Variable | Purpose |
|---|---|
| `STUDIUM_PORT` | Loopback HTTP port, default 58743. |
| `STUDIUM_TRACKER` | Historical 26X workbook path. |
| `STUDIUM_QUANT_THEMES` | Override the Quant themes TeX path. |
| `STUDIUM_ALLOW_PRIVATE_PROXY` | Explicitly permit private-network AI endpoints when set to `1`; default is blocked. Enable only for a deliberately configured local provider. |
| `STUDIUM_NO_OPEN` | Keep the source launcher/server running without opening a browser (`1`). |
| `STUDIUM_EXIT_AFTER_READY` | Test-only launcher exit after the helper is ready (`1`). |
| `STUDIUM_NO_ALERT` | Suppress launcher error dialogs (`1`). |
| `STUDIUM_ALLOW_STALE` | Explicit one-launch override of bundle freshness checks (`1`). |
| `STUDIUM_SURFACE` | Launcher-set origin marker (`source` or `bundle`). |

## Files

| File | Purpose |
|------|---------|
| `studium.html` | Standalone app (used by installer & `Studium.command`) |
| `GOALS.md` | Human-owned direction; product cycles are judged against it |
| `worklog_week.py` | Weekly Worklog rollup; System's cockpit imports `write_weekly_metrics` from it |
| `studium_server.py` | Local HTTP server, task reader, Worklog exporter, macOS Keychain helper, and AI proxy |
| `studium_launcher.sh` | Shared launcher with owned helper-process cleanup |
| `install_studium.sh` | Atomically builds and fingerprints `Studium.app`; `--here`, `--target`, and `--check` are supported |
| `Build Studium App.command` | Double-click → self-contained `Studium.app` in this folder |
| `Studium.command` | Quick launcher from this folder |
| `HANDOFF.md` | Current cycle state, active risks, and handoff facts |
| `vendor/` | Vendored KaTeX (MIT), PDF.js (Apache-2.0), Atkinson Hyperlegible (OFL-1.1), Charis SIL 7.000 (OFL-1.1) + licences and `VENDOR.md` |
| `tests/` | JS logic, Worklog, persistence, backup, diagnostics, launcher/package, bundle-freshness and offline tests; lint; Python security/export/path tests |
| `TASK.md` | Private current task triage (gitignored); public direction in `GOALS.md` |
| `docs/` | `PLAN_Study.md` (study proposal), `PLAN_Worklog.md` (Worklog spec), `MODELS.md` (catalog), `PLAN_MockInterview.md` / `PLAN_PrepPipeline.md` (deferred quant proposals, still cited by System tasks), `archive/` (pre-realignment GOALS) |

### GRE Mathematics preparation
**Today → Archived practice → GRE Mathematics** (the archive includes an "Open GRE practice" banner when a saved exam date is within 14 days) is a mode of its own, added 2026-10-29. The exam date is blank until set, and saved dates can be cleared. It runs on the same drill engine, grading and per-question memory as Quant practice.

After a revealed answer, **Verify & explain** sends the current ETS PDF page (or full authored problem) and the matching local GRE refresher excerpt to **Anthropic Sonnet 5**, as approved. It uses a GRE mathematics teaching prompt and GRE-only practice history. It stops if the page or reference is missing, and never falls back to another provider. The response explains the governing concept, justified solution, selected choice, and specific refresher entries to study next. A link in the panel opens the local refresher. AI verification does not alter the recorded grade.

- **Today:** a countdown to the exam date (editable; default 2026-10-31) with day-aware guidance: repair + stretch while two or more days remain, a taper the day before, no new practice on exam day.
- **Practice:**
  - *15-min topic repair*: up to 6 items on one topic, freshest first.
  - *Hard stretch*: up to 8 Hard items, 20 min. For ETS items Hard means P+ < 40; with the authored opt-in, authored items rated Hard by estimate are included too.
  - *Pacing set*: 10 items in 26 min (the real test's 2.6 min/item): 5 Calculus, 2 Algebra, 2 Additional and 1 of either (50/25/25 on average).
  - *Untimed learn*.

  Sets end at their item cap or when the clock runs out. Each ETS question links to its practice-book page (authored items show their full text instead), and the A–E buttons fill the answer.
- **Bank:** the official GR9768/GR0568 pointer bank loads on first use. Authored items appear only after **Include authored items (plan §4 opt-in)** is ticked and the confirmation accepted; the choice is stored with its date.
- **Study materials:** the attempt/review guide, refresher reference and notes, endgame protocol, scoring tables, exam log and the two drill practice books. The server serves a fixed allowlist; the reserved forms GR3768/GR1768 are never served.
- **GRE progress panel:** the Progress section at the foot of the GRE page counts GRE sets only (sets, items, accuracy by area, weakest topics with one-click repair). The main **Progress** tab is separate and covers all courses and study modes. Quant analytics no longer include GRE sets, and Quant recommendations and repairs use only non-GRE banks (with only the GRE bank loaded they ask you to load a Quant bank).
- **GRE logs and records** (hardening, 2026-10-30): each finished GRE set — or partial set, if the window closes mid-set — appends its ETS exposure (form, question numbers, set id) to `GRE Math Subject/05 Logs/form_exposure.csv`, append-only and once per set; failed exports are retried. GRE sets keep item-level records (id, letter, outcome). GRE and Quant sets are capped separately (300 each), merge across open windows and on restore, and GRE sets also travel in the Worklog record to `System/metrics` (by decision). Backups include the GRE settings and the §4 opt-in record.
- **What the server will read** (hardening, 2026-10-30): banks only from the Quant Prep `Problem Bank/` folder (a bare `problems.json` resolves there) and the two named GRE bank files; never other files in your home folder, dotfiles or dot-folders, or anything else in the GRE folder (review, reserved, CSV, `data/` keys). CSV banks inside Quant Prep remain allowed.

- **Practice book beside the question** (added 2026-10-30): for ETS items the drill splits into the question on the left and its practice-book page on the right, rendered with the vendored PDF.js. The next question turns the book automatically. The panel shows only the question's own page — in both books every question fits on its page and the facing page is scratch paper — so the answer key is never reachable from the panel; **Full book** opens the whole PDF (answer key included) in a new window, and **Hide** collapses the panel (remembered). At most six rendered pages are kept in memory. PDF.js is loaded on demand. Under 1000 px wide the book stacks below the question. Authored and Quant items have no book panel.
- **Drill typography**: the question, answer, result and summary views use one set of `.qz-*` classes on the theme tokens instead of inline styles — since cycle 20 they sit on the shared type scale (13 px sans labels, chips and notes, 15 px secondary text, serif 18 px values and 21 px question prompts; nothing renders below 13 px).

Drill accuracy is practice evidence, not a GRE score.
