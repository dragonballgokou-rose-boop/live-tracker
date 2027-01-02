// 乃木フラのカードの「初出の日」と、次に新しいカードが出そうな人の予想に使う数。
// 初出の日は debut.json（公式Xの告知の日、公式サイトのお知らせ）。書き方:
//   2025-12-12        その日
//   2026-08           その月
//   2024-07/2024-09   この間のどこか（3回に分けて出て、だれが何回目かが分からない）
//   <2026-08          この月より前
//   ""                分からない
// 表に無い新しいカードは、図鑑に足された日を「~2027-01-04」の形で使う（0〜2日遅れることが多いので「ごろ」）。
import fs from 'node:fs';

const KNOWN = JSON.parse(fs.readFileSync(new URL('./debut.json', import.meta.url), 'utf8'));
export const debutOf = (id, added) => KNOWN[id] ?? `~${added}`;

/** 大勢が同じ衣装で一度に出るカード。1人ずつの順番とは別なので、予想では数えない */
export const isGroup = costume => /バスラ|白衣装/.test(costume);
/** 日までわかる初出。わからなければ空 */
export const dayOf = debut => debut.match(/^~?(\d{4}-\d\d-\d\d)$/)?.[1] ?? '';

const num = d => Date.parse(`${d}T00:00:00Z`) / 864e5;
const TOP = 5;

/**
 * 「前の新カードから長く空いている順」が、これまでどのくらい当たったかを数える。
 * hit: [直近の枚数, そのうち次の人が上の5人にいた枚数]
 * wait: 1〜5番目の人が、実際に出るまでの日数（真ん中の半分。4分の1の所と4分の3の所）
 */
export function lookBack(cards) {
  const solo = cards.filter(c => !isGroup(c.costume) && dayOf(c.debut)).map(c => ({ name: c.name, day: num(dayOf(c.debut)) })).sort((a, b) => a.day - b.day);
  const gone = new Set(cards.filter(c => c.left).map(c => c.name)), all = new Map();
  for (const x of solo) all.set(x.name, [...(all.get(x.name) ?? []), x.day]);
  /** その日の時点で、長く空いている順。もう出ない卒業生は入れない */
  const queue = (day, same) => [...all].map(([name, days]) => ({ name, last: days.filter(d => d < day || (same && d === day)).at(-1), next: days.find(d => (same ? d > day : d >= day)) }))
    .filter(x => x.last && (x.next || !gone.has(x.name))).sort((a, b) => a.last - b.last);
  const recent = solo.slice(-50).filter(x => all.get(x.name)[0] < x.day);
  const hit = [recent.length, recent.filter(x => queue(x.day).slice(0, TOP).some(q => q.name === x.name)).length];
  const end = solo.at(-1)?.day ?? 0, from = end - 330, to = end - 75, got = Array.from({ length: 6 }, () => []);
  for (const day of new Set(solo.map(x => x.day))) {
    if (day < from || day > to) continue;
    queue(day, true).slice(0, 6).forEach((q, i) => got[i].push(q.next ? q.next - day : Infinity));
  }
  const half = list => { const s = list.flat().sort((a, b) => a - b); return s.length ? [s[Math.floor(s.length * 0.25)], s[Math.floor(s.length * 0.75)]] : null; };
  const first = half(got.slice(0, 3)), then = half(got.slice(3));
  return first && then && [...first, ...then].every(Number.isFinite) ? { hit, wait: [first, first, first, then, then] } : null;
}
