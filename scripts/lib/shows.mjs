// ============================================
// 公式の案内から「その日の公演」を読む（純粋関数のみ。通信はしない）
// ============================================
// 同じ会場に何日も続く公演は、日ごとにチームや昼夜が違うことがある。
//   2027年2月17日(水) Team SMILE 開場17:00 ／ 開演18:30
//   2027年2月20日(土) 昼公演：Team SMILE／夜公演：Team EFFORT
//   2027年2月20日(土)          … 次の行から [昼公演] [夜公演] が続く
// 書いてある物だけを読む。チームとして読むのは「Team ○○」「○期生」だけで、ほかの言葉は捨てる（推測で埋めない）。
//   → scripts/test-shows.mjs で検証

import { readDate } from './tickets.mjs';
import { looksLikeVenue } from './news-tours.mjs';

const DATE = String.raw`(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(?:\(\s*([日月火水木金土])[^)]{0,4}\))?`;
const HEAD = new RegExp(String.raw`^[\s「『■●・*]*(?:日程|日時|公演日)?\s*:?\s*${DATE}`);
// 受付・放送・配信などの日時は、公演の日時ではない
const OTHER = /受付|発売|リセール|トレード|抽選|当落|先行|放送|配信|更新|発表|販売|締切|公開|申込|まで|~/;
const SLOT = /[[【(]?\s*(?:(昼|夜)(?:公演|の部|の回)?|第?\s*([12])\s*部)\s*[\]】)]?\s*:?/g;
const CLOCK = String.raw`\s*:?\s*(\d{1,2})\s*[:時]\s*(\d{2})?`;
const OPEN = new RegExp(`開場${CLOCK}`), START = new RegExp(`開演${CLOCK}`);
const hm = m => (m && +m[1] < 24 && +(m[2] || 0) < 60 ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : undefined);

