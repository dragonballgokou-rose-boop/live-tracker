// ============================================
// seats — 公演の日ごと・人ごとの席番号
//
//   昼夜2公演の日の席は、id の後ろに昼夜の番号を足して分ける（showSlots.ts）。
//   席は必ず端末に保存する。クラウドに席の関数（lt_seats_sync）があり、この端末で「残す」を選んでいれば、
//   クラウドにも残す。選ぶまでは1件も送らない（合言葉を知っている人にも見えるようになるため）。
//   受け取るのは「残す」を選んでいなくても行う。新しい端末は、合言葉を入れるだけで席が戻る。
//   2つの端末で違う席が入っていたら、どちらも消さずに本人に選んでもらう（conflicts）。
//   消した記録は deleted の印だけを残す。片方で消し、片方で直した時は、席のある方を残す。
// ============================================

import { supabase } from './supabase.js';
import { getPassphrase, isInvalidPassphraseError } from './passphrase.js';
import type { SeatRecord } from './seatMaps.js';
import { seatKey, seatSlot, type SlotKey } from './showSlots.js';

export interface Seat {
  id: string;
  liveId: string;
  date: string;
  memberId: string;
  seat: SeatRecord | null;
  updatedAt: string;
  deleted?: boolean;
  /** 最後にクラウドと同じだった時の、クラウド側の更新時刻。無ければ、まだ一度も合わせていない */
  base?: string;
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
/** この端末の席をクラウドに残すか（'on' / 'off'。無ければまだ決めていない） */
const BACKUP_KEY = 'livetracker_seats_backup';
/** 起動した時に一度だけ聞いた印 */
const ASKED_KEY = 'livetracker_seats_backup_asked';
/** クラウドと最後に合わせた時刻 */
const SYNCED_KEY = 'livetracker_seats_synced_at';
/** 席 id → クラウドにある違う席 */
const CONFLICT_KEY = 'livetracker_seats_conflicts';
export const SEATS_EVENT = 'livetracker:seats-changed';

function read<T>(key: string, empty: T): T {
  try { return JSON.parse(localStorage.getItem(key) || '') as T; } catch { return empty; }
}
const allSeats = () => read<Seat[]>(KEY, []);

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
  window.dispatchEvent(new CustomEvent(SEATS_EVENT));
  void syncSeats();
}

/** 今の時刻。端末の時計が遅れていても、クラウドの記録より必ず後にする */
const stamp = (after?: string): string => new Date(Math.max(Date.now(), after ? Date.parse(after) + 1 : 0)).toISOString();
const gone = (s: Seat): Seat => ({ ...s, seat: null, deleted: true, updatedAt: stamp(s.base) });

export function saveSeat(liveId: string, date: string, memberId: string, seat: SeatRecord, slot?: SlotKey): void {
  localStorage.setItem(LAST_MEMBER_KEY, memberId);
  const id = seatKey(liveId, date, memberId, slot), base = allSeats().find(s => s.id === id)?.base;
  write([{ id, liveId, date, memberId, seat, updatedAt: stamp(base), ...(base ? { base } : {}) }]);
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
    const id = seatKey(liveId, s.date, s.memberId, seatSlot(s.id)), there = out.get(id) ?? now.get(id);
    if (!there || there.deleted || there.updatedAt < s.updatedAt) out.set(id, { ...s, id, liveId, base: there?.base, updatedAt: stamp(there?.base) });
    out.set(s.id, gone(s));
  }
  write([...out.values()]);
}

/** 書き出したファイルから戻す。同じ席は新しい方を残す */
export function importSeats(list: unknown): void {
  if (!Array.isArray(list)) return;
  const now = new Map(allSeats().map(s => [s.id, s]));
  write((list as Seat[]).filter(s => s?.id && s.liveId && s.date && s.memberId && s.updatedAt
    && !(now.get(s.id) && now.get(s.id)!.updatedAt >= s.updatedAt))
    .map(s => ({ ...s, base: now.get(s.id)?.base })));
}

