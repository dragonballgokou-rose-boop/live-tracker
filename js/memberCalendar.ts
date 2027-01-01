// ============================================
// memberCalendar — 推しメン（賀喜遥香など）の予定とブログ
//
//   元は scripts/scrape-member-calendar.mjs が公式の一覧から作る public/member-calendar/。
//   1人1ファイルなので、見ている人の分だけ読む。
//
//   公演に「出る」とするのは、公式にその人の名前がある時（チーム分けか、予定の一覧の出演メンバー）と、
//   liveCasts.ts に確かめた顔ぶれがある時（アンダーライブ、期別、グループ全員の公演など）。
//   出ない公演は、画面の「出ない」を入れた時だけ出す（isOut と outPlans）。どちらとも確かめられない公演は group として薄く残す。
//   こちらの参戦（行く・行かない）は別の話なので、ここでは混ぜない。
// ============================================
import { entryOf, showsOn, type Show } from './calendarShows.js';
import { offOn, verdict } from './liveCasts.js';
import type { Live } from './types.js';

export type PlanKind = 'live' | 'stage' | 'event' | 'tv' | 'radio' | 'web' | 'book' | 'movie' | 'other';
/** d 日付, s 開始, e 終わり, k 種類, c 公式の分類名, t 題名, id 公式の番号, all グループ全体の予定, m 名前が書かれた人の番号, news 休演の案内の番号、sure 出ると確かめた物、why その理由、url 公式の予定に無い物の行き先（どれも見せる時に足す） */
export interface Plan { d: string; s: string | null; e: string | null; k: PlanKind; c: string; t: string; id: string; all?: 1; m?: string[]; url?: string; news?: string; sure?: 1; why?: string }
/** [番号, 日時, 題名] */
export type BlogPost = [string, string, string];
export interface CalendarPerson { key: string; group: 'nogi' | 'saku'; code: string; name: string; blogs: number; from: string | null; full?: 1 }
export interface CalendarIndex { version: number; updatedAt: string; months: Record<string, string[]>; members: CalendarPerson[] }
/** off … 休演の案内 [日付, 案内の番号]、others … この人の出ない期別の番組（見せる時に足す） */
export interface PersonCalendar { name: string; blog: BlogPost[]; plans: Plan[]; off?: [string, string][]; others?: Plan[] }