/** チームの名前。「Team SMILE」「3期生」「4期生ライブ」 */
export function teamOf(s) {
  const t = String(s).replace(/[「」『』<>[\]【】]/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(?:team|チーム)\s*([\p{L}\p{N}]{1,14})$/iu.exec(t);
  if (m) return `Team ${m[1]}`;
  return /^(\d(?:[・&]\d)*期生)(?:ライブ|公演|LIVE)?$/i.exec(t)?.[1];
}

/** 1公演ぶんの文。何も読めなければ null */
function readShow(s, slot) {
  const open = hm(OPEN.exec(s)), start = hm(START.exec(s));
  const rest = s.replace(OPEN, ' ').replace(START, ' ').replace(/\(予定\)|※.*$|[/|」]/g, ' ');
  const team = teamOf(rest);
  return slot || open || start || team ? { ...(slot ? { slot } : {}), ...(team ? { team } : {}), ...(open ? { open } : {}), ...(start ? { start } : {}) } : null;
}

/** 昼・夜の印で分けて読む */
function readLine(s) {
  const marks = [...s.matchAll(SLOT)];
  if (!marks.length) { const x = readShow(s); return x ? [x] : []; }
  return marks.map((m, i) => readShow(s.slice(m.index + m[0].length, marks[i + 1]?.index), m[1] || `${m[2]}部`));
}

const PREF = '北海道 青森 岩手 宮城 秋田 山形 福島 茨城 栃木 群馬 埼玉 千葉 東京 神奈川 新潟 富山 石川 福井 山梨 長野 岐阜 静岡 愛知 三重 滋賀 京都 大阪 兵庫 奈良 和歌山 鳥取 島根 岡山 広島 山口 徳島 香川 愛媛 高知 福岡 佐賀 長崎 熊本 大分 宮崎 鹿児島 沖縄'.split(' ');
const AREA = new RegExp(`^[<【\\[■●]*\\s*(${PREF.join('|')})(?:都|府|県)?(?:公演)?\\s*(?:[>】\\]]+\\s*(.*))?$`);
/** 「愛知」「【愛知】 日本ガイシホール」 */
const areaOf = l => AREA.exec(l)?.[1];
const venueOf = l => {
  const v = AREA.exec(l)?.[2] || l;
  if (HEAD.test(l) || /LIVE|ツアー|TOUR/i.test(v) || !looksLikeVenue(v)) return undefined;
  return v.replace(/^[【[]?会場[\]】]?\s*:?\s*/, '').replace(/\s*※.*$/, '').trim() || undefined;
};

/** 案内の本文 → 日ごとの公演と、チームの顔ぶれ */
export function readShows(text, published) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean), days = new Map(), at = [];
  let cur = null;
  lines.forEach((l, i) => {
    const m = HEAD.exec(l);
    if (m) {
      const d = readDate(m.slice(0, 5), published), rest = l.slice(m[0].length);
      cur = d && !d.bad && !OTHER.test(rest) ? d.d : null;
      if (!cur) return;
      const got = readLine(rest);
      if (got.length && !days.has(cur)) { days.set(cur, got); at.push([i, cur]); }
      else if (!got.length && rest.trim()) cur = null; // 「2月17日(水)に…」のような文
      return;
    }
    // 日付だけの行のすぐ下に、昼・夜や開演が続く
    const next = cur && !OTHER.test(l) && /^(?:[[【(]?\s*(?:昼|夜|第?\s*[12]\s*部)|開場|開演)/.test(l) ? readLine(l) : [];
    if (!next.length) { cur = null; return; }
    const have = days.get(cur) ?? [];
    if (!have.length) at.push([i, cur]);
    const add = next.filter(x => !have.some(y => y.slot === x.slot));
    if (add.length) days.set(cur, [...have, ...add]);
    else if (have.length === 1 && next.length === 1) days.set(cur, [{ ...next[0], ...have[0] }]); // 開場と開演が別の行
  });

  // 会場ごとに分けて書いてある時の、場所。日程のすぐ上か、すぐ下にある物だけ
  const groups = [];
  for (const [i, d] of at) { const g = groups.at(-1); if (g && i - g.end <= 2 && !lines.slice(g.end + 1, i).some(l => areaOf(l) || venueOf(l))) { g.end = i; g.days.push(d); } else groups.push({ from: i, end: i, days: [d] }); }
  groups.forEach((g, k) => {
    const above = lines.slice(Math.max((groups[k - 1]?.end ?? -1) + 1, g.from - 4), g.from), below = lines.slice(g.end + 1, Math.min(groups[k + 1]?.from ?? lines.length, g.end + 4));
    const find = f => above.map(f).filter(Boolean).at(-1) ?? below.map(f).find(Boolean);
    const area = find(areaOf), venue = find(venueOf);
    for (const d of g.days) days.set(d, days.get(d).map(s => ({ ...s, ...(area ? { area } : {}), ...(venue ? { venue } : {}) })));
  });

  const names = new Set([...days.values()].flat().map(s => s.team).filter(Boolean)), teams = {};
  lines.forEach((l, i) => {
    const t = /^[<【[].*[>】\]]$/.test(l) ? teamOf(l) : null, list = (lines[i + 1] || '').split(/[、,]/).map(s => s.replace(/\s+/g, '')).filter(Boolean);
    if (t && names.has(t) && list.length >= 3 && list.every(s => s.length <= 8)) teams[t] = list;
  });
  return { days: Object.fromEntries([...days].sort(([a], [b]) => a.localeCompare(b))), teams };
}

const norm = s => String(s || '').normalize('NFKC').replace(/\s+/g, '');
/** その日の公演を、後の案内で補う。書いていない所は前の物を残す */
function mergeDay(old, next) {
  if (!old) return next;
  const slots = x => x.map(s => s.slot ?? '').join('|');
  if (slots(old) === slots(next)) return next.map((s, i) => ({ ...old[i], ...s }));
  return next.some(s => s.slot) && next.length >= old.length ? next : old; // 昼夜に分かれた方が詳しい
}

/** 前に集めた物に、今回の案内（古い順）を合わせる。docs = [{ live, url, day, days, teams }] */
export function mergeShows(before, docs) {
  const out = before.map(x => ({ ...x, days: { ...x.days } }));
  for (const f of [...docs].sort((a, b) => a.day.localeCompare(b.day))) {
    if (!Object.keys(f.days).length) continue;
    let e = out.find(x => x.live.artist === f.live.artist && (x.live.officialId === f.live.officialId || (norm(x.live.name) === norm(f.live.name) && x.live.dateStart <= f.live.dateEnd && f.live.dateStart <= x.live.dateEnd)));
    if (!e) out.push(e = { live: f.live, url: f.url, day: f.day, days: {}, teams: {} });
    e.live = f.live;
    for (const [d, s] of Object.entries(f.days)) e.days[d] = mergeDay(e.days[d], s);
    if (Object.keys(f.teams).length) e.teams = { ...e.teams, ...f.teams };
    if (f.day >= e.day) Object.assign(e, { url: f.url, day: f.day });
    e.days = Object.fromEntries(Object.entries(e.days).sort(([a], [b]) => a.localeCompare(b)));
  }
  return JSON.parse(JSON.stringify(out)).sort((a, b) => a.live.dateStart.localeCompare(b.live.dateStart) || a.live.name.localeCompare(b.live.name));
}
