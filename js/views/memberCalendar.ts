// ============================================
// 推しメンの予定 — 出る公演・出演・ブログを1つのカレンダーで見る（メンバーのタブの中）
//
//   マスは狭いので、公演は calendarShows の札、出演は種類の印、ブログは鉛筆だけを出す。
//   題名と時刻は、押した日の一覧（カレンダーの下）に全部書く。
//   自分たちの参戦はチケットの印で、公演の行の下に別に出す（メンバーの出演とは混ぜない）。
// ============================================
import { getDatesForLive, getDayAttendanceStatus, getFavoriteMemberId, getLives, getMembers, getOfficialLink } from '../store.js';
import { fetchOfficialMembers, getOfficialMemberSync } from '../officialMembers.js';
import { slotNote } from '../daySlots.js';
import { calendarShows, loadShows, showsOn, type CalendarShows, type Show as Slot } from '../calendarShows.js';
import { bindGlassPick, glassPickHtml, type Pick } from '../components/GlassMenu.js';
import { monthSwipe, showPane } from '../components/MonthSwipe.js';
import { bindMonthPick, monthButtonHtml } from '../components/MonthPick.js';
import { isJapaneseHoliday, shortLiveName } from '../utils.js';
import type { Live, Member } from '../types.js';
import {
  ARTIST, KINDS, timeOf, blogUrl, castOf, forget, isOut, loadIndex, loadLives, loadPerson, judged, newsUrl, outPlans, plainName, planUrl, sameShow, unlisted, withWeekly,
  type BlogPost, type CalendarIndex, type CalendarPerson, type Cast, type Plan, type PersonCalendar,
} from '../memberCalendar.js';

/** live … 出る公演、out … この人の出ないグループの公演（初めは切ってある） */
type Filter = 'live' | 'media' | 'blog' | 'out';
const KEY = 'livetracker_member_calendar';
/** all … 「グループ」（この人の出ない公演）を入れてある */
const saved: { key?: string; off?: Filter[]; all?: boolean } = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* 覚えられなくても使える */ } };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const pad = (n: number) => String(n).padStart(2, '0');
const WD = '日月火水木金土';
const svg = (body: string, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON: Record<string, string> = {
  live: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  tv: '<rect x="2" y="7" width="20" height="14" rx="2.5"/><path d="M17 2l-5 5-5-5"/>',
  radio: '<path d="M12 2a3.2 3.2 0 0 0-3.2 3.2v6.1a3.2 3.2 0 0 0 6.4 0V5.2A3.2 3.2 0 0 0 12 2z"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>',
  web: '<rect x="2" y="4" width="20" height="16" rx="3.5"/><path d="M10 8.800v6.400l5.2-3.200z"/>',
  book: '<path d="M12 6.500C10 4.7 7 4 3 4v14.500c4 0 7 .7 9 2.5 2-1.8 5-2.5 9-2.500V4c-4 0-7 .7-9 2.500zM12 6.500V21"/>',
  stage: '<path d="M4 4c5 2 11 2 16 0v8a8 8 0 0 1-16 0z"/><path d="M8.5 10h1.500M14 10h1.500M9 14.500c2 1.5 4 1.5 6 0"/>',
  event: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  movie: '<rect x="2" y="3" width="20" height="18" rx="2.5"/><path d="M7 3v18M17 3v18M2 12h20M2 7.5h5M2 16.5h5M17 7.5h5M17 16.5h5"/>',
  other: '<path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.200L12 17.1 6.4 20.200l1.2-6.200L3 9.600l6.3-.800z"/>',
  blog: '<path d="M12 20h9"/><path d="M16.5 3.500a2.1 2.1 0 0 1 3 3L7.5 18.500l-4 1 1-4z"/>',
  out: '<circle cx="9" cy="7.5" r="3.800"/><path d="M2 20.500c0-3.900 3-6.500 7-6.500s7 2.600 7 6.500M16 4a3.800 3.800 0 0 1 0 7M18.500 14.500c2.200.900 3.500 3 3.500 6"/>',
  ticket: '<path d="M3 8.500V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v2.500a3.5 3.5 0 0 0 0 7V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2.500a3.5 3.5 0 0 0 0-7z"/><path d="M14 5v2.500M14 11v2M14 16.500V19"/>',
};
const CHEVRON = svg('<path d="M9 6l6 6-6 6"/>', 14);

let month = '';            // 見ている月 YYYY-MM
let picked = '';           // 押した日 YYYY-MM-DD
let drawing = 0;           // 読んでいる間に人や画面が変わったら、古い方は描かない

interface Show { live: Live; cast: Exclude<Cast, { state: 'no' }> }
/** この人の出ない公演と、期別の番組。登録してある物は live、公式の予定だけにある物は plan */
type Out = { live: Live; only?: (s: Slot) => boolean; plan?: undefined } | { plan: Plan; live?: undefined };
/** 公演ではなく、期別のテレビ番組（マスには名前ではなく印を出す） */
const isShow = (o: Out) => !!o.plan && o.plan.k !== 'live';
interface Day { shows: Show[]; lives: Plan[]; outs: Out[]; media: Plan[]; blog: BlogPost[] }

const nowJst = () => new Date(Date.now() + 9 * 3600_000).toISOString();
const label = (ym: string) => `${+ym.slice(0, 4)}年${+ym.slice(5)}月`;
const shift = (ym: string, by: number) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1 + by, 1)); return d.toISOString().slice(0, 7); };

