// ============================================
// tickets — チケットの日時の保存（公演かツアーごと）
//   消した記録は deleted の印だけを残す（席と同じ）
// ============================================
import { DEFAULT_TIMING, type Mark, type Ticket, type Timing } from './ticketTimes.js';
import { lastSeatMember } from './seats.js';

const KEY = 'livetracker_tickets';
const PREFS_KEY = 'livetracker_ticket_prefs';
export const TICKETS_CHANGED = 'livetracker:tickets-changed';

function read<T>(key: string, empty: T): T {
  try { return (JSON.parse(localStorage.getItem(key) || '') ?? empty) as T; } catch { return empty; }
}
const tell = () => window.dispatchEvent(new CustomEvent(TICKETS_CHANGED));

export const getTickets = (): Ticket[] => read<Ticket[]>(KEY, []).filter(t => !t.deleted);
export const getTicket = (id: string): Ticket | null => getTickets().find(t => t.id === id) ?? null;

export function saveTicket(t: Ticket): void {
  const all = read<Ticket[]>(KEY, []).filter(x => x.id !== t.id);
  localStorage.setItem(KEY, JSON.stringify([...all, { ...t, updatedAt: new Date().toISOString() }]));
  tell();
}
export const newTicketId = (): string => `tk${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function markTicket(id: string, member: string, mark: Mark | null): void {
  const t = getTicket(id);
  if (t) saveTicket({ ...t, marks: { ...t.marks, [member]: mark } });
}
export function removeTicket(id: string): void {
  const t = getTicket(id);
  if (t) saveTicket({ ...t, deleted: true });
}

/** この端末での知らせ方 */
export interface TicketPrefs { member: string; timing: Timing }
export function getTicketPrefs(): TicketPrefs {
  const p = read<Partial<TicketPrefs>>(PREFS_KEY, {});
  return { member: p.member || lastSeatMember() || '', timing: { ...DEFAULT_TIMING, ...p.timing } };
}
export function saveTicketPrefs(p: Partial<TicketPrefs>): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ ...getTicketPrefs(), ...p }));
  tell();
}
