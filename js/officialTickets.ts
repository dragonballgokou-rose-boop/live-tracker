// ============================================
// officialTickets — 公式の案内にある受付の日時を、チケットの締切に自動で入れる
//
//   GitHub Actions が公式の公開ページから集めた official-tickets.json を、アプリを開いた時に読む。
//   （読み取りは scripts/lib/tickets.mjs。会員サイトの中や、当選メールにだけある入金の締切は入らない）
//
//   約束:
//   - 自分で入れた物、自分で直した日時、消した物には触らない
//   - 公式の日時が後から変わったら、本人が直していない物だけを新しい日時に直す
//   - 日付と曜日が合わないなど、少しでもおかしい物は勝手に入れず、確かめてもらう（toCheck）
//   - 何度読んでも、どの端末で読んでも、同じ id になる（二重に入らない）
// ============================================
import { getLives, shownLiveId } from './store.js';
import { findSameLive } from './officialLives.js';
import { allTickets, getTicketPrefs, getTickets, markOf, markTicket, putTickets, TICKETS_CHANGED } from './tickets.js';
import { KEYS, timeOf, type DateKey, type Ticket, type TicketDate, type TicketKind } from './ticketTimes.js';
import type { Live } from './types.js';

type Dates = Partial<Record<DateKey, TicketDate>>;
export interface OfficialRound {
  id: string;
  live: { officialId: string | null; artist: string; name: string; dateStart: string; dateEnd: string; days?: string[] };
  kind: TicketKind;
  name: string;
  dates: Dates;
  /** 先行の受付の開始 */
  from?: TicketDate;
  /** 公式の案内の、日時が書いてある所 */
  quote: string;
  url: string;
  /** 見つけた時刻、または日時が変わったのに気づいた時刻 */
  at: string;
  /** 前に書いてあった日時 */
  was?: Dates[];
  /** 勝手に入れずに確かめてもらう理由 */
  check?: string;
}

const FILE = './official-tickets.json';
const KEY = 'livetracker_official_tickets';
/** 「入れない受付」にして見送りの印を付けた物。選び直した時に、印を戻せるように覚えておく */
const MUTED_KEY = 'livetracker_ticket_muted';

const read = <T>(key: string, empty: T): T => { try { return (JSON.parse(localStorage.getItem(key) || '') ?? empty) as T; } catch { return empty; } };
let rounds: Map<string, OfficialRound> | null = null;
const known = (): Map<string, OfficialRound> => (rounds ??= new Map(read<OfficialRound[]>(KEY, []).map(r => [r.id, r])));

export const officialOf = (id: string): OfficialRound | null => known().get(id) ?? null;
/** 公式から入れた物か（手で入れた物の id は tk で始まる） */
export const isAuto = (t: Pick<Ticket, 'id'>): boolean => /^of[ns]/.test(t.id);

/** 入れる受付の分け方。応募できる人が違う物を分ける */
export const ROUND_KINDS: [string, string][] = [
  ['club', 'ファンクラブ・モバイル会員'], ['video', 'Lemino・のぎ動画'], ['aeon', 'イオンカード'],
  ['play', 'オフィシャル・プレイガイド'], ['sale', '一般発売'], ['resale', 'リセール・トレード'],
];
export function roundKind(r: Pick<OfficialRound, 'kind' | 'name'>): string {
  if (/イオン/.test(r.name)) return 'aeon';
  if (r.kind !== 'lottery') return r.kind;
  return /Lemino|のぎ動画/i.test(r.name) ? 'video' : /ファンクラブ|FC|会員|メッセージ/.test(r.name) ? 'club' : 'play';
}

const eq = (a?: TicketDate, b?: TicketDate) => a?.d === b?.d && a?.t === b?.t;
/** 入金の締切は公式に無いので、比べない（本人が入れた物として残す） */
const sameDates = (kind: TicketKind, a: Dates, b: Dates) => KEYS[kind].every(k => k === 'pay' || eq(a[k], b[k]));
const ahead = (r: OfficialRound) => Object.values(r.dates).some(x => timeOf(x!) > Date.now());

/** どの公演に付けるか。ツアーの1か所だけの受付は、その公演に付ける */
function homeOf(r: OfficialRound, lives: Live[]): { live: Live; one: boolean } | null {
  const live = findSameLive({ ...r.live, officialId: r.live.officialId ?? undefined }, lives);
  if (!live) return null;
  const days = r.live.days;
  if (!days || live.eventType !== 'tour') return { live, one: false };
  const on = lives.filter(l => l.parentId === live.id && days.some(d => (l.dateStart || l.date || '').slice(0, 10) <= d && d <= (l.dateEnd || l.dateStart || l.date || '').slice(0, 10)));
  return on.length === 1 ? { live: on[0]!, one: true } : { live, one: false };
}
const toTicket = (r: OfficialRound, home: { live: Live; one: boolean }, updatedAt: string): Ticket => ({
  id: r.id, liveId: home.live.id, kind: r.kind, name: home.one ? r.name.replace(/\([^)]*\)$/, '') : r.name, dates: { ...r.dates }, marks: {}, updatedAt,
});

