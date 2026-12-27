// ============================================
// slotAsk — 前に1日単位で付けた参戦を、昼か夜かに分けてもらう欄（集計表と公演の詳細で使う）
//
//   1日単位の記録は書き換えず、選んだ公演に同じ状態を付けるだけ。選ばなかった方は「未定」のまま。
//   「元に戻す」は公演ごとの分を未定にする。すると、また昼夜未選択に戻る。
// ============================================
import { slotsOf, slotStatus } from '../daySlots.js';
import { getLiveById, setSlotAttendance } from '../store.js';
import type { AttendanceStatus, Live, Member } from '../types.js';

export const STATUS_WORD: Record<AttendanceStatus, string> = { going: '参戦', planned: '参戦予定', not_going: '不参戦', undecided: '未定' };
/** 選び終えた人 → その答え */
export type Done = Map<string, string>;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const face = (m: Member) => `<span class="slot-ask-avatar" style="background:${esc(m.color)}">${m.avatar ? `<img src="${esc(m.avatar)}" alt="" />` : esc(m.name.charAt(0))}</span>`;

/** 選んでもらう人がいなければ空 */
export function slotAskHtml(live: Live, ds: string, members: Member[], done: Done = new Map()): string {
  const slots = slotsOf(live, ds);
  if (!slots.length) return '';
  const rows = members.flatMap(m => {
    const { pending } = slotStatus(live, ds, m.id, slots), said = done.get(m.id);
    if (!pending && !said) return [];
    const btn = (pick: string, text: string) => `<button type="button" data-pick="${pick}" data-live="${esc(live.id)}" data-date="${ds}" data-member="${esc(m.id)}">${esc(text)}</button>`;
    const picks = pending
      ? [...slots.map(s => btn(s.key, s.short)), btn('all', slots.length > 2 ? '全部' : '両方'), ...(pending === 'not_going' ? [btn('none', '行かない')] : [])]
      : [btn('undo', '元に戻す')];
    return [`<div class="slot-ask-row"><span class="slot-ask-who">${face(m)}<span><b>${esc(m.nickname || m.name)}</b><small>${esc(pending ? STATUS_WORD[pending] : said)}</small></span></span><span class="slot-ask-picks">${picks.join('')}</span></div>`];
  });
  if (!rows.length) return '';
  return `<strong>${+ds.slice(5, 7)}/${+ds.slice(8)}は、${slots.length > 2 ? 'どの公演' : '昼と夜のどちら'}に行きますか？</strong>
    <p>前に付けた記録は1日分です。選ぶまで、そのまま残しています。</p>${rows.join('')}`;
}

/** 押した答えを残す。画面に出す答えを返す（元に戻した時は空） */
export function applySlotPick(b: HTMLElement): Done | null {
  const { live: id, date, member, pick } = b.dataset, live = id ? getLiveById(id) : null;
  if (!live || !date || !member || !pick) return null;
  const slots = slotsOf(live, date), { pending } = slotStatus(live, date, member, slots);
  const put = (list: typeof slots, s: AttendanceStatus) => setSlotAttendance(live.id, date, member, Object.fromEntries(list.map(x => [x.key, s])));
  if (pick === 'undo') { put(slots, 'undecided'); return new Map(); }
  if (pick === 'none') { put(slots, 'not_going'); return new Map([[member, '行かない']]); }
  const status = !pending || pending === 'not_going' ? 'going' : pending, on = slots.filter(s => pick === 'all' || pick === s.key);
  put(on, status);
  return new Map([[member, `${on.map(s => s.short).join('と')}に${STATUS_WORD[status]}`]]);
}
