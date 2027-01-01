// ============================================
// setlists — 公演ごとのセトリと、聴いた曲の数え方
//
//   元の一覧は public/setlists.json（scripts/setlists/build.mjs が作る。曲名と順番だけで、出典つき）。
//   公演とは、日と会場で結びつける。ライブの記録には何も書き込まない。
//   自分で入れた・直したセトリは、この端末に残る。昼と夜のどちらに行ったかは、参戦の記録（showSlots.ts）と同じ物を使う。
//   聴いた回数は「参戦確定」の日だけを数える。推測では埋めない:
//   - セトリが見つからない公演は missing
//   - 同じ日に2公演あって、どちらに行ったか決まらない公演は choose
//   - 終わったのに「参戦予定」のままの公演は planned
// ============================================

import { getLives, getEffectiveDatesForLive, buildAttendanceLookup, lookupDayAttendance, dayRecords, homeLiveId, setSlotAttendance } from './store.js';
import { slotKeyOf, type SlotKey } from './showSlots.js';
import type { Live } from './types.js';

export interface Song { key: string; title: string; ver?: string }
export type SetItem = Song | { inst: string } | { medley: Song[] };
export interface SetPart { head?: string; items: SetItem[] }
export type SetKind = 'official' | 'press' | 'app' | 'fan' | 'own';
export interface SetShow {
  id: string;
  date: string;
  /** 昼・夜など。同じ日に1公演なら無い */
  slot?: string;
  name: string;
  venue: string;
  /** フェスなど合同の公演なら、ほかの呼び方 */
  fes?: string[];
  kind: SetKind;
  src: string[];
  /** no … 一部の曲だけ、unknown … 抜けがあるかもしれない */
  full?: 'no' | 'unknown';
  parts: SetPart[];
}

type RawSong = number | [number, string];
type RawItem = RawSong | { inst: string } | { medley: RawSong[] };
interface RawFile { artist: string; songs: string[]; shows: (Omit<SetShow, 'id' | 'parts'> & { parts: { head?: string; items: RawItem[] }[] })[] }

const OWN_KEY = 'livetracker_setlists';
const PICK_KEY = 'livetracker_setlist_shows';
const ARTIST = '乃木坂46';

/** 表記の揺れ（！と!、…と... など）を同じ曲とみなすための鍵。scripts/setlists/build.mjs の songKey と同じ */
export const songKey = (t: string): string => t.normalize('NFKC').toLowerCase().replace(/ʼ/g, "'").replace(/[^\p{L}\p{N}ー]/gu, '');

function read<T>(key: string, empty: T): T {
  try { return (JSON.parse(localStorage.getItem(key) || '') as T) ?? empty; } catch { return empty; }
}

// ---------- 読み込み ----------

let file: SetShow[] | null = null;
let titles = new Map<string, string>();
let loading: Promise<boolean> | null = null;

export const setlistsReady = (): boolean => !!file;

export function loadSetlists(): Promise<boolean> {
  if (file) return Promise.resolve(true);
  loading ??= (async () => {
    try {
      const res = await fetch('./setlists.json', { cache: 'no-cache' });
      if (!res.ok) return false;
      const raw = (await res.json()) as RawFile;
      titles = new Map(raw.songs.map(t => [songKey(t), t]));
      const song = (s: RawSong): Song => {
        const [i, ver] = Array.isArray(s) ? s : [s], title = raw.songs[i]!;
        return { key: songKey(title), title, ...(ver ? { ver } : {}) };
      };
      file = raw.shows.map(s => ({
        ...s, id: s.slot ? `${s.date} ${s.slot}` : s.date,
        parts: s.parts.map(p => ({ ...p, items: p.items.map(i => (typeof i === 'number' || Array.isArray(i) ? song(i) : 'medley' in i ? { medley: i.medley.map(song) } : i)) })),
      }));
      return true;
    } catch (e) {
      console.warn('セトリを読み込めませんでした', e);
      return false;
    } finally { loading = null; }
  })();
  return loading;
}

/** セトリのある公演を全部。古い順 */
export const allShows = (): SetShow[] => { const own = new Map(ownSetlists().map(s => [s.id, s])); return [...(file ?? []).map(s => own.get(s.id) ?? s), ...[...own.values()].filter(s => !inFile(s.id))].sort((a, b) => a.date.localeCompare(b.date)); };

