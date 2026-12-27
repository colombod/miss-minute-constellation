#!/bin/sh
# Local checks only. Requires Lean 4.36, Node 24+, backend packages and C++17.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -f "$tmp"/TemporalEcho.* "$tmp/ima" "$tmp/windows" "$tmp/question" "$tmp/roster" "$tmp/history" "$tmp/pause" "$tmp/duplex"; rmdir "$tmp"' EXIT
export LEAN_PATH="$tmp${LEAN_PATH:+:$LEAN_PATH}"
"${LEAN:-lean}" -o "$tmp/TemporalEcho.olean" contracts/TemporalEcho.lean
for spec in contracts/*.lean; do
    if [ "$spec" != contracts/TemporalEcho.lean ]; then "${LEAN:-lean}" "$spec"; fi
done
test "$("${LEAN:-lean}" --run contracts/Duplex.lean)" = "$(cat contracts/duplex-vectors.txt)"
test "$("${LEAN:-lean}" --run contracts/Minute.lean)" = "$(cat contracts/allow.txt)"
for test in history pause duplex; do
    "${CXX:-c++}" -std=c++17 -O2 -ffp-contract=off -Ifirmware/main "scripts/test_$test.cpp" -o "$tmp/$test"
    "$tmp/$test"
done
(cd backend && node lib/build-client.mjs)
sh scripts/check_gateway.sh
"${CXX:-c++}" -std=c++17 -Wall -Wextra -Werror constellation/test_question.cpp -o "$tmp/question"
"$tmp/question"
"${CXX:-c++}" -std=c++17 -Wall -Wextra -Werror -Ifirmware/main constellation/test_roster.cpp -o "$tmp/roster"
"$tmp/roster"
python3 -B -m unittest discover -s constellation
python3 -B qualification/constellation/verify.py
PYTHONPATH=scripts:constellation python3 -B -m unittest test_wrath test_gateway_split
git apply --check qualification/meter.patch
python3 -B qualification/staged/check_fixture.py
"${CXX:-c++}" -std=c++17 -Wall -Wextra -Werror qualification/staged/test_mic_windows.cpp -o "$tmp/windows"
"$tmp/windows"
python3 -B qualification/test_allowance.py
python3 -B qualification/test_gateway_trial.py
python3 -B qualification/test_reconcile.py
python3 -B qualification/reconcile.py
python3 -B qualification/test_resumed.py
python3 -B qualification/resumed.py
"${CXX:-c++}" -std=c++17 -O2 scripts/test_ima.cpp -o "$tmp/ima"
export IMA_TEST="$tmp/ima"
cd backend
node_modules/.bin/tsc --noEmit
node --test test/*.test.mjs
