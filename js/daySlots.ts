// ============================================
// daySlots — その日が昼夜2公演なら、公演ごとに分けて見せるための情報
//
//   公演の分かれ方は、公式の案内（official-shows.json）か、ライブの編集で足した昼夜から。
//   公式がまだ読めない時や、後から公式の昼夜が無くなった時も、公演ごとの記録が付いていれば分けたまま見せる。
// ============================================
import { entryOf, showsOn, teamColor, teamLabel, type Show } from './calendarShows.js';
import { dayRecords, recordedSlots } from './store.js';
import { isYes, readSlots, slotKeyOf, slotName, type SlotKey } from './showSlots.js';
import type { AttendanceStatus, Live } from './types.js';

export interface DaySlot {
  key: SlotKey;
  /** 「昼公演」「1部」 */
  name: string;
  /** 「昼」「1部」 */
  short: string;
  team?: string;
  color?: string;
  start?: string;
  open?: string;
  /** 記録はあるが、公式の案内にこの回が無い */
  gone?: boolean;
}

/** その日の公演。1公演だけの日は空（今までどおり1日単位で扱う） */
export function slotsOf(live: Live, ds: string): DaySlot[] {
  const list = showsOn(live, ds), kept = recordedSlots(live.id, ds);
  if (list.length < 2 && !kept.length) return [];
  const e = entryOf(live), out = new Map<SlotKey, DaySlot>();
  const add = (key: SlotKey, s: Show, more: Partial<DaySlot> = {}) => {
    const short = s.slot || slotName(key).replace(/公演$/, '');
    out.set(key, { key, short, name: /部$|公演/.test(short) ? short : `${short}公演`, team: s.team && teamLabel(s.team), color: teamColor(e, s.team) ?? undefined, start: s.start, open: s.open, ...more });
  };
  if (list.length > 1) list.slice(0, 3).forEach((s, i) => add(slotKeyOf(s.slot, i), s));
  const known = out.size > 1 || !!e?.days[ds];
  for (const key of (out.size ? kept : [...new Set<SlotKey>(['1', '2', ...kept])].sort())) if (!out.has(key)) add(key, {}, known ? { gone: true } : {});
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** その人の、公演ごとの状態と、昼夜未選択かどうか */
export function slotStatus(live: Live, ds: string, memberId: string, slots: DaySlot[]): { of: Record<string, AttendanceStatus>; pending: AttendanceStatus | null } {
  const { day, slots: rows } = dayRecords(live.id, ds, memberId);
  return readSlots(day, rows, slots.map(s => s.key));
}

/** 「昼」「昼と夜」「昼夜未選択」。1公演の日は空 */
export function slotNote(live: Live, ds: string, memberId: string): string {
  const slots = slotsOf(live, ds);
  if (!slots.length) return '';
  const { of, pending } = slotStatus(live, ds, memberId, slots);
  return pending ? '昼夜未選択' : slots.filter(s => isYes(of[s.key])).map(s => s.short).join('と');
}

const SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>';
const MOON = '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>';
export const slotIcon = (key: SlotKey, size = 15): string => (key === '3' ? '' : `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${key === '1' ? SUN : MOON}</svg>`);

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** 「昼公演 SMILE 13:30開演」の行。色だけでなく、文字と印でもわかるように */
export function slotLine(s: DaySlot): string {
  return `<span class="slot-line"><b class="slot-name">${slotIcon(s.key)}${esc(s.name)}</b>${s.team ? `<b class="show-team"${s.color ? ` style="--c:${esc(s.color)}"` : ''}>${esc(s.team)}</b>` : ''}${s.start ? `<span>開演 ${esc(s.start)}</span>` : ''}${s.gone ? '<span class="slot-gone">公式の案内にありません</span>' : ''}</span>`;
}
