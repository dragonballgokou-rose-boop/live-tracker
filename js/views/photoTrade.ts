// トレード計算と、メンバー別の相場（中央値・平均値）。値段は scripts/mercari/trade.mjs が作る trade-rates.json。

interface TradeMember { name: string; n: number; fair: number; median: number; mean: number; costumes: ([number, number] | null)[] }
interface TradeFile {
  updatedAt: string; from: string; n: number;
  costumes: { id: string; label: string; n: number; ratio: number }[];
  cuts: Record<string, { ratio: number; n: number }>;
  members: TradeMember[];
}
interface Pick { member: string; costume: string; cut: string; count: number }
type Side = 'mine' | 'theirs';
type SortKey = 'fair' | 'median' | 'mean';

const ROWS = 3;
const NEAR = 1.15;      // この倍率までの差は「ほぼ釣り合う」
const CUT_LABEL: [string, string][] = [['', 'どれでも'], ['yori', 'ヨリ'], ['chu', 'チュウ'], ['hiki', 'ヒキ']];
const SORT_LABEL: [SortKey, string][] = [['fair', '衣装をならした値段'], ['median', '中央値'], ['mean', '平均値']];
const empty = (): Pick => ({ member: '', costume: '', cut: '', count: 1 });
const sides: Record<Side, Pick[]> = { mine: Array.from({ length: ROWS }, empty), theirs: Array.from({ length: ROWS }, empty) };
let open = false, listOpen = false, sortKey: SortKey = 'fair';
let file: TradeFile | null = null;

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const yen = (n: number): string => `¥${Math.round(n).toLocaleString()}`;
const memberOf = (name: string): TradeMember | undefined => file?.members.find(m => m.name === name);

/** 1枚の値段。few は、売れた例が少なく見積もりの値段であること */
function priceOf(p: Pick): { each: number; few: boolean } | null {
  const m = memberOf(p.member);
  if (!file || !m) return null;
  const i = p.costume ? file.costumes.findIndex(c => c.id === p.costume) : -1, c = i >= 0 ? m.costumes[i] : null;
  return { each: (c ? c[0] : m.fair) * (p.cut ? file.cuts[p.cut]?.ratio ?? 1 : 1), few: !!c && c[1] < 3 };
}

const total = (s: Side): number => sides[s].reduce((a, p) => a + (priceOf(p)?.each ?? 0) * p.count, 0);

/** 1種類どうしの時の、釣り合う枚数の目安。少ない枚数で近い組み合わせを選ぶ */
function evenCounts(a: number, b: number): [number, number] {
  let best: [number, number, number] = [Infinity, 1, 1];
  for (let i = 1; i <= 6; i++) for (let j = 1; j <= 12; j++) {
    const d = Math.abs(Math.log((a * i) / (b * j))) + (i + j) * 0.012;
    if (d < best[0]) best = [d, i, j];
  }
  return [best[1], best[2]];
}

function answer(): string {
  const a = total('mine'), b = total('theirs');
  if (!a || !b) return '<span class="photo-trade-hint">自分と相手のメンバーを選ぶと、釣り合うかが出ます。</span>';
  const r = a / b;
  const head = r > NEAR ? `自分が${yen(a - b)}分、多く出しています` : r < 1 / NEAR ? `相手が${yen(b - a)}分、多く出しています` : 'ほぼ釣り合っています';
  const A = sides.mine.filter(p => priceOf(p)), B = sides.theirs.filter(p => priceOf(p));
  let hint = '差が15%以内なら「ほぼ釣り合う」とします。';
  if (A.length === 1 && B.length === 1) {
    const [i, j] = evenCounts(priceOf(A[0])!.each, priceOf(B[0])!.each);
    hint = `目安は、自分の${esc(A[0].member)} ${i}枚と、相手の${esc(B[0].member)} ${j}枚です。${hint}`;
  }
  return `<strong>${head}</strong><span class="photo-trade-hint">${hint}</span>`;
}

