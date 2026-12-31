// ============================================
// calendarShows — カレンダーの1マスで「どの公演か」がわかるようにする
//
//   マスは iPhone で幅 50px ほどしかない。公演名をそのまま入れると、どの日も同じ頭の数文字で切れるので、
//   日ごとに違う所だけを出す: チーム → 場所（ツアー）→ 短くした公演名。その下に昼・夜と開演。
//   省いた公演名と会場は、カレンダーの下の一覧（caption）に全部書く。
//   続く日は1本の帯でつなぎ、帯の頭にライブの画像か印と、名前を置く。
//
//   チーム・昼夜は official-shows.json（公式の案内から GitHub Actions が集める）を見せる時に重ねるだけ。
//   保存してある公演・参戦の記録・席には何も書かない。読めない公演は、登録してある名前と時刻だけで出す。
// ============================================
import { getDayAttendanceStatus, getDatesForLive, getLives, getMembers, getOfficialLink, getOfficialLinks } from './store.js';
import { fetchOfficialMembers, getOfficialMemberSync } from './officialMembers.js';
import { fetchOfficialLives } from './officialLives.js';
import { shortLiveName } from './utils.js';
import { liveIconId, liveIconSvg } from './liveIcons.js';
import { extractPrefecture } from './views/lives.js';
import type { Live, Member } from './types.js';

export interface Show { slot?: string; team?: string; open?: string; start?: string; area?: string; venue?: string }
interface Entry { live: { officialId: string | null; artist: string; name: string; dateStart: string; dateEnd: string }; url: string; day: string; days: Record<string, Show[]>; teams: Record<string, string[]> }

const FILE = './official-shows.json';
const KEY = 'livetracker_official_shows';
export const SHOWS_CHANGED = 'livetracker:shows-changed';

let entries: Entry[] | null = null;
const known = (): Entry[] => (entries ??= (() => { try { return (JSON.parse(localStorage.getItem(KEY) || '[]') as Entry[]) || []; } catch { return []; } })());

/** 公式の一覧にあるツアーの画像（アドレスだけ）。ツアーの公演の一部だけ画像が無い時に使う */
interface TourLogo { id: string; name: string; artist: string; start: string; end: string; img: string }
const LOGO_KEY = 'livetracker_tour_logos';
let logos: TourLogo[] | null = null;
const tourLogos = (): TourLogo[] => (logos ??= (() => { try { return (JSON.parse(localStorage.getItem(LOGO_KEY) || '[]') as TourLogo[]) || []; } catch { return []; } })());

let readAt = 0;
/** 公式の公演の中身を読む。読めなければ、前に読んだ物を使う */
export async function loadShows(): Promise<void> {
  if (Date.now() - readAt < 30 * 60_000) return;
  readAt = Date.now();
  const before = JSON.stringify([known(), tourLogos()]);
  try {
    const res = await fetch(`${FILE}?v=${Date.now()}`);
    if (res.ok) {
      entries = ((await res.json()) as { lives?: Entry[] }).lives ?? [];
      localStorage.setItem(KEY, JSON.stringify(entries));
    }
  } catch { readAt = 0; }
  try {
    logos = (await fetchOfficialLives()).lives.filter(l => l.eventType === 'tour' && usableImg(l.iconImg))
      .map(l => ({ id: l.officialId, name: nameKey(l.name), artist: l.artist, start: day(l.dateStart), end: day(l.dateEnd || l.dateStart), img: l.iconImg! }));
    localStorage.setItem(LOGO_KEY, JSON.stringify(logos));
  } catch { /* 前に読んだ物を使う */ }
  // 推しメンの出る日を出すのに、公式のメンバー名が要る
  const names = getOfficialLinks().length > 0 && await fetchOfficialMembers().then(() => true, () => false);
  if (names || JSON.stringify([known(), tourLogos()]) !== before) window.dispatchEvent(new CustomEvent(SHOWS_CHANGED));
}

// ---------- 公演との結び付け ----------