/** 最初に見せる人: 前に選んだ人 → 自分の推しメン → 誰かの推しメン → 一覧の先頭 */
function firstPerson(index: CalendarIndex): { person: CalendarPerson | undefined; oshi: CalendarPerson[] } {
  const fav = getFavoriteMemberId();
  const order = [...getMembers()].sort((a, b) => Number(b.id === fav) - Number(a.id === fav));
  const oshi = [...new Set(order.flatMap(m => {
    const link = getOfficialLink(m.id), name = plainName(getOfficialMemberSync(link?.officialCode, link?.officialGroup)?.name);
    return index.members.filter(p => name && p.group === link?.officialGroup && plainName(p.name) === name);
  }))];
  return { person: index.members.find(p => p.key === saved.key) ?? oshi[0] ?? index.members[0], oshi };
}

export async function renderMemberCalendar(box: HTMLElement): Promise<void> {
  const me = ++drawing;
  if (!box.firstElementChild) box.innerHTML = '<p class="mc-note">読み込んでいます</p>';
  const [index, , official] = await Promise.all([loadIndex(), loadShows(), fetchOfficialMembers().catch(() => null)]);
  if (official) faces = new Map(official.members.filter(m => m.imgUrl).map(m => [`${m.group}${plainName(m.name)}`, m.imgUrl!]));
  if (me !== drawing || !box.isConnected) return;
  const { person, oshi } = index ? firstPerson(index) : { person: undefined, oshi: [] };
  const [data, group] = person ? await Promise.all([loadPerson(person.key), loadLives(person.group)]) : [null, null];
  if (me !== drawing || !box.isConnected) return;
  if (!index || !person || !data) {
    box.innerHTML = '<div class="card empty-state"><p class="empty-state-text">予定を読み込めませんでした</p><button type="button" class="btn btn-secondary" id="mc-again">もう一度読む</button></div>';
    box.querySelector('#mc-again')?.addEventListener('click', () => { forget(); void renderMemberCalendar(box); });
    return;
  }
  if (!month) month = nowJst().slice(0, 7);
  draw(box, index, person, oshi, withWeekly(person, data, group?.shows), group?.plans ?? []);
}

