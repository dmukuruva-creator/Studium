# CLAUDE.md — Studium

Local, single-file, AI-optional study instrument across subjects. Quant Drill remains
supported; it is not the product's exclusive identity. Read `GOALS.md`, `TASK.md`
(private triage) and `docs/PLAN_Study.md` before proposing new study features.
The 26F workflow lives at `../../Academic Work/Dartmouth Coursework/26F/Documentation/26F_STUDY_WORKFLOW.md` and preserves
independent attempts, manual recall and course-specific AI permissions.

Quant integration materials remain at `~/Academics/Professional Materials/Quant Prep`.

## Architecture (deliberately tiny)

| File | What it is |
|------|------------|
| `studium.html` | The **entire app** — one ~868 KB file, all UI + logic + state. No bundler, no framework, no package manager. **No CDN links: since 2026-08-30 KaTeX, PDF.js, Atkinson Hyperlegible and (since 2026-12-18) Charis SIL are vendored under `vendor/` and loaded by relative path**, so math rendering and PDF import work offline. |
| `studium_server.py` | Local HTTP server (stdlib only), read-only task binder, one-way Worklog exporter, macOS **Keychain** helper, and AI **proxy**. Binds `127.0.0.1:58743`. |
| `studium_launcher.sh` | Shared source/bundle launcher; verifies helper ownership and cleans it up when the launcher quits (browser handoff must not stop it). |
| `install_studium.sh` | Stages, health-checks, fingerprints, and atomically installs `Studium.app`; supports `--here`, `--target`, and read-only `--check`. |
| `Build Studium App.command` / `Studium.command` | Thin double-click entry points. |
| `vendor/` | Vendored third-party assets (KaTeX, PDF.js, Atkinson Hyperlegible, Charis SIL) + their licences, `SHA256SUMS` and `VENDOR.md`. Checked in on purpose; no package manager. |
| `tests/` | JS unit tests + lint + Python server-security test. **Keep green.** |
| `HANDOFF.md` | Current state and remaining operational evidence; earlier editions are in git history. |
| `TASK.md` | Private reconciled task register: shipped capabilities, operational evidence and deferred work. Public study proposal: `docs/PLAN_Study.md`. |

## Run & test

