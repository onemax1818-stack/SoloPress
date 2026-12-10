#!/bin/bash
set -u
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
SOLOPRESS_DIR="$(cd "$(dirname "$0")" && pwd)"
DATA_DIR="${SOLOPRESS_DATA_DIR:-$(cd "$SOLOPRESS_DIR/.." && pwd)/pianshang-data}"
TENCENT_RUN="${TENCENT_MEMORY_RUN:-}"
URL="http://localhost:4190/offline-preview.html"

mkdir -p "$DATA_DIR"

# 1. Optional: Ensure local Agent Memory (:8420) is running if configured
if [ -n "$TENCENT_RUN" ] && [ -x "$TENCENT_RUN" ] && ! curl -sf http://127.0.0.1:8420/health >/dev/null 2>&1; then
  nohup "$TENCENT_RUN" memory >"$DATA_DIR/tencent-memory.log" 2>&1 </dev/null &
  i=0
  while [ "$i" -lt 24 ]; do
    curl -sf http://127.0.0.1:8420/health >/dev/null 2>&1 && break
    sleep 0.5
    i=$((i + 1))
  done
fi

# 2. Ensure SoloPress (:4190) is running
if ! curl -sf http://127.0.0.1:4190/api/sync/status >/dev/null 2>&1; then
  cd "$SOLOPRESS_DIR" || exit 1
  nohup /usr/bin/python3 -B sync_server.py --port 4190 >"$DATA_DIR/solopress-server.log" 2>&1 </dev/null &
  i=0
  while [ "$i" -lt 20 ]; do
    curl -sf http://127.0.0.1:4190/api/sync/status >/dev/null 2>&1 && break
    sleep 0.3
    i=$((i + 1))
  done
fi

# 3. Open in Chrome if installed, otherwise default browser
if curl -sf http://127.0.0.1:4190/api/sync/status >/dev/null 2>&1; then
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -a "Google Chrome" "$URL"
  else
    open "$URL"
  fi
  exit 0
else
  exit 1
fi
