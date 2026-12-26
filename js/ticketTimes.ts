// ============================================
// ticketTimes — チケットの日時と、知らせる時刻の計算（画面と通知の両方が使う。日時はすべて日本時間）
// ============================================

export type TicketKind = 'lottery' | 'sale' | 'resale';
/** close 申込の締切 / result 当落の発表 / start 発売・リセールの開始 / pay 入金の締切 */
export type DateKey = 'close' | 'result' | 'start' | 'pay';
/** 時刻がまだ分からない時は t なし */
export interface TicketDate { d: string; t?: string }
/** won は、一般発売とリセールでは「買えた」 */
export type Mark = 'applied' | 'won' | 'lost' | 'paid' | 'skip';

export interface Ticket {
  id: string;
  /** 公演かツアーの id。ツアーに付けた物は、中の公演すべてに出る */
  liveId: string;
  kind: TicketKind;
  name: string;
  dates: Partial<Record<DateKey, TicketDate>>;
  /** 人ごとの進み具合と、付けた時刻。s が null なら取り消した */
  marks: Record<string, { s: Mark | null; at: string }>;
  updatedAt: string;
  deleted?: boolean;
}

export type When = 'd3' | 'd1' | 'h3' | 'h1' | 'm10' | 'now';
export const WHEN: Record<When, string> = {
  d3: '3日前の20時', d1: '前日の20時', h3: '3時間前', h1: '1時間前', m10: '10分前', now: 'その時刻',
};

/** 知らせ方は3つに分ける。limit 締切（申込・入金）/ result 当落 / start 発売・リセールの開始 */
export type Group = 'limit' | 'result' | 'start';
export type Timing = Record<Group, When[]>;
export const DEFAULT_TIMING: Timing = { limit: ['d1', 'h3'], result: ['now'], start: ['d1', 'm10'] };
export const groupOf = (k: DateKey): Group => (k === 'result' ? 'result' : k === 'start' ? 'start' : 'limit');

export const KEYS: Record<TicketKind, DateKey[]> = {
  lottery: ['close', 'result', 'pay'], sale: ['start', 'pay'], resale: ['start', 'pay'],
};
export const KIND_NAME: Record<TicketKind, string> = { lottery: '先行', sale: '一般発売', resale: 'リセール' };

export const keyName = (kind: TicketKind, k: DateKey): string =>
  k === 'close' ? '申込の締切' : k === 'result' ? '当落の発表' : k === 'pay' ? '入金の締切' : kind === 'sale' ? '一般発売の開始' : 'リセールの開始';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const stamp = (d: string, t: string) => Date.parse(`${d}T${t}:00+09:00`);
/** その日時。時刻が無い物は、その日の終わりとして並べる */
export const timeOf = (x: TicketDate): number => stamp(x.d, x.t || '23:59');

/** 日本時間の年月日と時刻 */
export function jst(ms: number): { d: string; t: string } {
  const s = new Date(ms + 9 * HOUR).toISOString();
  return { d: s.slice(0, 10), t: s.slice(11, 16) };
}

/** まだ知らせる意味のある日時か。申し込んだ後の締切や、落選した後の入金は知らせない */
export function isLive(kind: TicketKind, k: DateKey, mark?: Mark | null): boolean {
  if (mark === 'skip' || mark === 'paid' || mark === 'lost') return false;
  if (k === 'close' || k === 'start') return !mark;
  if (k === 'result') return mark !== 'won';
  return true;
}

export interface Reminder { key: DateKey; at: number; when: When | 'morning' }

/** その人に届く通知を、早い順に */
export function reminders(t: Ticket, mark: Mark | null | undefined, timing: Timing): Reminder[] {
  const out = new Map<string, Reminder>();
  for (const key of KEYS[t.kind]) {
    const x = t.dates[key];
    if (!x || !isLive(t.kind, key, mark)) continue;
    const base = timeOf(x), eve = stamp(x.d, '20:00');
    for (const when of timing[groupOf(key)]) {
      const r: Reminder = when === 'd3' || when === 'd1'
        ? { key, when, at: eve - (when === 'd3' ? 3 : 1) * DAY }
        : x.t
          ? { key, when, at: base - ({ h3: 3 * HOUR, h1: HOUR, m10: HOUR / 6, now: 0 })[when] }
          // 時刻が分からない日は、何時間前と言えないので、その日の朝に1回だけ
          : { key, when: 'morning', at: stamp(x.d, '09:00') };
      out.set(`${key}|${r.at}`, r);
    }
  }
  return [...out.values()].sort((a, b) => a.at - b.at);
}

export interface NextDate { key: DateKey; date: TicketDate; at: number }
/** 次に気にする日時 */
export function nextDate(t: Ticket, mark: Mark | null | undefined, now: number): NextDate | null {
  return KEYS[t.kind].flatMap(key => {
    const date = t.dates[key];
    return date && isLive(t.kind, key, mark) && timeOf(date) > now ? [{ key, date, at: timeOf(date) }] : [];
  }).sort((a, b) => a.at - b.at)[0] ?? null;
}

const WEEK = '日月火水木金土';
export function dayText(d: string): string {
  const [y, m, dd] = d.split('-').map(Number) as [number, number, number];
  return `${m}/${dd}(${WEEK[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]})`;
}
export const dateText = (x: TicketDate): string => `${dayText(x.d)} ${x.t ? x.t.replace(/^0/, '') : '時刻未定'}`;

export function leftText(x: TicketDate, now: number): string {
  const ms = timeOf(x) - now;
  const days = Math.round((stamp(x.d, '00:00') - stamp(jst(now).d, '00:00')) / DAY);
  if (ms <= 0) return '過ぎました';
  if (!x.t) return days <= 0 ? '今日' : days === 1 ? '明日' : `あと${days}日`;
  if (ms < HOUR) return `あと${Math.max(1, Math.floor(ms / 60_000))}分`;
  if (ms < DAY) return `あと${Math.floor(ms / HOUR)}時間`;
  return `あと${Math.floor(ms / DAY)}日`;
}

/** 通知の題と本文 */
export function message(t: Ticket, r: Reminder, liveName: string): { title: string; body: string } {
  const x = t.dates[r.key]!, what = keyName(t.kind, r.key);
  const lead: Record<Reminder['when'], string> = {
    d3: `3日後が${what}`, d1: `明日が${what}`, h3: `あと3時間で${what}`, h1: `あと1時間で${what}`, m10: `あと10分で${what}`,
    now: r.key === 'result' ? '当落発表の時刻です' : `${what}の時刻です`, morning: `今日が${what}`,
  };
  const limit = groupOf(r.key) === 'limit' && x.t ? 'まで' : '';
  return { title: lead[r.when], body: `${[t.name || KIND_NAME[t.kind], liveName].filter(Boolean).join('｜')}\n${dateText(x)}${limit}` };
}
