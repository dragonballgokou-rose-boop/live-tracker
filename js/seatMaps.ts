// ============================================
// seatMaps — 会場の席表（自分で描いた簡単な図）と、席番号から場所を求める計算
//
//   図は各会場の公式の座席図で番号の並びを確かめ、形だけを単純にして描き直した物。
//   正確さは会場と階で違うので、必ず一緒に見せる:
//     seat … 番号の範囲を公式の図で確認。だいたいの場所を点で示す
//            cols のある区画は、列ごとの番号と通路まで公式の図で確認。1席ずつ描ける（seatRows.ts）
//     row  … 列まで確認。番の並びは未確認なので、列の帯で示す
//     area … ブロックまで。ブロック全体を示す
//   アリーナ（平らな床）の席は公演ごとに並びが変わるので計算しない。本人が印を置く。
//
//   角度は、上を 0 として時計回り。番号は区画の start → end の向きに増える。
// ============================================

import { SEAT_ROWS } from './seatRows.js';

export type Pt = [number, number];
export type Exact = 'seat' | 'row' | 'area';

export interface SeatSection {
  id: string;
  /** 前の列の縁と後ろの列の縁。どちらも番号が増える向き */
  inner: Pt[];
  outer: Pt[];
  /** 前から順の列の名前 */
  rows?: string[];
  /** 番号の始まりと終わり [前の列, 後ろの列] */
  nums?: [[number, number], [number, number]];
  /** 形を inner/outer と別に描く時 */
  shape?: Pt[];
  /** 通路から通路までの席の固まり。ある区画は1席ずつ描ける */
  cols?: SeatCol[];
  /** 固まりの置き方。true なら番号そのものの位置、無ければ列ごとに端から詰める */
  fixed?: boolean;
  /** 横の通路 [何列目の後ろか, 幅（列いくつ分か）] */
  gap?: [number, number];
  /** 後ろの列だけにある固まりの前は、席の無い所として空けておく */
  hollow?: boolean;
}

/** 列の番目（0 から）→ [最初の番号, 最後の番号] */
export interface SeatCol { start: number; rows: Map<number, [number, number]> }
export interface SeatDot { row: number; num: number; at: Pt }

export interface SeatLevel {
  id: string;
  /** 平らな床。並びは公演ごとに変わる */
  floor?: boolean;
  exact: Exact;
  /** 区画の呼び方（ブロック・扉・入口・方角）。区画が1つだけなら無し */
  word?: string;
  /** 番号だけで場所が決まる階。区画は選ばなくてもよい */
  byNumber?: boolean;
  sections: SeatSection[];
}

export interface VenueMap {
  id: string;
  name: string;
  match: RegExp;
  w: number;
  h: number;
  floor: Pt[];
  /** ステージの場所が建物の形で決まっている会場だけ */
  stage?: { at: Pt; label: string };
  levels: SeatLevel[];
  source: string;
  note?: string;
}

export interface SeatRecord {
  level?: string;
  section?: string;
  row?: string;
  num?: string;
  /** 席表の無い会場で、チケットのまま書いた番号 */
  text?: string;
  /** 本人が置いた印（図の幅・高さに対する割合） */
  pin?: Pt;
}

export interface SeatSpot {
  venue: VenueMap;
  level: SeatLevel;
  section?: SeatSection;
  /** 実際に示せた細かさ */
  exact: Exact | 'pin' | 'none';
  point?: Pt;
  /** 列の帯 */
  band?: Pt[];
  /** 番号が図と合わない */
  mismatch?: boolean;
  /** 1席ずつの図の中の席 */
  dot?: SeatDot;
}

// ---------- 形 ----------

interface Ring { w: number; h: number; r?: number; oct?: boolean }

const D = Math.PI / 180;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: Pt, b: Pt, t: number): Pt => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
const round = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

function within(s: Ring, x: number, y: number): boolean {
  x = Math.abs(x); y = Math.abs(y);
  if (s.oct) return Math.max(x, y, (x + y) / Math.SQRT2) <= s.w;
  const r = Math.min(s.r ?? 0, s.w, s.h);
  const qx = x - (s.w - r), qy = y - (s.h - r);
  return qx <= 0 ? qy <= r : qy <= 0 ? qx <= r : Math.hypot(qx, qy) <= r;
}

/** 中心から角度 a の向きに進んで、形の縁に当たる所 */
function edge(c: Pt, s: Ring, a: number): Pt {
  const ux = Math.sin(a * D), uy = -Math.cos(a * D);
  let lo = 0, hi = s.w + s.h;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (within(s, ux * m, uy * m)) lo = m; else hi = m; }
  return [round(c[0] + ux * lo), round(c[1] + uy * lo)];
}

function arc(c: Pt, s: Ring, a0: number, a1: number): Pt[] {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 3));
  return Array.from({ length: n + 1 }, (_, i) => edge(c, s, lerp(a0, a1, i / n)));
}

/** 形の縁でいちばん近い所（中心を 0 とした座標） */
function nearest(s: Ring, x: number, y: number): Pt {
  const r = Math.min(s.r ?? 0, s.w, s.h), qx = Math.abs(x) - (s.w - r), qy = Math.abs(y) - (s.h - r);
  const sx = Math.sign(x) || 1, sy = Math.sign(y) || 1;
  if (qx <= 0) return [x, sy * s.h];
  if (qy <= 0) return [sx * s.w, y];
  const l = Math.hypot(qx, qy);
  return [sx * (s.w - r + (qx / l) * r), sy * (s.h - r + (qy / l) * r)];
}

