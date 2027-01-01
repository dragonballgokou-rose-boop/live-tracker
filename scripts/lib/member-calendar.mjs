// ============================================
// メンバーのカレンダー — 公式ページの読み取り（純粋関数のみ。通信はしない）
// ============================================
// 予定は「月ごとの一覧」をグループで1回だけ読み、載っているメンバーに振り分ける。
// 人の名前や番号を推測で補わない。出演者が書かれていない予定は、誰の予定にもしない。

/** 画面で分ける種類。知らない分類は other（捨てない） */
const KIND = {
  live: 'live', musical: 'stage', event: 'event', shakehands: 'event', movie: 'movie',
  tv: 'tv', radio: 'radio', book: 'book', web: 'web', mobile: 'web', streaming: 'web', release: 'other', birthday: 'birthday',
  'ライブ': 'live', '舞台': 'stage', 'イベント': 'event', 'ミート&グリート': 'event', 'ミーグリ': 'event', '握手会': 'event',
  'テレビ': 'tv', 'ラジオ': 'radio', '雑誌': 'book', '書籍': 'book', '新聞': 'book', '写真集': 'book', '映画': 'movie',
  '配信': 'web', '生配信': 'web', 'WEB': 'web', 'WEBメディア': 'web', 'リリース': 'other', '誕生日': 'birthday',
};
export const kindOf = cate => KIND[squash(cate)] || 'other';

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
    items: (d.data || []).map(x => ({ id: String(x.code), date: isoOf(x.date), title: clean(x.title), code: String(x.arti_code || ''), img: x.img || null })).filter(x => x.date),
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
    img: li.match(/class="img" style="background-image:\s*url\(["']?([^"')]+)/)?.[1] || null,
  })).filter(x => x.id && x.date && squash(x.name) === squash(owner));
  const pages = [...h.matchAll(/diary\/blog\/list\?[^"']*?page=(\d+)/g)].map(m => Number(m[1]));
  return { owner, items, lastPage: Math.max(0, ...pages) };
}

/**
 * 櫻坂46: search/artist → [{ code, name, kana, img, hidden }]
 * 1人の箱（li）の中だけを読む。離れた所の名前や写真を拾うと、番号と名前がずれる。
 * hidden は、ページの指定で隠されている人（卒業した人の箱が残っている）
 */
export function parseSakuMembers(html) {
  const h = String(html || '');
  const rule = h.match(/((?:li\[data-member="\d+"\]\s*,?\s*)+)\{\s*display:\s*none/)?.[1] || '';
  const hidden = new Set([...rule.matchAll(/"(\d+)"/g)].map(m => m[1]));
  return h.split(/(?=<li class="box" data-member=")/).slice(1).map(x => {
    const li = x.slice(0, x.indexOf('</li>') + 1 || undefined), code = li.match(/data-member="(\d+)"/)?.[1];
    return {
      code, name: clean(li.match(/<p class="name">([\s\S]*?)<\/p>/)?.[1]), kana: clean(li.match(/<p class="kana">([\s\S]*?)<\/p>/)?.[1]) || null,
      img: li.match(/<img[^>]+src="([^"]+)"/)?.[1] || null, hidden: hidden.has(code),
    };
  }).filter(x => x.code && x.name);
}

/**
 * 乃木坂46: メンバーの番号が付いていない予定の行き先を決める
 *   題名に名前が書かれている … その人たち（番号の付け忘れ）
 *   名前の無いテレビ番組     … グループの出演（紅白歌合戦、毎週の乃木坂工事中など）。期で分かれる物は入れない
 *   ほか                     … 誰の予定にもしない。ライブは公演の一覧の方で扱う
 */
export function placeUnnamed(events, people) {
  return events.map(e => {
    if (e.codes.length || e.kind === 'live' || e.kind === 'birthday') return e;
    const t = squash(e.title), named = people.filter(p => t.includes(squash(p.name))).map(p => p.code);
    if (named.length) return { ...e, codes: named };
    return e.kind === 'tv' && !/\d期生/.test(t) ? { ...e, codes: ['group'] } : e;
  });
}

/** 1人分の予定。グループ全体の行（櫻坂46 と書かれた物）は all を付けて分ける */
export function plansFor(code, events) {
  return events.filter(e => e.kind !== 'birthday' && (e.codes.includes(code) || e.codes.includes('group')))
    .map(e => ({ d: e.date, s: e.start, e: e.end, k: e.kind, c: e.cate, t: e.title, id: e.id, ...(e.codes.includes(code) ? {} : { all: 1 }) }));
}

/** 公演の一覧。m は名前が書かれたメンバーの番号（空なら出演者の記載なし、group ならグループ全体） */
export const liveShows = events => events.filter(e => e.kind === 'live').map(e => ({ d: e.date, s: e.start, e: e.end, k: 'live', c: e.cate, t: e.title, id: e.id, m: e.codes }));

/** 期別のテレビ番組（スター誕生！SIX など）。その期でない人の画面に、ほかのメンバーの番組として出す。m は出る人の番号 */
export const genShows = events => events.filter(e => e.kind === 'tv' && /\d期生/.test(squash(e.title)) && e.codes.length && !e.codes.includes('group'))
  .map(e => ({ d: e.date, s: e.start, e: e.end, k: 'tv', c: e.cate, t: e.title, id: e.id, m: e.codes }));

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

// ---------- 休演の案内（乃木坂46 のニュース） ----------

const lines = html => String(html || '').replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, '\n').split('\n').map(l => clean(l).normalize('NFKC')).filter(Boolean);

/** 「11月17日(火)・18日(水)」「2027年2月17日(水)~22日(月)」→ 日付の一覧。年が無ければ案内の日より前にならない年 */
export function datesIn(line, issued) {
  const out = [];
  let y = null, m = null, prev = null, end = 0;
  for (const x of line.matchAll(/(?:(\d{4})年)?(?:(\d{1,2})月)?(\d{1,2})日(?!間|前|後)/g)) {
    if (x[1]) y = Number(x[1]);
    if (x[2]) m = Number(x[2]);
    if (!m) continue;
    let d = `${y ?? issued.slice(0, 4)}-${pad(m)}-${pad(x[3])}`;
    if (!y && d < issued.slice(0, 10)) d = `${Number(issued.slice(0, 4)) + 1}${d.slice(4)}`;
    if (prev && /[~〜~-]/.test(line.slice(end, x.index))) {
      for (let t = Date.parse(prev) + 864e5, i = 0; t < Date.parse(d) && i < 31; t += 864e5, i++) out.push(new Date(t).toISOString().slice(0, 10));
    }
    out.push(d); prev = d; end = x.index + x[0].length;
  }
  return out;
}

/**
 * 休演・欠席の案内 → [{ name, dates, id }]。理由は残さない。
 * 題名に「休演」か「欠席」と、今のメンバーの名前がある案内だけを使う。
 */
export function parseAbsences(body, names) {
  return (parseJsonp(body).data || []).flatMap(x => {
    const title = clean(x.title).normalize('NFKC'), issued = isoOf(x.date);
    if (!issued || !/休演|欠席/.test(title) || /振替/.test(title)) return [];
    const who = names.filter(n => squash(title).includes(squash(n)));
    const dates = [...new Set(lines(`${title}<br>${x.text}`).flatMap(l => datesIn(l, issued)))].sort();
    return dates.length ? who.map(name => ({ name, dates, id: String(x.code) })) : [];
  });
}

/** 櫻坂46: 全員の新着（diary/blog/list）。番号は名前から引く */
export function parseSakuNewest(html, people) {
  const by = new Map(people.map(p => [squash(p.name), p.code]));
  return String(html || '').split(/(?=<li class="box)/).map(li => ({
    id: li.match(/diary\/detail\/(\d+)/)?.[1], code: by.get(squash(clean(li.match(/<p class="name">([\s\S]*?)<\/p>/)?.[1]))),
    date: isoOf(clean(li.match(/<p class="date[^"]*">([\s\S]*?)<\/p>/)?.[1])), title: clean(li.match(/<h3 class="title">([\s\S]*?)<\/h3>/)?.[1]),
  })).filter(x => x.id && x.code && x.date);
}