/** セトリのあるフェスなど合同の公演（同期の候補に出す） */
export const fesShows = (): { date: string; name: string; venue: string; src: string; count: number }[] =>
  (file ?? []).filter(s => s.fes).map(s => ({ date: s.date, name: s.name, venue: s.venue, src: s.src[0] ?? '', count: songsOf(s).length }));

// ---------- 自分で入れたセトリ ----------

export const ownSetlists = (): SetShow[] => read<SetShow[]>(OWN_KEY, []);

export function saveOwnSetlist(show: SetShow): void {
  localStorage.setItem(OWN_KEY, JSON.stringify([...ownSetlists().filter(s => s.id !== show.id), { ...show, kind: 'own', src: [] }]));
}
export function removeOwnSetlist(id: string): void {
  localStorage.setItem(OWN_KEY, JSON.stringify(ownSetlists().filter(s => s.id !== id)));
}
/** 直す前のセトリがあるか（消すと元に戻る） */
export const inFile = (id: string): boolean => !!file?.some(s => s.id === id);

/** 書き出し用 */
export const setlistNotes = () => ({ own: ownSetlists(), picks: read<Record<string, string[]>>(PICK_KEY, {}) });
export function importSetlistNotes(x: unknown): void {
  const n = x as Partial<ReturnType<typeof setlistNotes>> | undefined;
  if (Array.isArray(n?.own)) n.own.filter(s => s?.id && s.date && Array.isArray(s.parts)).forEach(saveOwnSetlist);
  if (n?.picks && typeof n.picks === 'object') localStorage.setItem(PICK_KEY, JSON.stringify({ ...read(PICK_KEY, {}), ...n.picks }));
}

const HEAD = /^[\s<＜【\[(（=＝\-ー―–—~～〜*＊]*((?:ダブル|トリプル|W\s*|Ｗ\s*)?\s*(?:アンコール|encore)|本編)[\s\d>＞】\])）=＝\-ー―–—~～〜*＊:：]*$/i;
const SKIP = /^(?:mc|vtr|影アナ|映像|開演|終演|セットリスト|セトリ|setlist)[\s\d:：]*$/i;

/** 貼り付けた文から曲を読む。番号は外し、「アンコール」の行で分ける */
export function parseSetlist(text: string): { parts: SetPart[]; count: number; unknown: string[] } {
  const parts: SetPart[] = [];
  const unknown: string[] = [];
  let part: SetPart | null = null, count = 0;
  const song = (raw: string): Song => {
    count++;
    const t = raw.trim(), key = songKey(t), known = titles.get(key);
    if (!known) unknown.push(t);
    return { key, title: known ?? t };
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(?:オープニングアクト|AFTER配信)/i.test(line)) { parts.push(part = { head: line, items: [] }); continue; }
    const h = HEAD.exec(line);
    if (h) {
      const name = h[1]!.normalize('NFKC').replace(/\s/g, '');
      parts.push(part = { ...(/本編/.test(name) ? {} : { head: /^(?:ダブル|w)/i.test(name) ? 'W ENCORE' : /^トリプル/.test(name) ? 'TRIPLE ENCORE' : 'ENCORE' }), items: [] });
      continue;
    }
    const t = line.replace(/^(?:(?:M|EN|Ｍ)\s*-?\s*\d{1,2}|[0-9０-９]{1,2}|[①-⑳㉑-㉟])\s*(?:[.．、,:：)）]|(?=\s))\s*|^[①-⑳㉑-㉟]\s*|^[・●■♪]\s*/i, '').trim();
    if (!t || SKIP.test(t)) continue;
    if (!part) parts.push(part = { items: [] });
    if (/^overture/i.test(t)) part.items.push({ inst: t });
    else if (/\s[/／]\s/.test(t)) part.items.push({ medley: t.split(/\s[/／]\s/).map(song) });
    else part.items.push(song(t));
  }
  return { parts: parts.filter(p => p.items.length), count, unknown };
}

/** 直す時に、貼り付けられる形に戻す */
export function setlistText(s: SetShow): string {
  let n = 0;
  return s.parts.flatMap(p => [...(p.head ? [p.head === 'ENCORE' ? 'アンコール' : /^W /.test(p.head) ? 'ダブルアンコール' : p.head] : []),
    ...p.items.map(i => ('inst' in i ? i.inst : `${++n}. ${'medley' in i ? i.medley.map(x => x.title).join(' / ') : i.title}`))]).join('\n');
}

// ---------- 公演と結びつける ----------

