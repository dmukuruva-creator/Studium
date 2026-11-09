#!/usr/bin/env bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"
RESOURCES="$(cd "$(dirname "$0")" && pwd)"
HTML="${1:-studium.html}"
SERVER_SCRIPT="$RESOURCES/studium_server.py"
PORT="${STUDIUM_PORT:-58743}"
PID_ROOT="${TMPDIR:-/tmp}"
PID_FILE="$PID_ROOT/studium-$PORT.pid"
SERVER_PID=""
BROWSER_WAITER=""

alert_error() {
  local message="$1"
  if command -v osascript >/dev/null 2>&1 && [ "${STUDIUM_NO_ALERT:-0}" != "1" ]; then
    osascript -e 'display alert "Studium" message "'"${message//\"/\\\"}"'"' >/dev/null 2>&1 || true
  fi
  printf 'Studium: %s\n' "$message" >&2
}

if [ ! -f "$RESOURCES/$HTML" ]; then
  alert_error "$HTML was not found in $RESOURCES."
  exit 1
fi
if [ ! -f "$SERVER_SCRIPT" ]; then
  alert_error "studium_server.py was not found in $RESOURCES."
  exit 1
fi
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  alert_error "STUDIUM_PORT must be an integer between 1 and 65535."
  exit 1
fi

# ── Launch identity and staleness guard (C06-T1/T2, closes F24) ───────────────
# One launcher serves two surfaces: the source tree (Studium.command -> studium.html)
# and a packaged Studium.app (Contents/MacOS/studium -> index.html). Until 2026-08-30
# they were indistinguishable at launch, so a bundle built 2026-07-25 kept running --
# carrying the FSRS lapse bug and the Anthropic temperature 400 that later cycles
# fixed -- and nothing said so. A bundle must now prove it matches the source it was
# built from, or it refuses to start.
#
# Deliberately asymmetric: SOURCE mode is never blocked (there is nothing to be stale
# against), and a bundle whose recorded source directory is gone is NOT blocked either
# -- an installed app on a machine without the repo is legitimate, and refusing it
# would be the "current bundle blocked" failure this task forbids. Only a bundle that
# can be compared and loses the comparison is refused.

sha256_of() { shasum -a 256 "$1" 2>/dev/null | awk '{print $1}'; }
# Directory fingerprint, stable wherever the tree lives (mirrors install_studium.sh).
sha256_tree_of() {
  ( cd "$1" 2>/dev/null && find . -type f ! -name '.DS_Store' -print0 \
      | sort -z | xargs -0 shasum -a 256 ) 2>/dev/null | shasum -a 256 | awk '{print $1}'
}
info_value() {
  awk -F= -v key="$2" '$1 == key { print substr($0, index($0, "=") + 1); exit }' "$1" 2>/dev/null
}

BUNDLE_ROOT=""
case "$RESOURCES" in
  */Contents/Resources)
    if [ -f "$RESOURCES/../Info.plist" ]; then
      BUNDLE_ROOT="$(cd "$RESOURCES/../.." 2>/dev/null && pwd)" || BUNDLE_ROOT=""
    fi
    ;;
esac

refuse_bundle() {
  # $1 = one-line summary (goes to the GUI alert; must stay single-line, AppleScript
  #      string literals cannot span lines). $2..$n = detail lines, stderr only.
  local summary="$1"; shift
  printf 'Studium: REFUSED TO START — %s\n' "$summary" >&2
  local line
  for line in "$@"; do printf '  %s\n' "$line" >&2; done
  printf '  Rebuild with: ./install_studium.sh --here    (or --target "%s")\n' \
    "$(dirname "$BUNDLE_ROOT")" >&2
  printf '  To launch it anyway, once: STUDIUM_ALLOW_STALE=1 open "%s"\n' "$BUNDLE_ROOT" >&2
  alert_error "$summary Rebuild with ./install_studium.sh, or set STUDIUM_ALLOW_STALE=1 to launch it anyway. Details in Console."
  exit 1
}