```bash
python3 studium_server.py        # → http://127.0.0.1:58743/studium.html
# or double-click Studium.command / Build Studium App.command

# Each suite prints its own result; do not sum assertions, scenarios and fixtures.
node tests/quant.test.js         # quant logic — 112 assertions
node tests/parseJSON.test.js     # pj() extraction/repair — 14
node tests/cache.test.js         # section cache — green, reports no count
node tests/gre.test.js           # GRE preset, page links, A–E selection — 14
node tests/gre-module.test.js    # GRE Study mode: routing, caps, ordering, pacing split, opt-in, analytics — 119
node tests/gre-viewer.test.js    # practice-book split view, page window, drill typography — 29
node tests/gre-coach.test.js     # GRE coach context, transport and rendered markup
node tests/gre-recovery.test.js  # GRE book fetch recovery and retry
node tests/hardening.test.js     # durability, merges, exposure export, bank wiring — 27
node tests/math.test.js          # answer normalisation, $ pairing — 36
node tests/sections.test.js      # heading discipline, list items, .tex markers — 42
node tests/fsrs.test.js          # scheduler: lapse collapse + rating spread; undone rating restores FSRS exactly — 30
node tests/models.test.js        # Anthropic request shape / sampling gate — 18
node tests/persistence.test.js   # atomic IndexedDB replacement/ordering — 14
node tests/backup.test.js        # complete validated restore — 22
node tests/diagnostics.test.js   # provider/grader truth states — 12
node tests/learning-semantics.test.js # mastery, scope, coverage, ratings — 30
node tests/worklog.test.js       # durable Worklog/timer lifecycle — 26
node tests/worklog-analytics.test.js  # W-C2 rollups, Quant join, timestamp zone — 18
node tests/launch.test.js        # origin, lifecycle, package integrity — 18 (needs loopback bind)
node tests/bundle-freshness.test.js  # stale-bundle refusal + surface identity — 36 (needs loopback bind)
node tests/offline.test.js       # no CDN loads; vendored assets served + functional
node tests/activity.test.js      # usage logging: idle, tabs, restore, delayed repeats — 17 scenarios
node tests/model-transport.test.js  # provider request bodies + saved-ID migration — 36 fixtures
node tests/study-ui.test.js      # recommendations, mode labels, Progress, navigation — no count
node tests/doc-identity.test.js  # import never silently loses a document — 16
node tests/ai-permission.test.js # manual-only courses never reach a provider — 21
node tests/self-cards.test.js    # self-authored cards, course scoping — 11
node tests/retry-policy.test.js  # a bad response costs ≤2 calls; refusals are final — 11
node tests/numeric-grading.test.js   # whole-literal numeric grading; partial parses defer — 47
node tests/session-integrity.test.js # exam/batch/draft session accounting, warning lifetimes — 21
node tests/data-safety.test.js   # a failed read never erases a store; restore marker; prune; cross-tab; reviews — 35
node tests/honest-surfaces.test.js # protected stores refuse up front; Worklog batch; leech acknowledgement — 15
node tests/themes.test.js        # light/dark theme boot script (saved, system, storage blocked) — 14
node tests/theme-tokens.test.js  # both themes pass WCAG AA; render colours from tokens; three paper ramps and eight course hues — 80
node tests/presentation.test.js  # new≠due + daily cap, routing ceiling, $ pairing, light Markdown, Focus notices — 71
node tests/quant-pause.test.js   # Quant pause: paused quant cards leave every review path; FSRS untouched — 19
node tests/ui-alignment.test.js  # control heights, lock badge, flashcard controls, mobile strips — 14
node tests/token-economy.test.js # rotation, question bank, cache split, usage ledger, economy tier, daily cap, anchoring, vagueness gate, flags, prepare bank — 50
node tests/card-selection.test.js     # card selection and manual card creation
node tests/responsive-layout.test.js  # resizing preserves active drafts
node tests/routing-integrity.test.js  # fallback policy and model availability
node tests/cap-reservations.test.js   # concurrent reservations, failed storage and fallback
node tests/exam-ungraded.test.js      # unavailable grading is not a wrong answer
node tests/import-permission.test.js # OCR requires exact-file permission
node tests/retirement-attribution.test.js # source identity and durable rejection
node tests/weekly-flow.test.js        # week scopes, no-AI practice, bounded preparation/recovery
node tests/weekly-authoring.test.js   # week source, retained drafts, durable card saves
node tests/chrome-print.test.js  # no emoji/pictographs, text navigation, print sheet, Leech Edit route
node tests/c20-audit.test.js     # cycle 20 regression pins
node tests/c21-audit.test.js     # cycle 21 regression pins
node tests/c21-presentation.test.js # guide headings, scope picker, Settings
node tests/c22-navigation.test.js # Today, archive, keyboard controls, PDF lease retirement
node tests/c23-daily.test.js     # daily-use blockers: backup restore after poor pages, focus length, week return, import confirmation — 19
node tests/c23-features.test.js  # card task kind, rubric and source; attempt before reveal; evidence by course — 27
node tests/c23-audit.test.js     # cycle 23 audit pins: pomoCfg bounds and escaping, attempt ids, week reveal, review journal — 15
node tests/c24-client.test.js    # cycle 24 client pins: hostile ids refused, restore keeps AI routing, state keys, erase all data — 18
node tests/c24-audit.test.js     # cycle 24 audit pins: cross-tab erase, failed erase, restore keeps fallback/OCR, review courseId, lint holes — 21
node tests/c25-contract.test.js  # cycle 25 whole-app pins: keyed render and focus, response primitives and undo, warmth/motion, status line and microcopy, one-click focus, session reflection, context defaults — 38
node tests/c25-audit.test.js     # cycle 25 audit pins: keyed items, file input, durable delete/suspend and undo, rating undo, course hue and ids, AI-allowed filing, estimate, labels, card form, focus, nits, lint rule 8 — 32 pins, 3 controls
node tests/lint.js               # integrity gates — see below
python3 tests/test_server_security.py   # SSRF / Host/Origin / body-cap
python3 tests/test_worklog_server.py    # frozen tasks + idempotent JSONL export
python3 tests/test_worklog_week.py      # weekly rollup, zone attribution, atomic section
python3 tests/test_worklog_wellbeing.py # wellbeing excluded from output denominators
python3 tests/test_worklog_contract.py  # System lanes accepted; server row → week file beside derive.py's block
python3 tests/test_quant_paths.py       # Quant themes path precedence without the symlink
python3 tests/test_static_cache.py      # page/scripts revalidate (no-cache), API no-store, 304 when unchanged
python3 tests/test_gre_context.py       # bounded GRE refresher excerpt for the coach
python3 tests/test_gre_resources.py     # GRE materials allowlist; reserved forms refused on both routes — 26
python3 tests/test_server_containment.py # bank roots, dot paths, POST-only tracker, exposure log — 49
python3 tests/test_c24_server.py       # C24 pins: session token, app-only static serving and headers, themes writes, payload types; audit A4, B1–B3 — 31 pins, 18 controls
ruff check .                     # Python lint
./install_studium.sh --here --check   # verify the project-folder bundle without changing it
```

