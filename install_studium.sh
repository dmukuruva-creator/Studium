#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_NAME="Studium"
# Bumped to 2 on 2026-08-30 (C06-T1): build-info.txt now records source_dir so a
# bundle can tell at launch whether the source it was built from has moved on.
# A schema-1 bundle is intentionally rejected — it cannot prove it is current.
BUILD_SCHEMA="2"
INSTALL_DIR="$HOME/Applications"
MODE="install"
OPEN_AFTER=1
BUILD_ROOT=""
PREVIOUS_APP=""
SWAP_PENDING=0
SMOKE_PID=""

usage() {
  printf '%s\n' \
    'Usage: ./install_studium.sh [--here | --target DIR] [--check] [--no-open]' \
    '  --here        install/check Studium.app in the source directory' \
    '  --target DIR  install/check Studium.app in an explicit directory' \
    '  --check       verify the existing bundle without changing it' \
    '  --no-open     do not open Finder after installation'
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --here) INSTALL_DIR="$SCRIPT_DIR"; shift ;;
    --target)
      [ "$#" -ge 2 ] || { usage >&2; exit 2; }
      INSTALL_DIR="$2"; shift 2 ;;
    --check) MODE="check"; shift ;;
    --no-open) OPEN_AFTER=0; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
done

APP_PATH="$INSTALL_DIR/$APP_NAME.app"
HTML_SOURCE="$SCRIPT_DIR/studium.html"
SERVER_SOURCE="$SCRIPT_DIR/studium_server.py"
LAUNCHER_SOURCE="$SCRIPT_DIR/studium_launcher.sh"
VENDOR_SOURCE="$SCRIPT_DIR/vendor"

for required in "$HTML_SOURCE" "$SERVER_SOURCE" "$LAUNCHER_SOURCE"; do
  if [ ! -f "$required" ]; then
    printf 'ERROR: required source missing: %s\n' "$required" >&2
    exit 1
  fi
done
if [ ! -d "$VENDOR_SOURCE" ]; then
  printf 'ERROR: required source missing: %s (vendored KaTeX/PDF.js/fonts)\n' "$VENDOR_SOURCE" >&2
  exit 1
fi

sha256_file() { shasum -a 256 "$1" | awk '{print $1}'; }
# Fingerprint a whole directory: hash each file with its path relative to the tree
# root, so the result is stable wherever the tree lives. Used for vendor/, which
# holds the locally vendored KaTeX / PDF.js / Atkinson assets (C06-T3).
sha256_tree() {
  ( cd "$1" 2>/dev/null && find . -type f ! -name '.DS_Store' -print0 \
      | sort -z | xargs -0 shasum -a 256 ) | shasum -a 256 | awk '{print $1}'
}
metadata_value() { awk -F= -v key="$2" '$1 == key { print substr($0, index($0, "=") + 1); exit }' "$1"; }

