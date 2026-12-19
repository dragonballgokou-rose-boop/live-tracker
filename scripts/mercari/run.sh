#!/bin/bash
# Mac の launchd から呼ぶ。取得 → 変化があれば commit → push（GitHub Pages が自動で再デプロイ）
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO_DIR"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

git pull --rebase --autostash -q origin main
node scripts/mercari/scrape.mjs || { echo "scrape failed (exit $?)"; exit 0; }

FILES="public/photo-rates.json mobile/src/data/photo-rates.json public/mercari-sold.json public/mercari-diag.json"
git add $FILES 2>/dev/null || true
if git diff --cached --quiet; then
  echo "no changes"
  exit 0
fi
git commit -q -m "chore: update photo rates from mercari sold prices (auto)"
git push -q origin HEAD:main
echo "pushed"