**Run the Python suites with `python3 <file>`, never with pytest.** They are
assertion scripts with no `test_*` functions that assert at import time, so
`python3 -m pytest tests/ -q` verifies nothing: on 2026-08-29 it reported `no tests
collected`; on 2026-12-18 collection errored on three scripts. Recorded as F29.

**`tests/lint.js` is a hard gate.** It statically checks `studium.html` (or the copy named as its
argument) and fails if:

1. any inline `<script>` block does not compile;
2. a top-level function is defined twice;
3. an inline `on*="…"` handler calls a function that is not defined;
4. a `getElementById('x')` has no matching `id="x"`;
5. an `S.<key>` or `S['key']` is used but is not a top-level key of the `const S = {` literal (an
   assignment elsewhere, or a nested key such as `cfg.activeModel`, does not declare it);
6. an `on*=` attribute carries data: a double-quoted value that concatenates anything but a string
   or number literal, a `${…}` interpolation, a `\"`-delimited value that closes its JS string, any
   single-quoted or unquoted `on*=` value, or an event-attribute name assembled by concatenation
   (`'on' + 'click="…'`); names match in any case (`onClick`);
7. an `_act('name', …)` names no entry of `UI_ACTIONS`, or a `UI_ACTIONS` entry is referenced by no
   literal `_act()` and is not in the lint's `DYNAMIC_ACTIONS` list (today `overrideScore` and
   `todayOverrideScore`, which `_overrideHTML` passes through a variable).
8. `text-transform:uppercase` or `all-small-caps` appears in source: in a `<style>` block, in a
   style attribute written in the page or its scripts, or anywhere else in the file. A comment inside
   the declaration and CSS escapes are normalised first. Labels are sentence case (C25-T3; C25
   audit D18). Styles assembled at run time from pieces are not checked.

So when you add UI: declare every state key at the top level of `S`, give every element you query a
matching `id`, and define every handler you reference. **An element that acts on data uses
`_act(name, args)`**: it renders `data-act="name" data-args="[…]"` (escaped JSON), the delegated
dispatcher parses the arguments and calls `UI_ACTIONS[name]`, and nothing from the data is ever
evaluated. Add the action to `UI_ACTIONS` in the same change. **Never write an `on*=` attribute
that contains data**; constant handlers such as `onclick="exportBackup()"` remain fine.

## Conventions (follow them — they're load-bearing)

