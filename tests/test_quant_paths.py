#!/usr/bin/env python3
"""
C06-T4 regression tests: the Quant Prep theme path must not depend on the
2026-08-03 compatibility symlink at ~/Academics/Academic Work/Quant Prep.

Run: python3 tests/test_quant_paths.py   (NOT pytest — see F29; there are no
test_* functions here, so pytest collects nothing and reports a green line.)

Before this cycle studium_server.py hardcoded the pre-move "Academic Work"
location and only worked because a symlink was left behind. These tests pin the
new precedence and prove the default reaches the real directory without the
symlink being involved.
"""
import importlib.util
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_server(env=None):
    """Import studium_server.py fresh under a given environment overlay."""
    saved = {}
    env = env or {}
    for key, value in env.items():
        saved[key] = os.environ.get(key)
        if value is None:
            os.environ.pop(key, None)
        else:
            os.environ[key] = value
    try:
        spec = importlib.util.spec_from_file_location(
            "studium_server_c06", os.path.join(ROOT, "studium_server.py")
        )
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        for key, value in saved.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value


failures = []


def check(label, condition, detail=""):
    if condition:
        return
    failures.append(f"{label}{(': ' + str(detail)) if detail else ''}")


ss = load_server({"STUDIUM_QUANT_THEMES": None})

# ── 1. The resolver exists and its precedence is explicit ────────────────────
check("resolver missing", hasattr(ss, "resolve_quant_themes_path"))

CANON = "/tmp/c06/Professional Materials/Quant Prep/Roadmaps & Guides/Quant_Themes.tex"
LEGACY = "/tmp/c06/Academic Work/Quant Prep/Roadmaps & Guides/Quant_Themes.tex"


def resolve(env_value=None, present=()):
    return ss.resolve_quant_themes_path(
        env_value=env_value,
        canonical=CANON,
        legacy=LEGACY,
        exists=lambda p: p in present,
    )


# Canonical wins whenever it is present — including when BOTH exist, which is
# exactly the current machine state (the symlink makes the legacy path resolve).
check("canonical not preferred when present", resolve(present=(CANON,)) == CANON)
check(
    "legacy preferred over canonical when both exist",
    resolve(present=(CANON, LEGACY)) == CANON,
    resolve(present=(CANON, LEGACY)),
)
# Legacy is used only as a fallback on an un-migrated machine.
check("legacy fallback not used", resolve(present=(LEGACY,)) == LEGACY)
# With neither present, name the location the user should create.
check("empty-disk default is not canonical", resolve(present=()) == CANON)
# An explicit override always wins, even for a file that does not exist yet.
check(
    "env override ignored",
    resolve(env_value="/tmp/c06/elsewhere.tex", present=(CANON, LEGACY))
    == "/tmp/c06/elsewhere.tex",
)
check(
    "env override does not expand ~",
    resolve(env_value="~/c06-themes.tex", present=())
    == os.path.expanduser("~/c06-themes.tex"),
)

# ── 2. The shipped default no longer names the moved-from location ───────────
check(
    "module default still cites the pre-2026-08-03 path",
    "Academic Work" not in ss.QUANT_THEMES_PATH,
    ss.QUANT_THEMES_PATH,
)
check(
    "module default does not name Professional Materials",
    "Professional Materials" in ss.QUANT_THEMES_PATH
    or not os.path.isdir(os.path.expanduser("~/Academics/Professional Materials")),
    ss.QUANT_THEMES_PATH,
)

# ── 3. Independence: point the override at the REAL location and read it ─────
# This is the plan's stated proof — the symlink is never deleted, it is simply
# not on the path that gets exercised here.
real = os.path.expanduser(
    "~/Academics/Professional Materials/Quant Prep/Roadmaps & Guides/Quant_Themes.tex"
)
if os.path.isfile(real):
    forced = load_server({"STUDIUM_QUANT_THEMES": real})
    check("override did not take effect", forced.QUANT_THEMES_PATH == real, forced.QUANT_THEMES_PATH)
    check(
        "resolved real path routes through the symlink",
        "Academic Work" not in os.path.realpath(forced.QUANT_THEMES_PATH),
        os.path.realpath(forced.QUANT_THEMES_PATH),
    )
    with open(forced.QUANT_THEMES_PATH, "r", encoding="utf-8") as fh:
        head = fh.read(4096)
    check("real themes file unreadable/empty", len(head) > 0)
    # And the no-env default lands on the same real file on this machine.
    check(
        "default and real path disagree",
        os.path.realpath(ss.QUANT_THEMES_PATH) == os.path.realpath(real),
        (ss.QUANT_THEMES_PATH, real),
    )
else:
    print(f"NOTE: {real} absent — section 3 (live independence proof) skipped.")

if failures:
    print("FAILED:")
    for f in failures:
        print("  -", f)
    sys.exit(1)
print("ALL CHECKS PASSED ✓ (C06-T4 quant theme path precedence + symlink independence)")
