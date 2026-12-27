// ============================================
// メンバーのカレンダー — 公式ページの読み取り（純粋関数のみ。通信はしない）
// ============================================
// 予定は「月ごとの一覧」をグループで1回だけ読み、載っているメンバーに振り分ける。
// 人の名前や番号を推測で補わない。出演者が書かれていない予定は、誰の予定にもしない。

/** 画面で分ける種類。知らない分類は other（捨てない） */
const KIND = {
  live: 'live', musical: 'stage', event: 'event', shakehands: 'event',
  tv: 'tv', radio: 'radio', book: 'book', web: 'web', mobile: 'web', release: 'other', birthday: 'birthday',
  'ライブ': 'live', '舞台': 'stage', 'イベント': 'event', 'ミート＆グリート': 'event', 'ミーグリ': 'event', '握手会': 'event',
  'テレビ': 'tv', 'ラジオ': 'radio', '雑誌': 'book', '書籍': 'book', '新聞': 'book', '写真集': 'book',
  '配信': 'web', 'WEB': 'web', 'ネット': 'web', 'リリース': 'other', '誕生日': 'birthday',
};
export const kindOf = cate => KIND[String(cate || '').trim()] || 'other';

export const squash = s => String(s || '').normalize('NFKC').replace(/\s+/g, '');

export function clean(s) {
  return String(s ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

const pad = n => String(n).padStart(2, '0');
/** 2026/9/27 18:39:01 → 2026-09-27T18:39（時刻が無ければ日付だけ） */
export function isoOf(s) {
  const m = String(s || '').match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:\D+(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const d = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  return m[4] ? `${d}T${pad(m[4])}:${m[5]}` : d;
}

export function parseJsonp(body) {
  const t = String(body || '').trim().replace(/^[\w$]+\s*\(/, '').replace(/\)\s*;?$/, '');
  return JSON.parse(t);
}

/** 乃木坂46: api/list/schedule → { id, date, start, end, cate, kind, title, codes } */
export function parseNogiSchedule(body) {
  const d = parseJsonp(body);
  return (d.data || []).map(x => ({
    id: String(x.code), date: isoOf(x.date)?.slice(0, 10) || null,
    start: x.start_time || null, end: x.end_time || null,
    cate: x.cate || '', kind: kindOf(x.cate), title: clean(x.title),
    codes: (x.arti_code || []).flat().map(String).filter(Boolean),
  })).filter(x => x.date && x.title);
}

/** 櫻坂46: media/list の詳細の箱（js-schedule-detail）を1件ずつ読む。形は同じ */
export function parseSakuSchedule(html) {
  return String(html || '').split(/(?=<div class="module-modal js-schedule-detail )/).slice(1).map(box => {
    const id = box.match(/count_(\d+)_\d+/)?.[1];
    const when = clean(box.match(/<p class="date[^"]*">([\s\S]*?)<\/p>/)?.[1]);
    const cate = clean(box.match(/<p class="type">([\s\S]*?)<\/p>/)?.[1]);
    const t = when.match(/\d{1,2}:\d{2}/g) || [];
    const list = box.match(/<ul class="members[^"]*">([\s\S]*?)<\/ul>/)?.[1] || '';
    return {
      id, date: isoOf(when)?.slice(0, 10) || null, start: t[0] || null, end: t[1] || null,
      cate, kind: kindOf(cate), title: clean(box.match(/<h2 class="title">([\s\S]*?)<\/h2>/)?.[1]),
      // artist/kanji は「櫻坂46」（グループ全体）
      codes: [...list.matchAll(/\/artist\/(\w+)/g)].map(m => m[1]).map(c => (/^\d+$/.test(c) ? c : 'group')),
    };
  }).filter(x => x.id && x.date && x.title);
}

/** 乃木坂46: api/list/blog → { count, items: [{ id, date, title, code }] } */
export function parseNogiBlog(body) {
  const d = parseJsonp(body);
  return {
    count: Number(d.count) || 0,
    items: (d.data || []).map(x => ({ id: String(x.code), date: isoOf(x.date), title: clean(x.title), code: String(x.arti_code || '') })).filter(x => x.date),
  };
}

/** 櫻坂46: diary/blog/list の本人の欄だけを読む（横に出る「全員の新着」は別の欄なので混ぜない） */
export function parseSakuBlog(html) {
  const h = String(html || '');
  const owner = clean(h.match(/<h2 class="inner">([\s\S]*?)公式ブログ/)?.[1]);
  const at = h.indexOf('class="com-blog-part');
  const list = at < 0 ? '' : h.slice(at, h.indexOf('</ul>', at));
  const items = list.split(/(?=<li class="box")/).slice(1).map(li => ({
    id: li.match(/diary\/detail\/(\d+)/)?.[1], name: clean(li.match(/<p class="name">([\s\S]*?)<\/p>/)?.[1]),
    date: isoOf(clean(li.match(/<p class="date[^"]*">([\s\S]*?)<\/p>/)?.[1])),
    title: clean(li.match(/<h3 class="title">([\s\S]*?)<\/h3>/)?.[1]),
  })).filter(x => x.id && x.date && squash(x.name) === squash(owner));
  const pages = [...h.matchAll(/diary\/blog\/list\?[^"']*?page=(\d+)/g)].map(m => Number(m[1]));
  return { owner, items, lastPage: Math.max(0, ...pages) };
}

/** 櫻坂46: search/artist → [{ code, name }] */
export function parseSakuMembers(html) {
  return [...String(html || '').matchAll(/data-member="(\d+)"[\s\S]*?<p class="name">([\s\S]*?)<\/p>/g)].map(m => ({ code: m[1], name: clean(m[2]) }));
}

/** 1人分の予定。グループ全体の行（櫻坂46 と書かれた物）は all を付けて分ける */
export function plansFor(code, events) {
  return events.filter(e => e.kind !== 'birthday' && (e.codes.includes(code) || e.codes.includes('group')))
    .map(e => ({ d: e.date, s: e.start, e: e.end, k: e.kind, c: e.cate, t: e.title, id: e.id, ...(e.codes.includes(code) ? {} : { all: 1 }) }));
}

/** 公演の一覧。m は名前が書かれたメンバーの番号（空なら出演者の記載なし、group ならグループ全体） */
export const liveShows = events => events.filter(e => e.kind === 'live').map(e => ({ d: e.date, s: e.start, e: e.end, k: 'live', c: e.cate, t: e.title, id: e.id, m: e.codes }));

/** 読み直した月だけ入れ替え、ほかの月は前のまま残す */
export function mergeMonths(old, fresh, months) {
  const hit = new Set(months);
  return [...(old || []).filter(x => !hit.has(x.d.slice(0, 7))), ...fresh].sort((a, b) => a.d.localeCompare(b.d) || (a.s || '').padStart(5, '0').localeCompare((b.s || '').padStart(5, '0')) || a.id.localeCompare(b.id));
}

/** 新しい順。同じ記事は新しく読んだ方を使う */
export function mergeBlog(old, fresh) {
  const by = new Map((old || []).map(x => [x[0], x]));
  for (const x of fresh) by.set(x.id, [x.id, x.date, x.title]);
  return [...by.values()].sort((a, b) => b[1].localeCompare(a[1]) || Number(b[0]) - Number(a[0]));
}