function rowHtml(s: Side, i: number): string {
  const p = sides[s][i], m = memberOf(p.member), v = priceOf(p), who = s === 'mine' ? '自分' : '相手';
  const sel = (f: keyof Pick, label: string, opts: [string, string][]): string =>
    `<select class="form-input photo-trade-${f}" data-trade="${s}:${i}:${f}" aria-label="${who}の${i + 1}つ目の${label}">${opts.map(([k, t]) => `<option value="${esc(k)}"${String(p[f]) === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  return `<div class="photo-trade-row">
    ${sel('member', 'メンバー', [['', 'メンバーを選ぶ'], ...file!.members.map(x => [x.name, x.name] as [string, string])])}
    ${sel('costume', '衣装', [['', '衣装の指定なし'], ...file!.costumes.filter((_, n) => !m || m.costumes[n]).map(c => [c.id, c.label] as [string, string])])}
    ${sel('cut', 'ヨリ・チュウ・ヒキ', CUT_LABEL)}
    ${sel('count', '枚数', Array.from({ length: 12 }, (_, n) => [String(n + 1), `${n + 1}枚`] as [string, string]))}
    <span class="photo-trade-price">${v ? `${yen(v.each * p.count)}${v.few ? '<small>見積もり</small>' : ''}` : ''}</span>
  </div>`;
}

function sideHtml(s: Side): string {
  const rows = sides[s].map((p, i) => (i === 0 || p.member || sides[s][i - 1].member ? rowHtml(s, i) : '')).join('');
  return `<fieldset class="photo-trade-side"><legend>${s === 'mine' ? '自分が出す' : '相手が出す'}</legend>${rows}<div class="photo-trade-total">合計 ${yen(total(s))}</div></fieldset>`;
}

function listHtml(): string {
  const rows = [...file!.members].sort((a, b) => b[sortKey] - a[sortKey]);
  return `<div class="photo-trade-sorts" role="group" aria-label="並べ方">${SORT_LABEL.map(([k, t]) => `<button type="button" data-trade-sort="${k}" aria-pressed="${k === sortKey}">${t}</button>`).join('')}</div>
    <ol class="photo-trade-list">${rows.map((m, i) => `<li><span>${i + 1}</span><div><b>${esc(m.name)}</b> <small>${m.n}件${m.n < 20 ? '（少ない）' : ''}</small><small class="photo-trade-sub">中央値 ${yen(m.median)}・平均 ${yen(m.mean)}</small></div><strong>${yen(m[sortKey])}</strong></li>`).join('')}</ol>`;
}

function html(): string {
  const f = file!, days = Math.max(1, Math.round((Date.parse(f.updatedAt) - Date.parse(f.from)) / 86400000));
  const cut = (k: string): string => `${f.cuts[k].ratio}倍`;
  return `<details class="card photo-trade" data-trade-open ${open ? 'open' : ''}>
    <summary>トレード計算</summary>
    <p class="photo-trade-note">メルカリで売れた${f.n.toLocaleString()}件（約${days}日分）から計算した、1枚あたりの値段です。最大90日分まで、自動で増えます。</p>
    <div class="photo-trade-sides">${sideHtml('mine')}${sideHtml('theirs')}</div>
    <div class="photo-trade-answer" role="status">${answer()}</div>
    <details class="photo-trade-more" data-trade-list ${listOpen ? 'open' : ''}><summary>メンバー別の中央値と平均値</summary>${listHtml()}</details>
    <p class="photo-trade-note">コンプの値段を枚数で割っています。手数料と送料は引いていません。ヨリ ${cut('yori')}、チュウ ${cut('chu')}、ヒキ ${cut('hiki')}は、1枚売りの少ない記録から出した全員共通の目安です。</p>
  </details>`;
}

/** 生写真の画面に、トレード計算を出す。データが無ければ何も出さない */
export function renderPhotoTrade(root: HTMLElement, data: TradeFile | null): void {
  file = data?.members?.length && data.costumes && data.cuts?.yori && data.cuts.chu && data.cuts.hiki ? data : null;
  if (!file) { root.innerHTML = ''; return; }
  const draw = (focus?: string): void => {
    root.innerHTML = html();
    if (focus) root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  };
  root.onchange = ev => {
    const el = ev.target as HTMLSelectElement, key = el.dataset?.trade;
    if (!key) return;
    const [s, i, f] = key.split(':') as [Side, string, keyof Pick], p = sides[s][+i];
    if (f === 'count') p.count = Number(el.value) || 1; else p[f] = el.value;
    // 6期生だけの衣装を選んだまま、ほかの期の人に変えた時は、衣装を外す
    const n = file!.costumes.findIndex(c => c.id === p.costume), m = memberOf(p.member);
    if (m && n >= 0 && !m.costumes[n]) p.costume = '';
    draw(`[data-trade="${key}"]`);
  };
  root.onclick = ev => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-trade-sort]');
    if (!b) return;
    sortKey = b.dataset.tradeSort as SortKey;
    draw(`[data-trade-sort="${sortKey}"]`);
  };
  // toggle は親へ伝わらないので、先に受け取る
  root.addEventListener('toggle', ev => {
    const d = ev.target as HTMLDetailsElement;
    if (!d.isConnected) return;
    if (d.matches('[data-trade-open]')) open = d.open; else if (d.matches('[data-trade-list]')) listOpen = d.open;
  }, true);
  draw();
}
export type { TradeFile };