/** 通路が客席にまっすぐ入る形の区画。mid の上の角度 a〜b を、前と後ろの縁へ伸ばす */
function wedge(c: Pt, inn: Ring, out: Ring, a: number, b: number, mid: Ring = { w: (inn.w + out.w) / 2, h: (inn.h + out.h) / 2, r: ((inn.r ?? 0) + (out.r ?? 0)) / 2 }): { inner: Pt[]; outer: Pt[] } {
  const line = arc([0, 0], mid, a, b);
  const to = (s: Ring) => line.map(([x, y]): Pt => { const q = nearest(s, x, y); return [round(c[0] + q[0]), round(c[1] + q[1])]; });
  return { inner: to(inn), outer: to(out) };
}

/** 折れ線を長さの割合 t で進んだ所 */
function along(p: Pt[], t: number): Pt {
  const len = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i]![0], q[1] - p[i]![1]));
  let left = clamp(t, 0, 1) * len.reduce((a, b) => a + b, 0);
  for (let i = 0; i < len.length; i++) {
    if (left <= len[i]! || i === len.length - 1) return mix(p[i]!, p[i + 1]!, len[i] ? clamp(left / len[i]!, 0, 1) : 0);
    left -= len[i]!;
  }
  return p[0]!;
}

const at = (s: SeatSection, t: number, r: number): Pt => mix(along(s.inner, t), along(s.outer, t), r);

// ---------- 1席ずつの並び ----------

/** 通路の幅（席いくつ分か）。実際の幅は確かめていない */
const AISLE = 1.7;

function readCols(text: string, rows: string[]): SeatCol[] {
  return text.split(';').map(part => {
    const [start, list] = part.split('|') as [string, string], map = new Map<number, [number, number]>();
    for (const item of list.split(' ')) {
      const [r, n] = item.split(':') as [string, string], [r0, r1 = r0] = r.split('-'), [a, b] = n.includes('-') ? n.split('-') : [start, n];
      for (let k = +r0!; k <= +r1!; k++) { const i = rows.indexOf(String(k)); if (i >= 0) map.set(i, [+a!, +b!]); }
    }
    return { start: +start, rows: map };
  });
}

/** 出入口で欠けた列でも、固まりの幅は前後の列にそろえる。前に席の無い固まり（角の三角など）は幅 0 */
function span(c: SeatCol, i: number, hollow = false): [number, number] | null {
  const keys = [...c.rows.keys()], before = keys.filter(k => k < i), after = keys.filter(k => k > i), own = c.rows.get(i);
  if (!own && !before.length) return hollow ? c.rows.get(after[0]!)! : null;
  if (!own && !after.length) return c.rows.get(before.at(-1)!)!;
  if (!own) {
    const p = before.at(-1)!, q = after[0]!, a = span(c, p)!, b = span(c, q)!, k = (i - p) / (q - p);
    return [Math.round(lerp(a[0], b[0], k)), Math.round(lerp(a[1], b[1], k))];
  }
  if (!before.length || !after.length) return own;
  const lo = (ks: number[]) => Math.min(...ks.map(k => c.rows.get(k)![0])), hi = (ks: number[]) => Math.max(...ks.map(k => c.rows.get(k)![1]));
  return [Math.min(own[0], Math.max(lo(before), lo(after))), Math.max(own[1], Math.min(hi(before), hi(after)))];
}

/** 列の奥行きの位置。横の通路の分も空ける */
function depth(s: SeatSection, i: number): number {
  const [after, wide] = s.gap ?? [0, 0];
  return (i + 0.5 + (after && i >= after ? wide : 0)) / (s.rows!.length + wide);
}

const dotCache = new WeakMap<SeatSection, SeatDot[]>();
/** 区画の全部の席。描く時に1度だけ計算する */
export function seatDots(s: SeatSection): SeatDot[] {
  const old = dotCache.get(s);
  if (old || !s.cols) return old ?? [];
  const out: SeatDot[] = [];
  // ほかの列で席が続いている所は、通しの通路ではない（一部の列だけの切れ目）
  const through = (f: number) => s.cols!.some(c => [...c.rows.values()].some(([a, b]) => a < f && f <= b));
  const firsts = [...new Set(s.cols.map(c => c.start))].sort((a, b) => a - b).slice(1).filter(f => !through(f));
  s.rows!.forEach((_, i) => {
    const r = depth(s, i), put = (n: number, t: number) => { const p = at(s, clamp(t, 0, 1), r); out.push({ row: i, num: n, at: [round(p[0]), round(p[1])] }); };
    if (s.fixed && s.nums) {
      const k = (n: number) => firsts.filter(f => f <= n + 0.01).length * AISLE;
      const own = s.cols!.flatMap(c => c.rows.get(i) ?? []);
      const a = Math.min(lerp(s.nums[0][0], s.nums[1][0], r), ...own), b = Math.max(lerp(s.nums[0][1], s.nums[1][1], r), ...own), x0 = a - 1 + k(a), x1 = b + k(b);
      const has = (n: number) => s.cols!.some(c => { const q = c.rows.get(i); return q && n >= q[0] && n <= q[1]; });
      for (const c of s.cols!) {
        const q = c.rows.get(i), cut = q && through(q[0]) && has(q[0] - 1) ? AISLE : 0;
        if (q) for (let n = q[0]; n <= q[1]; n++) put(n, (n - 0.5 + k(n) + cut - x0) / (x1 - x0));
      }
      return;
    }
    const spans = s.cols!.map(c => span(c, i, s.hollow)), used = spans.filter(Boolean).length;
    const total = spans.reduce((w, p) => w + (p ? p[1] - p[0] + 1 : 0), 0) + Math.max(0, used - 1) * AISLE;
    let x = 0;
    s.cols!.forEach((c, j) => {
      const full = spans[j], own = c.rows.get(i);
      if (!full) return;
      if (own) for (let n = own[0]; n <= own[1]; n++) put(n, (x + n - full[0] + 0.5) / total);
      x += full[1] - full[0] + 1 + AISLE;
    });
  });
  dotCache.set(s, out);
  return out;
}

