# Studium — handoff

Updated 2026-09-27. Direction: `GOALS.md`. Study proposal: `docs/PLAN_Study.md`.
Private triage: `TASK.md`. Cycle records: `.cycle/` (gitignored).

## Current state

Cycles 01–14 are approved and committed on `main`. Cycle 06's Gate 2 was never recorded; its work is committed.

What the recent cycles changed in use:

- **Courses gate AI.** Documents start in no course, which means manual only. Create courses in
  Library and allow AI only where a course's policy permits it.
- **The chosen model answers first.** Fallbacks never cost a higher tier, and a local model falls
  back only to local models. When another model answers, a notice says so.
- **New cards follow a daily cap.** A card is new until its first rating.
- **Data safety.** An unreadable store is never saved over. Interrupted restores are reported.
  The review journal is included in backups.

## Seeing an old build?

The Dock icon is an Edge web-app shortcut to `127.0.0.1:58743/studium.html`. It does not start the
server (use `Studium.command`). Before cycle 14 the server sent no cache rule, so Edge kept showing
a saved pre-cycle-07 page (Opus 4.8, no themes). The server now makes the browser revalidate
every load. **Once**, press ⌘⇧R in the Edge app to drop the copy it already saved.

## Open — needs evidence, not code

- **Worklog:** no real week yet. `System/metrics/worklog.jsonl` is absent.
- **No physical network-down launch** has been done (PDF import plus rendered math).
- **Not yet observed in a real browser session:** the daily new-card cap across two Focus
  sessions, and the fallback notices during a real provider outage.
- **David's routing setting:** if Settings shows "Local-first fallbacks" with a cloud model
  chosen, notes go to that cloud model.

## Course policy reminders

The 26F workflow prescribes self-authored recall, not AI-generated cards. MATH 54 disallows AI
course work. MATH 71 permissions are unconfirmed. SOCY disallows generated course content.

Launch the current source with `Studium.command`. Rebuild a bundle with
`./install_studium.sh --here`.
