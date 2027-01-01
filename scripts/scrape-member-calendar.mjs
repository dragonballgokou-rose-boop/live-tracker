#!/usr/bin/env node
// ============================================
// メンバーのカレンダー用のデータを作る
// ============================================
// 読む物（どれも公式サイトで公開されている一覧。記事の本文や写真は残さない）
//   予定   … 月ごとの一覧を、グループごとに1回ずつ
//   ブログ … 毎回は全員分の新着1ページずつ。過去分は BACKFILL を渡した時だけ
//   休演   … 乃木坂46 のニュースの一覧を1回。日付と案内の番号だけ（理由は残さない）
// 出す物: public/member-calendar/index.json と、1人1ファイル（nogi-48008.json など）
//
// 1回に読む量を小さく保つ。ふだんは10回ほど（今月から3か月分の予定、新着ブログ、休演の案内、櫻坂46の一覧）。
// 過去の分は、まだ集めていない人と月がある間だけ、1回につき少しずつ足す（PAST_BUDGET 回まで）。全部そろえば止まる。
//
// 手で動かす時だけ使う物:
//   PLAN_MONTHS=2026-09..2027-02   読む月を決める（過去の分は足さない）
//   BACKFILL=nogi-48008,saku-47    過去のブログをさかのぼる人を決める

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseNogiSchedule, parseSakuSchedule, parseNogiBlog, parseSakuBlog, parseSakuMembers,
  parseSakuNewest, parseAbsences, placeUnnamed, plansFor, liveShows, genShows, mergeMonths, mergeBlog, squash,
} from './lib/member-calendar.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const OUT = resolve(ROOT, 'member-calendar');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';
const N = 'https://www.nogizaka46.com/s/n46', S = 'https://sakurazaka46.com/s/s46';
const WAIT_MS = Number(process.env.WAIT_MS ?? 1500), NOGI_ROWS = 30, MAX_REQUESTS = Number(process.env.MAX_REQUESTS || 120);
const PLAN_FROM = '2026-01', PAST_BUDGET = 40;   // 出演の予定はこの月から。過去の分に使う回数の目安

let requests = 0, bytes = 0;
async function get(url) {
  if (++requests > MAX_REQUESTS) throw new Error(`読む回数の上限 ${MAX_REQUESTS} に届いた`);
  const r = await fetch(url, { signal: AbortSignal.timeout(40_000), headers: {
    'User-Agent': UA, 'Accept-Language': 'ja-JP,ja;q=0.9', Referer: url.startsWith(N) ? N : S,
    ...(url.includes('/api/') ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
  } });
  const body = await r.text();
  bytes += body.length;
  await new Promise(f => setTimeout(f, WAIT_MS));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return body;
}
const read = async f => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return null; } };
/** 1件も読めない時は失敗として扱い、前に集めた物を消さない */
const some = list => { if (!list.length) throw new Error('1件も読めない'); return list; };
const step = async (name, run) => { try { return await run(); } catch (e) { console.log(`✘ ${name}: ${e.message}`); return null; } };

