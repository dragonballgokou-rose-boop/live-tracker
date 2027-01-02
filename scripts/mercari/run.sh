#!/bin/bash
# Mac の launchd から呼ぶ。取得 → 変化があれば commit → push（GitHub Pages が自動で再デプロイ）
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO_DIR"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

git pull --rebase --autostash -q origin main
# 固まった回が後の回を止め続けないよう、取得は60分で強制的に終わらせる。
# （launchd は前の回が動いている間は次の回を始めない。macOS には timeout が無いので perl の alarm を使う）
if command -v perl >/dev/null 2>&1; then
  perl -e 'alarm shift; exec @ARGV' 3600 node scripts/mercari/scrape.mjs || { echo "scrape failed or timed out (exit $?)"; exit 0; }
else
  node scripts/mercari/scrape.mjs || { echo "scrape failed (exit $?)"; exit 0; }
fi

FILES="public/photo-rates.json mobile/src/data/photo-rates.json public/mercari-sold.json public/mercari-sold-90d.json public/trade-rates.json public/mercari-diag.json public/mercari-candidates.json public/mercari-listings.json public/mercari-cuts.json"
git add $FILES 2>/dev/null || true
if git diff --cached --quiet; then
  echo "no changes"
  exit 0
fi
git commit -q -m "chore: update photo rates from mercari sold prices (auto)"

# 取得に数分かかる間に、GitHub Actions（公式ライブ更新など）が main に
# コミットしていることがある。push 直前に取り込み直し、弾かれたらもう1回だけ試す。
for attempt in 1 2; do
  if ! git pull --rebase -q origin main; then
    # 取り込みが衝突したら途中の rebase を残さない（次回の実行が動かなくなるため）
    git rebase --abort 2>/dev/null || true
    echo "rebase failed; commit is kept locally"
    exit 1
  fi
  if git push -q origin HEAD:main; then
    echo "pushed"
    exit 0
  fi
  echo "push rejected (attempt $attempt)"
  sleep 10
done
echo "push failed; commit is kept locally and will go out with the next run"
exit 1
