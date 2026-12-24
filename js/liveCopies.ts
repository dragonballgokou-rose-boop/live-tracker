// ============================================
// liveCopies — 同じ公演の写しを、消さずに1つにまとめて見せる
//
//   前の公式同期は、ツアーの相手として「同じ名前の子公演」を選ぶことがあり、その公演を
//   ツアーに変えて、下に全公演をもう一度作っていた。同期のたびに増えるので、
//   同じツアーがいくつも並び、公演数も実際より多くなる。
//
//   ここは読む時の見え方だけを直す。保存してあるデータは書き換えない。
//   - ツアーの中にある同じ名前のツアー、日程が重なる同じ名前のツアー … 1つにまとめる
//   - その中で日程・会場・開演時刻が食い違わない公演 … 1つにまとめる
//   - 参戦の記録や自分で書いたメモが付いている公演は、写しでも隠さない
//   - 同じツアーに自分で足した公演（昼と夜など）は、写しとはみなさない
// ============================================
import type { Attendance, Live } from './types.js';

export interface CollapsedLives {
  lives: Live[];
  /** 見えている公演・ツアーの id → まとめた写しの id（ツアーの分には、公演として見せている物も入る） */
  hiddenBy: Map<string, string[]>;
}

/** node … 保存データで親になっているツアー。turned … 公演からツアーに変わっていた物 */
interface Show { live: Live; node: string; turned?: boolean }

const day = (s?: string | null) => (s || '').slice(0, 10);
const startOf = (l: Live) => day(l.dateStart || l.date);
const endOf = (l: Live) => day(l.dateEnd || l.dateStart || l.date);
const key = (s?: string | null) => (s || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
/** 「東京・有明アリーナ」と「有明アリーナ」は同じ会場 */
const venueKey = (s?: string | null) => key((s || '').normalize('NFKC').replace(/^[^・\s]{2,3}・/, ''));
const either = (a: string, b: string) => !a || !b || a === b;
const isTour = (l?: Live) => l?.eventType === 'tour';
/** 同期が書いた行を除いた、本人のメモ */
const ownMemo = (l: Live) => (l.memo || '')
  .replace(/^.*\[公式データ由来\].*$/gm, '').replace(/^ソース:.*$/gm, '')
  .replace(/\[official-id:[^\]]*\]|\[stage\]/g, '').trim();
const age = (l: Live) => l.createdAt || '9';