/** その席のある固まり（通路から通路まで）の番号 */
export function seatRun(s: SeatSection, d: SeatDot): [number, number] {
  return s.cols?.map(c => c.rows.get(d.row)).find(p => p && d.num >= p[0] && d.num <= p[1]) ?? [d.num, d.num];
}
export const outline = (s: SeatSection): Pt[] => s.shape ?? [...s.inner, ...[...s.outer].reverse()];
export const middle = (s: SeatSection): Pt => at(s, 0.5, 0.5);

const seq = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
const abc = (from: string, to: string, skip = '') => {
  const out: string[] = [];
  for (let c = from.charCodeAt(0); c <= to.charCodeAt(0); c++) if (!skip.includes(String.fromCharCode(c))) out.push(String.fromCharCode(c));
  return out;
};
const same = (a: number, b: number): SeatSection['nums'] => [[a, b], [a, b]];
const flipX = (p: Pt[], cx = 500): Pt[] => p.map(([x, y]) => [2 * cx - x, y] as Pt);
const flipY = (p: Pt[], cy: number): Pt[] => p.map(([x, y]) => [x, 2 * cy - y] as Pt);
const back = <T>(p: T[]): T[] => [...p].reverse();

// ---------- 横浜アリーナ ----------
function yokohama(): VenueMap {
  const c: Pt = [500, 370], out: Ring = { w: 476, h: 355, r: 355 }, inn: Ring = { w: 409, h: 290, r: 290 };
  const stand = (id: string, a: number, b: number, n: number): SeatSection =>
    ({ id, ...wedge(c, inn, out, a, b), rows: seq(1, 10), nums: same(1, n), fixed: true });
  // 左上の C を描き、残りは裏返す。どのブロックも時計回りに番号が増える
  const ci: Pt[] = [[254, 356], [264, 320], [288, 284], [320, 258], [358, 246]];
  const co: Pt[] = [[104, 356], [128, 258], [176, 184], [248, 128], [336, 98]];
  const rows = seq(1, 22);
  return {
    id: 'yokohama-arena', name: '横浜アリーナ', match: /横浜アリーナ/, w: 1000, h: 740,
    floor: arc(c, { w: 232, h: 112, r: 100 }, 0, 357), source: '横浜アリーナ公式の座席案内',
    note: '横浜アリーナでは、平らな床が「センター席」、そのまわりの段が「アリーナ席」です。',
    levels: [
      { id: 'センター席', floor: true, exact: 'area', sections: [] },
      { id: 'アリーナ席', exact: 'seat', word: 'ブロック', sections: [
        { id: 'A', inner: [[628, 495], [378, 495]], outer: [[639, 642], [362, 642]], rows, nums: [[3, 62], [1, 65]] },
        { id: 'B', inner: back(flipY(ci, 370)), outer: back(flipY(co, 370)), rows, nums: [[2, 84], [1, 86]] },
        { id: 'C', inner: ci, outer: co, rows, nums: [[3, 85], [1, 86]] },
        { id: 'D', inner: [[378, 245], [628, 245]], outer: [[362, 98], [639, 98]], rows, nums: [[4, 63], [1, 65]] },
        { id: 'E', inner: back(flipX(ci)), outer: back(flipX(co)), rows, nums: [[2, 84], [1, 86]] },
        { id: 'F', inner: flipX(flipY(ci, 370)), outer: flipX(flipY(co, 370)), rows, nums: [[3, 85], [1, 86]] },
      ] },
      { id: 'スタンド席', exact: 'seat', word: '方角', sections: [
        stand('東', 0, 90, 152), stand('南', 90, 160, 125), stand('西', 200, 270, 125), stand('北', 270, 360, 144),
      ] },
    ],
  };
}

// ---------- 大阪城ホール ----------
function osakajo(): VenueMap {
  const c: Pt = [500, 350], out: Ring = { w: 468, h: 340, r: 340 }, inn: Ring = { w: 287, h: 158, r: 158 };
  // 境目の角度（右半分。上から下へ）: 前の縁, 後ろの縁
  const cut: Pt[] = [[0, 0], [48.3, 33.4], [65.1, 57], [81.8, 79.2], [98.2, 100.8], [114.9, 123], [131.7, 146.6], [180, 180]];
  const side = [...'GFEDCBA'], left = [...'HIJKLMN'], rows = seq(1, 22);
  const n = (id: string): SeatSection['nums'] => 'AGHN'.includes(id) ? [[1, 39], [1, 48]] : [[1, 18], [1, 36]];
  const sections = [
    // 番号は反時計回りに増える
    ...side.map((id, i): SeatSection => ({ id, inner: arc(c, inn, cut[i + 1]![0], cut[i]![0]), outer: arc(c, out, cut[i + 1]![1], cut[i]![1]), rows, nums: n(id), gap: [12, 2.6], hollow: true })),
    ...left.map((id, i): SeatSection => ({ id, inner: arc(c, inn, -cut[i]![0], -cut[i + 1]![0]), outer: arc(c, out, -cut[i]![1], -cut[i + 1]![1]), rows, nums: n(id), gap: [12, 2.6], hollow: true })),
  ].sort((a, b) => a.id.localeCompare(b.id));
  return {
    id: 'osakajo-hall', name: '大阪城ホール', match: /大阪城ホール/, w: 1000, h: 700,
    floor: arc(c, { w: 262, h: 134, r: 120 }, 0, 357), source: '大阪城ホール公式のスタンド席検索',
    levels: [
      { id: 'アリーナ席', floor: true, exact: 'area', sections: [] },
      { id: 'スタンド席', exact: 'seat', word: 'ブロック', sections },
      { id: 'BOX席', exact: 'seat', sections: [{ id: 'BOX', inner: [[402, 526], [598, 526]], outer: [[402, 588], [598, 588]], rows: seq(1, 3), nums: same(1, 28), fixed: true }] },
    ],
  };
}

