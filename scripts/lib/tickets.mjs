// ============================================
// 公式の案内からチケットの受付の日時を読む（純粋関数のみ。通信はしない）
// ============================================
// 乃木坂46 … ニュースの本文に「受付期間」「抽選結果の発表」「一般発売日」「リセール期間」がある
// 櫻坂46   … 公演の特設ページの TICKET 欄に受付が全部並ぶ。当落の発表日はニュースにだけある
// 入金の締切は公開のページには出ない（当選メールだけ）ので、ここでは扱わない。
//
// まちがった日時は申込を逃す元になるので、少しでもおかしい物は check に理由を入れ、
// アプリの側で本人に確かめてもらう（勝手には入れない）。
//   → scripts/test-tickets.mjs で検証

import { htmlToText } from './news-tours.mjs';

const MARK = '●';
/** 丸数字は NFKC で「1」になり、日付の頭にくっつくので、先に印へ変える */
export const ticketText = html => htmlToText(String(html || '').replace(/[\u2460-\u2473]|&#(?:93[1-9]\d|94[0-4]\d);/g, MARK)).replace(/[〜～∼]/g, '~');

const DATE = String.raw`(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*(?:日|(?=\([日月火水木金土]))\s*(?:\(\s*([日月火水木金土])[^)]{0,4}\))?`;
const TIME = String.raw`\s*(\d{1,2})\s*[:時]\s*(\d{2})?`;
const one = s => new RegExp(s);
const WEEK = '日月火水木金土';
const DAY = 86_400_000;
const iso = ms => new Date(ms).toISOString().slice(0, 10);

/**
 * 1つの日時を読む。年が無い時は、案内の出た日にいちばん近い年にする。
 * 曜日が書いてあれば必ず照らし合わせ、合わなければ bad を付ける。
 */
export function readDate(m, published) {
  const [, y, mo, d, w, h, mi] = m;
  const base = Date.parse(`${published}T00:00:00Z`), py = +published.slice(0, 4);
  const at = yy => { const t = Date.UTC(yy, mo - 1, +d); return new Date(t).getUTCDate() === +d && new Date(t).getUTCMonth() === mo - 1 ? t : NaN; };
  const near = [py - 1, py, py + 1].map(at).filter(t => t - base > -120 * DAY && t - base < 300 * DAY)
    .sort((a, b) => Math.abs(a - base) - Math.abs(b - base))[0];
  let t = y ? at(+y) : near;
  if (t === undefined || Number.isNaN(t)) return null;
  const bad = !!w && WEEK[new Date(t).getUTCDay()] !== w;
  let time;
  if (h !== undefined) {
    if (+h > 29 || +(mi || 0) > 59) return null;
    if (+h >= 24) t += DAY; // 「24:45」は翌日の 0:45
    time = `${String(+h % 24).padStart(2, '0')}:${mi || '00'}`;
  }
  return { d: iso(t), ...(time ? { t: time } : {}), ...(bad ? { bad: true } : {}) };
}

const RANGE = one(`${DATE}${TIME}\\s*[~\\-ー]\\s*(?:${DATE}${TIME})?`);
/** 「A〜B」か「A〜」。日時でない行は null */
export function readRange(line, published) {
  const m = RANGE.exec(line);
  if (!m) return null;
  const start = readDate(m, published), rest = [null, ...m.slice(7)];
  const end = rest[2] ? readDate(rest, start?.d ?? published) : null;
  return start && (!rest[2] || end) ? { start, end } : null;
}
const FROM = one(`${DATE}${TIME}\\s*(?:~|より|から|に?(?:販売)?(?:開始|スタート))`);
const BARE = one(`^\\s*${DATE}${TIME}\\s*$`);
const readFrom = (line, published) => { const m = FROM.exec(line); return m ? readDate(m, published) : null; };

const ARTIST = /^(?:乃木坂46|櫻坂46)\s*/;
/** 画面に出す受付の名前 */
export const roundName = s => s.replace(/^[\s●・■◆▼―ー\-]+/, '').replace(/[「」『』<>【】]/g, '').replace(ARTIST, '').replace(/\s*※.*$/, '')
  .replace(/(先行)(?:受付|販売|抽選販売|申込受付)+$/, '$1').replace(/会員限定[・\s]*/, '会員').replace(/\(ローソン\)/, '').trim();
/** 同じ受付かを見分ける名前（書き方の違いを消す） */
export const roundKey = s => roundName(s).replace(/\((?:ローソン|楽天[^)]*|[^)]*公演)\)/g, '').replace(/チケット|抽選|受付|会員|先行|\s/g, '')
  .replace(/^ファンクラブ|^FC/, 'FC').toLowerCase();