export function collapseCopies(raw: Live[], attendance: Attendance[]): CollapsedLives {
  const byId = new Map(raw.map(l => [l.id, l]));
  const recorded = new Set<string>();
  for (const a of attendance) {
    if (a.status && a.status !== 'undecided') recorded.add(String(a.liveId).replace(/_\d{4}-\d{2}-\d{2}$/, ''));
  }
  const hasRecord = (l: Live) => recorded.has(l.id);
  const hiddenBy = new Map<string, string[]>();
  const hide = (shown: string, copy: string) => hiddenBy.set(shown, [...(hiddenBy.get(shown) ?? []), copy]);

  // ── ツアー: 同じ名前のツアーの中にある物は、いちばん上へ ──
  const topOf = (t: Live): Live => {
    let top = t;
    for (const seen = new Set([t.id]); ;) {
      const p = top.parentId ? byId.get(top.parentId) : undefined;
      if (!p || !isTour(p) || seen.has(p.id) || key(p.name) !== key(t.name)) return top;
      seen.add(p.id);
      top = p;
    }
  };
  const kidsRange = new Map<string, [string, string]>();
  for (const l of raw) {
    const s = startOf(l);
    if (!l.parentId || !s) continue;
    const r = kidsRange.get(l.parentId);
    kidsRange.set(l.parentId, r ? [s < r[0] ? s : r[0], endOf(l) > r[1] ? endOf(l) : r[1]] : [s, endOf(l)]);
  }
  const range = (t: Live) => (startOf(t) ? [startOf(t), endOf(t)] as const : kidsRange.get(t.id));

  // ── 別々に登録された同じツアー（名前が同じで日程が重なる）も1つに ──
  const leader = new Map<string, Live>();
  const tours = raw.filter(isTour);
  const tops = tours.filter(t => topOf(t) === t)
    .sort((a, b) => +!!b.color - +!!a.color || age(a).localeCompare(age(b)));
  tops.forEach((t, i) => {
    const r = range(t);
    const same = r && !hasRecord(t) && !ownMemo(t) && !t.parentId ? tops.slice(0, i).find(o => {
      const q = range(o);
      return leader.get(o.id) === o && !o.parentId && q && key(o.name) === key(t.name)
        && either(key(o.artist), key(t.artist)) && q[0] <= r[1] && r[0] <= q[1];
    }) : undefined;
    leader.set(t.id, same ?? t);
  });
  for (const t of tours) if (!leader.has(t.id)) leader.set(t.id, leader.get(topOf(t).id) ?? t);

  /** ツアーと初日 → そこで始まる公演（いちばん短い物） */
  const firstShow = new Map<string, Live>();
  for (const l of raw) {
    const lead = !isTour(l) && l.parentId ? leader.get(l.parentId) : undefined;
    if (!lead || !startOf(l)) continue;
    const k = `${lead.id}|${startOf(l)}`, o = firstShow.get(k);
    if (!o || endOf(l) < endOf(o)) firstShow.set(k, l);
  }

  const out: Live[] = [];
  const shows: Show[] = [];
  for (const l of raw) {
    if (isTour(l)) {
      const lead = leader.get(l.id)!;
      if (lead === l) { out.push(l); continue; }
      hide(lead.id, l.id);
      // 公演がツアーに変わった物。元の公演として数える。会場は消え、終わりの日もツアー全体の日に
      // 変わっていることがあるので、同じ日に始まる写しに合わせる
      if (topOf(l) !== l && startOf(l)) {
        const twin = firstShow.get(`${lead.id}|${startOf(l)}`);
        if (twin) shows.push({ live: { ...l, eventType: 'live', parentId: lead.id, dateEnd: twin.dateEnd, venue: l.venue || twin.venue, prefecture: l.prefecture || twin.prefecture }, node: l.parentId!, turned: true });
        else if (hasRecord(l) || ownMemo(l)) shows.push({ live: { ...l, eventType: 'live', parentId: lead.id }, node: l.parentId! });
      }
      continue;
    }
    let p = l.parentId ? byId.get(l.parentId) : undefined;
    for (let n = 0; p && !isTour(p) && p.parentId && n < 9; n++) p = byId.get(p.parentId);
    const lead = p && isTour(p) ? leader.get(p.id)! : null;
    if (lead) shows.push({ live: lead.id === l.parentId ? l : { ...l, parentId: lead.id }, node: l.parentId! });
    // ツアーに入っていない物は、同期が付けた公式の番号まで同じ時だけ写しとみなす
    else if (l.officialId && !l.parentId) shows.push({ live: l, node: l.id });
    else out.push(l);
  }

  // ── 公演: 同じ日程どうしを1対1で突き合わせる ──
  const groups = new Map<string, Show[]>();
  for (const s of shows) {
    const l = s.live;
    const k = [l.parentId || l.officialId, key(l.name), startOf(l), endOf(l)].join('|');
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  for (const list of groups.values()) {
    if (list.length === 1 && !list[0]!.turned) { out.push(list[0]!.live); continue; }
    const slots: { items: Show[] }[] = [];
    const fits = (a: Live, b: Live) =>
      either(venueKey(a.venue), venueKey(b.venue)) && either(a.startTime || '', b.startTime || '');
    const close = (a: Live, b: Live) =>
      +(venueKey(a.venue) === venueKey(b.venue)) + 2 * +((a.startTime || '') === (b.startTime || ''));
    // いちばん上のツアーに付いている物から順に置く
    list.sort((a, b) => +(b.node === b.live.parentId) - +(a.node === a.live.parentId) || a.node.localeCompare(b.node));
    for (const s of list) {
      const free = slots.filter(x => !x.items.some(i => i.node === s.node) && x.items.every(i => fits(i.live, s.live)));
      free.sort((a, b) => close(b.items[0]!.live, s.live) - close(a.items[0]!.live, s.live));
      if (free[0]) free[0].items.push(s); else slots.push({ items: [s] });
    }
    for (const { items } of slots) {
      // 記録やメモが付いている物は残す。同じメモの写しは1つでよい
      const keep = items.filter(i => hasRecord(i.live));
      for (const i of items) {
        const memo = ownMemo(i.live);
        if (memo && !keep.some(k => k === i || ownMemo(k.live) === memo)) keep.push(i);
      }
      // 相手のいない「変わっていた物」は、同じ日に始まる公演が別に見えているので出さない
      if (!keep.length && items.every(i => i.turned)) continue;
      const shown = keep.length ? keep : [items.find(i => i.live.venue && !isTour(byId.get(i.live.id))) ?? items[0]!];
      // 見せる物に空いている欄があれば、写しの値で埋めて見せる
      const from = (f: 'venue' | 'prefecture' | 'openTime' | 'startTime') => items.find(i => i.live[f])?.live[f] ?? null;
      for (const { live: l } of shown) {
        out.push({
          ...l,
          venue: l.venue || from('venue'), prefecture: l.prefecture || from('prefecture'),
          openTime: l.openTime || from('openTime'), startTime: l.startTime || from('startTime'),
          dayTimes: l.dayTimes?.length ? l.dayTimes : items.find(i => i.live.dayTimes?.length)?.live.dayTimes ?? l.dayTimes,
        });
      }
      for (const i of items) if (!shown.includes(i)) hide(shown[0]!.live.id, i.live.id);
    }
  }
  return { lives: out, hiddenBy };
}