// ---------- クラウド ----------

/** off … つないでいない、missing … 席の関数がまだ無い、ok … 使える */
let cloud: 'off' | 'missing' | 'ok' = 'off';
let failed = false;

export interface SeatBackup {
  /** クラウドの準備ができていて、合言葉も入っている */
  ready: boolean;
  /** この端末で決めたこと。null はまだ決めていない */
  choice: 'on' | 'off' | null;
  /** 直前の同期に失敗した（圏外など） */
  failed: boolean;
  syncedAt: string | null;
}

export function seatBackup(): SeatBackup {
  const syncedAt = localStorage.getItem(SYNCED_KEY), choice = localStorage.getItem(BACKUP_KEY);
  return {
    // 前に使えた端末は、圏外で開いても同じ画面を出す
    ready: !!supabase && !!getPassphrase() && cloud !== 'missing' && (cloud === 'ok' || !!syncedAt),
    choice: choice === 'on' || choice === 'off' ? choice : null,
    failed, syncedAt,
  };
}

/** 席を変えずに、残すかどうかだけを決める。やめても、クラウドにもう残した席は消さない */
export function setSeatBackup(on: boolean): Promise<void> {
  localStorage.setItem(BACKUP_KEY, on ? 'on' : 'off');
  markSeatBackupAsked();
  if (!on) localStorage.removeItem(CONFLICT_KEY);
  window.dispatchEvent(new CustomEvent(SEATS_EVENT));
  return syncSeats();
}

export const seatBackupAsked = (): boolean => localStorage.getItem(ASKED_KEY) === '1';
export const markSeatBackupAsked = (): void => localStorage.setItem(ASKED_KEY, '1');

export interface SeatConflict { id: string; mine: Seat; cloud: Seat }

/** 端末とクラウドで席が違う物 */
export function seatConflicts(): SeatConflict[] {
  const map = new Map(getSeats().map(s => [s.id, s]));
  return Object.values(read<Record<string, Seat>>(CONFLICT_KEY, {}))
    .flatMap(c => (map.has(c.id) ? [{ id: c.id, mine: map.get(c.id)!, cloud: c }] : []));
}

export function resolveSeat(id: string, keep: 'mine' | 'cloud'): Promise<void> {
  const conflicts = read<Record<string, Seat>>(CONFLICT_KEY, {}), other = conflicts[id];
  const list = allSeats(), mine = list.find(s => s.id === id);
  if (!other || !mine) return Promise.resolve();
  delete conflicts[id];
  const next: Seat = keep === 'cloud' ? other : { ...mine, base: other.base, updatedAt: stamp(other.base) };
  localStorage.setItem(KEY, JSON.stringify(list.map(s => (s.id === id ? next : s))));
  localStorage.setItem(CONFLICT_KEY, JSON.stringify(conflicts));
  if (keep === 'cloud') localStorage.setItem(DIRTY_KEY, JSON.stringify(read<string[]>(DIRTY_KEY, []).filter(x => x !== id)));
  window.dispatchEvent(new CustomEvent(SEATS_EVENT));
  return syncSeats();
}

/** cloud … クラウドにある、waiting … これから送る、device … この端末だけ、conflict … どちらを残すか選ぶ */
export type SeatState = 'cloud' | 'waiting' | 'device' | 'conflict';
export function seatStates(): (id: string) => SeatState {
  const unsent = new Set(read<string[]>(DIRTY_KEY, [])), conflicts = read<Record<string, Seat>>(CONFLICT_KEY, {});
  const on = localStorage.getItem(BACKUP_KEY) === 'on';
  return id => (conflicts[id] ? 'conflict' : !unsent.has(id) ? 'cloud' : on ? 'waiting' : 'device');
}

let running: Promise<void> | null = null;
let again = false;

export function syncSeats(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    do { again = false; await run(); } while (again);
  })().finally(() => {
    running = null;
    window.dispatchEvent(new CustomEvent(SEATS_EVENT));
  });
  return running;
}

