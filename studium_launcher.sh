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

while kill -0 "$SERVER_PID" 2>/dev/null && kill -0 "$BROWSER_WAITER" 2>/dev/null; do sleep 1; done
if ! kill -0 "$SERVER_PID" 2>/dev/null; then
  alert_error "The Studium helper stopped unexpectedly."
  exit 1
fi
wait "$BROWSER_WAITER"
