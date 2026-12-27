#!/usr/bin/env node
// ============================================
// 公式の案内から、チケットの受付の日時を public/official-tickets.json に集める
// ============================================
//   node scripts/scrape-tickets.mjs          … 取り込む（GitHub Actions が1日4回動かす）
//   node scripts/scrape-tickets.mjs --dry    … 書かずに中身だけ出す
//
// 読む所（どれも誰でも見られるページ。会員サイトとチケット会社のサイトは読まない）
//   乃木坂46 … ニュースの一覧（本文つきで1回）
//   櫻坂46   … 公演の一覧 → これからの公演の特設ページ、チケットの新しいニュース
// 読む前に robots.txt を見て、断られていれば読まない。読めない時は、前の内容を残す。

import { readFile, writeFile } from 'node:fs/promises';
import { ticketText, readNews, readPage, showDays, findLive, legsOf, mergeRounds, roundKey } from './lib/tickets.mjs';
import { readShows, mergeShows } from './lib/shows.mjs';

const OUT = new URL('../public/official-tickets.json', import.meta.url);
const LIVES = new URL('../public/official-lives.json', import.meta.url);
const SHOWS = new URL('../public/official-shows.json', import.meta.url);
const UA = 'live-tracker-tickets/1.0 (personal ticket calendar)';
const NOGI = 'https://www.nogizaka46.com', SAKU = 'https://sakurazaka46.com';
const TICKET = /先行|一般発売|最終販売|追加販売|トレード|リセール|機材席/;
const dry = process.argv.includes('--dry');

const now = new Date().toISOString();
const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const ago = n => new Date(Date.now() + 9 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10);
const notes = [];
const note = s => { notes.push(s); console.log(s); };

// 読んだ案内から、日ごとのチーム・昼夜・開演も集める（カレンダー用。新しく読みに行くページは無い）
const showDocs = [];
function keepShows(live, text, url, day) {
  const { days, teams } = live ? readShows(text, day) : { days: {} };
  const inside = Object.entries(days).filter(([d]) => live.dateStart <= d && d <= (live.dateEnd || live.dateStart));
  if (inside.length) showDocs.push({ live: liveOf(live), url, day, days: Object.fromEntries(inside), teams });
}