const norm = (s?: string | null) => (s || '').normalize('NFKC').replace(/[\s・'’!！]/g, '').toLowerCase();
/** 会場の書き方の違い（TOYOTAアリーナ東京 と TOYOTA ARENA TOKYO） */
const place = (s?: string | null) => norm(s).replace(/アリーナ/g, 'arena').replace(/トヨタ/g, 'toyota').replace(/東京/g, 'tokyo');
const has = (a: string, b: string) => !!a && !!b && (a.includes(b) || b.includes(a));
const bare = (s?: string | null) => norm(s).replace(/乃木坂46/g, '');

/** セトリを出す対象の公演か。見つからなければ「入れる」を出す */
export const canHaveSetlist = (l: Live): boolean =>
  (norm(l.artist).includes(norm(ARTIST)) || (!l.artist && norm(l.name).includes('乃木坂'))) && !/^(?:event|stage|イベント|舞台)$/.test(String(l.eventType || ''));
/** 日が同じセトリのうち、会場か名前の合う物。イベントとして登録した物やアーティストが空の物、
    ほかのアーティスト名で登録したフェスは、名前まで合う時だけ */
const fits = (l: Live, s: SetShow): boolean => {
  const name = bare(l.name), sure = canHaveSetlist(l), title = name.replace(/20\d\d/g, '');
  const called = !!s.fes && (s.fes.some(x => name.includes(norm(x))) || (title.length > 3 && !/^(?:live|festival|フェス|フェスティバル|ライブ|イベント)$/.test(title) && bare(s.name).includes(title)));
  if (called) return true;
  if (!sure) return (!l.artist || norm(l.artist).includes(norm(ARTIST))) && name.length > 3 && has(name, bare(s.name));
  return has(place(l.venue), place(s.venue)) || (!!l.venue && !s.venue && s.kind === 'own') || has(name, bare(s.name));
};
const onDay = (l: Live, date: string) => (l.dateStart || l.date || '') <= date && date <= (l.dateEnd || l.dateStart || l.date || '');

const startAt = (l: Live, date: string) => l.dayTimes?.find(t => t.date === date)?.startTime || l.startTime || '';
const slotOf = (time: string) => (time ? (time.padStart(5, '0') < '15:30' ? '昼' : '夜') : '');

/** その公演・その日のセトリ。2つ以上なら、昼と夜などのどちらかを選んでもらう */
export function setlistsFor(live: Live, date: string, lives: Live[]): SetShow[] {
  if (!file) return [];
  const own = ownSetlists(), byId = new Map(own.map(s => [s.id, s]));
  const all = [...file.filter(s => s.date === date).map(s => byId.get(s.id) ?? s), ...own.filter(s => s.date === date && !inFile(s.id))];
  let found = all.filter(s => fits(live, s));
  // 会場が空で、名前も短く書いてある（「アンダラ」など）と、どちらも合わない。その日のセトリが1か所の公演だけで、
  // ほかに合う公演も登録されていなければ、この公演の物とみなす
  if (!found.length && canHaveSetlist(live)) {
    const rest = all.filter(s => inFile(s.id));
    if (new Set(rest.map(s => norm(s.venue))).size === 1
      && !lives.some(l => l.id !== live.id && l.eventType !== 'tour' && onDay(l, date) && (canHaveSetlist(l) || fits(l, rest[0]!)))) found = rest;
  }
  const added = found.filter(s => s.kind === 'own' && !inFile(s.id));
  if (added.length) return added;
  if (found.length < 2) return found;
  // アプリの中でも昼と夜が別の公演になっている時は、開演時刻で分ける
  const mine = slotOf(startAt(live, date));
  const twin = lives.some(l => l.id !== live.id && canHaveSetlist(l) && l.eventType !== 'tour' && has(norm(l.venue), norm(live.venue))
    && onDay(l, date) && slotOf(startAt(l, date)) && slotOf(startAt(l, date)) !== mine);
  const one = mine && twin ? found.filter(s => s.slot === mine) : [];
  return one.length === 1 ? one : found;
}

const pickKey = (date: string, memberId: string) => `${date}|${memberId}`;
/** 昼と夜（1部と2部）に分かれているなら、その番号。会場違いなど、昼夜ではない2公演は null */
function slotKeys(found: SetShow[]): SlotKey[] | null {
  if (!found.every(s => /[昼夜]|\d部/.test((s.slot ?? '').normalize('NFKC')))) return null;
  const keys = found.map((s, i) => slotKeyOf(s.slot, i));
  return new Set(keys).size === keys.length ? keys : null;
}
/** 同じ日の公演のうち、その人が行った物。昼夜は、集計表や詳細で付けた参戦をそのまま使う */
export function pickedShows(live: Live, date: string, memberId: string, found: SetShow[]): SetShow[] {
  const keys = slotKeys(found), { slots } = keys ? dayRecords(homeLiveId(live.id, date), date, memberId) : { slots: {} as ReturnType<typeof dayRecords>['slots'] };
  if (keys && Object.keys(slots).length) return found.filter((_, i) => slots[keys[i]!]?.status === 'going');
  // 昼夜を参戦で分ける前に、この端末で選んだ物
  const old = read<Record<string, string[]>>(PICK_KEY, {})[pickKey(date, memberId)] ?? [];
  return found.filter(s => old.includes(s.id));
}
/** 行った公演を選ぶ。昼夜は参戦の記録に付けるので、集計表や詳細でも同じになる */
export function pickShows(live: Live, date: string, memberId: string, ids: string[], found: SetShow[]): void {
  const keys = slotKeys(found), all = read<Record<string, string[]>>(PICK_KEY, {});
  if (!keys && ids.length) all[pickKey(date, memberId)] = ids; else delete all[pickKey(date, memberId)];
  localStorage.setItem(PICK_KEY, JSON.stringify(all));
  if (keys) setSlotAttendance(homeLiveId(live.id, date), date, memberId, Object.fromEntries(found.map((s, i) => [keys[i]!, ids.includes(s.id) ? 'going' : 'undecided'])));
}

// ---------- 聴いた曲 ----------

export const songsOf = (s: SetShow): Song[] => s.parts.flatMap(p => p.items.flatMap(i => ('inst' in i ? [] : 'medley' in i ? i.medley : [i])));

export interface Place { live: Live; date: string }
export interface HeardShow extends Place { show: SetShow }
export interface HeardSong { key: string; title: string; times: HeardShow[] }
export interface Heard { shows: HeardShow[]; songs: HeardSong[]; missing: Place[]; choose: Place[]; /** 終わったのに「参戦予定」のままの公演 */ planned: Place[] }

export function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** その人が参戦した公演で聴いた曲。古い順 */
export function heardBy(memberId: string): Heard {
  const lives = getLives(), map = buildAttendanceLookup(), today = todayStr();
  const parents = new Set(lives.map(l => l.parentId).filter(Boolean));
  const out: Heard = { shows: [], songs: [], missing: [], choose: [], planned: [] };
  const seen = new Set<string>();
  for (const live of lives) {
    if (live.eventType === 'tour' && parents.has(live.id)) continue;
    for (const { dateStr: date } of getEffectiveDatesForLive(live)) {
      const status = date > today ? '' : lookupDayAttendance(map, live.id, date, memberId);
      if (status !== 'going' && status !== 'planned') continue;
      const found = setlistsFor(live, date, lives);
      if (!found.length && !canHaveSetlist(live)) continue;
      if (status === 'planned') { if (date < today) out.planned.push({ live, date }); continue; }
      // セトリが片方の公演だけでも、昼夜を付けてあれば、行った方かを見る
      const one = found.length === 1 && !(found[0]!.slot && Object.keys(dayRecords(homeLiveId(live.id, date), date, memberId).slots).length);
      const went = one ? found : pickedShows(live, date, memberId, found);
      if (!found.length || (found.length === 1 && !went.length)) out.missing.push({ live, date });
      else if (!went.length) out.choose.push({ live, date });
      for (const show of went) if (!seen.has(show.id)) { seen.add(show.id); out.shows.push({ live, date, show }); }
    }
  }
  const order = new Map(file?.map((s, i) => [s.id, i]));
  const old = (a: Place, b: Place) => a.date.localeCompare(b.date);
  out.shows.sort((a, b) => old(a, b) || (order.get(a.show.id) ?? 0) - (order.get(b.show.id) ?? 0));
  out.missing.sort((a, b) => old(b, a));
  out.choose.sort((a, b) => old(b, a));
  out.planned.sort((a, b) => old(b, a));
  const songs = new Map<string, HeardSong>();
  for (const h of out.shows) for (const s of songsOf(h.show)) {
    const x = songs.get(s.key) ?? { key: s.key, title: s.title, times: [] };
    x.times.push(h);
    songs.set(s.key, x);
  }
  out.songs = [...songs.values()];
  return out;
}
