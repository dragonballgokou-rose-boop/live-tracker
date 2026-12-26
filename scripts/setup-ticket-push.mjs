#!/usr/bin/env node
// 通知の鍵を Supabase の外から見えない表へ渡し、送る関数が置かれているかを確かめる。鍵の値は出力しない。
const env = process.env, stop = s => { console.error(`::error::${s}`); process.exit(1); };
for (const k of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_KEY']) if (!env[k]) stop(`${k} が GitHub の Secrets にありません`);
const base = env.SUPABASE_URL.replace(/\/+$/, ''), fn = `${base}/functions/v1/ticket-push`;
const bearer = key => ({ apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) });

const res = await fetch(`${base}/rest/v1/rpc/lt_push_setup`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...bearer(env.SUPABASE_SERVICE_KEY) },
  body: JSON.stringify({
    p_public: env.VAPID_PUBLIC_KEY, p_private: env.VAPID_PRIVATE_KEY, p_subject: env.VAPID_SUBJECT || 'mailto:push@example.com',
    p_function_url: fn, p_api_key: env.SUPABASE_ANON_KEY,
    p_app_url: `${(env.APP_URL || 'https://dragonballgokou-rose-boop.github.io/live-tracker/').replace(/\/+$/, '')}/`,
  }),
});
if (!res.ok) { const s = await res.text(); stop(/PGRST202/.test(s) ? 'Supabase にチケットの設定（SQL）がまだありません' : `鍵を渡せませんでした（${res.status}）`); }
console.log('鍵を渡しました');

// 合図なしで呼ぶと、関数が置かれていれば自分で「forbidden」と断る
const probe = await fetch(fn, { method: 'POST', headers: { 'Content-Type': 'application/json', ...bearer(env.SUPABASE_ANON_KEY) }, body: '{}' });
const said = (await probe.text()).slice(0, 200);
if (probe.status === 404) stop('Edge Function「ticket-push」がまだありません');
if (probe.status === 401) stop('Edge Function の「Verify JWT」をオフにしてください');
if (probe.status !== 403 || said !== 'forbidden') stop(`Edge Function の返事が想定と違います（${probe.status}）`);
console.log('送る関数が動いています。1分ほどで、アプリの「まだ届きません」が消えます');
