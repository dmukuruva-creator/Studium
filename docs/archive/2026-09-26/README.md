# Before the September 26 cleanup

Snapshots of the previous GOALS, TASK and HANDOFF documents. Their statuses,
dates and relative links describe the old root location; they are not current
instructions. TASK remains private and gitignored.

The stale app and tool caches were moved intact to the ignored directory
`.local-archive/2026-09-26/` at the repository root. They were not deleted.
To recover an artifact, move the corresponding directory back after checking
that no newer artifact occupies its former path. Do not launch the July app for
current study; use `Studium.command` or build a fresh bundle.

Current runtime source, tests, vendored assets, user browser data and external
System files were unchanged. Historical cycle approval state was preserved.
Validation: `node tests/lint.js` and `git diff --check` passed on 2026-09-26.