- **Pure logic stays a top-level function** so it's unit-testable. Tests pull
  functions out of the HTML via a `grab()` helper; mirror that for new pure helpers
  (`_quant*`, `_prep*`, `_speed*` naming).
- **No third-party runtime deps fetched at runtime. Python is stdlib-only.** This is
  what keeps the app "double-click local, no install." Don't add a build step or a
  package manager. Third-party *assets* are **vendored, not fetched**: `vendor/` holds
  KaTeX (MIT), PDF.js (Apache-2.0), Atkinson Hyperlegible and Charis SIL (both OFL-1.1), checked in and
  referenced by relative path, with versions, licences and SHA-256s in `vendor/VENDOR.md`.
  Same rationale as the inlined FSRS scheduler. `node tests/offline.test.js` fails if a
  CDN hostname reappears in a loading position.
- **Local-only is enforced, not promised:** server binds loopback; `_check_origin`
  rejects cross-origin (403); the proxy's `validate_target_url` blocks
  private/link-local/cloud-metadata targets; the bank reader is **confined by realpath**
  to the Quant Prep bank folder and the two named GRE banks (not the home folder). The only outbound traffic is HTTPS to the AI provider the user
  configures. Preserve all of this — it's the product's whole premise.
- API keys live in **macOS Keychain** via the `security` CLI (macOS-only by design).

## Quant Drill ↔ Quant Prep wiring (the integration — already built)

This is the existing quant-specific integration, not a general study requirement. The map, all in `studium.html`
unless noted:

- **12-week trader roadmap** — `PREP_SCHEDULE` (mirrors
  `Quant Prep/Roadmaps & Guides/Quant_Recruiting_Roadmap_26X.pdf`). Each week has
  `topics`, optional `difficulty`/`firm`, and a `res` string of resources. Program
  starts **2026-06-15**, 12 weeks.