// ---------- ぴあアリーナMM ----------
function pia(): VenueMap {
  const cy = 375, x0 = 328, x1 = 379, xe = 740;
  const u = (d: number): Pt[] => {
    const top: Pt[] = [[xe, cy - 137 - d], [x1 - 0.414 * d, cy - 137 - d], [x0 - d, cy - 87 - 0.414 * d]];
    return [...top, ...back(flipY(top, cy))];
  };
  const deck = (id: string, d0: number, d1: number, rows: number, n: SeatSection['nums'][]): SeatLevel => {
    const a = u(d0), b = u(d1);
    return { id, exact: 'seat', byNumber: true, sections: ['L側', 'L側の角', '正面', 'R側の角', 'R側'].map((s, i) =>
      ({ id: s, inner: [a[i]!, a[i + 1]!], outer: [b[i]!, b[i + 1]!], rows: seq(1, rows), nums: n[i], fixed: true })) };
  };
  return {
    id: 'pia-arena-mm', name: 'ぴあアリーナMM', match: /ぴあアリーナ/, w: 1000, h: 750,
    floor: [[xe, cy - 125], [384, cy - 125], [340, cy - 82], [340, cy + 82], [384, cy + 125], [xe, cy + 125]],
    stage: { at: [842, cy], label: 'ステージ側' }, source: 'ぴあアリーナMM公式の座席表',
    levels: [
      { id: 'アリーナ', floor: true, exact: 'area', sections: [] },
      deck('2F', 0, 88, 9, [same(1, 88), [[96, 124], [90, 130]], same(131, 200), [[207, 235], [201, 242]], same(243, 330)]),
      deck('3F', 102, 160, 6, [same(1, 83), [[89, 122], [84, 124]], same(125, 194), [[197, 230], [195, 235]], same(236, 318)]),
      deck('4F', 174, 222, 5, [same(1, 90), [[94, 130], [91, 132]], same(133, 195), [[198, 232], [196, 235]], same(236, 325)]),
    ],
  };
}

// ---------- Kアリーナ横浜 ----------
function kArena(): VenueMap {
  type Q = [Pt, Pt, Pt, Pt];
  const tier = (id: string, rows: string[], midRows: string[], gap: [number, number] | undefined, wing: Q, mid: Q, n: [SeatSection['nums'], SeatSection['nums'], SeatSection['nums']]): SeatLevel => ({
    id, exact: 'seat', byNumber: true, sections: [
      { id: '左', inner: [wing[0], wing[1]], outer: [wing[2], wing[3]], rows, nums: n[0], fixed: true, gap },
      { id: '中央', inner: [mid[0], mid[1]], outer: [mid[2], mid[3]], rows: midRows, nums: n[1], fixed: true, gap },
      { id: '右', inner: back(flipX([wing[0], wing[1]])), outer: back(flipX([wing[2], wing[3]])), rows, nums: n[2], fixed: true, gap },
    ] });
  const front: Pt[] = [[290, 10], [710, 10], [752, 78], [752, 112], [610, 192], [390, 192], [248, 112], [248, 78]];
  return {
    id: 'k-arena', name: 'Kアリーナ横浜', match: /Kアリーナ/i, w: 1000, h: 800,
    floor: [], stage: { at: [500, -22], label: 'ステージ側' }, source: 'Kアリーナ横浜公式のシートマップ',
    note: '階ごとに上から並べた図です。実際は LEVEL 3・5・7 が重なっています。LEVEL 1 は公演で形が変わることがあります。',
    levels: [
      { id: 'LEVEL 1', exact: 'seat', byNumber: true, sections: [{ id: 'LEVEL 1', inner: [[250, 14], [750, 14]], outer: [[250, 188], [750, 188]], rows: seq(1, 34), nums: same(1, 140), shape: front, fixed: true, gap: [17, 1.2] }] },
      tier('LEVEL 3', seq(1, 29), seq(1, 29), [11, 0.7], [[211, 124], [384, 235], [128, 242], [325, 366]], [[402, 226], [598, 226], [342, 367], [658, 367]],
        [[[1, 56], [1, 64]], [[71, 146], [64, 153]], [[161, 216], [153, 216]]]),
      tier('LEVEL 5', seq(1, 26), seq(1, 17), undefined, [[145, 320], [332, 440], [73, 425], [283, 553]], [[348, 444], [652, 444], [330, 522], [670, 522]],
        [[[1, 60], [1, 68]], [[72, 165], [69, 172]], [[181, 240], [173, 240]]]),
      tier('LEVEL 7', seq(3, 28), seq(1, 28), undefined, [[88, 505], [301, 638], [20, 608], [264, 761]], [[314, 633], [686, 633], [276, 763], [724, 763]],
        [[[1, 70], [2, 80]], [[91, 194], [81, 204]], [[215, 284], [205, 283]]]),
    ],
  };
}