const isName = l => l.length <= 44 && /先行|一般発売/.test(l) && !/^[※*■]|。|受付期間|ください|いたします|できます|です$|について|に関する/.test(l) && !RANGE.test(l);
/** 「チケット先行」だけの見出しは、受付の名前ではない */
const plain = l => /^(?:チケット|先行|受付|\s)*$/.test(roundName(l).replace(/^.*(?:LIVE|ライブ|ツアー\d*|コンサート|公演)[^先]*?(?=チケット先行|先行)/, ''));

const same = (a, b) => a && b && a.d === b.d && a.t === b.t;
const clean = x => (x ? { d: x.d, ...(x.t ? { t: x.t } : {}) } : undefined);

function round(kind, name, { start, end, result }, line) {
  const dates = kind === 'lottery' ? { close: clean(end), result: clean(result) } : { start: clean(start) };
  for (const k of Object.keys(dates)) if (!dates[k]) delete dates[k];
  const check = [start, end, result].some(x => x?.bad) ? '公式の案内の日付と曜日が合いません'
    : start && end && `${end.d}${end.t}` <= `${start.d}${start.t}` ? '受付の終わりが始まりより前です'
    : result && end && result.d < end.d ? '当落の発表が申込の締切より前です'
    : start && end && Date.parse(end.d) - Date.parse(start.d) > 75 * DAY ? '受付の期間が長すぎます' : '';
  return { kind, name, dates, ...(kind === 'lottery' && start ? { from: clean(start) } : {}), quote: line.slice(0, 90).replace(/~/g, '〜'), ...(check ? { check } : {}) };
}

/** 特設ページ（櫻坂46）。受付の名前が先、期間が後に来る */
export function readPage(text, published) {
  const lines = text.split('\n').filter(Boolean), out = [];
  lines.forEach((l, i) => {
    if (!/受付期間/.test(l)) return;
    const line = RANGE.test(l) ? l : lines[i + 1] || '', r = readRange(line, published);
    const name = r && lines.slice(Math.max(0, i - 8), i).reverse().find(isName);
    // 前の受付の期間をまたいで、名前を取り違えない
    if (!name || lines.slice(lines.lastIndexOf(name, i) + 1, i).some(x => /受付期間/.test(x))) return;
    if (r.end) out.push(round('lottery', roundName(name), r, `受付期間 ${RANGE.exec(line)[0]}`));
    else if (/一般|先着|販売/.test(name)) out.push(round('sale', roundName(name), r, `受付期間 ${RANGE.exec(line)[0]}`));
  });
  return mergeAreas(out);
}

/** 会場ごとに分けて書いてあっても、日時が同じなら1つにまとめる */
function mergeAreas(list) {
  const out = [];
  for (const r of list) {
    const o = out.find(x => x.kind === r.kind && roundKey(x.name) === roundKey(r.name) && JSON.stringify([x.dates, x.from]) === JSON.stringify([r.dates, r.from]));
    if (!o) out.push({ ...r });
    else if (o.name !== r.name) o.name = o.name.replace(/\([^)]*公演\)/, '').trim();
  }
  return out;
}

