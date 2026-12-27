// install.sh から呼ぶ。合言葉を標準入力で受け取り、Supabase につながるか確かめてから、Mac の中のファイルに書く。
// 接続先と公開キーは、公開しているアプリに入っている物を読む（秘密の鍵は使わない）。
import { mkdir, writeFile, chmod } from 'node:fs/promises';
import { dirname } from 'node:path';
import { rpc } from './lookup.mjs';

const APP = process.env.LT_APP_URL || 'https://dragonballgokou-rose-boop.github.io/live-tracker/';
const stop = (m, code = 1) => { console.error(m); process.exit(code); };
const text = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.text(); };

/** アプリのファイルから、接続先と公開キーを取り出す */
export function findKeys(js) {
  const url = /https:\/\/[a-z0-9]{15,30}\.supabase\.co/.exec(js)?.[0];
  const key = /sb_publishable_[A-Za-z0-9_-]{20,}/.exec(js)?.[0]
    ?? (js.match(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g) || []).find(k => { try { return JSON.parse(Buffer.from(k.split('.')[1], 'base64url')).role === 'anon'; } catch { return false; } });
  return url && key ? { url, key } : null;
}

/** 貼った時に混ざる物（貼り付けの印、改行、前後の空白、見えない文字）を除いた候補。そのままの形を先に試す */
export function candidates(raw) {
  const s = raw.replace(/\x1b\[20[01]~/g, '').replace(/[\r\n]+$/, '');
  const t = s.replace(/[\u200b-\u200d\u2060\ufeff]/g, '').trim();
  return [...new Set([s, t, t.normalize('NFC')])].filter(Boolean);
}

async function main() {
  let pass = '';
  for await (const c of process.stdin) pass += c;
  const tries = candidates(pass);
  if (!tries.length) stop('合言葉が空です。もう一度入れてください。', 2);
  // 入口のページから、読み込まれるファイルを順にたどる
  const queue = [APP], seen = new Set(queue); let found = null;
  while (queue.length && !found && seen.size < 60) {
    const at = queue.shift(), body = await text(at).catch(() => '');
    found = at === APP ? null : findKeys(body);
    for (const m of body.matchAll(/assets\/([\w.-]+\.js)|"\.\/([\w.-]+\.js)"/g)) {
      const u = new URL(`assets/${m[1] || m[2]}`, APP).href;
      if (!seen.has(u)) { seen.add(u); queue.push(u); }
    }
  }
  if (!found) stop('アプリから接続先を読めませんでした。Claude に知らせてください。');
  let cfg = null;
  for (const p of tries) {
    try { await rpc({ ...found, pass: p }, 'lt_photo_ask_ping', {}); cfg = { ...found, pass: p }; break; } catch (e) {
      if (/passphrase/i.test(e.text || '')) continue;
      if (e.status === 404) stop('Supabase にまだ入っていません。先に Supabase の手順をしてください。');
      stop(`Supabase につながりませんでした: ${e.message}`);
    }
  }
  if (!cfg) stop('合言葉が違います。もう一度入れてください。', 2);
  await mkdir(dirname(process.argv[2]), { recursive: true });
  await writeFile(process.argv[2], JSON.stringify(cfg), { mode: 0o600 });
  await chmod(process.argv[2], 0o600);
  console.log('Supabase につながりました。');
}
if (process.argv[2]) main().catch(e => stop(e.message));