// ---------- さいたまスーパーアリーナ（GMOアリーナさいたま） ----------
function saitama(): VenueMap {
  const c: Pt = [500, 400];
  /** 扉: 番号, 図での場所(中心から), 扉の通路の両側の番号の真ん中 */
  type Door = [number, number, number, (number | null)?];
  const level = (id: string, inn: Ring, mid: Ring, out: Ring, rows: (d: Door) => string[], doors: Door[], fix: Record<number, [number, number]> = {}): SeatLevel => {
    const ang = doors.map(d => (Math.atan2(d[1], -d[2]) / D + 360) % 360);
    const near = (a: number, b: number) => { let d = b - a; if (d > 180) d -= 360; if (d < -180) d += 360; return d; };
    const sections = doors.map((d, i): SeatSection => {
      const p = (i + doors.length - 1) % doors.length, q = (i + 1) % doors.length;
      // 離れている所（ステージ側の切れ目など）までは広げない
      const a = ang[i]! + clamp(near(ang[i]!, ang[p]!) / 2, -7, 0), b = ang[i]! + clamp(near(ang[i]!, ang[q]!) / 2, 0, 7);
      const n = d[3], np = doors[p]![3], nq = doors[q]![3];
      let nums = fix[d[0]];
      if (!nums && n != null) {
        const lo = np != null && np < n && n - np < 40 ? (n - np) / 2 : null, hi = nq != null && nq > n && nq - n < 40 ? (nq - n) / 2 : null;
        const step = lo ?? hi ?? 10;
        nums = [Math.ceil(n - (lo ?? step)), Math.floor(n + (hi ?? step))];
      }
      return { id: String(d[0]), ...wedge(c, inn, out, a, b, mid), rows: rows(d), nums: nums && same(...nums) };
    });
    return { id, exact: 'seat', word: '扉', byNumber: true, sections: sections.sort((a, b) => +a.id - +b.id) };
  };
  const ends = [...abc('A', 'L'), ...seq(1, 20)], sides = [...abc('A', 'H'), ...seq(1, 32)];
  return {
    id: 'saitama-super-arena', name: 'さいたまスーパーアリーナ', match: /さいたまスーパーアリーナ|アリーナさいたま/, w: 1000, h: 800,
    floor: arc(c, { w: 50, h: 92, r: 6 }, 0, 357), source: 'GMOアリーナさいたま（さいたまスーパーアリーナ）公式の客席案内',
    note: 'メインアリーナモードの図です。スタジアムモードの公演では並びが変わります。',
    levels: [
      { id: 'アリーナ', floor: true, exact: 'area', sections: [] },
      level('200レベル', { w: 62, h: 104, r: 14 }, { w: 188, h: 243, r: 120 }, { w: 219, h: 236, r: 150 }, d => (Math.abs(d[1]) > 150 ? sides : ends), [
        [207, 69, 241], [208, 29, 241, 135.5], [209, -30, 241, 160.5], [210, -71, 241, 176.5], [211, -125, 230, 196], [212, -171, 185, 221.5], [213, -188, 132, 248.5],
        [214, -187, 79, 272], [215, -187, 28, 297], [216, -187, -28, 319.5], [217, -186, -79, 343], [218, -188, -134, 368], [219, -171, -185, 396.5], [220, -125, -232, 422.5],
        [221, -71, -249, 441.5], [222, -30, -249, 457.5], [223, 29, -249, 482.5], [224, 70, -249, 617.5], [231, 123, -232, 635], [232, 171, -187, 660.5], [233, 188, -134, 689],
        [234, 188, -81, 714], [235, 188, -28, 739], [236, 188, 27, 764], [237, 188, 80, 790], [238, 188, 132, 815], [239, 169, 185, 843.5], [240, 121, 230, 869.5],
      ], { 208: [131, 148], 223: [471, 488], 224: [608, 626], 240: [857, 882] }),
      level('300レベル', { w: 300, h: 250, r: 240 }, { w: 330, h: 282, r: 262 }, { w: 330, h: 281, r: 262 }, () => seq(1, 3), [
        [321, -33, 282, 10.5], [322, -68, 282, 21.5], [323, -114, 278, 34.5], [324, -154, 265, 47.5], [325, -153, -268, 61.5], [326, -114, -280, 74.5], [327, -67, -285, 87.5], [328, -32, -285, 98.5],
        [329, 32, -285, 118.5], [330, 66, -285, 129.5], [331, 113, -281, 142.5], [332, 153, -268, 155.5], [333, 153, 265, 169.5], [334, 113, 279, 182.5], [335, 66, 282, 195.5], [336, 32, 282, 206.5],
      ], { 321: [1, 16], 324: [41, 54], 325: [55, 68], 328: [93, 108], 329: [109, 124], 332: [149, 162], 333: [163, 176], 336: [201, 216] }),
      level('400レベル', { w: 267, h: 292, r: 190 }, { w: 304, h: 336, r: 220 }, { w: 398, h: 332, r: 240 }, d => (Math.abs(d[1]) > 295 ? seq(1, 24) : seq(1, 5)), [
        [403, -31, 336, 101.5], [404, -95, 336, 119], [405, -174, 320, 137], [406, -241, 286, 157], [407, -288, 251, 175], [408, -304, 186, 188], [409, -304, 112, 210], [410, -304, 39, 232],
        [411, -304, -40, 253.5], [412, -304, -114, 275.5], [413, -304, -188, 297.5], [414, -288, -252, 312], [415, -242, -286, 327], [416, -176, -320, 347], [417, -95, -338, 365.5], [418, -32, -338, 383.5],
        [421, 30, -338, 490.5], [422, 93, -338, 509], [423, 171, -321, 527], [424, 240, -287, 547], [425, 285, -253, 562], [426, 303, -188, 576.5], [427, 303, -114, 598.5], [428, 303, -40, 620.5],
        [429, 303, 39, 643], [430, 303, 112, 665], [431, 303, 186, 687], [432, 286, 251, 702], [433, 239, 286, 716], [434, 173, 319, 736], [435, 94, 336, 755.5], [436, 31, 336, 773.5],
      ], { 403: [94, 110], 418: [375, 390], 421: [484, 499], 436: [765, 780] }),
      level('500レベル', { w: 430, h: 352, r: 330 }, { w: 455, h: 386, r: 350 }, { w: 455, h: 384, r: 350 }, () => seq(1, 3), [
        [503, -36, 385, 98.5], [504, -108, 385, 116.5], [505, -199, 365, 137.5], [506, -276, 326], [507, -349, 268], [508, -277, -328, 184.5], [509, -200, -367, 205.5], [510, -109, -387], [511, -36, -387],
        [514, 34, -387], [515, 105, -387], [516, 197, -367, 388.5], [517, 275, -328, 409.5], [518, 348, -269], [519, 274, 326], [520, 197, 365, 456.5], [521, 107, 385, 477.5], [522, 34, 385, 495.5],
      ], { 503: [92, 107], 522: [487, 502] }),
    ],
  };
}

