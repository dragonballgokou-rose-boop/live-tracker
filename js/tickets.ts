// ============================================
// tickets — チケットの日時の保存（公演かツアーごと）
//
//   端末に保存し、クラウドにチケットの関数（lt_tickets_sync）があれば送る。通知はクラウドから届くので、
//   関数がまだ無い間や、送る仕組みが止まっている間は、画面で「まだ届かない」と伝える（ticketCloud）。
//   日時は後から直した方、申込や当落の印は人ごとに新しい方を残す。
//   消した記録は deleted の印だけを残す（ほかの端末の古い記録で戻らないように）。
// ============================================

import { supabase } from './supabase.js';
import { getPassphrase, isInvalidPassphraseError } from './passphrase.js';
import { DEFAULT_TIMING, type DateKey, type Mark, type Ticket, type TicketDate, type TicketKind, type Timing } from './ticketTimes.js';
import { lastSeatMember } from './seats.js';
import { currentEndpoint } from './push.js';

const KEY = 'livetracker_tickets';
/** まだクラウドに送っていない記録の id */
const DIRTY_KEY = 'livetracker_tickets_unsent';
const PREFS_KEY = 'livetracker_ticket_prefs';
/** クラウドに届いている、この端末の知らせ方（宛先と中身） */
const PUSH_SENT_KEY = 'livetracker_ticket_push_sent';
export const TICKETS_CHANGED = 'livetracker:tickets-changed';

function read<T>(key: string, empty: T): T {
  try { return (JSON.parse(localStorage.getItem(key) || '') ?? empty) as T; } catch { return empty; }
}
const all = () => read<Ticket[]>(KEY, []);
const tell = () => window.dispatchEvent(new CustomEvent(TICKETS_CHANGED));

