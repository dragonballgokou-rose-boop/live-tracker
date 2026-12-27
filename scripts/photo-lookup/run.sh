#!/bin/bash
# Mac の launchd から5分おきに呼ぶ。中で1分おきに頼みごとを見て、次の回の前に終わる
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")/../.." || exit 1
LOG="$HOME/Library/Logs/livetracker-lookup.log"
# ログが大きくなり過ぎないよう、最後の500行だけ残す
if [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 2000 ]; then tail -n 500 "$LOG" > "$LOG.tmp" && cat "$LOG.tmp" > "$LOG" && rm -f "$LOG.tmp"; fi
exec node scripts/photo-lookup/lookup.mjs >> "$LOG" 2>&1