/** 1か月分を、日ごとに分ける */
function daysOf(ym: string, person: CalendarPerson, data: PersonCalendar, lives: Plan[], mine: Live[], cal: CalendarShows): Map<string, Day> {
  const days = new Map<string, Day>();
  const at = (d: string) => { if (!days.has(d)) days.set(d, { shows: [], lives: [], outs: [], media: [], blog: [] }); return days.get(d)!; };
  const filled = new Map<string, Live[]>();
  for (const live of mine) for (const { dateStr } of getDatesForLive(live)) if (dateStr.startsWith(ym)) filled.set(dateStr, [...(filled.get(dateStr) ?? []), live]);
  // 長いツアーの、公演の無い日は cal.on が外す
  for (const [ds, list] of filled) for (const live of cal.on(ds, list)) {
    const cast = castOf(person, live, ds, lives, data.off);
    if (cast.state !== 'no') at(ds).shows.push({ live, cast });
    if (cast.state === 'no') { if (isOut(live, ds, lives)) at(ds).outs.push({ live }); }
    // 同じ日に、この人の出ない回（ほかのチームの昼・夜）もある
    else if (cast.state === 'yes' && cast.only) { const only = cast.only; if (showsOn(live, ds).some(s => !only(s))) at(ds).outs.push({ live, only: s => !only(s) }); }
  }
  for (const p of data.plans) {
    if (!p.d.startsWith(ym)) continue;
    if (p.k !== 'live') at(p.d).media.push(p);
    // 登録していない公演は、公式の予定から出す。名前のある物は、同じ日に別の公演が登録してあっても出す
    else if (!p.all) { if (!(filled.get(p.d) ?? []).some(l => sameShow(l, p))) at(p.d).lives.push(p); }
    else if (!filled.has(p.d)) { const x = judged(person, p, data.off); if (x) at(p.d).lives.push(x); }
  }
  for (const p of unlisted(person, lives, data.off)) if (p.d.startsWith(ym) && !filled.has(p.d)) at(p.d).lives.push(p);
  for (const p of outPlans(person, lives, data.off)) if (p.d.startsWith(ym) && !(p.m?.length ? (filled.get(p.d) ?? []).some(l => sameShow(l, p)) : filled.has(p.d))) at(p.d).outs.push({ plan: p });
  for (const p of data.others ?? []) if (p.d.startsWith(ym)) at(p.d).outs.push({ plan: p });
  for (const b of data.blog) if (b[1].startsWith(ym)) at(b[1].slice(0, 10)).blog.push(b);
  return days;
}

/** 登録の無い公演の札。長い名前は入りきらないので「ライブ」とだけ書き、名前は下の一覧に出す */
const asLive = (p: Plan, person: CalendarPerson, name = p.t.replace(/[「」]/g, '').length > 10 ? 'ライブ' : p.t.replace(/[「」]/g, '')) => ({ id: `plan-${p.id}`, name, artist: ARTIST[person.group], eventType: 'live', dateStart: p.d, dateEnd: p.d, venue: null, startTime: p.s, icon: 'svg:mic' }) as unknown as Live;

/** 出ない公演の札は、短くした公演名を書く。「福岡公演」などは下の一覧に出す */
const asOut = (p: Plan, person: CalendarPerson) => asLive(p, person, p.t.normalize('NFKC').replace(/[「」『』]/g, '').replace(/^(\d期生[^\s]*ツアー)\d*\s*前夜祭.*$/, '前夜祭').replace(/(ツアー\d*)[\s!].*$/, '$1').replace(/乃木坂(?=スター誕生)/, ''));

/** その日の公演に行く（行くつもりの）自分たち */
const goers = (d: Day, ds: string): Member[] => getMembers().filter(m => [...d.shows, ...d.outs].some(x => x.live && ['going', 'planned'].includes(getDayAttendanceStatus(x.live.id, ds, m.id))));