// ---------- あなぶきアリーナ香川 ----------
function kagawa(): VenueMap {
  const c: Pt = [500, 345], out: Ring = { w: 456, h: 327, r: 327 }, inn: Ring = { w: 335, h: 206, r: 206 };
  const g = (id: string, a: number, b: number, nums: SeatSection['nums']): SeatSection =>
    ({ id, ...wedge(c, inn, out, a, b), rows: seq(1, 15), nums });
  return {
    id: 'anabuki-arena-kagawa', name: 'あなぶきアリーナ香川', match: /あなぶきアリーナ/, w: 1000, h: 690,
    floor: arc(c, { w: 292, h: 180, r: 170 }, 0, 357), source: 'あなぶきアリーナ香川公式の座席ガイド',
    levels: [
      { id: 'アリーナ席', floor: true, exact: 'area', sections: [] },
      { id: 'スタンド席', exact: 'seat', word: 'GATE', byNumber: true, sections: [
        g('A', 268, 305, same(1, 55)), g('B', 305, 369, same(56, 141)), g('C', 9, 106, same(142, 285)),
        g('D', 106, 171.5, same(286, 398)), g('E', 171.5, 232, [[399, 497], [399, 504]]), g('F', 232, 268, same(505, 554)),
      ] },
    ],
  };
}

// ---------- サンドーム福井 ----------
function sundome(): VenueMap {
  const c: Pt = [500, 355], ring = (r: number): Ring => ({ w: r, h: r, r });
  const floor = (id: string, r0: number, r1: number, rows: string[]): SeatLevel => ({
    id, exact: 'row', word: 'ブロック', sections: ['北', '南'].flatMap(ns => seq(1, 8).map((k): SeatSection => {
      const s = ns === '北' ? -22.5 : 22.5, a = 90 + s * (+k - 1);
      return { id: ns + k, inner: arc(c, ring(r0), a, a + s), outer: arc(c, ring(r1), a, a + s), rows };
    })) });
  return {
    id: 'sundome-fukui', name: 'サンドーム福井', match: /サンドーム福井/, w: 1000, h: 710,
    floor: arc(c, ring(180), 0, 357), source: 'サンドーム福井公式の座席図',
    levels: [
      { id: 'アリーナ', floor: true, exact: 'area', sections: [] },
      floor('1階', 200, 264, abc('A', 'J')), floor('2階', 278, 340, abc('K', 'S')),
    ],
  };
}

// ---------- 日本武道館 ----------
function budokan(): VenueMap {
  const c: Pt = [500, 355], ring = (w: number): Ring => ({ w, h: w, oct: true });
  const dirs = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
  const floor = (id: string, r0: number, r1: number, rows: string[]): SeatLevel => ({
    id, exact: 'row', word: '方角', sections: dirs.map((d, i): SeatSection =>
      ({ id: d, inner: arc(c, ring(r0), i * 45 - 22.5, i * 45 + 22.5), outer: arc(c, ring(r1), i * 45 - 22.5, i * 45 + 22.5), rows })) });
  return {
    id: 'nippon-budokan', name: '日本武道館', match: /日本武道館/, w: 1000, h: 710,
    floor: arc(c, ring(128), 0, 357), source: '日本武道館の座席の案内（階・方角・列・番の順）',
    levels: [
      { id: 'アリーナ', floor: true, exact: 'area', sections: [] },
      floor('1階', 144, 214, abc('A', 'K', 'I')), floor('2階', 228, 340, abc('A', 'Y', 'IO')),
    ],
  };
}