const BASE = './member-calendar';
const kept = new Map<string, Promise<any>>();
/** 1回読めば覚えておく。読めなかった時は、次に開いた時に読み直す */
function once<T>(name: string): Promise<T | null> {
  if (!kept.has(name)) {
    kept.set(name, fetch(`${BASE}/${name}.json?v=${Date.now()}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null), () => null)
      .then(v => { if (!v) kept.delete(name); return v; }));
  }
  return kept.get(name)!;
}
export const loadIndex = () => once<CalendarIndex>('index');
export const loadPerson = (key: string) => once<PersonCalendar>(key);
/** グループの公演の一覧（出演者の記載が無い物も入っている）。shows は期別のテレビ番組 */
export const loadLives = (group: string) => once<{ plans: Plan[]; shows?: Plan[] }>(`${group}-group`);
/** 次に開いた時に読み直す */
export const forget = () => kept.clear();

export const plainName = (s: string | null | undefined) => (s || '').normalize('NFKC').replace(/\s+/g, '');
export const ARTIST: Record<string, string> = { nogi: '乃木坂46', saku: '櫻坂46' };

export function planUrl(group: string, p: Plan): string {
  if (p.url) return p.url;
  const [y, m, d] = p.d.split('-');
  return group === 'nogi'
    ? `https://www.nogizaka46.com/s/n46/media/detail/${p.id}?pri1=${y}${m}&wd00=${y}&wd01=${m}&wd02=${d}`
    : `https://sakurazaka46.com/s/s46/media/list?ima=0000&dy=${y}${m}`;
}
export const newsUrl = (id: string) => /^https:/.test(id) ? id : `https://www.nogizaka46.com/s/n46/news/detail/${id}`;
export const blogUrl = (group: string, id: string) => (group === 'nogi'
  ? `https://www.nogizaka46.com/s/n46/diary/detail/${id}?cd=MEMBER`
  : `https://sakurazaka46.com/s/s46/diary/detail/${id}?cd=blog`);

export type Cast =
  | { state: 'yes'; why?: string; only?: (s: Show) => boolean }   // 出る。why が無ければ、公式に名前がある。only は、その人の出る回
  | { state: 'group'; why?: string }                // 出るかどうか確かめられない
  | { state: 'off'; news: string }                  // 休演の案内がある（番号が無ければ空）
  | { state: 'no' };                                // この人の出ない公演（出さない）

const key = (s: string) => plainName(s).toLowerCase().replace(/乃木坂46|櫻坂46|[「」『』"'’!~〜\-_:・.,&]/g, '');
/** 登録してある公演と、公式の予定の行が同じ公演か（予定の行には「福岡公演」などが付く） */
export const sameShow = (live: Live, p: Plan) => { const a = key(live.name), b = key(p.t); return a.length > 3 && b.length > 3 && (b.includes(a) || a.includes(b)); };

/** 「6期生全国ツアー」のように一部の人のツアーで、ほかの日の出演者に名前が無い */
function othersTour(person: CalendarPerson, title: string, lives: Plan[]): boolean {
  const t = title.normalize('NFKC').match(/\d期生[^\s!]*ツアー/)?.[0];
  const listed = t ? lives.filter(x => x.m?.length && x.t.normalize('NFKC').includes(t)) : [];
  return listed.length > 0 && !listed.some(x => x.m!.includes(person.code));
}

/** 登録してある公演に、その日、その人が出るか */
export function castOf(p: CalendarPerson, live: Live, ds: string, lives: Plan[], off: PersonCalendar['off'] = []): Cast {
  const e = entryOf(live), shows = showsOn(live, ds), news = off.find(x => x[0] === ds)?.[1] ?? offOn(plainName(p.name), ds);
  if (e && shows.some(s => s.team)) {
    const mine = (s: Show) => !!s.team && (e.teams[s.team] ?? []).some(n => plainName(n) === plainName(p.name));
    if (shows.some(mine)) return news ? { state: 'off', news } : { state: 'yes', only: mine };
    return news ? { state: 'off', news } : { state: 'no' };
  }
  const rows = lives.filter(x => x.d === ds && sameShow(live, x)), listed = rows.filter(x => x.m?.length);
  if (listed.some(x => x.m!.includes(p.code))) return news ? { state: 'off', news } : { state: 'yes' };
  if ((listed.length && !listed.some(x => x.m!.includes('group'))) || othersTour(p, live.name, lives)) return { state: 'no' };
  // 長い期間で登録したツアーの、公演の無い日（公式の予定には、公演のある日だけが並ぶ）
  if (!rows.length && !e && !live.parentId && Date.parse(live.dateEnd || '') - Date.parse(live.dateStart || '') > 7 * 864e5 && lives.filter(x => sameShow(live, x)).length > 1) return { state: 'no' };
  // 登録した名前でわからなければ、公式の予定の題名でも見る
  const known = castByTitle(p, live.name, ds, news);
  return known.state === 'group' && rows.length ? castByTitle(p, rows[0]!.t, ds, news, listed.length > 0) : known;
}

/** この人の出ない公演のうち、カレンダーに出してよい物。長い期間で登録したツアーの、公演のあるかわからない日は出さない */
export const isOut = (live: Live, ds: string, lives: Plan[]) => !!live.parentId || !!entryOf(live)?.days[ds] || Date.parse(live.dateEnd || '') - Date.parse(live.dateStart || '') <= 7 * 864e5 || !live.dateEnd || lives.some(x => x.d === ds && sameShow(live, x));

/** 名前の書かれていない公演。whole … 公式に「グループ全体」と書いてある */
function castByTitle(p: CalendarPerson, title: string, ds: string, news?: string, whole = false): Cast {
  if (p.group === 'nogi') {
    const x = verdict(plainName(p.name), title, ds, news);
    return x.v === 'off' ? { state: 'off', news: x.news } : x.v === 'no' ? { state: 'no' } : { state: x.v === 'yes' ? 'yes' : 'group', why: x.why || undefined };
  }
  if (news) return { state: 'off', news };
  return whole || (ds >= '2026-01-01' && /ANNIVERSARY LIVE|ARENA TOUR|アリーナツアー/i.test(title.normalize('NFKC'))) ? { state: 'yes', why: 'グループ全員の公演です' } : { state: 'group' };
}

/** 登録していない公演の行に、出るかどうかを付ける。出ない物は null */
export function judged(p: CalendarPerson, x: Plan, off: PersonCalendar['off'] = []): Plan | null {
  const c = castByTitle(p, x.t, x.d, off.find(o => o[0] === x.d)?.[1], !!x.all);
  return c.state === 'no' ? null : { ...x, all: 1, ...(c.state === 'off' ? { news: c.news } : c.state === 'yes' ? { sure: 1 as const, why: c.why } : { why: c.why }) };
}
const REPEAT = /リピート配信|見逃し|^のぎ動画/;
/** 登録していない公演を、公式の予定から出す時の行。再配信と、出ない公演は出さない */
export const unlisted = (p: CalendarPerson, lives: Plan[], off?: PersonCalendar['off']) => lives.filter(x => (!x.m?.length) && !REPEAT.test(x.t) && !othersTour(p, x.t, lives)).flatMap(x => judged(p, x, off) ?? []);
/** そのうち、この人の出ないグループの公演。名前のある行は、期やユニットの公演だけ（ほかの人が1人で出るイベントは入れない） */
export const outPlans = (p: CalendarPerson, lives: Plan[], off?: PersonCalendar['off']) => lives.filter(x => !REPEAT.test(x.t) && (x.m?.length
  ? !x.m.includes(p.code) && !x.m.includes('group') && /[\d一二三四五六]期生|アンダーライブ|スター誕生|BACKS LIVE|卒業(?:コンサート|セレモニー)|ツアー|TOUR/i.test(x.t.normalize('NFKC'))
  : othersTour(p, x.t, lives) || !judged(p, x, off)));

const KOJI = /「乃木坂工事中」/;
/**
 * 毎週の番組を足す。
 *   乃木坂工事延長中 … 公式の予定には載らない。工事中と同じ回が、その夜の 24:45（月曜 0:45）に Lemino で配信されるので、
 *                       工事中の放送がある日にだけ置く。工事中の時刻がいつもと違う日は、配信の時刻も書かない
 *   期別の番組       … この人の期でない物は others に分ける（「グループ」で灰色に出す）
 */
export function withWeekly(p: CalendarPerson, data: PersonCalendar, shows: Plan[] = []): PersonCalendar {
  const plans = data.plans.flatMap(x => (x.k === 'tv' && KOJI.test(x.t)
    ? [x, { ...x, s: x.s === '24:15' ? '24:45' : null, e: null, k: 'web' as const, c: 'web', t: 'Lemino「乃木坂工事延長中」', id: `${x.id}-lemino`, url: 'https://lemino.docomo.ne.jp/ft/0000046/', why: x.s === '24:15' ? 'いつもの時刻' : '時刻は未確認' }]
    : [x]));
  return { ...data, plans, others: shows.filter(x => !x.m?.includes(p.code)) };
}

export const KINDS: Record<string, string> = { live: 'ライブ', tv: 'テレビ', radio: 'ラジオ', web: '配信', book: '雑誌・本', stage: '舞台', event: 'イベント', movie: '映画', other: 'そのほか' };
export const timeOf = (p: Plan) => (p.s ? `${p.s}${p.e ? `〜${p.e}` : ''}` : '');

/** 今日（日本時間）からの出演予定を、近い順に。名前の書かれていないグループの公演と、毎週の工事中は、カレンダーの方だけに出す */
export function upcoming(data: PersonCalendar, now = Date.now()): Plan[] {
  const today = new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
  return data.plans.filter(p => p.d >= today && !(p.all && (p.k === 'live' || KOJI.test(p.t))));
}
/** 推しメンの画面の「直近の出演予定」。カレンダーと同じ物を読む。null は読めなかった時 */
export async function upcomingOf(group: string, code: string): Promise<Plan[] | null> {
  const index = await loadIndex(), person = index?.members.find(p => p.group === group && p.code === code);
  if (index && !person) return [];
  const data = person ? await loadPerson(person.key) : null;
  return data ? upcoming(data) : null;
}