/** 1か月分のマスと、その月の数。at … 選ぶ日（別の月の日なら、その月で最初に見せる日を選ぶ） */
function monthView(ym: string, at: string, person: CalendarPerson, data: PersonCalendar, lives: Plan[], mine: Live[], off: Set<Filter>, today: string) {
  const [year, mon] = [+ym.slice(0, 4), +ym.slice(5) - 1];
  const days = daysOf(ym, person, data, lives, mine, calendarShows(mine, year, mon));
  // 帯は、この人の出る日どうしだけをつなぐ
  const cal = calendarShows(mine, year, mon, [], (l, ds) => ['no', 'off'].includes(castOf(person, l, ds, lives, data.off).state));
  // 出ない公演は帯でつながず、1日ずつ小さく書く
  const alone = calendarShows([], year, mon);
  const count = (f: (d: Day) => number) => [...days.values()].reduce((n, d) => n + f(d), 0);
  const counts: Record<Filter, number> = { live: count(d => d.shows.filter(s => s.cast.state !== 'off').length + d.lives.filter(p => p.news === undefined).length), media: count(d => d.media.length), blog: count(d => d.blog.length), out: count(d => d.outs.length) };
  const seen = new Map<string, Day>();
  for (const [ds, d] of days) {
    const v = { shows: off.has('live') ? [] : d.shows, lives: off.has('live') ? [] : d.lives, outs: off.has('out') ? [] : d.outs, media: off.has('media') ? [] : d.media, blog: off.has('blog') ? [] : d.blog };
    if (v.shows.length + v.lives.length + v.outs.length + v.media.length + v.blog.length) seen.set(ds, v);
  }
  if (!at.startsWith(ym)) {
    const list = [...seen.keys()].sort();
    at = today.startsWith(ym) ? (seen.has(today) ? today : list.find(d => d > today) ?? today) : list[0] ?? '';
  }

  const start = new Date(year, mon, 1).getDay(), length = new Date(year, mon + 1, 0).getDate();
  let cells = '<div class="cal-day cal-day-empty"></div>'.repeat(start), faint = false, going = false, outs = false, shows = false;
  for (let n = 1; n <= length; n++) {
    const ds = `${ym}-${pad(n)}`, d = seen.get(ds), dow = (start + n - 1) % 7, past = ds < today;
    const us = d ? goers(d, ds) : [];
    going ||= us.length > 0;
    const slots = (d?.shows ?? []).map(s => { const st = s.cast.state; faint ||= st === 'group';
      return `<div class="${st === 'yes' ? '' : `mc-faint${st === 'off' ? ' is-off' : ''}`}">${st === 'off' ? cal.event({ id: s.live.id, name: '休演', artist: '', dateStart: ds, dateEnd: ds } as unknown as Live, ds, { past, click: false }) : cal.event(s.live, ds, { past, click: false, only: s.cast.state === 'yes' ? s.cast.only : undefined })}</div>`; }).join('')
      + (d?.lives ?? []).map(p => { const gone = p.news !== undefined, dim = !!p.all && !p.sure; faint ||= dim && !gone; return `<div class="${dim ? `mc-faint${gone ? ' is-off' : ''}` : ''}">${cal.event(gone ? asLive(p, person, '休演') : asLive(p, person), ds, { past, click: false })}</div>`; }).join('')
      + (d?.outs ?? []).filter(o => !isShow(o)).map(o => { outs = true; return `<div class="mc-out">${alone.event(o.live ?? asOut(o.plan!, person), ds, { past, click: false, only: o.live && o.only, note: '出ない' })}</div>`; }).join('');
    const kinds = [...new Set((d?.media ?? []).map(p => p.k))];
    // ほかのメンバーの番組は、出演と同じ印を灰色で
    const gray = [...new Set((d?.outs ?? []).filter(isShow).map(o => o.plan!.k))];
    shows ||= gray.length > 0;
    const marks = [...kinds.slice(0, 3).map(k => `<i class="mc-mark">${svg(ICON[k] ?? ICON.other!, 13)}</i>`), kinds.length > 3 ? '<i class="mc-mark">…</i>' : '', ...gray.map(k => `<i class="mc-mark is-out">${svg(ICON[k] ?? ICON.other!, 13)}</i>`), d?.blog.length ? `<i class="mc-mark is-blog">${svg(ICON.blog!, 13)}</i>` : ''].join('');
    const say = d ? [...d.shows.map(s => s.live.name), ...d.lives.map(p => p.t), ...d.outs.map(o => `${o.live?.name ?? o.plan!.t}（出ない）`), d.media.length ? `出演${d.media.length}件` : '', d.blog.length ? `ブログ${d.blog.length}件` : '', us.length ? '自分たちの参戦あり' : ''].filter(Boolean).join('、') : '予定なし';
    cells += `<div role="button" tabindex="0" class="cal-day mc-day${ds === today ? ' cal-day-today' : ''}${ds === at ? ' is-picked' : ''}" data-day="${ds}" aria-label="${n}日 ${esc(say)}" aria-pressed="${ds === at}">
      <span class="cal-day-num${isJapaneseHoliday(ds) || dow === 0 ? ' weekend' : dow === 6 ? ' saturday' : ''}">${n}${us.length ? `<i class="mc-us" style="color:${esc(us[0]!.color)}">${svg(ICON.ticket!, 12)}</i>` : ''}</span>
      ${slots}${marks ? `<span class="mc-marks">${marks}</span>` : ''}</div>`;
  }
  return { seen, counts, at, faint, going, outs: [outs && 'ライブ', shows && '番組'].filter(Boolean).join('・'), html: `<div class="cal-grid">${cells}</div>` };
}

