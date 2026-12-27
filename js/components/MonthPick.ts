// ============================================
// MonthPick — カレンダーの「2026年12月」を押すと、年と月を選べる
//
//   開くと、その年の1〜12月。上の ‹ › で年を1つずつ、真ん中の「2026年」を押すと年の一覧。
//   月を押すと、その月へ移って閉じる。板は GlassMenu の物（見た目は index.css の「年と月を選ぶ」節）
// ============================================
import { afterKeyboard, floatGlass } from './GlassMenu.js';
import { getLives } from '../store.js';

const CHEVRON = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>';
const pad = (n: number) => String(n).padStart(2, '0');
export const ymOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/** 月の名前のボタン。文字は中の .cal-month-label に入れる */
export const monthButtonHtml = (id: string, text: string, labelId = ''): string =>
  `<button type="button" class="cal-month-btn" id="${id}" aria-haspopup="dialog" aria-expanded="false"><span class="cal-month-label"${labelId ? ` id="${labelId}"` : ''}>${text}</span>${CHEVRON}</button>`;

/** 登録してある公演の、最初の年から最後の年まで */
export function liveRange(): { first: string; last: string } {
  const years = getLives().flatMap(l => [l.dateStart || l.date, l.dateEnd]).map(d => +(/^20\d\d/.exec(d || '')?.[0] ?? 0)).filter(Boolean), y = new Date().getFullYear();
  return { first: `${Math.min(y, ...years)}-01`, last: `${Math.max(y + 1, ...years)}-12` };
}

export function bindMonthPick(id: string, o: { value(): string; range(): { first: string; last: string }; onPick(ym: string): void }): void {
  document.getElementById(id)?.addEventListener('click', () => afterKeyboard(() => open(id, o)));
}

function open(id: string, o: Parameters<typeof bindMonthPick>[1]): void {
  const value = o.value(), today = ymOf(new Date()), range = o.range();
  // ボタンやスワイプで外まで来ている時も、今いる月は選べる
  const first = value < range.first ? value : range.first, last = value > range.last ? value : range.last;
  let year = +value.slice(0, 4), years = false;
  const float = floatGlass(id, '<div class="month-pick" role="dialog" aria-label="年と月を選ぶ"></div>', { center: true, ready: scroll => draw(scroll) });
  if (!float) return;
  const { scroll, shut } = float;

  function draw(at: HTMLElement): void {
    const y0 = +first.slice(0, 4), y1 = +last.slice(0, 4);
    const cell = (v: string, text: string, on: boolean, now: boolean, off = false) => `<button type="button" class="mp-cell${on ? ' is-on' : ''}${now ? ' is-now' : ''}" data-v="${v}"${on ? ' aria-current="true"' : ''}${off ? ' disabled' : ''}>${text}</button>`;
    const cells = years
      ? Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i).map(y => cell(String(y), `${y}年`, y === year, y === +today.slice(0, 4)))
      : Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}`).map((ym, i) => cell(ym, `${i + 1}月`, ym === value, ym === today, ym < first || ym > last));
    at.querySelector('.month-pick')!.innerHTML = `
      <div class="mp-head"><button type="button" class="cal-nav-btn" data-by="-1" aria-label="前の年"${years || year <= y0 ? ' disabled' : ''}>‹</button><button type="button" class="mp-year" aria-expanded="${years}">${years ? '年を選ぶ' : `${year}年`}${CHEVRON}</button><button type="button" class="cal-nav-btn" data-by="1" aria-label="次の年"${years || year >= y1 ? ' disabled' : ''}>›</button></div>
      <div class="mp-grid${years && cells.length > 12 ? ' is-years' : ''}">${cells.join('')}</div>
      <button type="button" class="mp-today"${value === today || today < first || today > last ? ' disabled' : ''}>今月</button>`;
    if (years) { const grid = at.querySelector<HTMLElement>('.mp-grid')!, on = grid.querySelector<HTMLElement>('.is-on'); if (on) grid.scrollTop = on.offsetTop - grid.clientHeight / 2 + on.offsetHeight / 2; }
  }
  const pick = (ym: string) => { shut(); if (ym !== value) o.onPick(ym); };

  scroll.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    if (b.classList.contains('mp-today')) { pick(today); return; }
    if (b.dataset.v && !years) { pick(b.dataset.v); return; }
    const by = b.dataset.by;
    if (b.dataset.v) { year = +b.dataset.v; years = false; }
    else if (by) year += +by;
    else years = !years;
    draw(scroll);
    // 描き直しても、キーボードの位置を残す
    const again = by ? scroll.querySelector<HTMLButtonElement>(`[data-by="${by}"]:not(:disabled)`) : null;
    (again ?? scroll.querySelector<HTMLElement>('.mp-year'))!.focus({ preventScroll: true });
  });
  scroll.querySelector<HTMLElement>('.mp-cell.is-on')?.focus({ preventScroll: true });
}
