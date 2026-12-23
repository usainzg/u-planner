#!/bin/sh
# Runs the unit tests in headless Chrome. Needs python3 and google-chrome (or set CHROME).
cd "$(dirname "$0")/.." || exit 1
port=${PORT:-8123}
python3 -m http.server "$port" --bind 127.0.0.1 >/dev/null 2>&1 &
server=$!
profile=$(mktemp -d)
trap 'kill $server; rm -rf "$profile"' EXIT
sleep 1
page=$(timeout 60 "${CHROME:-google-chrome}" --headless=new --user-data-dir="$profile" --no-first-run --virtual-time-budget=20000 --dump-dom "http://127.0.0.1:$port/tests/")
echo "$page" | sed 's/<[^>]*>/\n/g' | grep -E 'FAILED|tests? (passed|failed)|of [0-9]+' | head -40
echo "$page" | grep -qE 'All [0-9]+ tests passed'
