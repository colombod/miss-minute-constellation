#!/bin/sh
# Start live USB by default. Keep the earlier turn-based paths available.
set -eu
cd "$(dirname "$0")/.."
py=.private/tools/bin/python
if [ "${1:-}" = "" ]; then
  exec "$py" scripts/live.py
fi
if [ "$1" = "--batch" ]; then
  exec "$py" scripts/relay.py --origin https://miss-minute-constellation-agent.vercel.app
fi
if [ "$1" != "--local" ]; then
  echo 'Usage: scripts/start.sh [--batch|--local]' >&2
  exit 2
fi
: "${OPENAI_API_KEY:?Set OPENAI_API_KEY in this shell for local mode}"
: "${BLOB_READ_WRITE_TOKEN:?Set the private gateway Blob credential for metered local mode}"
node backend/local.mjs &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM
sleep 1
kill -0 "$server"
"$py" scripts/relay.py --origin http://127.0.0.1:8787