/** 自分で入れた、同じ受付らしい物（種類が同じで、締切か開始の日も同じ） */
const byHand = (r: OfficialRound, liveId: string, list: Ticket[]) => {
  const k: DateKey = r.kind === 'lottery' ? 'close' : 'start';
  return list.some(t => !isAuto(t) && t.kind === r.kind && t.dates[k]?.d === r.dates[k]?.d && shownLiveId(t.liveId) === liveId);
};

function apply(): number {
  if (!getTicketPrefs().auto) return 0;
  const have = new Map(allTickets().map(t => [t.id, t])), lives = getLives(), mine = getTickets(), put: Ticket[] = [];
  let added = 0;
  for (const r of known().values()) {
    const t = have.get(r.id);
    // 公演ごと消した後に、その公演を入れ直した時は、日時も入れ直す（受付だけを消した時は、戻さない）
    const again = !!t?.deleted && !lives.some(l => l.id === shownLiveId(t.liveId));
    if (t && !again) {
      // 公式の日時が変わった。前の日時のままの物（本人が直していない物）だけを直す
      if (t.deleted || r.check || sameDates(r.kind, t.dates, r.dates) || !r.was?.some(w => sameDates(r.kind, t.dates, w))) continue;
      put.push({ ...t, dates: { ...r.dates, ...(t.dates.pay ? { pay: t.dates.pay } : {}) }, updatedAt: new Date(Math.max(Date.parse(r.at), Date.parse(t.updatedAt) + 1)).toISOString() });
      continue;
    }
    if (r.check || !ahead(r)) continue;
    const home = homeOf(r, lives);
    if (!home || byHand(r, home.live.id, mine)) continue;
    put.push(toTicket(r, home, again ? new Date().toISOString() : r.at));
    added++;
  }
  if (put.length) putTickets(put);
  return added;
}

/** 「入れない受付」は、この人の分だけ見送りにする（ほかの人には残る。通知も止まる） */
export function applyKinds(): void {
  const p = getTicketPrefs();
  if (!p.member) return;
  const muted = new Set(read<string[]>(MUTED_KEY, [])), off = (r: OfficialRound) => p.kinds.length > 0 && !p.kinds.includes(roundKind(r));
  for (const t of getTickets()) {
    const r = officialOf(t.id), key = `${p.member} ${t.id}`, m = markOf(t, p.member);
    if (!r) continue;
    if (off(r) && !m && !muted.has(key)) { muted.add(key); markTicket(t.id, p.member, 'skip'); }
    else if (!off(r) && muted.has(key)) { muted.delete(key); if (m === 'skip') markTicket(t.id, p.member, null); }
  }
  localStorage.setItem(MUTED_KEY, JSON.stringify([...muted]));
}

// ---------- 確かめてから入れる物 ----------

export interface ToCheck { round: OfficialRound; live: Live }
export function toCheck(): ToCheck[] {
  if (!getTicketPrefs().auto) return [];
  const have = new Set(allTickets().map(t => t.id)), lives = getLives();
  return [...known().values()].flatMap(r => {
    const home = r.check && !have.has(r.id) && ahead(r) ? homeOf(r, lives) : null;
    return home ? [{ round: r, live: home.live }] : [];
  });
}
/** 本人が見て、入れる（use）か、入れないかを決めた。入れない物は、消した印だけを残す */
export function decide(id: string, use: boolean): void {
  const r = officialOf(id), home = r && homeOf(r, getLives());
  if (r && home) putTickets([{ ...toTicket(r, home, new Date().toISOString()), ...(use ? {} : { deleted: true }) }]);
}
/** 本人が直した日時が、今の公式と違う時の、公式の日時 */
export function officialDiff(t: Ticket): Dates | null {
  const r = officialOf(t.id);
  return r && !r.check && !sameDates(t.kind, t.dates, r.dates) ? r.dates : null;
}

// ---------- 読む ----------

let readAt = 0;
/**
 * 公式の日時を読んで入れる。新しく入れた件数を返す。読めなければ、前に読んだ物を使う。
 * 30分以内なら読み直さず、公演が増えていないかだけを見る（足したばかりの公演にも、すぐ入るように）
 */
export async function importOfficialTickets(force = false): Promise<number> {
  if (force || Date.now() - readAt >= 30 * 60_000) {
    readAt = Date.now();
    try {
      const res = await fetch(`${FILE}?v=${Date.now()}`);
      if (res.ok) {
        const list = ((await res.json()) as { rounds?: OfficialRound[] }).rounds ?? [];
        rounds = new Map(list.map(r => [r.id, r]));
        localStorage.setItem(KEY, JSON.stringify(list));
      }
    } catch { readAt = 0; }
  }
  const added = apply();
  applyKinds();
  window.dispatchEvent(new CustomEvent(TICKETS_CHANGED));
  return added;
}