if [ -n "$BUNDLE_ROOT" ]; then
  STUDIUM_SURFACE="bundle"
  INFO_FILE="$RESOURCES/build-info.txt"
  WANT_SCHEMA="2"
  if [ "${STUDIUM_ALLOW_STALE:-0}" = "1" ]; then
    printf 'Studium: WARNING — STUDIUM_ALLOW_STALE=1; bundle freshness checks were SKIPPED.\n' >&2
    printf 'Studium: PACKAGED build at %s (unverified)\n' "$BUNDLE_ROOT"
  else
    if [ ! -f "$INFO_FILE" ]; then
      refuse_bundle \
        "This Studium.app predates build fingerprinting and cannot be verified." \
        "Bundle:  $BUNDLE_ROOT" \
        "It carries no Contents/Resources/build-info.txt, so there is no way to tell" \
        "which source it was built from. Bundles built before 2026-08-30 are in this" \
        "state; the 2026-07-25 build still contained known-fixed scheduler and provider" \
        "defects, so it is refused rather than trusted."
    fi
    SCHEMA="$(info_value "$INFO_FILE" schema)" || SCHEMA=""
    BUILT_AT="$(info_value "$INFO_FILE" built_at)" || BUILT_AT=""
    SRC_DIR="$(info_value "$INFO_FILE" source_dir)" || SRC_DIR=""
    if [ "$SCHEMA" != "$WANT_SCHEMA" ]; then
      refuse_bundle \
        "This Studium.app was built by an older installer (metadata schema '$SCHEMA')." \
        "Bundle:  $BUNDLE_ROOT" \
        "Expected build metadata schema $WANT_SCHEMA; found '${SCHEMA:-none}'." \
        "Schema 2 added the source_dir record that makes staleness detectable."
    fi

    # Self-integrity: the shipped files must be the ones this bundle was fingerprinted with.
    for pair in "index.html:html_sha256" "studium_server.py:server_sha256" \
                "studium_launcher.sh:launcher_sha256"; do
      f="${pair%%:*}"; k="${pair##*:}"
      want="$(info_value "$INFO_FILE" "$k")" || want=""
      got="$(sha256_of "$RESOURCES/$f")" || got=""
      if [ -z "$want" ] || [ -z "$got" ] || [ "$want" != "$got" ]; then
        refuse_bundle \
          "This Studium.app has been modified since it was built ($f does not match its fingerprint)." \
          "Bundle:  $BUNDLE_ROOT" \
          "File:    Contents/Resources/$f" \
          "Recorded: ${want:-<missing>}" \
          "Actual:   ${got:-<unreadable>}"
      fi
    done

    want_vendor="$(info_value "$INFO_FILE" vendor_sha256)" || want_vendor=""
    got_vendor="$(sha256_tree_of "$RESOURCES/vendor")" || got_vendor=""
    if [ ! -d "$RESOURCES/vendor" ] || [ -z "$want_vendor" ] || [ "$want_vendor" != "$got_vendor" ]; then
      refuse_bundle \
        "This Studium.app's vendored offline assets are missing or modified." \
        "Bundle:  $BUNDLE_ROOT" \
        "Tree:    Contents/Resources/vendor  (KaTeX, PDF.js, Atkinson Hyperlegible)" \
        "Recorded: ${want_vendor:-<missing>}" \
        "Actual:   ${got_vendor:-<absent>}" \
        "Without these the app loses math rendering and PDF import when offline."
    fi

    # Staleness: compare against the source tree this bundle was built from, when it
    # is still reachable. A missing source tree is not staleness -- see the note above.
    STALE_LIST=""
    if [ -n "$SRC_DIR" ] && [ -d "$SRC_DIR" ] \
       && [ -f "$SRC_DIR/studium.html" ] && [ -f "$SRC_DIR/studium_server.py" ] \
       && [ -f "$SRC_DIR/studium_launcher.sh" ]; then
      for pair in "studium.html:html_sha256" "studium_server.py:server_sha256" \
                  "studium_launcher.sh:launcher_sha256"; do
        f="${pair%%:*}"; k="${pair##*:}"
        want="$(info_value "$INFO_FILE" "$k")" || want=""
        now="$(sha256_of "$SRC_DIR/$f")" || now=""
        if [ -n "$now" ] && [ "$want" != "$now" ]; then
          STALE_LIST="$STALE_LIST $f"
        fi
      done
      if [ -d "$SRC_DIR/vendor" ]; then
        src_vendor="$(sha256_tree_of "$SRC_DIR/vendor")" || src_vendor=""
        if [ -n "$src_vendor" ] && [ "$want_vendor" != "$src_vendor" ]; then
          STALE_LIST="$STALE_LIST vendor/"
        fi
      fi
      if [ -n "$STALE_LIST" ]; then
        refuse_bundle \
          "This Studium.app is STALE — the source has changed since it was built on ${BUILT_AT:-an unknown date}." \
          "Bundle:  $BUNDLE_ROOT" \
          "Built:   ${BUILT_AT:-unknown}" \
          "Source:  $SRC_DIR" \
          "Changed since this build:$STALE_LIST" \
          "Running it would use the old code, not the source you have been editing."
      fi
      printf 'Studium: PACKAGED build %s — verified current against %s\n' \
        "${BUILT_AT:-unknown}" "$SRC_DIR"
    else
      printf 'Studium: PACKAGED build %s — self-verified; source tree %s is not reachable, staleness not checked\n' \
        "${BUILT_AT:-unknown}" "${SRC_DIR:-<unrecorded>}" >&2
    fi
  fi