/** keep … 払って移った時の、もう画面にある月。マスは作り直さず、これを使う */
function draw(box: HTMLElement, index: CalendarIndex, person: CalendarPerson, oshi: CalendarPerson[], data: PersonCalendar, lives: Plan[], keep?: HTMLElement): void {
  const today = nowJst().slice(0, 10), off = new Set<Filter>([...(saved.off ?? []), ...(saved.all ? [] : ['out' as const])]);
  const mine = getLives().filter(l => l.eventType !== 'tour' && (l.artist || '').trim() === ARTIST[person.group]);
  const view = (ym: string, at = '') => monthView(ym, at, person, data, lives, mine, off, today);
  const { seen, counts, at, faint, going, outs, html } = view(month, picked), shown = month;
  picked = at;

  // ── 選ぶ所 ──
  const face = faces.get(`${person.group}${plainName(person.name)}`);
  const who: Pick = {
    id: 'mc-person', label: 'メンバー', allLabel: '', selected: [person.key],
    options: [...oshi.map(p => ({ p, group: '推しメン' })), ...index.members.filter(p => !oshi.includes(p)).map(p => ({ p, group: ARTIST[p.group]! }))]
      .map(({ p, group }) => ({ value: p.key, label: plainName(p.name), group })),
    onChange: ([key]) => { if (!key) return; saved.key = key; save(); picked = ''; void renderMemberCalendar(box); },
  };
  const first = [data.blog.at(-1)?.[1].slice(0, 7), data.plans[0]?.d.slice(0, 7)].filter(Boolean).sort()[0] ?? month;
  const last = [shift(today.slice(0, 7), 2), ...data.plans.map(p => p.d.slice(0, 7)), ...mine.filter(l => (l.dateEnd || '') < shift(today.slice(0, 7), 13)).map(l => (l.dateEnd || '').slice(0, 7))].sort().at(-1)!;
  const posts = new Map<string, number>();
  for (const b of data.blog) posts.set(b[1].slice(0, 7), (posts.get(b[1].slice(0, 7)) ?? 0) + 1);
  const months: string[] = [];
  for (let m = last; m >= first && months.length < 200; m = shift(m, -1)) months.push(m);
  if (!months.includes(month)) months.push(month);
  const when: Pick = {
    id: 'mc-month', label: '月', allLabel: '', selected: [month],
    options: months.sort().reverse().map(m => ({ value: m, label: label(m), note: posts.has(m) ? `ブログ ${posts.get(m)}` : '' })),
    onChange: ([m]) => { if (m) go(m); },
  };
  const go = (m: string) => { month = m; picked = ''; draw(box, index, person, oshi, data, lives); };
  const chip = (f: Filter, name: string, icon: string) => `<button type="button" class="history-chip mc-chip is-${f}${off.has(f) ? '' : ' history-chip-active'}" data-member data-mc="${f}" aria-pressed="${!off.has(f)}">${svg(icon, 14)}${name} <span class="filter-count">${counts[f]}</span></button>`;

  const read = index.months[person.group] ?? [];
  const gap = read.length && month < read[0]! ? `出演の予定を集めたのは${label(read[0]!)}からです。この月は、公演とブログだけが出ます。`
    : read.length && month > read.at(-1)! ? 'この月の出演の予定は、まだ読み込んでいません。' : '';
  const old = person.full && data.blog.length ? `ブログは${label(data.blog.at(-1)![1].slice(0, 7))}の最初の記事から${data.blog.length}件あります。` : person.full ? '' : 'この人の過去のブログは、まだ集めている途中です。';
  const stamp = new Date(Date.parse(index.updatedAt) + 9 * 3600_000).toISOString();

  box.innerHTML = `
    <div class="mc-head">${face ? `<img class="mc-face" src="${esc(face)}" alt="" referrerpolicy="no-referrer" />` : ''}<div class="glass-picks">${glassPickHtml(who)}${glassPickHtml(when)}</div></div>
    <div class="history-filter mc-filter">${chip('live', 'ライブ', ICON.live!)}${chip('media', '出演', ICON.tv!)}${chip('blog', 'ブログ', ICON.blog!)}${chip('out', 'グループ', ICON.out!)}</div>
    <div class="card mc-card">
      <div class="cal-nav"><button type="button" class="cal-nav-btn" id="mc-prev" aria-label="前の月"${month <= first ? ' disabled' : ''}>‹</button>${monthButtonHtml('mc-label', label(month))}<button type="button" class="cal-nav-btn" id="mc-next" aria-label="次の月"${month >= last ? ' disabled' : ''}>›</button></div>
      <div class="cal-weekdays">${[...WD].map((w, i) => `<div class="cal-wd${i === 0 ? ' weekend' : i === 6 ? ' saturday' : ''}">${w}</div>`).join('')}</div>
      <div class="cal-swipe"><div class="cal-pane">${html}</div></div>
      ${faint || going || outs ? `<p class="mc-key">${going ? `<span><i class="mc-us">${svg(ICON.ticket!, 13)}</i>自分たちが行く日</span>` : ''}${faint ? '<span><i class="mc-dim">薄い字</i>出るかどうか確かめられない公演</span>' : ''}${outs ? `<span><i class="mc-gray">灰色</i>ほかのメンバーの${outs}</span>` : ''}</p>` : ''}
    </div>
    <div class="card mc-list" id="mc-list">${dayHtml(person, picked, seen.get(picked), today)}</div>
    <p class="mc-note">${[gap, old, `公式サイトの一覧を${+stamp.slice(5, 7)}/${+stamp.slice(8, 10)} ${stamp.slice(11, 16)}に読みました。`].filter(Boolean).join('<br>')}</p>`;

  bindGlassPick(who);
  bindGlassPick(when);
  const cells = box.querySelector<HTMLElement>('.cal-swipe')!;
  if (keep) cells.firstElementChild!.replaceWith(keep);
  const mark = () => cells.querySelectorAll<HTMLElement>('.mc-day').forEach(x => { const on = x.dataset.day === picked; x.classList.toggle('is-picked', on); x.setAttribute('aria-pressed', String(on)); });
  if (keep) mark();
  const swipe = monthSwipe(cells, {
    pane: by => view(shift(month, by)).html,
    can: by => { const m = shift(month, by); return by < 0 ? m >= first : m <= last; },
    set: by => { month = shift(month, by); picked = ''; box.querySelector('.cal-month-label')!.textContent = label(month); },
    done: pane => draw(box, index, person, oshi, data, lives, pane),
  });
  box.querySelector('#mc-prev')?.addEventListener('click', () => swipe.move(-1));
  box.querySelector('#mc-next')?.addEventListener('click', () => swipe.move(1));
  bindMonthPick('mc-label', { value: () => month, range: () => ({ first, last }), onPick: ym => { go(ym); showPane(box); } });
  box.querySelectorAll<HTMLElement>('[data-mc]').forEach(b => b.addEventListener('click', () => {
    const f = b.dataset.mc as Filter;
    if (f === 'out') saved.all = off.has(f);
    else { if (off.has(f)) off.delete(f); else off.add(f); saved.off = [...off].filter(x => x !== 'out'); }
    save();
    draw(box, index, person, oshi, data, lives);
  }));
  const pick = (b: HTMLElement) => {
    picked = b.dataset.day!;
    // 払った月が収まる前に押された。その月で描き直す
    if (month !== shown) { draw(box, index, person, oshi, data, lives); return; }
    mark();
    const list = box.querySelector<HTMLElement>('#mc-list')!;
    list.innerHTML = dayHtml(person, picked, seen.get(picked), today);
    if (list.getBoundingClientRect().top > window.innerHeight - 180) list.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const dayOf = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('.mc-day');
  cells.addEventListener('click', e => { const b = dayOf(e); if (b) pick(b); });
  cells.addEventListener('keydown', e => { const b = dayOf(e); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(b); } });
}