function monthsToRead() {
  const [a, b] = (process.env.PLAN_MONTHS || '').split('..');
  const now = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);
  const out = [];
  let [y, m] = (a || now).split('-').map(Number);
  for (let i = 0; i < 60; i++) {
    const s = `${y}-${String(m).padStart(2, '0')}`;
    out.push(s);
    if (b ? s >= b : a ? true : out.length === 3) break;
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

const months = monthsToRead(), byHand = !!(process.env.PLAN_MONTHS || process.env.BACKFILL);
const names = (await read(resolve(ROOT, 'official-members.json')))?.members || [];
const index = (await read(resolve(OUT, 'index.json'))) || { version: 1, members: [], months: { nogi: [], saku: [] } };
await mkdir(OUT, { recursive: true });

// 櫻坂46 の番号と名前は公式の一覧から読む
const saku = await step('櫻坂46 メンバー', async () => some(parseSakuMembers(await get(`${S}/search/artist?ima=0000`)).filter(m => !m.hidden))) || index.members.filter(m => m.group === 'saku');
const people = [
  ...names.filter(m => m.group === 'nogi' && !m.graduated).map(m => ({ group: 'nogi', code: m.code, name: m.name })),
  ...saku.map(m => ({ group: 'saku', code: m.code, name: m.name })),
];

// weekly … 毎週の乃木坂工事中と期別の番組も入れて読んだ月。まだの月は、過去の分と同じように1回に2か月ずつ読み直す
if (!byHand) {
  const have = new Set((index.months.nogi || []).filter(m => (index.months.saku || []).includes(m) && (index.weekly || []).includes(m)));
  const past = [];
  for (let [y, m] = PLAN_FROM.split('-').map(Number); ; m === 12 ? (y++, m = 1) : m++) { const s = `${y}-${String(m).padStart(2, '0')}`; if (s >= months[0]) break; if (!have.has(s)) past.push(s); }
  months.push(...past.reverse().slice(0, 2));
}

const plans = { nogi: [], saku: [] }, done = { nogi: [], saku: [] };
for (const m of months) {
  const dy = m.replace('-', '');
  const n = await step(`乃木坂46 ${m}`, async () => some(placeUnnamed(parseNogiSchedule(await get(`${N}/api/list/schedule?dy=${dy}`)), people.filter(p => p.group === 'nogi'))));
  if (n) { plans.nogi.push(...n.filter(x => x.date.startsWith(m))); done.nogi.push(m); }
  const s = await step(`櫻坂46 ${m}`, async () => some(parseSakuSchedule(await get(`${S}/media/list?ima=0000&dy=${dy}`))));
  if (s) { plans.saku.push(...s.filter(x => x.date.startsWith(m))); done.saku.push(m); }
  console.log(m, '乃木坂46', n?.length, '櫻坂46', s?.length);
}

const fresh = new Map(); // key → [{id,date,title}]
const add = (key, items) => fresh.set(key, [...(fresh.get(key) || []), ...items]);
const newest = await step('乃木坂46 新着ブログ', async () => parseNogiBlog(await get(`${N}/api/list/blog?rw=${NOGI_ROWS}&st=0`)));
newest?.items.forEach(b => add(`nogi-${b.code}`, [b]));
console.log('乃木坂46 ブログの全件数', newest?.count);
const newestS = await step('櫻坂46 新着ブログ', async () => parseSakuNewest(await get(`${S}/diary/blog/list?ima=0000`), saku));
newestS?.forEach(b => add(`saku-${b.code}`, [b]));
const absent = await step('休演の案内', async () => parseAbsences(await get(`${N}/api/list/news`), people.filter(p => p.group === 'nogi').map(p => p.name)));
console.log('新着', newest?.items.length, newestS?.length, '休演', JSON.stringify(absent));

/** 1人の過去のブログを、最初の記事まで読む */
async function allPosts(p) {
  const out = [];
  if (p.group === 'nogi') {
    for (let st = 0, count = 1; st < count; st += NOGI_ROWS) {
      const r = parseNogiBlog(await get(`${N}/api/list/blog?rw=${NOGI_ROWS}&st=${st}&ct=${p.code}`));
      count = r.count;
      out.push(...r.items.filter(b => b.code === p.code));
      if (!r.items.length) break;
    }
    return out;
  }
  for (let page = 0; page < 80; page++) {
    const r = parseSakuBlog(await get(`${S}/diary/blog/list?ima=0000&page=${page}&ct=${p.code}`));
    if (squash(r.owner) !== squash(p.name)) throw new Error(`名前が合わない（${r.owner}）`);
    out.push(...r.items);
    if (r.items.length < 12) break;
  }
  return out;
}
const keyOf = p => `${p.group}-${p.code}`;
const full = new Set(index.members.filter(m => m.full).map(m => m.key));
const want = process.env.BACKFILL ? people.filter(p => process.env.BACKFILL.split(',').includes(keyOf(p))) : byHand ? [] : people.filter(p => !full.has(keyOf(p)));
const from = requests;
for (const p of want) {
  if (!byHand && requests - from >= PAST_BUDGET) break;
  // 途中で止まった人は「全部読んだ」にしない（次の回にもう一度）
  const got = await step(`${p.name} 過去のブログ`, () => allPosts(p));
  if (got) { add(keyOf(p), got); full.add(keyOf(p)); console.log(p.name, got.length); }
}

const list = [];
for (const p of people) {
  const key = `${p.group}-${p.code}`, file = resolve(OUT, `${key}.json`), old = await read(file);
  const blog = mergeBlog(old?.blog, fresh.get(key) || []);
  // off … 休演の案内 [日付, 案内の番号]。案内が一覧から流れても消さない
  const off = new Map(old?.off || []);
  for (const a of p.group === 'nogi' ? absent || [] : []) if (a.name === p.name) for (const d of a.dates) off.set(d, a.id);
  const next = { v: 1, name: p.name, blog, plans: mergeMonths(old?.plans, plansFor(p.code, plans[p.group]), done[p.group]), ...(off.size ? { off: [...off].sort() } : {}) };
  if (JSON.stringify(next) !== JSON.stringify(old)) await writeFile(file, JSON.stringify(next) + '\n');
  // full … 過去のブログを最初の記事まで読み終えた人
  list.push({ key, ...p, blogs: blog.length, from: blog.at(-1)?.[1].slice(0, 10) || null, ...(full.has(key) ? { full: 1 } : {}) });
}
for (const g of ['nogi', 'saku']) {
  const file = resolve(OUT, `${g}-group.json`), old = await read(file);
  await writeFile(file, JSON.stringify({ v: 1, plans: mergeMonths(old?.plans, liveShows(plans[g]), done[g]), shows: mergeMonths(old?.shows, genShows(plans[g]), done[g]) }) + '\n');
}
const span = g => [...new Set([...(index.months?.[g] || []), ...done[g]])].sort();
await writeFile(resolve(OUT, 'index.json'), JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), months: { nogi: span('nogi'), saku: span('saku') }, weekly: [...new Set([...(index.weekly || []), ...done.nogi])].sort(), members: list }) + '\n');
console.log(`読んだ回数 ${requests}、${Math.round(bytes / 1024)}KB、${list.length}人`);
