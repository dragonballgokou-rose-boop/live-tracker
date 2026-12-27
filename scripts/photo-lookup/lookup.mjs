#!/usr/bin/env node
// ============================================
// 「調べて」の頼みごとを1件ずつメルカリで調べる（Mac）
// ============================================
// launchd が5分おきに呼び、次に呼ばれるまでの間、昼間（7時〜翌1時）は1分おきに頼みごとを見る。無ければブラウザは開かない。
//   - 夜中は5分に1回だけ見る。Supabase の返事が遅い時や失敗した時は、その回は終わる（重い時に呼び続けない）
//   - サインインしない。見るだけ。CAPTCHA や制限の画面が出たら、その日はやめる（よけない）
//   - 開くのは1件につき多くて2ページ（売り切れ1、無ければ出品中1）、1回に3件まで
//   - 1日3回の取得と重ねない（動いている間と、始まる前の10分は何もしない）
//   - 検索の言葉は、登録してある枠とメンバーの名前だけで組み立てる。知らない物は調べない
//
// 値段の決まり（枠・メンバー・題名の読み方）は scripts/mercari の config.json と lib.mjs をそのまま使う。
// 合言葉などは ~/.config/livetracker/lookup.json に置く（リポジトリには入れない）: { "url", "key", "pass" }
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as rates from '../mercari/lib.mjs';
import * as cutsHere from './cuts.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MERCARI = resolve(HERE, '../mercari'), CONFIG = resolve(homedir(), '.config/livetracker/lookup.json');
/** 値段の読み方。ばら売りの分は、レートの取得の方に入っていればそちらを使う */
export const LIB = { ...cutsHere, ...rates };
const CUT = { yori: 'ヨリ', chu: 'チュウ', hiki: 'ヒキ' };
const RUNS = [8 * 60 + 30, 14 * 60 + 30, 21 * 60 + 30], BEFORE = 10, PAGES = 2;

/** 1日3回の取得が、もうすぐ始まる時刻か（Mac の時刻 = 日本時間） */
export const nearRun = (d = new Date()) => { const m = d.getHours() * 60 + d.getMinutes(); return RUNS.some(r => m >= r - BEFORE && m <= r); };

/** 頼みごとを、登録してある枠とメンバーに照らす。合わなければ null */
export function plan(req, config, members) {
  const def = (config.series || []).find(s => s.id === req.series_id);
  const member = (members || []).find(m => m.name === req.member && !m.graduated && (m.group ?? 'nogi') === 'nogi');
  if (!def || !member || !['comp', 'single', 'pair'].includes(req.what)) return null;
  const cuts = (req.cuts || []).filter(c => CUT[c]);
  if (cuts.length !== { comp: 0, single: 1, pair: 2 }[req.what]) return null;
  // 枠の検索語から「コンプ」や枚数を取った物が、その衣装の言葉
  const costume = def.queries[0].replace(/コンプ|\d+(種|枚)/g, '').replace(/\s+/g, ' ').trim();
  return { def, member: member.name, what: req.what, cuts, query: [costume, member.name.replace(/\s/g, ''), ...(cuts.length ? cuts.map(c => CUT[c]) : ['コンプ'])].join(' ') };
}

/** 見えた商品を、値段の決まり（1日3回の取得と同じ）でまとめる */
export function summarize(items, p, lib, config, members, now) {
  const matchers = lib.buildMemberMatchers(members);
  const mine = items.filter(i => i.id && i.price && lib.matchSingleMember(i.title, matchers) === p.member).map(i => ({ ...i, member: p.member, firstSeenAt: now }));
  const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
  const stat = l => (l.length ? { median: median(l.map(i => i.price)), low: Math.min(...l.map(i => i.price)), high: Math.max(...l.map(i => i.price)), n: l.length } : null);
  // 出品中は、レートの一覧と同じく平均で出す
  const mean = l => (l.length ? { ...stat(l), median: Math.round(l.reduce((a, i) => a + i.price, 0) / l.length) } : null);
  const fit = l => (p.what === 'comp'
    ? l.filter(i => lib.titleFitsSeries(i.title, p.def, config.globalExclude) && i.price >= (p.def.priceRange?.[0] ?? 1) && i.price <= (p.def.priceRange?.[1] ?? Infinity))
    : lib.classifyCuts(l, [p.def], lib.cutGlobalExclude?.(config.globalExclude) ?? config.globalExclude).filter(i => i.kind === p.what && i.cuts.join() === [...p.cuts].sort().join()));
  return { sold: stat(fit(mine.filter(i => i.sold))), listing: mean(fit(mine.filter(i => !i.sold))), items: fit(mine.filter(i => i.sold)) };
}