/** ニュース。title は本文の前に付く題 */
export function readNews(title, text, published) {
  title = ticketText(title);
  const lines = text.split('\n').filter(Boolean), out = [];
  const live = /配信|視聴/.test(title) && !/会場/.test(title);
  if (live) return out;

  // ── 先行（抽選） ──
  const results = lines.map(l => (/(?:抽選結果|当落)[^。]{0,8}発表/.test(l) ? one(`${DATE}(?:${TIME})?`).exec(l) : null)).filter(Boolean).map(m => readDate(m, published)).filter(Boolean);
  const result = results.length && results.every(r => same(r, results[0]) || r.d === results[0].d) ? results[0] : null;
  const titled = [...title.matchAll(/「([^」]*先行[^」]*)」/g)].map(m => m[1]);
  lines.forEach((l, i) => {
    if (!/受付期間/.test(l) || /※|■/.test(l.slice(0, 1))) return;
    const at = [i, i + 1].find(k => RANGE.test(lines[k] || ''));
    const r = at === undefined ? null : readRange(lines[at], published);
    if (!r?.end) return;
    let names = [];
    for (const x of lines.slice(at + 1, at + 14)) { if (/受付期間|注意事項|^■/.test(x)) break; if (isName(x) && !plain(x)) names.push(x); }
    if (!names.length) names = lines.slice(Math.max(0, i - 4), i).reverse().filter(x => isName(x) && !plain(x)).slice(0, 1);
    names = names.map(roundName).filter((x, k, a) => a.findIndex(y => roundKey(y) === roundKey(x)) === k);
    // 題に同じ数の受付があれば、そちらの書き方が正式（「2次」が本文の一覧では落ちていることがある）
    if (titled.length && titled.length === names.length) names = titled.map(roundName);
    if (!names.length) names = titled.map(roundName);
    for (const n of names) out.push(round('lottery', n, { ...r, result }, `受付期間 ${RANGE.exec(lines[at])[0]}`));
  });
  // 「オフィシャル先行:12月21日(月)12:00~1月3日(日)23:59」のような、この先の予定の一覧
  for (const l of lines) {
    const m = /^([^:]{2,30}先行)\s*:\s*(.+)$/.exec(l), r = m && readRange(m[2], published);
    if (r?.end) out.push(round('lottery', roundName(m[1]), r, l));
  }

  // ── 一般発売・追加販売 ──
  const sale = i => {
    for (const l of lines.slice(i, i + 3)) {
      if (/リセール|トレード|開演/.test(l)) break; // 次の話に入った
      // 見出しのすぐ下なら「10月31日(土)12:00」だけの行も発売の日時
      const x = readFrom(l, published) ?? (BARE.test(l) ? readDate(BARE.exec(l), published) : null);
      if (x) return [x, l];
    }
    return null;
  };
  const head = lines.findIndex(l => /^[<【■●▼]*\s*(?:チケット)?(?:一般発売(?:日|開始)?(?!より|から)|販売開始日時)/.test(l));
  let got = head >= 0 ? sale(head) : null;
  // 会員だけの最終販売（先着）。見出しが無く、期間の行だけがある
  if (!got && /先着|最終販売/.test(title)) { const l = lines.find(x => !/開演|受付期間/.test(x) && readRange(x, published)?.end); if (l) got = [readRange(l, published).start, l]; }
  // 題と書き出しの「5月2日(土)11:00より…一般発売スタート」
  const lead = /一般発売|追加販売/.test(title) ? [title, ...lines.slice(0, 6)].flatMap(l => { const x = !/リセール|トレード|開演/.test(l) && readFrom(l, published); return x ? [[x, l]] : []; })[0] : null;
  got ??= lead;
  if (!got) { const l = lines.find(x => /^一般発売\s*:/.test(x)); const x = l && readFrom(l, published); if (x) got = [x, l]; }
  if (got) {
    const r = round('sale', /追加販売|機材席|注釈付/.test(title) && !/一般発売/.test(title) ? '追加販売' : /最終販売/.test(title) ? `${/イオン/.test(title) ? 'イオンカード' : ''}最終販売` : '一般発売', { start: got[0] }, got[1]);
    if (lead && !same(lead[0], got[0])) r.check = '公式の案内の題と本文で日時が違います';
    out.push(r);
  }

  // ── リセール・トレード ──
  let near = -9;
  lines.forEach((l, i) => {
    if (/リセール期間|リセール.{0,6}ガイドページ/.test(l)) near = i;
    const trade = /トレード開始日/.test(l), r = trade ? null : i - near <= 6 && !/開演|受付期間|抽選/.test(l) ? readRange(l, published) : null;
    const start = trade ? readFrom(l, published) : r?.start;
    if (!start || (r && !r.end)) return;
    const area = /^\s*[[【(]([^\]】)\d]{2,8})[\]】)]/.exec(l)?.[1];
    out.push(round('resale', `${trade ? '公式トレード' : '公式リセール'}${area ? `(${area})` : ''}`, { start, end: r?.end }, l));
  });

  const seen = new Set();
  return out.filter(r => { const k = `${r.kind}|${roundKey(r.name)}|${r.name.match(/\(.*\)/)?.[0] ?? ''}`; return !seen.has(k) && seen.add(k); });
}