// ---------- 有明アリーナ ----------
function ariake(): VenueMap {
  const cx = 500, cy = 375, p = (...q: Pt[]): Pt[] => q.map(([x, y]) => [cx + x, cy + y] as Pt);
  const D2 = { i: p([-262, -152], [262, -152]), o: p([-262, -266], [262, -266]) };
  const A2 = { i: p([-184, 130], [-184, -130]), o: p([-246, 130], [-246, -130]) };
  const E3 = { i: p([-258, 196], [-258, -196]), o: p([-394, 238], [-394, -238]) };
  const H4 = { i: p([-330, -222], [-270, -279], [270, -279], [330, -222]), o: p([-386, -262], [-290, -361], [290, -361], [386, -262]) };
  return {
    id: 'ariake-arena', name: '有明アリーナ', match: /有明アリーナ/, w: 1000, h: 750,
    floor: p([-176, -136], [176, -136], [176, 136], [-176, 136]), source: '有明アリーナ公式の施設案内',
    note: '2階の1〜12列は、公演によって出したりしまったりする席です。',
    levels: [
      { id: 'アリーナ', floor: true, exact: 'area', sections: [] },
      { id: '2階', exact: 'area', word: 'ブロック', sections: [
        { id: 'A', inner: A2.i, outer: A2.o }, { id: 'B', inner: flipY(D2.i, cy), outer: flipY(D2.o, cy) },
        { id: 'C', inner: flipX(A2.i), outer: flipX(A2.o) }, { id: 'D', inner: D2.i, outer: D2.o },
      ] },
      { id: '3階', exact: 'area', word: 'ブロック', sections: [{ id: 'E', inner: E3.i, outer: E3.o }, { id: 'G', inner: flipX(E3.i), outer: flipX(E3.o) }] },
      { id: '4階', exact: 'area', word: 'ブロック', sections: [{ id: 'F', inner: flipY(H4.i, cy), outer: flipY(H4.o, cy) }, { id: 'H', inner: H4.i, outer: H4.o }] },
    ],
  };
}

// ---------- 明治神宮野球場 ----------
function jingu(): VenueMap {
  const X = (x: number) => round(500 + x * 2.25), Y = (y: number) => round(30 + y * 1.85);
  const t = (...q: Pt[]): Pt[] => q.map(([x, y]) => [X(x), Y(y)] as Pt);
  const ring = (r: number, a: number, b: number): Pt[] => {
    const n = 4;
    return t(...Array.from({ length: n + 1 }, (_, i): Pt => { const g = lerp(a, b, i / n) * D; return [Math.sin(g) * r, 178 - Math.cos(g) * r]; }));
  };
  const right = [...'LKJIHGFEDCBA'], left = [...'MNOPQRSTUVWX'], step = 54 / 12;
  const outfield: SeatSection[] = [
    ...right.map((id, i) => ({ id, inner: ring(130, 10 + i * step, 10 + (i + 1) * step), outer: ring(180, 10 + i * step, 10 + (i + 1) * step) })),
    ...left.map((id, i) => ({ id, inner: ring(130, -10 - i * step, -10 - (i + 1) * step), outer: ring(180, -10 - i * step, -10 - (i + 1) * step) })),
  ].sort((a, b) => a.id.localeCompare(b.id));
  // 1塁側（右）の入口。3塁側は裏返し
  const gate: [string, string, Pt[], Pt[]][] = [
    ['1入口', '13入口', [[115, 142], [102, 180]], [[180, 98], [155, 209]]],
    ['2入口', '12入口', [[99, 182], [77, 214]], [[153, 212], [130, 243]]],
    ['3入口', '11入口', [[76, 216], [63, 238]], [[129, 245], [116, 269]]],
    ['4入口', '10入口', [[62, 240], [43, 275]], [[115, 271], [97, 303]]],
    ['5入口', '9入口', [[42, 277], [33, 298]], [[95, 305], [75, 333]]],
    ['6入口', '8入口', [[32, 300], [23, 316]], [[73, 335], [56, 352]]],
  ];
  const infield: SeatSection[] = gate.flatMap(([r, l, i, o]) => [
    { id: r, inner: t(...i), outer: t(...o) },
    { id: l, inner: flipX(t(...i)), outer: flipX(t(...o)) },
  ]);
  infield.push({ id: '7入口', inner: t([-20, 295], [20, 295]), outer: t([-20, 344], [20, 344]) });
  infield.sort((a, b) => parseInt(a.id, 10) - parseInt(b.id, 10));
  return {
    id: 'jingu', name: '明治神宮野球場', match: /神宮(野)?球場/, w: 1000, h: 745,
    floor: [...ring(122, -62, 0), ...ring(122, 0, 62), ...t([24, 286], [-24, 286])], source: '明治神宮野球場公式の座席ビュー',
    levels: [
      { id: 'アリーナ（グラウンド）', floor: true, exact: 'area', sections: [] },
      { id: '内野スタンド', exact: 'area', word: '入口', sections: infield },
      { id: '外野スタンド', exact: 'area', word: 'ブロック', sections: outfield },
      { id: '2階席', exact: 'area', sections: [{ id: '2階席', inner: t([-50, 356], [0, 360], [50, 356]), outer: t([-56, 372], [0, 377], [56, 372]) }] },
    ],
  };
}

// ---------- 東京ドーム ----------
function tokyoDome(): VenueMap {
  const c: Pt = [500, 330], r = (w: number, h: number): Ring => ({ w: w * 1.25, h: h * 1.25, r: Math.min(w, h) * 1.25 });
  const s = (id: string, inn: Ring, out: Ring, a: number, b: number): SeatSection => ({ id, inner: arc(c, inn, a, b), outer: arc(c, out, a, b) });
  const f1: [Ring, Ring] = [r(152, 150), r(228, 212)], fb: [Ring, Ring] = [r(242, 228), r(290, 280)], f2: [Ring, Ring] = [r(302, 292), r(350, 352)];
  return {
    id: 'tokyo-dome', name: '東京ドーム', match: /^(東京・)?東京ドーム$|東京ドーム(?!シティ)/, w: 1000, h: 790,
    floor: arc(c, r(142, 140), 0, 357), source: '東京ドーム公式の座席図',
    note: '公式の図で確かめられたのは階と塁側までです。区切りは目安です。',
    levels: [
      { id: 'アリーナ', floor: true, exact: 'area', sections: [] },
      { id: '1階スタンド', exact: 'area', word: '場所', sections: [
        s('3塁側', ...f1, 292, 204), s('バックネット側', ...f1, 203, 157), s('1塁側', ...f1, 156, 68), s('レフト側', ...f1, 348, 296), s('ライト側', ...f1, 12, 64),
      ] },
      { id: 'バルコニー', exact: 'area', word: '場所', sections: [s('3塁側', ...fb, 292, 216), s('中央', ...fb, 215, 145), s('1塁側', ...fb, 144, 68)] },
      { id: '2階スタンド', exact: 'area', word: '場所', sections: [s('3塁側', ...f2, 276, 216), s('中央', ...f2, 215, 145), s('1塁側', ...f2, 144, 84)] },
    ],
  };
}