export async function rpc(cfg, name, body) {
  const r = await fetch(`${cfg.url}/rest/v1/rpc/${name}`, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { apikey: cfg.key, ...(cfg.key.startsWith('eyJ') ? { Authorization: `Bearer ${cfg.key}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ p_pass: cfg.pass, ...body }) });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`${name}: ${r.status} ${text.slice(0, 200)}`), { status: r.status, text });
  return text ? JSON.parse(text) : null;
}
const url = (q, status) => `https://jp.mercari.com/search?${new URLSearchParams({ keyword: q, status, sort: 'created_time', order: 'desc' })}`;
const busy = () => { try { execFileSync('pgrep', ['-f', 'scripts/mercari/scrape.mjs'], { stdio: 'ignore' }); return true; } catch { return false; } };

/** 1件も無い時の画面の言葉。これも商品も無ければ、読めていないと見る */
const EMPTY_RE = /商品がありません|見つかりません|見つかりませんでした|該当する商品/;

/** open(url) は { status, visibleText, cellCount, items } を返す。断られたら true を返して終わる */
export async function handle(reqs, { open, done, sleep, lib = LIB, config, members, now = () => new Date().toISOString() }) {
  let first = true;
  for (const req of reqs) {
    const p = plan(req, config, members);
    // 登録の無い枠や人は、メルカリを開かない。「調べたが無かった」とは分けて返す
    if (!p) { await done(req.id, 'none', { skipped: true }); continue; }
    let out = { sold: null, listing: null }, failed = false;
    for (const status of ['sold_out', 'on_sale'].slice(0, PAGES)) {
      if (!first) await sleep();
      first = false;
      const page = await open(url(p.query, status)).catch(() => null);
      if (page && lib.looksBlocked(page)) { await done(req.id, 'stopped', null); return true; }
      if (!page || (!page.cellCount && !EMPTY_RE.test(page.visibleText))) { failed = true; break; }
      const got = summarize(page.items.map(i => ({ ...i, sold: status === 'sold_out' && i.sold })).filter(i => status === 'on_sale' || i.sold), p, lib, config, members, now());
      out = { sold: out.sold || got.sold, listing: out.listing || got.listing };
      if (out.sold) break;
    }
    if (out.sold || out.listing) await done(req.id, 'done', out);
    else await done(req.id, 'none', failed ? { failed: true } : null);
  }
  return false;
}

/** 1分おきに見る時間帯か */
export const daytime = (d = new Date()) => d.getHours() >= 7 || d.getHours() < 1;
const GAP = 60_000, EVERY = 300_000, SLOW = 5_000;

/** launchd の次の回とぶつからないように、5分の区切りの手前で終わる。調べ物で区切りを越えたら、次の区切りまで続ける */
export async function watch(check, { now = Date.now, wait = ms => new Promise(r => setTimeout(r, ms)), day = daytime, gap = GAP, every = EVERY } = {}) {
  const start = now();
  for (;;) {
    if (await check() === false || !day()) return;
    const next = (Math.floor((now() - start) / gap) + 1) * gap;
    if (next % every === 0) return;
    await wait(start + next - now());
  }
}

/** 頼みごとを取りに行き、あれば調べる。続けない方がよい時は false */
async function once(cfg) {
  if (nearRun() || busy()) return;
  const at = Date.now(), reqs = await rpc(cfg, 'lt_photo_ask_take', {}), slow = Date.now() - at > SLOW;
  if (!reqs?.length) return !slow;
  console.log(new Date().toISOString(), `${reqs.length}件を調べる`);
  const config = JSON.parse(await readFile(resolve(MERCARI, 'config.json'), 'utf8'));
  const { members } = JSON.parse(await readFile(resolve(HERE, '../../public/official-members.json'), 'utf8'));
  const { extractInPage } = await import('./page.mjs');
  // ブラウザは、レートの取得で入れた物を使う（新しく入れる物は無い）
  const { chromium } = createRequire(resolve(MERCARI, 'package.json'))('playwright');
  const stuck = setTimeout(() => process.exit(1), 5 * 60_000);   // 固まっても5分で終わる
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await (await browser.newContext({ locale: 'ja-JP', timezoneId: 'Asia/Tokyo', viewport: { width: 1280, height: 1800 } })).newPage();
    const open = async u => {
      const res = await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForSelector('li[data-testid="item-cell"]', { timeout: 20000 }).catch(() => {});
      for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(600); }
      const items = (await page.evaluate(extractInPage)).map(i => ({ id: i.id, title: i.title, sold: i.sold, price: rates.parsePrice(i.priceText) ?? rates.parsePrice(i.label) }));
      const out = { status: res?.status() ?? 0, visibleText: await page.evaluate(() => document.body?.innerText || ''), cellCount: items.length, items };
      console.log(' ', new URL(u).searchParams.get('keyword'), new URL(u).searchParams.get('status'), out.status, `${items.length}件`);
      return out;
    };
    const stopped = await handle(reqs, {
      open, config, members,
      sleep: () => page.waitForTimeout(8000 + Math.random() * 7000),
      done: (id, state, result) => { console.log(' ', id, state, JSON.stringify(result)); return rpc(cfg, 'lt_photo_ask_done', { p_id: id, p_state: state, p_result: result }); },
    });
    console.log(new Date().toISOString(), `終わり（取りに来てから${Math.round((Date.now() - at) / 1000)}秒）`);
    if (stopped) console.log('  断られたので、今日はもう調べない');
    return !stopped && !slow;
  } finally { clearTimeout(stuck); await browser.close(); }
}

async function main() {
  const cfg = JSON.parse(await readFile(CONFIG, 'utf8'));
  await watch(() => once(cfg));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(new Date().toISOString(), e.message); process.exitCode = 1; });