else
  STUDIUM_SURFACE="source"
  printf 'Studium: SOURCE build — running %s directly from %s\n' "$HTML" "$RESOURCES"
fi
export STUDIUM_SURFACE

PY=""
for candidate in python3 /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3; do
  if command -v "$candidate" >/dev/null 2>&1; then PY="$candidate"; break; fi
done
if [ -z "$PY" ]; then
  alert_error "Python 3 is required but was not found."
  exit 1
fi

pid_is_owned() {
  local pid="$1"
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  local command_line process_cwd
  command_line="$(ps -p "$pid" -o command= 2>/dev/null || true)"
  process_cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)"
  [[ "$command_line" == *"$SERVER_SCRIPT"* ]] || {
    [[ "$command_line" == *"studium_server.py"* ]] && [ "$process_cwd" = "$RESOURCES" ]
  }
}

port_pids() {
  lsof -nP -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true
}

wait_for_exit() {
  local pid="$1"
  local i
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    kill -0 "$pid" 2>/dev/null || return 0
    sleep 0.1
  done
  return 1
}

cleanup() {
  if [ -n "$BROWSER_WAITER" ]; then
    kill "$BROWSER_WAITER" 2>/dev/null || true
    wait "$BROWSER_WAITER" 2>/dev/null || true
  fi
  if [ -n "$SERVER_PID" ] && pid_is_owned "$SERVER_PID"; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait_for_exit "$SERVER_PID" || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  if [ -f "$PID_FILE" ] && [ "$(sed -n '1p' "$PID_FILE" 2>/dev/null || true)" = "$SERVER_PID" ]; then
    rm -f "$PID_FILE"
  fi
}
trap cleanup EXIT INT TERM HUP

if [ -f "$PID_FILE" ]; then
  OLD_PID="$(sed -n '1p' "$PID_FILE" 2>/dev/null || true)"
  if pid_is_owned "$OLD_PID"; then
    kill "$OLD_PID" 2>/dev/null || true
    if ! wait_for_exit "$OLD_PID"; then
      alert_error "A previous Studium helper (PID $OLD_PID) did not stop gracefully."
      exit 1
    fi
  fi
  rm -f "$PID_FILE"
fi

OCCUPANTS="$(port_pids)"
if [ -n "$OCCUPANTS" ]; then
  alert_error "Port $PORT is already owned by another process (PID(s): $(printf '%s' "$OCCUPANTS" | tr '\n' ' ')). Nothing was stopped."
  exit 1
fi

cd "$RESOURCES"
STUDIUM_PORT="$PORT" "$PY" "$SERVER_SCRIPT" >/dev/null 2>&1 &
SERVER_PID=$!
printf '%s\n' "$SERVER_PID" > "$PID_FILE"

READY=0
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if curl -sf --max-time 0.4 -H "Host: 127.0.0.1:$PORT" "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
    READY=1
    break
  fi
  kill -0 "$SERVER_PID" 2>/dev/null || break
  sleep 0.25
done
if [ "$READY" -ne 1 ]; then
  alert_error "Could not start the local helper on 127.0.0.1:$PORT."
  exit 1
fi

URL="http://127.0.0.1:$PORT/$HTML"
printf 'Studium ready at %s\n' "$URL"
if [ "${STUDIUM_EXIT_AFTER_READY:-0}" = "1" ]; then exit 0; fi
if [ "${STUDIUM_NO_OPEN:-0}" = "1" ]; then wait "$SERVER_PID"; exit $?; fi

if [ -d "/Applications/Microsoft Edge.app" ]; then
  open -n -W -a "Microsoft Edge" --args --app="$URL" --window-size=1300,860 --no-first-run >/dev/null 2>&1 &
elif [ -d "/Applications/Google Chrome.app" ]; then
  open -n -W -a "Google Chrome" --args --app="$URL" --window-size=1300,860 --no-first-run >/dev/null 2>&1 &
elif [ -d "/Applications/Chromium.app" ]; then
  open -n -W -a "Chromium" --args --app="$URL" --window-size=1300,860 >/dev/null 2>&1 &
else
  open -W "$URL" >/dev/null 2>&1 &
fi
BROWSER_WAITER=$!

# Chromium may hand the app window to an existing browser process, then exit
# the process watched by open -W. That is not evidence that the window closed.
# Keep the helper owned by this launcher until it is quit (EXIT/INT/TERM/HUP).
# Otherwise an open GRE screen loses access to every practice-book request.
wait "$SERVER_PID"
alert_error "The Studium helper stopped unexpectedly. Relaunch Studium."
exit 1
