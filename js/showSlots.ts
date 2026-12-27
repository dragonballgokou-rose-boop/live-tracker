// ============================================
// showSlots — 昼夜2公演の日の、公演ごとの参戦と席の残し方
//
//   参戦   … 宛先は '公演id_日付#1'（昼・1部）、'#2'（夜・2部）。1日単位の '公演id_日付' とは別の行
//   席     … id の後ろに '|#1' を足す
//   どちらも今の表のまま残せる。前の版のアプリは、この行を読み飛ばすだけで消さない。
//
//   1日単位の記録は書き換えない。「行く」が付いていて、昼か夜かがまだわからない人は「昼夜未選択」とし、本人に選んでもらう。
//   選んだ後に昼も夜も「未定」へ戻すと、昼夜未選択に戻る（行を消すと、ほかの端末の写しから戻ってきてしまうため、消さない）。
//   このファイルは計算だけ。ほかの js を読まない（store.ts から使うため）。
// ============================================
import type { Attendance, AttendanceStatus } from './types.js';

export type SlotKey = '1' | '2' | '3';

/** 公式の「昼」「夜」「1部」→ 番号。言い方が後で変わっても同じ公演とわかるように、番号で残す */
export function slotKeyOf(label: string | undefined, index: number): SlotKey {
  const s = (label || '').normalize('NFKC');
  if (/昼|1部/.test(s)) return '1';
  if (/夜|2部/.test(s)) return '2';
  return String(Math.min(index, 2) + 1) as SlotKey;
}
export const slotName = (key: SlotKey): string => ({ 1: '昼公演', 2: '夜公演', 3: '3公演目' })[key];

/** 宛先から日付と昼夜を外して、公演の id にする */
export const baseKey = (liveKey: string): string => liveKey.replace(/_\d{4}-\d{2}-\d{2}(?:#\d)?$/, '');

const clean = (s: string | null | undefined): AttendanceStatus => (s === 'not-going' ? 'not_going' : s || 'undecided') as AttendanceStatus;
export const isYes = (s?: string | null): boolean => s === 'going' || s === 'planned';

/** 公演ごとの記録から「その日に行くか」。まだ答えが無ければ null（1日単位の記録を使う） */
function dayOf(slots: Attendance[]): AttendanceStatus | null {
  const all = slots.map(a => clean(a.status));
  if (all.includes('going')) return 'going';
  if (all.includes('planned')) return 'planned';
  return all.length > 1 && all.every(s => s === 'not_going') ? 'not_going' : null;
}

/** rows … 宛先と人 → 記録、slots … 日と人 → 公演ごとの記録、status … 宛先と人 → 状態（日の分は、公演ごとの記録も合わせた物）、answered … 日 → 答えのある回 */
export function dayIndex(attendance: Attendance[]): {
  rows: Map<string, Attendance>; slots: Map<string, Partial<Record<SlotKey, Attendance>>>; status: Map<string, AttendanceStatus>; answered: Map<string, SlotKey[]>;
} {
  const rows = new Map<string, Attendance>(), slots = new Map<string, Partial<Record<SlotKey, Attendance>>>();
  const status = new Map<string, AttendanceStatus>(), answered = new Map<string, SlotKey[]>();
  for (const a of attendance) {
    const m = /^(.*_\d{4}-\d{2}-\d{2})#([123])$/.exec(a.liveId);
    rows.set(`${a.liveId}|${a.memberId}`, a);
    status.set(`${a.liveId}|${a.memberId}`, a.status);
    if (!m) continue;
    const k = `${m[1]}|${a.memberId}`, slot = m[2] as SlotKey;
    slots.set(k, { ...slots.get(k), [slot]: a });
    if (clean(a.status) !== 'undecided') answered.set(m[1]!, [...new Set([...(answered.get(m[1]!) ?? []), slot])].sort());
  }
  for (const [k, list] of slots) { const s = dayOf(Object.values(list)); if (s) status.set(k, s); }
  return { rows, slots, status, answered };
}

/** 1日単位の記録と公演ごとの記録から、画面に出す状態を決める */
export function readSlots(day: Attendance | null, slots: Partial<Record<SlotKey, Attendance>>, keys: SlotKey[]): {
  of: Record<string, AttendanceStatus>;
  /** 昼夜未選択。付けてある1日単位の状態 */
  pending: AttendanceStatus | null;
} {
  const was = clean(day?.status), got = keys.map(k => (slots[k] ? clean(slots[k]!.status) : null));
  const yes = got.some(isYes), latest = Object.values(slots).map(a => a.updatedAt || '').sort().pop() ?? '';
  // 選んだ後に、前の版の画面から1日単位で「不参戦」に変わった時も、もう一度選んでもらう
  const turned = yes && was === 'not_going' && (day?.updatedAt || '') > latest;
  const pending = turned || (isYes(was) && !yes && !got.every(s => s === 'not_going')) ? was : null;
  // 1日単位の「不参戦」は、昼も夜も行かないということ
  return { of: Object.fromEntries(keys.map((k, i) => [k, got[i] ?? (was === 'not_going' ? 'not_going' : 'undecided')])), pending };
}

// ---------- 席 ----------
export const seatSlot = (seatId: string): SlotKey | undefined => /\|#([123])$/.exec(seatId)?.[1] as SlotKey | undefined;
export const seatKey = (liveId: string, date: string, memberId: string, slot?: SlotKey): string => `${liveId}|${date}|${memberId}${slot ? `|#${slot}` : ''}`;
