# メルカリ売り切れ価格 → 生写真レート（Mac で定期実行）

メルカリで「売り切れ」になった生写真コンプの値段を、Mac から1日3回集めて
`public/photo-rates.json` に反映する仕組み。根拠（どの商品がいくらで売れたか）は
`public/mercari-sold.json` に直近30日分を残す。

## しくみ
1. `config.json` のシリーズごとの検索語で、売り切れ・新しい順の検索結果を最大3ページ読む
2. タイトルに現役メンバーが1人だけ入っていて、シリーズの条件と価格の範囲に合うものを採用
3. メンバーごとに 件数・最安・中央値・最高 を出し、中央値 ÷ 枚数 で既存のランク表に当てはめる
4. 変化があれば commit → push（GitHub Pages が自動で再デプロイ）

## 守っていること
- サインインしない。購入・いいね・コメントはしない
- 1回の実行で開くのは十数ページまで。ページの間は 8〜15 秒あける
- アクセス制限らしき画面が出たら、その回は止めて前回のデータを残す

## 導入（Mac）
```bash
cd <live-tracker の場所>/scripts/mercari
npm install
npx playwright install chromium
node test.mjs           # オフラインの検証
node scrape.mjs --dry-run   # 実際に取ってみる（書き込みなし）
```
定期実行:
```bash
sed "s#REPO_PATH#$(cd ../.. && pwd)#" com.livetracker.mercari.plist > ~/Library/LaunchAgents/com.livetracker.mercari.plist
launchctl load ~/Library/LaunchAgents/com.livetracker.mercari.plist
```
止めるとき: `launchctl unload ~/Library/LaunchAgents/com.livetracker.mercari.plist`

Mac がスリープ中の時刻は実行されず、次に起きたとき1回だけ実行される。