const MAKERS = [ariake, budokan, yokohama, osakajo, jingu, tokyoDome, pia, kArena, saitama, kagawa, sundome];
let all: VenueMap[] | null = null;
export function venueMaps(): VenueMap[] {
  return (all ??= MAKERS.map(f => {
    const v = f();
    for (const l of v.levels) for (const s of l.sections) {
      const text = SEAT_ROWS[v.id]?.[`${l.id}/${s.id}`];
      if (text && s.rows) s.cols = readCols(text, s.rows);
    }
    return v;
  }));
}

/** 「東京・有明アリーナ」「⽇本武道館」のような書き方の違いもそろえて探す */
export function findVenue(venue?: string | null): VenueMap | null {
  const v = (venue || '').normalize('NFKC').replace(/\s+/g, '');
  return v ? venueMaps().find(m => m.match.test(v)) ?? null : null;
}

// ---------- 席番号 → 場所 ----------

const tidy = (s?: string) => (s || '').normalize('NFKC').trim().toUpperCase().replace(/(列|番|段)$/, '').replace(/^0+(?=\d)/, '');

function rowAt(s: SeatSection, row: string): number | null {
  const i = s.rows?.indexOf(row) ?? -1;
  return i < 0 ? null : (i + 0.5) / s.rows!.length;
}

/** その列での番号の始まりと終わりから、横の位置（0〜1 の外なら、この区画の番号ではない） */
function sideways(s: SeatSection, r: number, n: number): number | null {
  if (!s.nums) return null;
  const a = lerp(s.nums[0][0], s.nums[1][0], r), b = lerp(s.nums[0][1], s.nums[1][1], r);
  return (n - a + 0.5) / (b - a + 1);
}

/** 番号だけから区画を探す時の、番号の外れ具合（0 なら中） */
function offset(s: SeatSection, row: string, n: number): number {
  if (s.cols) {
    const i = s.rows!.indexOf(row);
    return s.cols.some(c => (i < 0 ? [...c.rows.values()] : [c.rows.get(i)]).some(p => p && n >= p[0] && n <= p[1])) ? 0 : 9;
  }
  const t = sideways(s, rowAt(s, row) ?? 0.5, n);
  return t === null ? 9 : Math.max(0, -t, t - 1);
}

export function locate(venue: VenueMap, seat: SeatRecord): SeatSpot | null {
  const level = venue.levels.find(l => l.id === seat.level);
  if (!level) return null;
  const pin: Pt | undefined = seat.pin && [seat.pin[0] * venue.w, seat.pin[1] * venue.h];
  const row = tidy(seat.row), num = /^\d+$/.test(tidy(seat.num)) ? +tidy(seat.num) : null;
  let section = level.sections.find(s => s.id === seat.section) ?? (level.sections.length === 1 ? level.sections[0] : undefined);

  if (!section && level.byNumber && num !== null) {
    const best = [...level.sections].sort((a, b) => offset(a, row, num) - offset(b, row, num))[0];
    if (best && offset(best, row, num) < 0.2) section = best;
  }
  if (!section) return pin ? { venue, level, exact: 'pin', point: pin } : { venue, level, exact: 'none', mismatch: !!level.byNumber && num !== null };

  const i = section.rows?.indexOf(row) ?? -1, r = section.cols && i >= 0 ? depth(section, i) : rowAt(section, row);
  const dot = section.cols && i >= 0 && num !== null ? seatDots(section).find(d => d.row === i && d.num === num) : undefined;
  const t = num === null || level.exact !== 'seat' || section.cols ? null : sideways(section, r ?? 0.5, num);
  const mismatch = (!!row && !!section.rows && r === null) || (section.cols ? num !== null && !dot && offset(section, row, num) > 0 : t !== null && (t < -0.12 || t > 1.12));
  if (pin) return { venue, level, section, exact: 'pin', point: pin, mismatch };
  if (dot) return { venue, level, section, exact: 'seat', point: dot.at, dot };
  if (r !== null && t !== null && !mismatch) return { venue, level, section, exact: 'seat', point: at(section, clamp(t, 0.01, 0.99), r) };
  if (r !== null) {
    const band = Array.from({ length: 13 }, (_, k) => at(section!, k / 12, r));
    return { venue, level, section, exact: 'row', band, point: at(section, 0.5, r), mismatch };
  }
  return { venue, level, section, exact: 'area', point: middle(section), mismatch };
}

/** 画面に出す席の言葉。例「スタンド席 A 5列 12番」 */
export function seatText(seat: SeatRecord): string {
  if (seat.text) return seat.text;
  const unit = (v: string | undefined, u: string) => { const s = (v || '').normalize('NFKC').trim(); return s ? (/[列番段]$/.test(s) ? s : s + u) : ''; };
  const area = seat.section && seat.section !== seat.level ? seat.section : '';
  return [seat.level, area, unit(seat.row, '列'), unit(seat.num, '番')].filter(Boolean).join(' ');
}
