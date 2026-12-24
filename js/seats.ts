// ============================================
// seats — 公演の日ごと・人ごとの席番号
//
//   端末に保存し、クラウドに席の関数（lt_seats_sync）があれば、合言葉を知っている人どうしで共有する。
//   関数がまだ無い間は、この端末だけに残る。席は共有ボタンやページの公開データには入れない。
//   消した記録は deleted の印だけを残す（ほかの端末の古い記録で戻らないように）。
// ============================================

import { supabase } from './supabase.js';
import { getPassphrase, isInvalidPassphraseError } from './passphrase.js';
import type { SeatRecord } from './seatMaps.js';

export interface Seat {
  id: string;
  liveId: string;
  date: string;
  memberId: string;
  seat: SeatRecord | null;
  updatedAt: string;
  deleted?: boolean;
}

interface SeatRow {
  id: string; live_id: string; date: string; member_id: string;
  seat: SeatRecord | null; deleted: boolean; updated_at: string;
}

const KEY = 'livetracker_seats';
/** まだクラウドに送っていない記録の id */
const DIRTY_KEY = 'livetracker_seats_unsent';
/** 最後に席を入れた人（この端末を使っている人とみなす） */
const LAST_MEMBER_KEY = 'livetracker_seat_member';

function read<T>(key: string, empty: T): T {
  try { return JSON.parse(localStorage.getItem(key) || '') as T; } catch { return empty; }
}
const allSeats = () => read<Seat[]>(KEY, []);
const seatId = (liveId: string, date: string, memberId: string) => `${liveId}|${date}|${memberId}`;

/** 席の記録をすべて（消した物は除く） */
export function getSeats(): Seat[] {
  return allSeats().filter(s => !s.deleted && s.seat);
}

export const lastSeatMember = (): string | null => localStorage.getItem(LAST_MEMBER_KEY);

function write(changed: Seat[]): void {
  if (!changed.length) return;
  const map = new Map(allSeats().map(s => [s.id, s]));
  for (const s of changed) map.set(s.id, s);
  localStorage.setItem(KEY, JSON.stringify([...map.values()]));
  localStorage.setItem(DIRTY_KEY, JSON.stringify([...new Set([...read<string[]>(DIRTY_KEY, []), ...changed.map(s => s.id)])]));
  void syncSeats();
}

const gone = (s: Seat): Seat => ({ ...s, seat: null, deleted: true, updatedAt: new Date().toISOString() });

export function saveSeat(liveId: string, date: string, memberId: string, seat: SeatRecord): void {
  localStorage.setItem(LAST_MEMBER_KEY, memberId);
  write([{ id: seatId(liveId, date, memberId), liveId, date, memberId, seat, updatedAt: new Date().toISOString() }]);
}

export function removeSeats(match: (s: Seat) => boolean): void {
  write(getSeats().filter(match).map(gone));
}

/** 公演の写しを消す前に、付いている席を残る公演へ移す。両方にある時は新しい方を残す */
export function moveSeats(to: (s: Seat) => string): void {
  const now = new Map(allSeats().map(s => [s.id, s])), out = new Map<string, Seat>();
  for (const s of getSeats()) {
    const liveId = to(s);
    if (liveId === s.liveId) continue;
    const id = seatId(liveId, s.date, s.memberId), there = out.get(id) ?? now.get(id);
    if (!there || there.deleted || there.updatedAt < s.updatedAt) out.set(id, { ...s, id, liveId, updatedAt: new Date().toISOString() });
    out.set(s.id, gone(s));
  }
  write([...out.values()]);
}

/** 書き出したファイルから戻す。同じ席は新しい方を残す */
export function importSeats(list: unknown): void {
  if (!Array.isArray(list)) return;
  const now = new Map(allSeats().map(s => [s.id, s]));
  write((list as Seat[]).filter(s => s?.id && s.liveId && s.date && s.memberId && s.updatedAt
    && !(now.get(s.id) && now.get(s.id)!.updatedAt >= s.updatedAt)));
}

// ---------- クラウド ----------

/** off … つないでいない、missing … 席の関数がまだ無い、ok … 共有できている */
let cloud: 'off' | 'missing' | 'ok' = 'off';
export const seatsShared = (): boolean => cloud === 'ok';

let running: Promise<void> | null = null;
let again = false;

export function syncSeats(): Promise<void> {
  if (running) { again = true; return running; }
  running = run().finally(() => {
    running = null;
    if (again) { again = false; void syncSeats(); }
  });
  return running;
}

async function run(): Promise<void> {
  const pass = getPassphrase();
  if (!supabase || !pass || cloud === 'missing') return;
  const unsent = new Set(read<string[]>(DIRTY_KEY, []));
  const sent = allSeats().filter(s => unsent.has(s.id));
  try {
    const { data, error } = await supabase.rpc('lt_seats_sync', {
      p_pass: pass,
      p_rows: sent.map((s): SeatRow => ({
        id: s.id, live_id: s.liveId, date: s.date, member_id: s.memberId,
        seat: s.seat, deleted: !!s.deleted, updated_at: s.updatedAt,
      })),
    });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') cloud = 'missing';
      // 合言葉の入れ直しは、本体の同期が案内する
      else if (!isInvalidPassphraseError(error)) console.error('席の同期に失敗しました:', error);
      return;
    }
    cloud = 'ok';
    const now = new Map(allSeats().map(s => [s.id, s]));
    for (const r of (data ?? []) as SeatRow[]) {
      const updatedAt = new Date(r.updated_at).toISOString(), mine = now.get(r.id);
      if (mine && mine.updatedAt > updatedAt) continue;
      now.set(r.id, { id: r.id, liveId: r.live_id, date: r.date.slice(0, 10), memberId: r.member_id, seat: r.seat, updatedAt, ...(r.deleted ? { deleted: true } : {}) });
    }
    localStorage.setItem(KEY, JSON.stringify([...now.values()]));
    // 送っている間に直した物は、まだ送っていないままにする
    const done = new Map(sent.map(s => [s.id, s.updatedAt]));
    localStorage.setItem(DIRTY_KEY, JSON.stringify(read<string[]>(DIRTY_KEY, []).filter(id => done.get(id) !== now.get(id)?.updatedAt)));
  } catch (e) {
    console.error('席の同期に失敗しました:', e);
  }
}