/** 顔写真は、今のメンバー一覧にある公式の写真の場所をそのまま使う */
let faces = new Map<string, string>();

// ── 押した日の一覧 ──
const nice = (s: string | null | undefined) => esc((s || '').normalize('NFKC'));
const WHY = { yes: '公式に出演者として名前があります', group: '出るかどうかは、公式の予定ではわかりません', off: '休演が発表されています' };
const row = (icon: string, cls: string, title: string, sub: string, href: string) =>
  `<a class="seat-row mc-row ${cls}" href="${esc(href)}" target="_blank" rel="noopener noreferrer"><span class="seat-row-icon">${svg(icon, 19)}</span><span><b>${title}</b><small>${sub}</small></span>${CHEVRON}</a>`;

function dayHtml(person: CalendarPerson, ds: string, d: Day | undefined, today: string): string {
  if (!ds) return '<p class="mc-none">この月に出ている予定はありません</p>';
  const head = `<h3 class="mc-date">${+ds.slice(5, 7)}月${+ds.slice(8)}日(${WD[new Date(`${ds}T00:00:00`).getDay()]})${ds === today ? '<small>今日</small>' : ''}</h3>`;
  if (!d) return `${head}<p class="mc-none">この日の予定はありません</p>`;
  const usHtml = (l: Live) => {
    const list = getMembers().flatMap(m => { const s = getDayAttendanceStatus(l.id, ds, m.id); return s === 'going' || s === 'planned' ? [`${esc(m.nickname || m.name)}${[slotNote(l, ds, m.id), s === 'planned' ? '予定' : ''].filter(Boolean).map((x, i, a) => `${i ? '・' : '（'}${esc(x)}${i === a.length - 1 ? '）' : ''}`).join('')}`] : []; });
    return list.length ? `<span class="mc-us-line">${svg(ICON.ticket!, 14)}自分たちの参戦: ${list.join('、')}</span>` : '';
  };
  const shows = d.shows.map(({ live, cast }) => {
    const only = cast.state === 'yes' ? cast.only : undefined, list = showsOn(live, ds).filter(only ?? (() => true));
    const lines = only ? list.map(s => [s.slot && `${s.slot}公演`, s.team, s.start && `開演 ${s.start}`].filter(Boolean).map(esc).join('　')).join('<br>') : list.map(s => s.start ? `開演 ${esc(s.start)}` : '').filter(Boolean).join('、');
    const place = live.venue || list.find(s => s.venue)?.venue || '';
    return `<button type="button" class="seat-row mc-row is-live${cast.state === 'yes' ? '' : ' is-group'}" onclick="window.showLiveDetailsModal('${esc(live.id)}','${ds}')"><span class="seat-row-icon">${svg(ICON.live!, 19)}</span><span><b>${nice(shortLiveName(live.name, live.artist))}</b><small>${[lines, nice(place)].filter(Boolean).join('<br>')}</small><small class="mc-why is-${cast.state}">${cast.state === 'off' ? WHY.off : cast.why ?? WHY[cast.state]}</small>${usHtml(live)}</span>${CHEVRON}</button>${cast.state === 'off' && cast.news ? row(ICON.other!, 'is-group', '休演の案内を開く', '公式サイトのニュース', newsUrl(cast.news)) : ''}`;
  }).join('');
  const outs = d.outs.map(o => {
    const why = `<small class="mc-why">ほかのメンバーのライブ</small>`;
    if (isShow(o)) return row(ICON[o.plan!.k] ?? ICON.other!, 'is-out', esc(o.plan!.t), [timeOf(o.plan!), KINDS[o.plan!.k] ?? '', 'ほかのメンバーの番組'].filter(Boolean).map(esc).join('　'), planUrl(person.group, o.plan!));
    if (!o.live) return row(ICON.live!, 'is-live is-out', esc(o.plan!.t), [timeOf(o.plan!), why].filter(Boolean).join('　'), planUrl(person.group, o.plan!));
    const live = o.live, list = showsOn(live, ds).filter(o.only ?? (() => true)), place = live.venue || list.find(s => s.venue)?.venue || '';
    const lines = list.map(s => [s.slot && `${s.slot}公演`, s.team, s.start && `開演 ${s.start}`].filter(Boolean).map(esc).join('　')).filter(Boolean).join('<br>');
    return `<button type="button" class="seat-row mc-row is-live is-out" onclick="window.showLiveDetailsModal('${esc(live.id)}','${ds}')"><span class="seat-row-icon">${svg(ICON.live!, 19)}</span><span><b>${nice(shortLiveName(live.name, live.artist))}</b><small>${[lines, nice(place)].filter(Boolean).join('<br>')}</small>${why}${o.only ? '' : usHtml(live)}</span>${CHEVRON}</button>`;
  }).join('');
  return head + '<div class="seat-list">' + shows
    + d.lives.map(p => row(ICON.live!, `is-live${p.all && !p.sure ? ' is-group' : ''}`, esc(p.t), [timeOf(p), p.news !== undefined ? WHY.off : p.why ?? WHY[p.all ? 'group' : 'yes']].filter(Boolean).join('　'), p.news ? newsUrl(p.news) : planUrl(person.group, p))).join('') + outs
    + d.media.map(p => row(ICON[p.k] ?? ICON.other!, '', esc(p.t), [timeOf(p), KINDS[p.k] ?? p.c, p.all ? 'グループの予定' : '', p.why ?? ''].filter(Boolean).map(esc).join('　'), planUrl(person.group, p))).join('')
    + d.blog.map(b => row(ICON.blog!, 'is-blog', esc(b[2] || '題名の無い記事'), `${b[1].length > 10 ? `${b[1].slice(11)}　` : ''}ブログ`, blogUrl(person.group, b[0]))).join('') + '</div>';
}