const day = (s?: string | null) => (s || '').slice(0, 10);
const startOf = (l: Live) => day(l.dateStart || l.date);
const endOf = (l: Live) => day(l.dateEnd || l.dateStart || l.date);
const nameKey = (s?: string | null) => (s || '').normalize('NFKC').toLowerCase().replace(/乃木坂46|櫻坂46|\(仮\)|[\s「」『』"'!~\-_:・.,&]/g, '');

export function entryOf(live: Live): Entry | null {
  const n = nameKey(live.name), s = startOf(live), e = endOf(live);
  return known().find(x => (!live.artist || live.artist.trim() === x.live.artist) && s <= x.live.dateEnd && x.live.dateStart <= e
    && ((!!live.officialId && live.officialId === x.live.officialId) || nameKey(x.live.name) === n)) ?? null;
}

/** その日の公演。登録してある時刻を優先し、チームと昼夜は公式の案内から */
export function showsOn(live: Live, ds: string): Show[] {
  const official = entryOf(live)?.days[ds] ?? [];
  const mine = (live.dayTimes || []).filter(t => t.date === ds && (t.startTime || t.openTime || t.slot)).map((t, i, all): Show => ({ ...(all.length > 1 ? { slot: t.slot || '昼夜'[i] } : {}), open: t.openTime, start: t.startTime }));
  if (!mine.length && startOf(live) === endOf(live) && (live.startTime || live.openTime)) mine.push({ open: live.openTime ?? undefined, start: live.startTime ?? undefined });
  if (official.length > 1 || !mine.length) return official.length ? official : [{}];
  return mine.length === 1 ? [{ ...official[0], ...JSON.parse(JSON.stringify(mine[0])) }] : mine;
}

// ---------- 短い名前 ----------

const TEAM_COLORS = ['#ffa963', '#5fb8ff', '#7be0a3', '#d59bff'];
export const teamLabel = (t: string) => t.replace(/^Team /, '');
export function teamColor(e: Entry | null, team?: string): string | null {
  if (!e || !team) return null;
  const all = [...new Set(Object.values(e.days).flat().map(s => s.team).filter(Boolean))];
  return TEAM_COLORS[all.indexOf(team) % TEAM_COLORS.length] ?? null;
}

const SHORT: [RegExp, string][] = [
  [/^.*?(\d+(?:st|nd|rd|th))\s*YEAR BIRTHDAY LIVE.*$/i, '$1 バスラ'],
  [/^.*?(\d+(?:st|nd|rd|th))\s*YEAR ANNIVERSARY LIVE.*$/i, '$1 アニラ'],
  [/^.*?(\d+(?:st|nd|rd|th))\s*SG\s*アンダーライブ.*$/i, '$1 アンダラ'],
  [/^.*?(\d+(?:st|nd|rd|th))\s*Single BACKS LIVE.*$/i, '$1 BACKS'],
  [/^(\S+)\s*卒業コンサート.*$/, '$1 卒コン'],
  [/^(\S+)\s*卒業セレモニー.*$/, '$1 卒セレ'],
  [/^.*スター誕生\s*!?\s*(.*?)\s*LIVE\s*(.*)$/i, 'スタ誕 $1 $2'],
  [/^真夏の全国ツアー.*$/, '真夏ツアー'],
  [/^(\d期生).*ツアー.*$/, '$1ツアー'],
  [/^.*(?:ARENA TOUR|アリーナツアー).*$/i, 'アリーナツアー'],
];
/** 頭のアーティスト名、年、（仮）、「LIVE at 会場」を外す */
export function shortTitle(live: Live): string {
  const n = shortLiveName(live.name.normalize('NFKC'), live.artist).replace(/[「」『』]/g, ' ').replace(/\(仮\)/g, '').trim();
  for (const [re, to] of SHORT) if (re.test(n)) return n.replace(re, to).trim();
  return n.replace(/\s*(?:LIVE\s+)?(?:at|in)\s+.*$/i, '').replace(/\s*(?:20\d\d|二〇..)(?:[-~]20\d\d)?\s*$/, '').trim() || n;
}

const PREF = /(?:都|府|県)$/;
const areaOf = (l: Live) => (l.prefecture || extractPrefecture(l.venue || '')).replace(PREF, '');
const venueOf = (l: Live) => (l.venue || '').normalize('NFKC').replace(/^[^・\s]{2,3}・/, '').replace(/\(.*\)$/, '').trim();

const em = (s: string) => [...s].reduce((w, c) => w + (/[ -~]/.test(c) ? (/[MW@m]/.test(c) ? .92 : /[A-Z]/.test(c) ? .66 : /[iIl1.:!' ]/.test(c) ? .34 : .6) : 1), 0);
/** 狭いマスで折り返してよい所で分ける。1つの塊は全角5文字まで、3行まで */
function chunks(label: string): string[] {
  const parts = label.split(/\s+/).flatMap(w => em(w) <= 4.6 ? [w]
    : w.replace(/(?=ツアー|ライブ|アリーナ|ドーム|ホール|スタジアム|体育館|武道館)|(?<=[一-龠々])(?=[ァ-ヶA-Za-z])|(?<=[ァ-ヶー])(?=[一-龠])|(?<=[!-~])(?=[^!-~])/g, '\n').split('\n').flatMap(p => em(p) <= 5 || /^[!-~]+$/.test(p) ? [p] : p.match(/.{1,4}/gu) ?? [p]));
  const out: string[] = [];
  for (const p of parts.filter(Boolean)) { const last = out.at(-1); if (last && em(last + p) <= 3.6) out[out.length - 1] = `${last}${p}`; else out.push(p); }
  return out.slice(0, 3);
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const HEART = '<svg class="cal-oshi" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/></svg>';

/** 推しメンが、その公演のどのチームにいるか */
function oshiTeams(e: Entry | null, who: Member[]): { who: string; oshi: string; team: string }[] {
  if (!e) return [];
  return who.flatMap(m => {
    const link = getOfficialLink(m.id), oshi = getOfficialMemberSync(link?.officialCode, link?.officialGroup)?.name?.replace(/\s+/g, '');
    const team = oshi && Object.keys(e.teams).find(t => e.teams[t]!.includes(oshi));
    return team ? [{ who: m.nickname || m.name, oshi: oshi!, team }] : [];
  });
}

// ---------- ライブごとの印 ----------
// 画像のある公演（公式のライブ一覧に載っている物か、自分で付けた物）は、前と同じくその画像を出す。公式の画像は
// 公式のアドレスから出すだけで、写して持たない。画像が無い・読めない時は、ライブの色と短い文字のオリジナルの印。

/** 印の色。ライブの色が無い時は、名前から決める（同じライブはいつも同じ色） */
const HUES = ['#b79cff', '#ff9ec2', '#79c8ff', '#7fdcb4', '#ffc27a', '#f3a0f0', '#9fb4ff', '#ffab98'];
const topOf = (l: Live) => (l.parentId ? getLives().find(x => x.id === l.parentId) : undefined) ?? l;
export function markColor(l: Live): string {
  const t = topOf(l), c = l.color || t.color;
  if (c && /^#[0-9a-f]{6}$/i.test(c)) return c;
  let h = 7;
  for (const ch of nameKey(t.name)) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return HUES[h % HUES.length]!;
}
/** 印に入れる文字（半角3文字か全角1〜2文字） */
export function markText(l: Live): string {
  const n = shortLiveName(l.name.normalize('NFKC'), l.artist), num = /(\d+)(?:st|nd|rd|th)/i.exec(n)?.[1] ?? /(\d期)生/.exec(n)?.[1];
  if (num) return num;
  if (/卒業/.test(n)) return '卒';
  if (/真夏/.test(n)) return '夏';
  if (/感謝祭/.test(n)) return '祭';
  if (/スター誕生/.test(n)) return /SIX/i.test(n) ? 'SIX' : '誕';
  if (/ARENA TOUR|アリーナツアー/i.test(n)) return 'AT';
  return [...shortTitle(l).replace(/^[\s「『(]+/, '')][0] ?? '';
}
const usableImg = (x?: string | null) => !!x && /^(?:https:\/\/|data:image\/)/.test(x) && !/\/none\.png/.test(x);
/** そのツアーの公式の画像。自分でアイコンを選んだツアーでは使わない */
export function officialTourLogo(l: Live): string {
  const top = topOf(l);
  if ((top === l && l.eventType !== 'tour') || (top.icon && !['note', 'map-pin', 'flag'].includes(liveIconId(top.icon)))) return '';
  const n = nameKey(top.name), days = [top, ...getLives().filter(x => x.parentId === top.id)].filter(startOf);
  return tourLogos().find(x => (top.officialId === x.id || (n === x.name && (!top.artist || top.artist.trim() === x.artist)))
    && (!days.length || days.some(d => startOf(d) <= x.end && x.start <= endOf(d))))?.img ?? '';
}
/** 見せる画像。会場の物、ツアーの物、公式の一覧にあるツアーの物の順（記録は書き換えない） */
export const logoOf = (l: Live): string => [l.iconImg, topOf(l).iconImg].find(usableImg) || officialTourLogo(l);

export function markHtml(l: Live, cls = ''): string {
  const img = logoOf(l), t = markText(l), w = em(t);
  // 自分で選んだアイコンがあれば、文字の代わりに入れる
  const icon = [l.icon, topOf(l).icon].find(x => x && !['note', 'map-pin'].includes(liveIconId(x)));
  const color = esc(markColor(l));
  // 外側は星形の角を落とした形、内側に細い輪。文字は幅に合わせて大きさを変える
  return `<span class="live-mark ${cls}${img ? ' has-img' : ''}" style="--m:${color}"><svg viewBox="0 0 40 40" aria-hidden="true"><path class="m-base" d="M20 1.5c4.6 0 6.3 3 10.2 4.1S36.900 9.800 37.200 14 38.500 17.400 38.500 20s-1 3.800-1.300 6-3.100 7.300-7 8.400S24.600 38.500 20 38.500s-6.300-3-10.200-4.100-6.700-4.200-7-8.400S1.500 22.600 1.500 20s1-3.800 1.300-6 3.100-7.300 7-8.400S15.400 1.500 20 1.500z"/><circle class="m-ring" cx="20" cy="20" r="14.500"/>${icon ? '' : `<text x="20" y="20" dy=".36em" text-anchor="middle" font-size="${Math.min(21, 24 / Math.max(1, w)).toFixed(1)}">${esc(t)}</text>`}</svg>${icon ? liveIconSvg(icon, 20) : ''}${img ? `<img src="${esc(img)}" alt="" onload="window.logoLoaded(this)" onerror="this.parentNode.classList.remove('has-img');this.remove()">` : ''}</span>`;
}

// ---------- カレンダー ----------
const BAND_MAX = 11.5, BAND_MIN = 9;
/** 帯の名前を、実際の幅を測って入れる。長い順に試し、読める大きさで入る物が無ければ、画像か印だけにする */
function fitBand(el: HTMLElement): void {
  const b = el.querySelector('b'), mark = el.querySelector<HTMLElement>('.live-mark');
  if (!b || !mark || !el.clientWidth) return;
  const room = el.clientWidth - mark.offsetWidth - 5;
  b.style.fontSize = `${BAND_MAX}px`;
  for (const t of (el.dataset.names || '').split('|').filter(Boolean)) {
    b.textContent = t;
    const size = Math.min(BAND_MAX, Math.floor((room / b.getBoundingClientRect().width) * BAND_MAX * 10) / 10);
    if (size >= BAND_MIN) { b.style.fontSize = `${size}px`; return; }
  }
  b.textContent = '';
}
const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(list => list.forEach(x => fitBand(x.target as HTMLElement)));
document.fonts?.addEventListener?.('loadingdone', () => document.querySelectorAll<HTMLElement>('.cal-band-name[data-names]').forEach(fitBand));
let queued = false;
/** 描いた後で、名前のある帯を測る */
function fitSoon(): void {
  if (queued || !sized) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; document.querySelectorAll<HTMLElement>('.cal-band-name[data-names]').forEach(el => sized.observe(el)); });
}
/** 画像が読めたら、横長の物は切らずに見せる。印の幅が変わるので、名前を入れ直す */
(window as unknown as { logoLoaded(img: HTMLImageElement): void }).logoLoaded = img => {
  const mark = img.parentElement!, r = img.naturalWidth / (img.naturalHeight || 1), name = mark.closest<HTMLElement>('.cal-band-name');
  mark.classList.toggle('is-wide', r > 1.4);
  mark.style.setProperty('--r', r.toFixed(2));
  if (name) fitBand(name);
};

/** 帯。n … 続く日の数（前の日から続く日は0で、帯だけ） */
const bandOf = (live: Live, n: number, end: boolean, text: string, names: string[]) => `<span class="cal-band${n ? ' is-start' : ''}${end ? ' is-end' : ''}" style="--c:${esc(markColor(live))};--n:${Math.max(1, n)};--em:${Math.max(1, em(text)).toFixed(2)}">${n ? `<span class="cal-band-name"${text ? ` data-names="${esc([...new Set(names)].join('|'))}"` : ''}>${markHtml(live)}${text ? `<b>${esc(text)}</b>` : ''}</span>` : ''}</span>`;

export interface CalendarShows {
  /** その日に出す公演（公式に日程が全部出ている長い期間は、公演の無い日を外す。開演の早い順） */
  on(ds: string, lives: Live[]): Live[];
  /** only … その日のうち、出す回を絞る（推しメンの出る回だけなど）。note … 帯と時刻を付けず、公演名だけを書く時の、読み上げ用の一言（「出ない」など。画面には書かない） */
  event(live: Live, ds: string, o?: { past?: boolean; dots?: string; ring?: string; click?: boolean; only?: (s: Show) => boolean; note?: string }): string;
  /** 下に置く、その月の公演の一覧 */
  caption(): string;
}

/** items … カレンダーに出す公演。who … 絞り込んでいる人（その人の推しメンの出る日に印を付ける）。hide … 出さない日（帯もそこで切る） */
export function calendarShows(items: Live[], year: number, month: number, who: Member[] = [], hide?: (live: Live, ds: string) => boolean): CalendarShows {
  const all = getLives(), ym = `${year}-${String(month + 1).padStart(2, '0')}`;
  const kids = new Map<string, Live[]>();
  for (const l of all) if (l.parentId) kids.set(l.parentId, [...(kids.get(l.parentId) ?? []), l]);
  const inMonth = items.filter(l => startOf(l) && startOf(l).slice(0, 7) <= ym && endOf(l).slice(0, 7) >= ym);
  const many = new Set(inMonth.map(l => (l.artist || '').trim()).filter(Boolean)).size > 1;

  /** ツアーの中の公演なら場所。同じ都道府県に会場が2つあれば会場名 */
  const place = (l: Live, s?: Show): string => {
    if (s?.area && !l.parentId) return s.area;
    const sib = l.parentId ? kids.get(l.parentId) ?? [] : [];
    if (new Set(sib.map(venueOf).filter(Boolean)).size < 2 || !venueOf(l)) return '';
    const a = areaOf(l), twin = sib.some(x => areaOf(x) === a && venueOf(x) !== venueOf(l));
    return a && !twin ? a : venueOf(l);
  };
  const labelOf = (l: Live, s: Show) => (s.team ? teamLabel(s.team) : place(l, s) || shortTitle(l));
  /** 長い期間（アリーナツアーなど）で、公式に初日から最終日まで日程が出ている時だけ、無い日がわかる */
  const off = (l: Live, ds: string) => {
    if (hide?.(l, ds)) return true;
    const e = entryOf(l), ds0 = e ? Object.keys(e.days) : [];
    if (!e || e.days[ds] || l.eventType === 'tour' || getDatesForLive(l).length <= 7 || ds0[0] !== startOf(l) || ds0.at(-1) !== endOf(l)) return false;
    return !getMembers().some(m => ['going', 'planned'].includes(getDayAttendanceStatus(l.id, ds, m.id)));
  };
  const shift = (ds: string, n: number) => { const d = new Date(`${ds}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const covers = (l: Live, ds: string) => startOf(l) <= ds && ds <= endOf(l) && ds.startsWith(ym) && !off(l, ds);
  const sunday = (ds: string) => new Date(`${ds}T12:00:00`).getDay() === 0;
  /** 帯は、その日のいちばん上にある公演どうしだけをつなぐ（段がずれると、つながって見えないため） */
  const joined = (l: Live, ds: string): boolean => !sunday(ds) && covers(l, shift(ds, -1)) && first(ds) === l.id && first(shift(ds, -1)) === l.id;
  const tops = new Map<string, string | undefined>();
  const first = (ds: string) => { if (!tops.has(ds)) tops.set(ds, on(ds, inMonth.filter(l => l.eventType !== 'tour' && covers(l, ds)))[0]?.id); return tops.get(ds); };
  const run = (l: Live, ds: string) => { let n = 1; for (let d = shift(ds, 1); joined(l, d); d = shift(d, 1)) n++; return n; };
  const on = (ds: string, lives: Live[]) => {
    // 前の日から続く公演を上に置いて、帯が途切れないようにする
    const at = new Map(lives.map(l => [l.id, (!sunday(ds) && covers(l, shift(ds, -1)) ? '0' : '1') + (showsOn(l, ds)[0]?.start ?? '99')]));
    return lives.filter(l => !off(l, ds)).sort((a, b) => at.get(a.id)!.localeCompare(at.get(b.id)!));
  };

  return {
    on,
    event(live, ds, o = {}) {
      const e = entryOf(live), love = new Set(oshiTeams(e, who).map(x => x.team));
      const go = joined(live, ds), n = go ? 0 : run(live, ds), end = !joined(live, shift(ds, 1));
      /** 帯に名前が書いてある日は、下の枠には日ごとに違う所だけを出す */
      const named = go || n > 1;
      const shown = showsOn(live, ds).filter(o.only ?? (() => true));
      // 公演名だけの時は帯が無いので、場所ではなく公演名を書く（回を絞った時は、その日の別の札に名前がある）。同じ名前の昼と夜は1つにまとめる
      const named1 = (s: Show) => [s.team && o.only ? '' : shortTitle(live), s.team && teamLabel(s.team)].filter(Boolean).join(' ');
      const slots = (o.note ? shown.filter((s, i) => shown.findIndex(x => named1(x) === named1(s)) === i) : shown).map(s => {
        const parts = chunks(o.note ? named1(s) : named && !s.team && !place(live, s) ? '' : labelOf(live, s)), time = o.note ? '' : [s.slot, s.start].filter(Boolean).join(' ');
        if (!parts.length && !time && !many) return '';
        const color = teamColor(e, s.team) ?? markColor(live);
        // チームの名前は長さが違っても、同じ大きさの文字でそろえる
        const wide = Math.max(2, ...parts.map(em), ...(s.team ? Object.values(e?.days ?? {}).flat().map(x => (x.team ? em(teamLabel(x.team)) : 0)) : []));
        return `<span class="cal-slot" style="--c:${esc(color)};--em:${wide.toFixed(2)}">${s.team && love.has(s.team) ? HEART : ''}${many ? `<i>${esc((live.artist || '').replace(/46$/, ''))}</i>` : ''}${parts.length ? `<b>${parts.map(esc).join('<br>')}</b>` : ''}${time ? `<small>${esc(time)}</small>` : ''}</span>`;
      }).join('');
      const label = `${live.name}${shown.map(s => ` ${[s.slot && `${s.slot}公演`, s.team, s.start && `${s.start}開演`].filter(Boolean).join(' ')}`).join('、')}`;
      const top = topOf(live), name = shortLiveName(top.name.normalize('NFKC'), live.artist);
      // 長い名前が入る幅がある時だけ全部書く（1マスは全角で約4.6文字）。1日だけの時は印だけにして、名前は下の枠に書く
      const full = em(name) <= n * 4.6 - 1.9, short = shortTitle(top).replace(/\s+/g, ' '), text = n < 2 ? '' : full ? name : short;
      // 入らない時は、短い名前、番号を外した名前（番号は画像か印にある）の順に替える
      const band = o.note ? '' : bandOf(live, n, end, text, [...(full ? [name] : []), short, short.replace(/^\d+(?:st|nd|rd|th)\s*/i, '')]);
      if (text) fitSoon();
      return `<div class="cal-event cal-show${go ? '' : ' has-name'}${o.past ? ' cal-event-past' : ''}" role="button" data-live-id="${esc(live.id)}" data-day="${ds}"${o.click === false ? '' : ` onclick="window.showLiveDetailsModal('${esc(live.id)}','${ds}')"`} aria-label="${esc(o.note ? `${label} ${o.note}` : label)}" title="${esc(label)}"${o.ring ? ` data-ring style="--ring:${o.ring}"` : ''}>${band}${slots}${o.dots ? `<div class="cal-member-dots">${o.dots}</div>` : ''}</div>`;
    },
    caption() {
      const groups = new Map<string, Live[]>();
      for (const l of inMonth) { const k = l.parentId && all.some(x => x.id === l.parentId) ? l.parentId : l.id; groups.set(k, [...(groups.get(k) ?? []), l]); }
      const rows = [...groups].map(([id, list]) => {
        const top = all.find(l => l.id === id) ?? list[0]!, e = entryOf(list[0]!), love = oshiTeams(e, who);
        const lines = new Map<string, { color?: string; days: string[]; note: string }>();
        for (const l of [...list].sort((a, b) => startOf(a).localeCompare(startOf(b)))) for (const { dateStr } of getDatesForLive(l)) {
          if (!dateStr.startsWith(ym) || !on(dateStr, [l]).length) continue;
          for (const s of showsOn(l, dateStr)) {
            const k = s.team ? teamLabel(s.team) : place(l, s) || venueOf(l) || s.venue || '', d = `${+dateStr.slice(8)}${s.slot ?? ''}`;
            const x = lines.get(k) ?? { color: teamColor(e, s.team) ?? undefined, days: [], note: love.filter(o => o.team === s.team).map(o => `${o.who}の推し ${o.oshi}`).join('、') };
            if (x.days.at(-1) !== d) x.days.push(d);
            lines.set(k, x);
          }
        }
        if (!lines.size) return '';
        const venues = [...new Set(list.map(venueOf).filter(Boolean))], teamed = [...lines.values()].some(x => x.color);
        return `<div role="button" class="cal-cap" onclick="window.showLiveDetailsModal('${esc(id)}')">${markHtml(list[0]!, 'in-cap')}${many && top.artist ? `<small>${esc(top.artist)}</small>` : ''}<strong>${esc(shortLiveName(top.name, top.artist))}</strong>${teamed && venues.length === 1 ? `<span class="cal-cap-venue">${esc(venues[0])}</span>` : ''}
          ${[...lines].map(([k, x]) => `<span class="cal-cap-row"${x.color ? ` style="--c:${x.color}"` : ''}>${k ? `<b>${esc(k)}</b>` : ''}<span>${x.days.map(d => `<span>${esc(d)}</span>`).join('・')}${/\d$/.test(x.days.at(-1)!) ? '日' : ''}</span>${x.note ? `<em>${HEART}${esc(x.note)}</em>` : ''}</span>`).join('')}</div>`;
      }).join('');
      return rows ? `<div class="cal-caps">${rows}</div>` : '';
    },
  };
}

// ---------- 詳細 ----------

const WD = '日月火水木金土';
const showLine = (e: Entry | null, s: Show) => {
  const c = teamColor(e, s.team);
  return `<span class="show-line">${s.slot ? `<span>${esc(s.slot)}${/部$/.test(s.slot) ? '' : '公演'}</span>` : ''}${s.team ? `<b class="show-team"${c ? ` style="--c:${c}"` : ''}>${esc(teamLabel(s.team))}</b>` : ''}${s.open || s.start ? `<span>${[s.open && `開場 ${s.open}`, s.start && `開演 ${s.start}`].filter(Boolean).map(esc).join('　')}</span>` : ''}</span>`;
};
/** 詳細の、日ごとの行。チームも昼夜も無い日は空（今までの時刻の出し方のまま） */
export function dayShowsHtml(live: Live, ds: string): string {
  const list = showsOn(live, ds);
  return list.some(s => s.team || s.slot) ? `<div class="show-lines">${list.map(s => showLine(entryOf(live), s)).join('')}</div>` : '';
}
/** 詳細のいちばん上。カレンダーで押した日と、チームの顔ぶれ */
export function showsHeadHtml(live: Live, ds?: string): string {
  const e = entryOf(live), list = ds ? showsOn(live, ds).filter(s => s.team || s.slot || s.start) : [];
  const d = ds ? new Date(`${ds}T00:00:00`) : null, love = new Map(oshiTeams(e, getMembers()).map(o => [o.oshi, o.who]));
  const inRange = e && Object.keys(e.days).some(x => startOf(live) <= x && x <= endOf(live) && e.days[x]!.some(s => s.team));
  const teams = inRange ? Object.entries(e.teams).sort(([a], [b]) => (teamColor(e, a) === TEAM_COLORS[0] ? 0 : 1) - (teamColor(e, b) === TEAM_COLORS[0] ? 0 : 1)) : [];
  if (!list.length && !teams.length) return '';
  return `<div class="show-head">${list.length && d ? `<div class="show-day"><strong>${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})</strong><div class="show-lines">${list.map(s => showLine(e, s)).join('')}</div></div>` : ''}
    ${teams.map(([t, names]) => `<div class="show-roster"><b class="show-team" style="--c:${teamColor(e, t) ?? '#a78bfa'}">${esc(teamLabel(t))}</b><p>${names.map(n => (love.has(n) ? `<mark>${HEART}${esc(n)}</mark>` : `<span>${esc(n)}</span>`)).join('、')}</p></div>`).join('')}
    ${e && /^https:\/\/(?:www\.nogizaka46|sakurazaka46)\.com\//.test(e.url) ? `<a class="show-src" href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">公式の案内を開く</a>` : ''}</div>`;
}
