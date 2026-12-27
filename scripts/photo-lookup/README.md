# 「調べて」の頼みごとを、Mac が1件だけメルカリで調べる

アプリの「アプリに聞く」で値段のデータが無かった時、アプリは Supabase に頼みごとを1行残す
（枠・メンバー・コンプか1枚か・カットだけ。質問の文は送らない）。Mac が昼間（7時〜翌1時）は1分おき、夜中は5分おきに見に来て、
その分だけ検索し、結果を同じ行に書く。アプリは画面を開いている間、10秒おきに10分まで受け取る。
見つけた値段はその端末にも残り、次に同じことを聞いた時は待たずに出る。

## 決まり
- サインインしない。見るだけ。1件につき多くて2ページ、1回3件、1日20件まで。同じ頼みごとは6時間、前の結果を使う
- 断られた時と CAPTCHA の時は、よけずに止まり、その日はもう調べない
- 1日3回の取得（scripts/mercari）が動いている間と、始まる前の10分は動かない
- 検索の言葉は、`scripts/mercari/config.json` の枠と現役メンバーの名前だけで作る

## 入れ方
1. Supabase の SQL Editor で `supabase/migrations/20261227_02_photo_asks.sql` を流す（定期実行は足さない）
2. Mac で `bash scripts/photo-lookup/install.sh`（アプリの合言葉を聞かれる。
   アプリの右上の雲 →「同期の合言葉」でコピーして貼れる。Mac の中の
   `~/.config/livetracker/lookup.json` だけに残り、リポジトリには入らない）

止める・外す: `bash scripts/photo-lookup/install.sh --remove`　記録: `~/Library/Logs/livetracker-lookup.log`
