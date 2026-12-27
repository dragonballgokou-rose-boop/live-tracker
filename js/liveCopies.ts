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
//   - 写しに付いている参戦の記録は、見せる方の公演の記録として読む（homeOf）。どこにも移せない記録は無い
//   - 自分で書いたメモが付いている公演は、写しでも隠さない
//   - 同じツアーに自分で足した公演（昼と夜など）は、写しとはみなさない
// ============================================
import type { Attendance, Live } from './types.js';

export interface CollapsedLives {
  lives: Live[];
  /** 見えている公演・ツアーの id → まとめた写しの id（ツアーの分には、公演として見せている物も入る） */
  hiddenBy: Map<string, string[]>;
  /** 保存してある記録の宛先（'公演id'、'公演id_日付'、昼夜は '公演id_日付#1'）→ 見えている公演での宛先 */
  homeOf: (liveKey: string) => string;
  /** 宛先を見えている公演に直した参戦の記録 */
  attendance: Attendance[];
}

/** node … 保存データで親になっているツアー。turned … 公演からツアーに変わっていた物 */
interface Show { live: Live; node: string; turned?: boolean }

const MERGED_SINCE = '2026-12-24T07:30:00';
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
  const hiddenBy = new Map<string, string[]>();
  const hide = (shown: string, copy: string) => hiddenBy.set(shown, [...(hiddenBy.get(shown) ?? []), copy]);

  const parentTour = (l: Live) => { const p = l.parentId ? byId.get(l.parentId) : undefined; return isTour(p) ? p : undefined; };

  // ── ツアー: 同じ名前のツアーの中にある物は、いちばん上へ ──
  const topOf = (t: Live): Live => {
    let top = t;
    for (const seen = new Set([t.id]); ;) {
      const p = parentTour(top);
      if (!p || seen.has(p.id) || key(p.name) !== key(t.name)) return top;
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
    .sort((a, b) => +!!parentTour(a) - +!!parentTour(b) || +!!b.color - +!!a.color || age(a).localeCompare(age(b)) || a.id.localeCompare(b.id));
  tops.forEach((t, i) => {
    const r = range(t);
    const same = r ? tops.slice(0, i).find(o => {
      const q = range(o);
      return leader.get(o.id) === o && q && key(o.name) === key(t.name)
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
  const alone: Live[] = [];
  for (const l of raw) {
    if (isTour(l)) {
      const lead = leader.get(l.id)!;
      if (lead === l) {
        const memo = tours.filter(t => t !== l && leader.get(t.id) === l).map(ownMemo).filter((m, i, a) => m && a.indexOf(m) === i && !ownMemo(l).includes(m));
        // 日程は、まとめたツアーのうちいちばん広い範囲
        const all = tours.filter(t => leader.get(t.id) === l && startOf(t));
        const first = all.map(startOf).sort()[0], last = all.map(endOf).sort().pop();
        out.push(all.length < 2 ? l : {
          ...l,
          dateStart: first! < startOf(l) || !startOf(l) ? first : l.dateStart,
          dateEnd: last! > endOf(l) ? last : l.dateEnd,
          memo: memo.length ? [l.memo, ...memo].filter(Boolean).join('\n') : l.memo,
        });
        continue;
      }
      hide(lead.id, l.id);
      // 公演がツアーに変わった物。元の公演として数える。会場は消え、終わりの日もツアー全体の日に
      // 変わっていることがあるので、同じ日に始まる写しに合わせる
      if (topOf(l) !== l && startOf(l)) {
        const twin = firstShow.get(`${lead.id}|${startOf(l)}`);
        if (twin) shows.push({ live: { ...l, eventType: 'live', parentId: lead.id, dateEnd: twin.dateEnd, venue: l.venue || twin.venue, prefecture: l.prefecture || twin.prefecture }, node: l.parentId!, turned: true });
        else shows.push({ live: { ...l, eventType: 'live', parentId: lead.id }, node: l.parentId! });
      }
      continue;
    }
    let p: Live | undefined = l.parentId ? byId.get(l.parentId) : undefined;
    for (let n = 0; p && !isTour(p) && p.parentId && n < 9; n++) p = byId.get(p.parentId);
    const lead = p && isTour(p) ? leader.get(p.id)! : null;
    if (lead) shows.push({ live: lead.id === l.parentId ? l : { ...l, parentId: lead.id }, node: l.parentId! });
    else if (startOf(l)) alone.push(l);
    else out.push(l);
  }

  // ツアーに入っていない物は、名前・日程・会場まで同じ物が同期からも入っている時だけ写しとみなす
  // （自分で昼と夜を分けて入れた物は、そのまま見せる）
  const same = (l: Live) => [key(l.artist), key(l.name), startOf(l), endOf(l)].join('|');
  const official = (l: Live) => !!l.officialId || (l.memo || '').includes('[公式データ由来]');
  const inTour = new Map(shows.map(s => [same(s.live), s.live.parentId!]));
  const synced = new Set(alone.filter(official).map(same));
  for (const l of alone) {
    const home = inTour.get(same(l));
    if (home && l.venue) shows.push({ live: { ...l, parentId: home }, node: l.id });
    else if (synced.has(same(l)) && (l.venue || official(l))) shows.push({ live: l, node: l.id });
    else out.push(l);
  }

  // ── 公演: 同じ日程どうしを1対1で突き合わせる ──
  const groups = new Map<string, Show[]>();
  for (const s of shows) {
    const l = s.live;
    const k = [l.parentId || key(l.artist), key(l.name), startOf(l), endOf(l)].join('|');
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
    list.sort((a, b) => +(b.node === b.live.parentId) - +(a.node === a.live.parentId) || a.node.localeCompare(b.node) || a.live.id.localeCompare(b.live.id));
    for (const s of list) {
      const free = slots.filter(x => !x.items.some(i => i.node === s.node) && x.items.every(i => fits(i.live, s.live)));
      free.sort((a, b) => close(b.items[0]!.live, s.live) - close(a.items[0]!.live, s.live));
      if (free[0]) free[0].items.push(s); else slots.push({ items: [s] });
    }
    for (const { items } of slots) {
      // 自分のメモが付いている物は残す。同じメモの写しは1つでよい
      const keep: Show[] = [];
      for (const i of items) {
        const memo = ownMemo(i.live);
        if (memo && !keep.some(k => ownMemo(k.live) === memo)) keep.push(i);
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

  // ── 参戦の記録: 隠した写しとツアー全体に付いている物を、見えている公演の記録として読む ──
  const visible = new Set(out.map(l => l.id));
  const shownFor = new Map<string, string>();
  for (const [id, copies] of hiddenBy) for (const c of copies) if (!isTour(byId.get(c))) shownFor.set(c, id);
  const byTour = new Map<string, Live[]>();
  for (const l of out) if (l.parentId && !isTour(l)) byTour.set(l.parentId, [...(byTour.get(l.parentId) ?? []), l]);
  const startsAt = (tour: string, s: string) => raw.some(l => l.parentId === tour && !isTour(l) && startOf(l) === s);
  const homeOf = (liveKey: string): string => {
    const m = /^(.*)_(\d{4}-\d{2}-\d{2})(#\d)?$/.exec(liveKey);
    const id = m ? m[1]! : liveKey, date = m?.[2], slot = m?.[3] ?? '';
    const l = byId.get(id);
    if (!l) return liveKey;
    const to = (x: string) => (date ? `${x}_${date}${slot}` : x);
    if (!isTour(l)) return to(shownFor.get(id) ?? id);
    const lead = leader.get(id)!;
    if (lead !== l && visible.has(id)) return liveKey;          // 公演として見せている
    const list = byTour.get(lead.id) ?? [];
    if (date) {
      const on = list.filter(x => startOf(x) <= date && date <= endOf(x));
      return to((on.find(x => startOf(x) === startOf(l)) ?? on[0])?.id ?? lead.id);
    }
    // 日付の無い記録。もとが公演だった物はその公演へ、ツアー全体の物はツアーのまま
    const wasShow = lead !== l && (topOf(l) !== l || !startsAt(lead.id, startOf(l)));
    return (wasShow && list.find(x => startOf(x) === startOf(l))?.id) || lead.id;
  };
  // 写しが別々に見えていた頃の記録は 参戦 > 予定 > 不参戦 > 未定 で選ぶ（片方が未定でも、参戦を消さない）。
  // まとめて見せるようになってから付け直した物は、それが本人の答え
  const weight = (a: Attendance) => (a.status === 'going' ? 3 : a.status === 'planned' ? 2 : a.status && a.status !== 'undecided' ? 1 : 0);
  const best = new Map<string, { a: Attendance; w: number }>();
  for (const a of attendance) {
    const home = homeOf(String(a.liveId)), w = home !== a.liveId ? weight(a) : (a.updatedAt || '') >= MERGED_SINCE ? 9 : weight(a) + 0.5, k = `${home}|${a.memberId}`;
    if (!((best.get(k)?.w ?? -1) >= w)) best.set(k, { a: home === a.liveId ? a : { ...a, liveId: home }, w });
  }
  return { lives: out, hiddenBy, homeOf, attendance: [...best.values()].map(b => b.a) };
}