/** 中身が同じ席か（クラウドは項目の順番が変わる） */
const flat = (s: SeatRecord | null) => JSON.stringify([s?.level, s?.section, s?.row, s?.num, s?.text, s?.pin].map(x => x || null));

const toRow = (s: Seat): SeatRow => ({
  id: s.id, live_id: s.liveId, date: s.date, member_id: s.memberId,
  seat: s.seat, deleted: !!s.deleted, updated_at: s.updatedAt,
});

/** クラウドの行を端末に取り込み、これから送る席を返す */
function merge(rows: SeatRow[], sent: Map<string, Seat>, on: boolean): Seat[] {
  const now = new Map(allSeats().map(s => [s.id, s])), unsent = new Set(read<string[]>(DIRTY_KEY, []));
  const conflicts: Record<string, Seat> = {};
  for (const r of rows) {
    const at = new Date(r.updated_at).toISOString();
    const theirs: Seat = { id: r.id, liveId: r.live_id, date: r.date.slice(0, 10), memberId: r.member_id, seat: r.seat, updatedAt: at, base: at, ...(r.deleted ? { deleted: true } : {}) };
    let mine = now.get(r.id);
    if (!mine || !unsent.has(r.id)) { now.set(r.id, theirs); continue; }
    // 今送った物がそのまま入っていれば、そこまでは合っている（送っている間に直した分は、まだ送っていないまま）
    const was = sent.get(r.id);
    if (was && !!was.deleted === !!r.deleted && flat(was.seat) === flat(r.seat)) now.set(r.id, (mine = { ...mine, base: at }));
    if (!!mine.deleted === !!r.deleted && flat(mine.seat) === flat(r.seat)) {
      now.set(r.id, theirs);
      unsent.delete(r.id);
    } else if (mine.base !== at) {
      // 前に合わせた時から、クラウドも変わっている
      if (mine.deleted) { now.set(r.id, theirs); unsent.delete(r.id); }
      else if (!r.deleted) { if (on) conflicts[r.id] = theirs; }
      else now.set(r.id, { ...mine, base: at, updatedAt: stamp(at) });
    } else if (mine.updatedAt <= at) now.set(r.id, { ...mine, updatedAt: stamp(at) });
  }
  localStorage.setItem(KEY, JSON.stringify([...now.values()]));
  localStorage.setItem(DIRTY_KEY, JSON.stringify([...unsent]));
  localStorage.setItem(CONFLICT_KEY, JSON.stringify(conflicts));
  return on ? [...now.values()].filter(s => unsent.has(s.id) && !conflicts[s.id]) : [];
}

async function run(): Promise<void> {
  const pass = getPassphrase();
  if (!supabase || !pass || cloud === 'missing') return;
  const call = async (rows: Seat[]): Promise<SeatRow[] | null> => {
    const { data, error } = await supabase!.rpc('lt_seats_sync', { p_pass: pass, p_rows: rows.map(toRow) });
    if (!error) return (data ?? []) as SeatRow[];
    if (error.code === 'PGRST202' || error.code === '42883') cloud = 'missing';
    else {
      failed = true;
      // 合言葉の入れ直しは、本体の同期が案内する
      if (!isInvalidPassphraseError(error)) console.error('席の同期に失敗しました:', error);
    }
    return null;
  };
  try {
    // 先に受け取って比べてから送る。違う席を、気づかないまま上書きしないように
    const got = await call([]);
    if (!got) return;
    cloud = 'ok';
    const on = () => localStorage.getItem(BACKUP_KEY) === 'on';
    const send = merge(got, new Map(), on());
    if (send.length) {
      const back = await call(send);
      if (!back) return;
      merge(back, new Map(send.map(s => [s.id, s])), on());
    }
    failed = false;
    localStorage.setItem(SYNCED_KEY, new Date().toISOString());
  } catch (e) {
    failed = true;
    console.error('席の同期に失敗しました:', e);
  }
}
