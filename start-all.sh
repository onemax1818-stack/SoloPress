#!/bin/bash
set -eu

DIR="$(cd "$(dirname "$0")" && pwd)"
TENCENT_RUN="${TENCENT_MEMORY_RUN:-}"
LOG_DIR="${SOLOPRESS_DATA_DIR:-$(cd "$DIR/.." && pwd)/pianshang-data}"
mkdir -p "$LOG_DIR"

# 1. Optional: Start local Agent Memory (:8420) if configured via TENCENT_MEMORY_RUN
if [ -n "$TENCENT_RUN" ] && [ -x "$TENCENT_RUN" ]; then
  if ! curl -sf http://127.0.0.1:8420/health >/dev/null 2>&1; then
    echo "正在启动 Agent Memory (127.0.0.1:8420)..."
    nohup "$TENCENT_RUN" memory >"$LOG_DIR/tencent-memory.log" 2>&1 &
    for _ in $(seq 1 20); do
      if curl -sf http://127.0.0.1:8420/health >/dev/null 2>&1; then
        echo "Agent Memory 已就绪。"
        break
      fi
      sleep 0.5
    done
  else
    echo "Agent Memory (8420) 已在运行。"
  fi
fi

# 2. Start SoloPress · 独印 (:4190)
echo "正在启动 SoloPress · 独印 (http://localhost:4190/offline-preview.html)..."
cd "$DIR"
exec python3 -B sync_server.py --port 4190
