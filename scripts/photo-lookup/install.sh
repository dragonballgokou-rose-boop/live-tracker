#!/bin/bash
# 「調べに行く」仕組みを Mac に入れる。2回流しても同じ。
#   入れる: bash scripts/photo-lookup/install.sh
#   外す:   bash scripts/photo-lookup/install.sh --remove
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
LABEL="com.livetracker.lookup"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
CONF="$HOME/.config/livetracker/lookup.json"

if [ "${1:-}" = "--remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST" "$CONF"
  echo "外しました。"
  exit 0
fi
[ -d "$REPO/scripts/mercari/node_modules/playwright" ] || { echo "値段の取得（scripts/mercari）がこの Mac に入っていません。このフォルダで合っているか確かめてください: $REPO"; exit 1; }

# 合言葉は、アプリの右上の雲 →「同期の合言葉」でコピーして貼れる。空の行は読み飛ばし、違う時は3回まで聞き直す
for TRY in 1 2 3; do
  printf 'アプリの合言葉を入れて（貼って）Enter。画面には出ません: '
  PASS=""
  while [ -z "${PASS//[[:space:]]/}" ]; do IFS= read -rs PASS || { echo; echo "合言葉が入りませんでした。もう一度やり直してください。"; exit 1; }; done
  echo
  CODE=0
  printf '%s' "$PASS" | node "$REPO/scripts/photo-lookup/setup.mjs" "$CONF" || CODE=$?
  [ "$CODE" = 0 ] && break
  { [ "$CODE" = 2 ] && [ "$TRY" -lt 3 ]; } || exit 1
done
unset PASS

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$REPO/scripts/photo-lookup/run.sh</string></array>
  <key>StartInterval</key><integer>300</integer>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
XML
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "入りました。5分おきに、アプリからの頼みごとを見に行きます。"