check_bundle() {
  local bundle="$1"
  local resources="$bundle/Contents/Resources"
  local info="$resources/build-info.txt"
  local failed=0

  # A bundle with no build-info.txt at all predates fingerprinting (before
  # 2026-08-30). Say so plainly instead of emitting two bare "missing file" lines:
  # this is the state the ignored 2026-07-25 Studium.app is in, and the useful
  # verdict is "unverifiable, do not trust", not "a file is absent".
  if [ ! -f "$info" ]; then
    printf 'STALE: %s carries no build fingerprint.\n' "$bundle" >&2
    printf '       It was built before 2026-08-30 and cannot be checked against source.\n' >&2
    printf '       The 2026-07-25 build predates every cycle 01-05 fix (FSRS lapse, Anthropic 400).\n' >&2
    printf '       Rebuild:  ./install_studium.sh --target "%s"\n' "$(dirname "$bundle")" >&2
    printf '       Nothing was changed or removed by this check.\n' >&2
    return 1
  fi
  for required in \
    "$bundle/Contents/Info.plist" "$bundle/Contents/MacOS/studium" \
    "$resources/index.html" "$resources/studium_server.py" \
    "$resources/studium_launcher.sh" "$info"; do
    if [ ! -f "$required" ]; then printf 'DRIFT: missing %s\n' "$required" >&2; failed=1; fi
  done
  if [ ! -d "$resources/vendor" ]; then
    printf 'DRIFT: missing %s (vendored offline assets)\n' "$resources/vendor" >&2; failed=1
  fi
  # The tree hash catches any change to vendor/ after a build, but two empty trees
  # hash alike -- so name the keystone assets explicitly. Without these the app loses
  # math rendering and PDF import while every hash still agrees.
  for asset in vendor/katex/katex.min.js vendor/katex/katex.min.css \
               vendor/pdfjs/pdf.mjs vendor/pdfjs/pdf.worker.mjs \
               vendor/pdfjs/wasm/jbig2.wasm vendor/pdfjs/wasm/openjpeg.wasm; do
    if [ ! -s "$resources/$asset" ]; then
      printf 'DRIFT: missing or empty %s\n' "$resources/$asset" >&2; failed=1
    fi
  done
  [ "$failed" -eq 0 ] || return 1

  local expected_html expected_server expected_launcher
  expected_html="$(sha256_file "$HTML_SOURCE")"
  expected_server="$(sha256_file "$SERVER_SOURCE")"
  expected_launcher="$(sha256_file "$LAUNCHER_SOURCE")"
  [ "$(metadata_value "$info" html_sha256)" = "$expected_html" ] || { printf 'DRIFT: HTML source hash differs\n' >&2; failed=1; }
  [ "$(metadata_value "$info" server_sha256)" = "$expected_server" ] || { printf 'DRIFT: server source hash differs\n' >&2; failed=1; }
  [ "$(metadata_value "$info" launcher_sha256)" = "$expected_launcher" ] || { printf 'DRIFT: launcher source hash differs\n' >&2; failed=1; }
  [ "$(metadata_value "$info" schema)" = "$BUILD_SCHEMA" ] || { printf 'DRIFT: build metadata schema differs (want %s, got "%s")\n' "$BUILD_SCHEMA" "$(metadata_value "$info" schema)" >&2; failed=1; }
  [ -n "$(metadata_value "$info" source_dir)" ] || { printf 'DRIFT: build metadata records no source directory\n' >&2; failed=1; }
  [ -n "$(metadata_value "$info" built_at)" ] || { printf 'DRIFT: build timestamp missing\n' >&2; failed=1; }
  [ "$(sha256_file "$resources/index.html")" = "$expected_html" ] || { printf 'DRIFT: bundled HTML differs\n' >&2; failed=1; }
  [ "$(sha256_file "$resources/studium_server.py")" = "$expected_server" ] || { printf 'DRIFT: bundled server differs\n' >&2; failed=1; }
  [ "$(sha256_file "$resources/studium_launcher.sh")" = "$expected_launcher" ] || { printf 'DRIFT: bundled launcher differs\n' >&2; failed=1; }
  local expected_vendor
  expected_vendor="$(sha256_tree "$VENDOR_SOURCE")"
  [ "$(metadata_value "$info" vendor_sha256)" = "$expected_vendor" ] || { printf 'DRIFT: vendored asset tree hash differs\n' >&2; failed=1; }
  [ "$(sha256_tree "$resources/vendor")" = "$expected_vendor" ] || { printf 'DRIFT: bundled vendor tree differs\n' >&2; failed=1; }
  bash -n "$bundle/Contents/MacOS/studium" "$resources/studium_launcher.sh" || failed=1
  plutil -lint "$bundle/Contents/Info.plist" >/dev/null || failed=1
  [ "$failed" -eq 0 ] || return 1
  printf 'Studium bundle matches source (%s)\n' "${expected_html:0:12}"
}

if [ "$MODE" = "check" ]; then
  if [ ! -d "$APP_PATH" ]; then
    printf 'DRIFT: bundle not found: %s\n' "$APP_PATH" >&2
    exit 1
  fi
  check_bundle "$APP_PATH"
  exit $?
fi

cleanup() {
  if [ -n "$SMOKE_PID" ]; then
    kill "$SMOKE_PID" 2>/dev/null || true
    wait "$SMOKE_PID" 2>/dev/null || true
  fi
  if [ "$SWAP_PENDING" -eq 1 ] && [ ! -e "$APP_PATH" ] && [ -n "$PREVIOUS_APP" ] && [ -e "$PREVIOUS_APP" ]; then
    mv "$PREVIOUS_APP" "$APP_PATH" || true
  fi
  if [ -n "$BUILD_ROOT" ] && [ -d "$BUILD_ROOT" ]; then rm -rf "$BUILD_ROOT"; fi
}
trap cleanup EXIT INT TERM HUP

mkdir -p "$INSTALL_DIR"
BUILD_ROOT="$(mktemp -d "$INSTALL_DIR/.Studium.build.XXXXXX")"
STAGED_APP="$BUILD_ROOT/$APP_NAME.app"
STAGED_RESOURCES="$STAGED_APP/Contents/Resources"
mkdir -p "$STAGED_APP/Contents/MacOS" "$STAGED_RESOURCES"