/** 案内に書いてある公演の日（開場・開演のある行、「2026年12月19日(土)」だけの行） */
export function showDays(text, published) {
  const out = new Set();
  const lines = text.split('\n').filter(Boolean);
  lines.forEach((l, i) => {
    if (/受付|発売|リセール|抽選|放送|更新/.test(l)) return;
    if (!/開場|開演/.test(l) && !/開場|開演/.test(lines[i + 1] || '')) return;
    const m = one(DATE).exec(l), x = m && readDate(m, published);
    if (x && !x.bad) out.add(x.d);
  });
  return [...out].sort();
}

// ---------- 公演との結び付け ----------

const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/乃木坂46|櫻坂46/g, '').replace(/\(仮\)|「タイトル未定」/g, '').replace(/[\s「」『』"'!！~\-_:・.,&]/g, '');
const dayBefore = (l, d) => (l.dateEnd || l.dateStart) >= d;

/** 案内がどの公演の物か。題の「」と見出しに、公式の公演名が入っている物。終わった公演は見ない */
export function findLive(lives, artist, title, text, days, published) {
  const heads = [title, ...text.split('\n').filter(l => /「|^[<■▼]/.test(l) && l.length < 90).slice(0, 12)].map(norm);
  const cand = lives.filter(l => l.artist === artist && dayBefore(l, published)).flatMap(l => {
    const n = norm(l.name), hit = n.length >= 5 ? heads.findIndex(h => h.includes(n)) : -1;
    const on = days.filter(d => (l.children?.length ? l.children : [l]).some(c => c.dateStart <= d && d <= (c.dateEnd || c.dateStart))).length;
    // 日が読めたのに1日も重ならない物は、名前が似ているだけの別の公演
    return hit < 0 || (days.length && !on) ? [] : [{ l, score: on * 10 + n.length - hit * 3 }];
  });
  return cand.sort((a, b) => b.score - a.score)[0]?.l ?? null;
}

const PREF = /(?:都|府|県)$/;
/** ツアーの一部だけの案内なら、その会場の日と、名前に添える地名 */
export function legsOf(live, days) {
  const legs = live.children || [];
  if (!legs.length || !days.length) return null;
  const on = legs.filter(c => days.some(d => c.dateStart <= d && d <= (c.dateEnd || c.dateStart)));
  if (!on.length || on.length === legs.length) return null;
  const areas = on.map(c => (c.prefecture || '').replace(PREF, '') || c.venue || '').filter(Boolean);
  return { days, area: areas.length > 3 ? `${areas[0]}など${areas.length}か所` : areas.join('・') };
}

const hash = s => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
const pure = x => JSON.stringify([x.kind, x.dates]);

/**
 * 前に見つけた物に、今回の物を合わせる。
 * - 一度付けた id は変えない（アプリの記録・申込の印とつながっているため）
 * - 日時が変わったら was に前の日時を残す。アプリは「本人が直していない物」だけを直せる
 * - 今回見つからなくても消さない（案内は古くなると一覧から外れる）。公演が終わったら外す
 */
export function mergeRounds(before, found, now) {
  const out = before.filter(x => x.live.dateEnd >= now.slice(0, 10)).map(x => ({ ...x }));
  for (const f of found) {
    const days = JSON.stringify(f.live.days ?? null), area = f.name.match(/\([^)]*\)$/)?.[0] ?? '';
    const key = x => x.kind === f.kind && roundKey(x.name) === roundKey(f.name) && (x.name.match(/\([^)]*\)$/)?.[0] ?? '') === area;
    const old = out.find(x => x.url === f.url && key(x))
      ?? out.find(x => x.live.artist === f.live.artist && key(x) && JSON.stringify(x.live.days ?? null) === days && (x.live.name === f.live.name || (!!f.live.officialId && x.live.officialId === f.live.officialId)));
    if (!old) { out.push({ id: `of${f.src}-${hash(`${f.kind}|${roundKey(f.name)}|${area}`)}`, ...f, src: undefined, at: now }); continue; }
    const { src: _, ...next } = f;
    // 後の案内に当落の日が書いてなくても、前に分かった日は残す
    if (f.kind === 'lottery' && !next.dates.result && old.dates.result && same(next.dates.close, old.dates.close)) next.dates = { ...next.dates, result: old.dates.result };
    if (pure(old) !== pure(next)) Object.assign(old, { was: [...(old.was ?? []), old.dates].slice(-5), at: now });
    Object.assign(old, next);
    if (!next.check) delete old.check;
  }
  return out.map(x => JSON.parse(JSON.stringify(x))).sort((a, b) => a.live.dateStart.localeCompare(b.live.dateStart) || a.id.localeCompare(b.id));
}
