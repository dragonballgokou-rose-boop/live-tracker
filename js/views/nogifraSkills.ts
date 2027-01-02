// 乃木フラの「スキルの強さくらべ」。1回使った時の合計の倍率を、棒で比べる。数字は scripts/nogifra/score.mjs の readSkill。

/** 条件なし、条件が全部そろった時、いちばん多く当たる人数、途中で当たる相手が変わるか */
export type SkillSum = [plain: number, full: number, people?: number, shift?: 0 | 1];
export interface SkillRow { key: string; name: string; costume: string; skills: SkillSum[] }

type Order = 'plain' | 'mid' | 'full';
interface Item { row: SkillRow; no: number; plain: number; full: number; people: number; shift: boolean; value: number }

const PAGE = 20;
const REACH: [string, (i: Item) => boolean][] = [
  ['すべて', () => true], ['1人に集中', i => i.people === 1 && !i.shift], ['2〜3人', i => i.people > 1 && i.people < 4 && !i.shift],
  ['4人以上', i => i.people > 3 && !i.shift], ['途中で変わる', i => i.shift],
];
const ORDERS: [Order, string][] = [['plain', '条件なしが強い順'], ['mid', '中間の値が強い順'], ['full', '条件がそろった時が強い順']];

let open = false, reach = 0, each = false, order: Order = 'plain', shown = PAGE;

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const pct = (n: number): string => `${Math.round(n).toLocaleString('ja-JP')}%`;

/** 絞り込んで、並べた一覧。1人あたりは、当たる相手が途中で変わるスキルでは出せないので外す */
export function skillItems(rows: SkillRow[], by: { reach: number; each: boolean; order: Order }): Item[] {
  return rows.flatMap(row => row.skills.map(([plain, full, people = 0, shift = 0], i) => ({ row, no: i + 1, plain, full, people, shift: !!shift, value: 0 })))
    .filter(i => i.full > 0 && i.people > 0 && REACH[by.reach][1](i) && (!by.each || !i.shift))
    .map(i => {
      const k = by.each ? i.people : 1, plain = i.plain / k, full = i.full / k;
      return { ...i, plain, full, value: by.order === 'plain' ? plain : by.order === 'full' ? full : plain ? Math.sqrt(plain * full) : full / 2 };
    })
    .sort((a, b) => b.value - a.value || b.full - a.full || a.row.key.localeCompare(b.row.key) || a.no - b.no);
}

function itemHtml(i: Item, n: number, top: number): string {
  const wide = (v: number): number => Math.min(100, (v / top) * 100);
  const sub = order === 'full' ? `条件なし ${pct(i.plain)}` : order === 'mid' ? `${pct(i.plain)}〜${pct(i.full)}` : i.full > i.plain ? `最大 ${pct(i.full)}` : 'いつでも同じ';
  return `<li><button type="button" data-skill-open="${esc(i.row.key)}">
    <span class="nf-skill-no">${n}</span>
    <span class="nf-skill-name"><b>${esc(i.row.name)}</b> ${esc(i.row.costume)}<small>スキル${i.no}・${i.shift ? '当たる相手が途中で変わる' : `${i.people}人に当たる`}</small></span>
    <span class="nf-skill-num">${pct(i.value)}<small>${sub}</small></span>
    <span class="nf-skill-bar" aria-hidden="true"><i style="width:${wide(i.full)}%"></i><i style="width:${wide(i.plain)}%"></i></span>
  </button></li>`;
}

function html(rows: SkillRow[]): string {
  const items = skillItems(rows, { reach, each, order }), top = items[0]?.value || 1;
  const chip = (attr: string, k: string | number, on: boolean, label: string): string => `<button type="button" data-${attr}="${k}" aria-pressed="${on}">${label}</button>`;
  return `<details class="card nf-skills" ${open ? 'open' : ''}>
    <summary>スキルの強さくらべ</summary>
    <p class="nf-skill-note">1回使った時の倍率の合計です。濃い色は条件なしで出る分、薄い色は条件が全部そろった時の見積もりです。</p>
    <select class="form-input" data-skill-order aria-label="並べ方">${ORDERS.map(([k, t]) => `<option value="${k}"${k === order ? ' selected' : ''}>${t}</option>`).join('')}</select>
    <div class="nf-skill-chips" role="group" aria-label="当たる人数">${REACH.map(([t], i) => chip('skill-reach', i, i === reach, t)).join('')}</div>
    <div class="nf-skill-chips" role="group" aria-label="数え方">${chip('skill-each', 0, !each, '全員分の合計')}${chip('skill-each', 1, each, '1人あたり')}</div>
    <ol>${items.slice(0, shown).map((i, n) => itemHtml(i, n + 1, top)).join('') || '<li class="nf-skill-note">当てはまるスキルがありません。</li>'}</ol>
    ${items.length > shown ? `<button type="button" class="btn btn-secondary nf-skill-more" data-skill-more>続きを見る（残り${items.length - shown}）</button>` : ''}
    <p class="nf-skill-note">実際のダメージではありません。相手のディフェンス、会心、相手のHPを割合で削る力、味方の強化は入っていません。能力値を使う上乗せは、計算式が公開されていないので仮の重さです。</p>
  </details>`;
}

export function renderSkills(root: HTMLElement, rows: SkillRow[], onOpen: (key: string) => void): void {
  const draw = (focus?: string): void => { root.innerHTML = html(rows); if (focus) root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true }); };
  root.addEventListener('toggle', e => { const d = e.target as HTMLDetailsElement; if (d.isConnected) open = d.open; }, true);
  root.onchange = e => { const s = e.target as HTMLSelectElement; if (!s.matches('[data-skill-order]')) return; order = s.value as Order; shown = PAGE; draw('[data-skill-order]'); };
  root.onclick = e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    const d = b.dataset;
    if (d.skillOpen != null) { onOpen(d.skillOpen); return; }
    if (d.skillReach != null) { reach = +d.skillReach; shown = PAGE; draw(`[data-skill-reach="${reach}"]`); }
    else if (d.skillEach != null) { each = d.skillEach === '1'; shown = PAGE; draw(`[data-skill-each="${+each}"]`); }
    else if (d.skillMore != null) { const at = shown; shown += PAGE; draw(); root.querySelectorAll<HTMLElement>('[data-skill-open]')[at]?.focus({ preventScroll: true }); }
  };
  draw();
}
