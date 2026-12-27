// ============================================
// memberCalendar — メンバー（賀喜遥香など）の予定とブログ
//
//   元は scripts/scrape-member-calendar.mjs が公式の一覧から作る public/member-calendar/。
//   1人1ファイルなので、見ている人の分だけ読む。
//
//   公演に「出る」とするのは、公式の一覧にその人の名前がある時だけ。
//   出演者が書かれていない公演は「グループの公演」として分ける（出ると決めつけない）。
//   こちらの参戦（行く・行かない）は別の話なので、ここでは混ぜない。
// ============================================

export type PlanKind = 'live' | 'stage' | 'event' | 'tv' | 'radio' | 'web' | 'book' | 'other';
/** d 日付, s 開始, e 終わり, k 種類, c 公式の分類名, t 題名, id 公式の番号, all グループ全体の予定 */
export interface Plan { d: string; s: string | null; e: string | null; k: PlanKind; c: string; t: string; id: string; all?: 1 }
/** [番号, 日時, 題名] */
export type BlogPost = [string, string, string];
export interface CalendarPerson { key: string; group: 'nogi' | 'saku'; code: string; name: string; blogs: number; from: string | null; full?: 1 }
export interface CalendarIndex { version: number; updatedAt: string; months: Record<string, string[]>; members: CalendarPerson[] }
export interface PersonCalendar { name: string; blog: BlogPost[]; plans: Plan[] }

/** 公演ごとの出演の一覧（公式の案内にチーム分けがある物） */
export interface ShowCast { date: string; start: string | null; slot: '昼' | '夜' | null; label: string; names: string[] }

const BASE = './member-calendar';
let index: Promise<CalendarIndex | null> | null = null;
const files = new Map<string, Promise<any>>();

async function load<T>(name: string): Promise<T | null> {
  try {
    const res = await fetch(`${BASE}/${name}.json?v=${Date.now()}`, { cache: 'no-store' });
    return res.ok ? await res.json() as T : null;
  } catch { return null; }
}
/** 読めなかった時は覚えず、次に開いた時に読み直す */
function once<T>(name: string): Promise<T | null> {
  if (!files.has(name)) files.set(name, load<T>(name).then(v => { if (!v) files.delete(name); return v; }));
  return files.get(name)!;
}
export const loadIndex = (): Promise<CalendarIndex | null> => (index ??= load<CalendarIndex>('index').then(v => { if (!v) index = null; return v; }));
export const loadPerson = (key: string): Promise<PersonCalendar | null> => once<PersonCalendar>(key);
export const loadGroupShows = (group: string): Promise<{ plans: Plan[] } | null> => once<{ plans: Plan[] }>(`${group}-group`);

/** 名前の表記のゆれ（空白、異体字）を無視して比べる */
export const sameName = (a: string, b: string): boolean => squash(a) === squash(b);
const squash = (s: string) => (s || '').normalize('NFKC').replace(/\s+/g, '').replace(/﨑/g, '崎').replace(/髙/g, '高');

export const planUrl = (group: string, p: Plan): string => {
  const [y, m, d] = p.d.split('-');
  return group === 'nogi'
    ? `https://www.nogizaka46.com/s/n46/media/detail/${p.id}?pri1=${y}${m}&wd00=${y}&wd01=${m}&wd02=${d}`
    : `https://sakurazaka46.com/s/s46/media/list?ima=0000&dy=${y}${m}`;
};
export const blogUrl = (group: string, id: string): string => group === 'nogi'
  ? `https://www.nogizaka46.com/s/n46/diary/detail/${id}?cd=MEMBER`
  : `https://sakurazaka46.com/s/s46/diary/detail/${id}?cd=blog`;

export type Cast =
  | { state: 'yes'; label: string; slot: string | null; start: string | null }   // 公式に名前がある
  | { state: 'group' }                                                          // 出演者の記載が無い
  | { state: 'no' };                                                            // ほかの人たちの公演

/**
 * その日の公演に出るか。casts はチーム分けの一覧、plans はその人の公式の予定、
 * others は同じ日に「ほかのメンバーだけの名前が書かれた公演」があるか。
 */
export function castsOn(name: string, date: string, casts: ShowCast[], plans: Plan[], othersOnly: boolean): Cast[] {
  const day = casts.filter(c => c.date === date);
  if (day.length) {
    const mine = day.filter(c => c.names.some(n => sameName(n, name)));
    return mine.length ? mine.map(c => ({ state: 'yes', label: c.label, slot: c.slot, start: c.start })) : [{ state: 'no' }];
  }
  const own = plans.find(p => p.d === date && p.k === 'live');
  if (own && !own.all) return [{ state: 'yes', label: '', slot: null, start: own.s }];
  return [othersOnly ? { state: 'no' } : { state: 'group' }];
}