cp "$HTML_SOURCE" "$STAGED_RESOURCES/index.html"
cp "$SERVER_SOURCE" "$STAGED_RESOURCES/studium_server.py"
cp "$LAUNCHER_SOURCE" "$STAGED_RESOURCES/studium_launcher.sh"
# The vendored offline assets travel with the bundle; without them a packaged app
# would silently lose math rendering and PDF import, which is the defect C06-T3 closed.
mkdir -p "$STAGED_RESOURCES/vendor"
cp -R "$VENDOR_SOURCE/." "$STAGED_RESOURCES/vendor/"
find "$STAGED_RESOURCES/vendor" -name '.DS_Store' -delete 2>/dev/null || true

BUILD_AT="$(date -u +'%Y-%m-%dT%H:%M:%SZ')"
BUILD_NUMBER="$(date -u +'%Y%m%d%H%M%S')"
cat > "$STAGED_RESOURCES/build-info.txt" << INFO
schema=$BUILD_SCHEMA
built_at=$BUILD_AT
source_dir=$SCRIPT_DIR
html_sha256=$(sha256_file "$HTML_SOURCE")
server_sha256=$(sha256_file "$SERVER_SOURCE")
launcher_sha256=$(sha256_file "$LAUNCHER_SOURCE")
vendor_sha256=$(sha256_tree "$VENDOR_SOURCE")
INFO

cat > "$STAGED_APP/Contents/Info.plist" << PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>             <string>Studium</string>
  <key>CFBundleDisplayName</key>      <string>Studium</string>
  <key>CFBundleIdentifier</key>       <string>com.user.studium</string>
  <key>CFBundleVersion</key>          <string>$BUILD_NUMBER</string>
  <key>CFBundleShortVersionString</key><string>2.0</string>
  <key>CFBundleExecutable</key>       <string>studium</string>
  <key>LSMinimumSystemVersion</key>   <string>10.15</string>
  <key>NSHighResolutionCapable</key>  <true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.education</string>
  <key>NSRequiresAquaSystemAppearance</key><false/>
</dict>
</plist>
PLIST

cat > "$STAGED_APP/Contents/MacOS/studium" << 'LAUNCHER'
#!/usr/bin/env bash
set -euo pipefail
RESOURCES="$(cd "$(dirname "$0")/../Resources" && pwd)"
exec "$RESOURCES/studium_launcher.sh" index.html
LAUNCHER
chmod +x "$STAGED_APP/Contents/MacOS/studium" "$STAGED_RESOURCES/studium_launcher.sh"

check_bundle "$STAGED_APP" >/dev/null

# Prove the staged server accepts the canonical mutation before touching an existing app.
PY="$(command -v python3 || true)"
if [ -z "$PY" ]; then printf 'ERROR: Python 3 is required to validate the app bundle\n' >&2; exit 1; fi
SMOKE_PORT="$($PY -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')"
STUDIUM_PORT="$SMOKE_PORT" "$PY" "$STAGED_RESOURCES/studium_server.py" >/dev/null 2>&1 &
SMOKE_PID=$!
SMOKE_OK=0
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if curl -sf --max-time 0.4 -X POST \
      -H "Host: 127.0.0.1:$SMOKE_PORT" \
      -H "Origin: http://127.0.0.1:$SMOKE_PORT" \
      "http://127.0.0.1:$SMOKE_PORT/health" >/dev/null 2>&1; then
    SMOKE_OK=1
    break
  fi
  kill -0 "$SMOKE_PID" 2>/dev/null || break
  sleep 0.1
done
kill "$SMOKE_PID" 2>/dev/null || true
wait "$SMOKE_PID" 2>/dev/null || true
SMOKE_PID=""
[ "$SMOKE_OK" -eq 1 ] || { printf 'ERROR: staged bundle failed canonical health smoke\n' >&2; exit 1; }

PREVIOUS_APP="$BUILD_ROOT/previous.app"
if [ -e "$APP_PATH" ]; then SWAP_PENDING=1; mv "$APP_PATH" "$PREVIOUS_APP"; fi
if ! mv "$STAGED_APP" "$APP_PATH"; then
  if [ -e "$PREVIOUS_APP" ]; then mv "$PREVIOUS_APP" "$APP_PATH"; fi
  SWAP_PENDING=0
  printf 'ERROR: could not install the validated Studium bundle; previous bundle restored\n' >&2
  exit 1
fi
SWAP_PENDING=0

printf 'Installed to %s\n' "$APP_PATH"
printf 'Built from source: %s\n' "$SCRIPT_DIR"
printf 'Source fingerprint: %s\n' "$(metadata_value "$APP_PATH/Contents/Resources/build-info.txt" html_sha256)"
if [ "$OPEN_AFTER" -eq 1 ]; then open "$INSTALL_DIR"; fi