let last = 0;
async function get(url) {
  await new Promise(r => setTimeout(r, Math.max(0, last + (+process.env.TICKET_WAIT || 1500) - Date.now()))); // 続けて読まない
  last = Date.now();
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

/** robots.txt が、このスクリプトか「すべて」を断っていないか */
async function allowed(origin, path) {
  let agent = [], open = false, deny = false;
  for (const raw of (await get(`${origin}/robots.txt`)).split('\n')) {
    const [k, ...v] = raw.replace(/#.*/, '').split(':'), key = k.trim().toLowerCase(), val = v.join(':').trim();
    if (key === 'user-agent') { if (!open) agent = []; agent.push(val.toLowerCase()); open = true; continue; }
    if (!key) continue;
    open = false;
    if (key === 'disallow' && val && path.startsWith(val.replace(/\*.*$/, '')) && agent.some(a => a === '*' || UA.toLowerCase().startsWith(a))) deny = true;
  }
  return !deny;
}

const liveOf = (live, legs) => ({
  officialId: live.officialId, artist: live.artist, name: live.name, dateStart: live.dateStart, dateEnd: live.dateEnd || live.dateStart, ...(legs ? { days: legs.days } : {}),
});
/** 公式の公演一覧に無いフェスなど。アプリに自分で入れてある公演と、名前と日で結び付ける */
const other = (artist, title, days) => {
  const name = [...title.matchAll(/「([^」]+)」/g)].map(m => m[1]).find(x => !TICKET.test(x));
  return name && days.length ? { officialId: null, artist, name, dateStart: days[0], dateEnd: days.at(-1) } : null;
};
const strip = html => ticketText(html).replace(/\n+/g, ' ');

async function nogizaka(lives) {
  if (!await allowed(NOGI, '/s/n46/api/list/news')) { note('乃木坂46: robots.txt で断られているので読まない'); return []; }
  const body = (await get(`${NOGI}/s/n46/api/list/news`)).trim().replace(/^[\w$]+\s*\(([\s\S]*)\)\s*;?$/, '$1');
  const list = JSON.parse(body).data ?? [], out = [];
  for (const n of list) {
    const day = String(n.date || '').slice(0, 10).replaceAll('/', '-'), text = ticketText(n.text), title = strip(n.title);
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) continue;
    keepShows(findLive(lives, '乃木坂46', title, text, showDays(text, day), day), text, `${NOGI}/s/n46/news/detail/${n.code}`, day);
    if (!TICKET.test(title)) continue;
    const rounds = readNews(title, text, day);
    if (!rounds.length) { note(`乃木坂46 ${n.code}: 受付の日時なし「${title.slice(0, 50)}」`); continue; }
    const days = showDays(text, day), live = findLive(lives, '乃木坂46', title, text, days, today) ?? other('乃木坂46', title, days);
    if (!live || live.dateEnd < today) continue;
    const legs = legsOf(live, days);
    for (const r of rounds) out.push({
      ...r, name: legs?.area && r.kind !== 'resale' ? `${r.name}(${legs.area})` : r.name,
      src: `n${n.code}`, live: liveOf(live, legs), url: `${NOGI}/s/n46/news/detail/${n.code}`, found: day,
    });
  }
  note(`乃木坂46: ニュース ${list.length}件から受付 ${out.length}件`);
  return out;
}

async function sakurazaka(lives, seen) {
  if (!await allowed(SAKU, '/s/s46/')) { note('櫻坂46: robots.txt で断られているので読まない'); return []; }
  const links = (html, re) => [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].flatMap(m => { const id = re.exec(m[1])?.[1]; return id ? [{ id, text: strip(m[2]) }] : []; });
  const pages = new Map(), out = [];
  for (const a of links(await get(`${SAKU}/s/s46/diary/live_page/list?ima=0000`), /\/s\/s46\/page\/([\w-]+)/)) {
    const live = findLive(lives, '櫻坂46', a.text, '', [], today);
    if (live && !pages.has(a.id)) pages.set(a.id, live);
  }
  for (const [slug, live] of [...pages].slice(0, 8)) {
    try {
      const text = ticketText(await get(`${SAKU}/s/s46/page/${slug}?ima=0000`)), rounds = readPage(text, today);
      keepShows(live, text, `${SAKU}/s/s46/page/${slug}`, today);
      note(`櫻坂46 ${slug}: 受付 ${rounds.length}件`);
      for (const r of rounds) out.push({ ...r, src: `s${slug.replace(/_/g, '-')}`, live: liveOf(live), url: `${SAKU}/s/s46/page/${slug}`, found: today });
    } catch (e) { note(`櫻坂46 ${slug}: ${e.message}`); }
  }
  const base = out.length ? [...out] : [];
  const news = links(await get(`${SAKU}/s/s46/news/list?ima=0000`), /\/news\/detail\/([A-Z]+\d+)/)
    .map(a => ({ ...a, day: /(\d{4})\.(\d\d)\.(\d\d)/.exec(a.text)?.slice(1).join('-') }))
    .filter((a, i, all) => a.day >= ago(45) && TICKET.test(a.text) && all.findIndex(b => b.id === a.id) === i && (a.day >= ago(3) || !seen.has(a.id)));
  for (const n of news.slice(0, 12)) {
    try {
      const title = n.text.replace(/^.*?\d{4}\.\d\d\.\d\d\s*/, ''), text = ticketText(await get(`${SAKU}/s/s46/news/detail/${n.id}?ima=0000`));
      const days = showDays(text, n.day), live = findLive(lives, '櫻坂46', title, text, days, today);
      seen.add(n.id);
      if (!live) continue;
      for (const r of readNews(title, text, n.day)) {
        const mine = base.filter(b => b.live.officialId === live.officialId), twin = mine.find(b => b.kind === r.kind && roundKey(b.name) === roundKey(r.name));
        const key = r.kind === 'lottery' ? 'close' : 'start', eq = (a, b) => a?.d === b?.d && a?.t === b?.t;
        if (twin && eq(twin.dates[key], r.dates[key])) { if (r.dates.result) twin.dates = { ...twin.dates, result: r.dates.result }; }
        else if (twin) twin.check ??= '公演のページとニュースで日時が違います';
        // 特設ページに受付が並んでいれば、そちらを正とする。トレードはニュースにだけ出る
        else if (!mine.length || r.kind === 'resale') out.push({ ...r, src: `s${n.id}`, live: liveOf(live), url: `${SAKU}/s/s46/news/detail/${n.id}`, found: n.day });
      }
    } catch (e) { note(`櫻坂46 ${n.id}: ${e.message}`); }
  }
  note(`櫻坂46: 公演 ${pages.size}件・ニュース ${news.length}件から受付 ${out.length}件`);
  return out;
}

const read = async (url, empty) => { try { return JSON.parse(await readFile(url, 'utf8')); } catch { return empty; } };
const lives = (await read(LIVES, { lives: [] })).lives.map(l => JSON.parse(JSON.stringify(l).normalize('NFKC')));
const before = await read(OUT, { rounds: [], seen: [] });
const seen = new Set(before.seen ?? []), found = [], failed = [];
for (const [name, run] of [['乃木坂46', nogizaka], ['櫻坂46', () => sakurazaka(lives, seen)]]) {
  try { found.push(...await run(lives)); } catch (e) { failed.push(name); note(`${name}: 読めませんでした（${e.message}）`); }
}
const rounds = mergeRounds(before.rounds ?? [], found, now).map(({ found: day, ...r }) => ({ ...r, day: day ?? r.day }));
// 何も変わらない日は書かない（公開をむだに動かさない）
const body = x => JSON.stringify([x.rounds, x.seen]);
const next = { version: 1, updatedAt: now, rounds, seen: [...seen].slice(-60), notes };
if (dry) console.log(JSON.stringify(next, null, 1));
else if (body(before) === body(next)) console.log('変わりなし');
else { await writeFile(OUT, `${JSON.stringify(next, null, 1)}\n`); console.log(`${rounds.length}件を書きました`); }
// 日ごとの公演。変わった時だけ書く
const had = (await read(SHOWS, { lives: [] })).lives, shows = mergeShows(had, showDocs);
console.log(`日ごとの公演: ${shows.length}件（今回の案内 ${showDocs.length}件）`);
if (dry) console.log(JSON.stringify(shows, null, 1));
else if (JSON.stringify(had) !== JSON.stringify(shows)) await writeFile(SHOWS, `${JSON.stringify({ version: 1, updatedAt: now, lives: shows }, null, 1)}\n`);
if (failed.length === 2) process.exit(1);