export const getTickets = (): Ticket[] => all().filter(t => !t.deleted);
/** 消した印も含めた全部。公式から入れる時に、消した物を入れ直さないために見る */
export const allTickets = (): Ticket[] => all();
/** 公式から入れる。時刻は渡された物のまま（本人が後から直した物や消した物に勝たないように） */
export const putTickets = (list: Ticket[]): void => write(list);
export const getTicket = (id: string): Ticket | null => getTickets().find(t => t.id === id) ?? null;
export const newTicketId = (): string => `tk${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const markOf = (t: Ticket, member: string): Mark | null => t.marks[member]?.s ?? null;

function write(changed: Ticket[]): void {
  if (!changed.length) return;
  const map = new Map(all().map(t => [t.id, t]));
  for (const t of changed) map.set(t.id, t);
  localStorage.setItem(KEY, JSON.stringify([...map.values()]));
  localStorage.setItem(DIRTY_KEY, JSON.stringify([...new Set([...read<string[]>(DIRTY_KEY, []), ...changed.map(t => t.id)])]));
  tell();
  void syncTickets();
}
const now = () => new Date().toISOString();

export function saveTicket(t: Ticket): void {
  write([{ ...t, updatedAt: now() }]);
}
export function markTicket(id: string, member: string, mark: Mark | null): void {
  const t = getTicket(id);
  if (t) write([{ ...t, marks: { ...t.marks, [member]: { s: mark, at: now() } } }]);
}
export function removeTickets(match: (t: Ticket) => boolean): void {
  write(getTickets().filter(match).map(t => ({ ...t, deleted: true, updatedAt: now() })));
}
/** 公演の写しを消す前に、付いている受付を残る公演へ移す */
export function moveTickets(to: (liveId: string) => string): void {
  write(getTickets().filter(t => to(t.liveId) !== t.liveId).map(t => ({ ...t, liveId: to(t.liveId), updatedAt: now() })));
}

/** 2つの記録を合わせる。日時などは後から直した方、印は人ごとに新しい方 */
function merge(a: Ticket, b: Ticket): Ticket {
  const base = b.updatedAt > a.updatedAt ? b : a, marks = { ...a.marks };
  for (const [k, m] of Object.entries(b.marks)) if (!marks[k] || m.at > marks[k]!.at) marks[k] = m;
  return { ...base, marks };
}

/** 書き出したファイルから戻す */
export function importTickets(list: unknown): void {
  if (!Array.isArray(list)) return;
  const mine = new Map(all().map(t => [t.id, t]));
  write((list as Ticket[]).filter(t => t?.id && t.liveId && t.kind && t.dates && t.updatedAt)
    .map(t => { const x = { ...t, marks: t.marks ?? {} }, m = mine.get(t.id); return m ? merge(m, x) : x; }));
}

/** この端末での知らせ方。端末の方を正とし、変わるたびにクラウドへ伝える */
/** auto 公式の案内から自動で入れるか / kinds 入れる受付（空なら全部） */
export interface TicketPrefs { on: boolean; member: string; timing: Timing; auto: boolean; kinds: string[] }
export function getTicketPrefs(): TicketPrefs {
  const p = read<Partial<TicketPrefs>>(PREFS_KEY, {});
  return { on: !!p.on, member: p.member || lastSeatMember() || '', timing: { ...DEFAULT_TIMING, ...p.timing }, auto: p.auto !== false, kinds: p.kinds ?? [] };
}
export function saveTicketPrefs(p: Partial<TicketPrefs>): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ ...getTicketPrefs(), ...p }));
  tell();
  void syncTickets();
}

// ---------- クラウド ----------

interface TicketRow {
  id: string; live_id: string; kind: string; name: string;
  dates: Partial<Record<DateKey, TicketDate>>; marks: Ticket['marks']; deleted: boolean; updated_at: string;
}

/**
 * unknown … まだ確かめていない / off … 合言葉が無い、つながらない / missing … 設定がまだ /
 * stopped … 設定はあるが、送る仕組みが10分以上動いていない / ok … 通知が届く
 */
export type TicketCloud = 'unknown' | 'off' | 'missing' | 'stopped' | 'ok';
let cloud: TicketCloud = 'unknown';
export const ticketCloud = (): TicketCloud => cloud;
function setCloud(next: TicketCloud): void {
  if (next === cloud) return;
  cloud = next;
  tell();
}

/** 知らせ方をクラウドへ伝える。合言葉が要る（日時が、知らない人の端末へ届かないように） */
async function sendPrefs(pass: string): Promise<void> {
  const endpoint = await currentEndpoint();
  if (!supabase || !endpoint) return;
  const p = getTicketPrefs(), want = p.on ? { member: p.member, timing: p.timing } : null, key = `${endpoint} ${JSON.stringify(want)}`;
  const was = localStorage.getItem(PUSH_SENT_KEY);
  if (key === was || (!want && !was)) return;
  const { error } = await supabase.rpc('lt_push_ticket', { p_pass: pass, p_endpoint: endpoint, p_ticket: want });
  if (error) throw error;
  localStorage.setItem(PUSH_SENT_KEY, key);
}

let running: Promise<void> | null = null;
let again = false;

export function syncTickets(): Promise<void> {
  if (running) { again = true; return running; }
  running = run().finally(() => {
    running = null;
    if (again) { again = false; void syncTickets(); }
  });
  return running;
}

async function run(): Promise<void> {
  const pass = getPassphrase();
  if (!supabase || !pass) { setCloud('off'); return; }
  const unsent = new Set(read<string[]>(DIRTY_KEY, [])), sent = all().filter(t => unsent.has(t.id));
  try {
    const { data, error } = await supabase.rpc('lt_tickets_sync', {
      p_pass: pass,
      p_rows: sent.map((t): TicketRow => ({
        id: t.id, live_id: t.liveId, kind: t.kind, name: t.name, dates: t.dates, marks: t.marks, deleted: !!t.deleted, updated_at: t.updatedAt,
      })),
    });
    if (error) {
      if (error.code === 'PGRST202' || error.code === '42883') setCloud('missing');
      else {
        setCloud('off');
        // 合言葉の入れ直しは、本体の同期が案内する
        if (!isInvalidPassphraseError(error)) console.error('チケットの同期に失敗しました:', error);
      }
      return;
    }
    if (!data) { setCloud('off'); return; }
    const got = data as { rows: TicketRow[]; alive: boolean };
    const map = new Map(all().map(t => [t.id, t])), was = new Map(sent.map(t => [t.id, JSON.stringify(t)]));
    // 送っている間に直した物は、まだ送っていないままにする
    localStorage.setItem(DIRTY_KEY, JSON.stringify(read<string[]>(DIRTY_KEY, []).filter(id => was.get(id) !== JSON.stringify(map.get(id)))));
    for (const r of got.rows ?? []) {
      const t: Ticket = {
        id: r.id, liveId: r.live_id, kind: r.kind as TicketKind, name: r.name, dates: r.dates, marks: r.marks,
        updatedAt: new Date(r.updated_at).toISOString(), ...(r.deleted ? { deleted: true } : {}),
      };
      const mine = map.get(t.id);
      map.set(t.id, mine ? merge(mine, t) : t);
    }
    localStorage.setItem(KEY, JSON.stringify([...map.values()]));
    await sendPrefs(pass);
    cloud = got.alive ? 'ok' : 'stopped';
    tell();
  } catch (e) {
    setCloud('off');
    console.error('チケットの同期に失敗しました:', e);
  }
}