- **"What to do today"** — `_prepToday()` → `renderPrepToday()` renders the current
  week, the daily loop, a one-click **"Drill this week's focus"** (`startPrepDrill`,
  which scopes the tag filter to the week's topic/difficulty), and the Assistant.
- **Speed & live-game gates** — `SPEED_TYPES` (Zetamac / Optiver 80-in-8 / Figgie),
  `logSpeedScore`, `_speedPerf`, `_speedTarget` (week-ramped targets; Figgie is
  reps/recency, no fixed target). `S.speedLog` persists to localStorage.
- **Assistant** — `_prepAssess` + `_quantRecommendation` turn drill analytics
  (`S.quantLog`) + schedule position into recs/pivots: overconfidence ("sure but
  wrong"), weak/slipping topics, decay, coverage gaps, speed gates, Figgie recency,
  Saturday checkpoint nudge, Monday 26X-tracker review.
- **Reading recommendations** — `_quantReadingFor(topic)` maps a topic → specific
  books in the user's library (Green Book, Blitzstein-Hwang, Norris, Natenberg/Hull,
  Mosteller, etc.). Deterministic, no LLM.
- **Theme capture** — the drill reads `Quant_Themes.tex` (`/quant/themes` GET) to
  know which themes are written up; a bank topic that isn't there prompts the user to
  note it, which is **written back** into `Quant_Themes.tex` (`/quant/themes` POST).
- **Canonical metrics action** — `/open-tracker` opens the current weekly metrics
  file or metrics directory. `/open-historical-tracker` opens the frozen 26X workbook.
  Retargeting shipped in cycle 05; it is not outstanding work.

### Server endpoints (`studium_server.py`)
`/keychain/status`, `/keychain/keys`, `/models/*`, `/quant/problem-bank` (JSON/JSONL/CSV
reader confined by realpath to the Quant Prep bank folder + the two named GRE banks),
`/quant/themes` (GET reads / POST appends `Quant_Themes.tex`), `/gre/resource` (fixed
GRE materials allowlist), `/gre/context` (one bounded topic excerpt from the fixed refresher TeX file), `POST /gre/exposure` (append-only GRE exposure log),
`POST /keychain/<field>` (store or clear one provider key in the Keychain),
`/tasks/today`, `POST /worklog/export`, `POST /open-tracker` and
`POST /open-historical-tracker` (GET → 405), `/proxy/*` (SSRF-guarded AI proxy).
Static serving is an allowlist (C24-T4): the app page (`/studium.html`, or `/index.html` in the
bundle) and every regular file whose real path is inside `vendor/`, whether or not the page loads
it. The URL path is decoded once, and the file checked is the file served (C24 audit A4). Everything else is 404, no directory
is listed, and any dot-segment path (`.git`, `.cycle`, `.claude`) is refused. A new asset the page
loads must live under `vendor/`. Every response carries `nosniff` and `X-Frame-Options: DENY`; HTML
carries the CSP in `CONTENT_SECURITY_POLICY` (`connect-src 'self'`, `frame-ancestors 'none'`,
`form-action 'self'`).
`POST /quant/themes` writes under one lock with a temp file and `os.replace`, so a reader never sees a
partial file; theme names are reduced to one line. A JSON body that is not an object, or has a
wrongly typed field, gets a 400 JSON reply on `/quant/themes`, `/proxy/*`, `/keychain/*` and (C24 audit
B2) `/worklog/export`; a theme name or note that is not valid Unicode (a lone surrogate) is a 400 too.
Every API route above needs the per-launch `studium_token` cookie, which the page response
(`studium.html` or the bundle's `index.html`, 200 or 304) sets; without it the answer is 403
(C24-T3). `/health` stays open for the launcher. Python tests get the cookie with
`tests/_studium_http.page_cookie(port)`. Limit: the token stops blind requests and cross-site
browser requests only. The page, and so the cookie, goes to any request for it with
`Host: 127.0.0.1:58743` and no `Origin`, which includes same-user processes, other macOS accounts and
sandboxed apps with network access; and cookies are not port-isolated, so the browser sends the
token to any other loopback port it visits. A stronger delivery channel is a decision pending for
David (Gate 2); do not redesign the token outside a cycle.

### Paths it reads/writes (override via env)
- `STUDIUM_QUANT_PREP_BANK_DIR` → `~/Academics/Professional Materials/Quant Prep/Problem Bank` (a bare
  `problems.json` resolves here). `STUDIUM_QUANT_PROBLEM_BANK` optionally adds one more bank root.
  The home folder is **not** a bank root (pressure test 2026-10-30); dotfiles inside a root are refused.
- GRE paths (fixed, not env-overridable): bank folder `~/Academics/Academic Work/Graduate School Meditation/GRE Math
  Subject/06 Problem Bank/` (reads `gre_bank.jsonl`, `gre_bank_authored.jsonl` only) and **writes** append-only
  rows to `…/GRE Math Subject/05 Logs/form_exposure.csv` (`POST /gre/exposure`).
- `STUDIUM_QUANT_THEMES` → `~/Academics/Professional Materials/Quant Prep/Roadmaps &
  Guides/Quant_Themes.tex`. Quant Prep moved out of `Academic Work` on 2026-08-03; until
  2026-08-30 the default still named the old path and worked only because of a compatibility
  symlink. `resolve_quant_themes_path()` now prefers the real location, falls back to the
  legacy path only if the canonical file is absent, and always honours the env override.
  **The symlink is no longer load-bearing for Studium and a human may remove it.**
- 26X tracker → `…/Projects/26X-Planning/26X_Tracker.xlsx`.

If those paths or the roadmap weeks change in `Quant Prep`, update `PREP_SCHEDULE`,
`_speedTarget`, the env defaults, and this file together.

## Overriding constraint
This is a **minors-safety-aware, single-user, local** study tool. Don't add network
dependencies, accounts, server-side persistence, or a build toolchain. Keep
everything client-side + stdlib. New prep features must keep `tests/lint.js` and the
unit tests green.
