// ============================================
// GlassMenu — 押すとその場から開く、リキッドグラスの選択メニュー（iOS のプルダウン）
//
//   横に並べた札をスクロールして探す代わりに、縦の一覧から選ぶ。
//   - 1つだけ選ぶ物 … 選ぶと閉じる
//   - 何人でも選ぶ物（multi）… 開いたまま続けて選べる。外側を押すと閉じる
//   - 押した行に水のレンズが浮き、そのまま上下になぞっても選べる（レンズは GlassControls.ts）
//
//   使い方: glassPickHtml() でボタンを作り、画面に入れた後で bindGlassPick() を呼ぶ。
//   見た目は index.css の「Liquid Glass menu」節。
// ============================================

export interface PickOption {
  value: string;
  label: string;
  /** 右に小さく出す数など */
  note?: string;
  /** 名前の下に小さく出す説明（日程や場所） */
  sub?: string;
  /** 見出し（年など）。前の行と違う時だけ、その行の上に出す */
  group?: string;
  /** 名前の前に付ける色の点 */
  color?: string;
}

export interface Pick {
  /** ボタンの id（画面を作り直しても同じ物を指すように） */
  id: string;
  label: string;
  options: PickOption[];
  /** 何も選んでいない時の言葉（すべて・全員）。空なら「すべて」の行を出さず、必ずどれか1つを選ぶ */
  allLabel: string;
  /** 選ばれている値。空なら「すべて」 */
  selected: string[];
  multi?: boolean;
  onChange: (selected: string[]) => void;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const CHECK = `<svg class="glass-menu-check" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.8l4.6 4.7L19 7"/></svg>`;

function summary(p: Pick, selected: string[]): string {
  const names = p.options.filter(o => selected.includes(o.value)).map(o => o.label);
  if (!names.length) return p.allLabel;
  return names.length > 2 ? `${names[0]} ほか${names.length - 1}` : names.join('、');
}

export function glassPickHtml(p: Pick): string {
  return `
    <button type="button" class="glass-pick${p.selected.length ? ' is-set' : ''}" id="${p.id}" aria-haspopup="listbox" aria-expanded="false">
      <span class="glass-pick-text">
        <span class="glass-pick-label">${esc(p.label)}</span>
        <span class="glass-pick-value">${esc(summary(p, p.selected))}</span>
      </span>
      <svg width="12" height="16" viewBox="0 0 12 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 7l4-4 4 4M2 11l4 4 4-4"/></svg>
    </button>`;
}

let close: (() => void) | null = null;

/** 開いているメニューを閉じる */
export function closeGlassMenu(): void { close?.(); }

export function bindGlassPick(p: Pick): void {
  document.getElementById(p.id)?.addEventListener('click', () => afterKeyboard(() => open(p)));
}

/** 入力の途中で押された時は、キーボードがしまわれて画面が落ち着いてから開く（先に開くと、ボタンから離れる） */
export function afterKeyboard(run: () => void): void {
  const vv = window.visualViewport, field = document.activeElement as HTMLElement | null;
  if (!vv || !field?.matches('input, textarea, [contenteditable]') || window.innerHeight - vv.height < 120) { run(); return; }
  let quiet = 0;
  const done = () => { vv.removeEventListener('resize', wait); clearTimeout(quiet); clearTimeout(limit); run(); };
  const wait = () => { clearTimeout(quiet); quiet = window.setTimeout(done, 90); };
  const limit = window.setTimeout(done, 700);
  vv.addEventListener('resize', wait);
  field.blur();
}

function open(p: Pick): void {
  let selected = [...p.selected];
  const mark = () => items.forEach(el => {
    const on = el.dataset.value ? selected.includes(el.dataset.value) : !selected.length;
    el.classList.toggle('active', on);
    el.setAttribute('aria-selected', String(on));
  });
  let items: HTMLButtonElement[] = [];
  const float = floatGlass(p.id, `
        <div class="glass-menu-list" role="listbox" aria-label="${esc(p.label)}"${p.multi ? ' aria-multiselectable="true"' : ''}>
          ${[...(p.allLabel ? [{ value: '', label: p.allLabel }] : []), ...p.options].map((o: PickOption, i, all) => `
            ${o.group && o.group !== all[i - 1]?.group ? `<div class="glass-menu-group" role="presentation">${esc(o.group)}</div>` : ''}<button type="button" class="glass-menu-item" role="option" data-value="${esc(o.value)}">
              ${CHECK}
              ${o.color ? `<span class="glass-menu-dot" style="background:${esc(o.color)};"></span>` : ''}
              <span class="glass-menu-name">${esc(o.label)}${o.sub ? `<span class="glass-menu-sub">${esc(o.sub)}</span>` : ''}</span>
              ${o.note ? `<span class="glass-menu-note">${esc(o.note)}</span>` : ''}
            </button>`).join('')}
        </div>`, {
    ready: scroll => { items = Array.from(scroll.querySelectorAll<HTMLButtonElement>('.glass-menu-item')); mark(); },
    onKey: e => {
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(i + step + items.length) % items.length].focus();
    },
  });
  if (!float) return;
  const { scroll, shut } = float;
  const first = items.find(el => el.classList.contains('active'));
  if (first) scroll.scrollTop = first.offsetTop - scroll.clientHeight / 2;
  items.forEach(el => el.addEventListener('click', () => {
    const v = el.dataset.value!;
    if (!v) selected = [];
    else if (!p.multi) selected = [v];
    else selected = selected.includes(v) ? selected.filter(x => x !== v) : [...selected, v];
    mark();
    if (!p.multi) shut();
    p.onChange([...selected]);
  }));
  (first ?? items[0]).focus({ preventScroll: true });
}

/** ボタンの所から浮かぶガラスの板。外側を押すか、画面の大きさが変わると閉じる */
export function floatGlass(id: string, html: string, o: { center?: boolean; ready?(scroll: HTMLElement): void; onKey?(e: KeyboardEvent): void } = {}): { scroll: HTMLElement; shut(): void } | null {
  close?.();
  const anchor = document.getElementById(id);
  if (!anchor) return null;
  const layer = document.createElement('div');
  layer.className = 'glass-menu-layer';
  layer.innerHTML = `
    <div class="glass-menu">
      <div class="glass-menu-glass" aria-hidden="true"></div>
      <div class="glass-menu-scroll">${html}</div>
    </div>`;
  const menu = layer.querySelector<HTMLElement>('.glass-menu')!;
  const scroll = layer.querySelector<HTMLElement>('.glass-menu-scroll')!;
  o.ready?.(scroll);
  document.body.appendChild(layer);
  anchor.setAttribute('aria-expanded', 'true');

  // ── 置き場所: ボタンの下。4行ほどの高さも取れない時だけ、上へ。上は見出しの帯にかぶせない ──
  const a = anchor.getBoundingClientRect();
  const vw = document.documentElement.clientWidth, vh = window.innerHeight, edge = 12;
  const bar = anchor.closest('.modal')?.querySelector('.modal-header') ?? document.querySelector('.main-header');
  const head = Math.max(0, bar?.getBoundingClientRect().bottom ?? 0);
  const below = vh - a.bottom - 8 - edge, above = a.top - 8 - head - 8;
  const down = below >= Math.min(menu.offsetHeight, 240) || below >= above;
  const width = menu.offsetWidth;
  const left = Math.max(edge, Math.min(vw - width - edge, o.center ? a.left + (a.width - width) / 2 : a.left));
  menu.style.left = `${left}px`;
  menu.style.maxHeight = `${Math.max(140, down ? below : above)}px`;
  if (down) menu.style.top = `${a.bottom + 8}px`;
  else menu.style.bottom = `${vh - a.top + 8}px`;
  menu.style.transformOrigin = `${Math.max(20, Math.min(width - 20, a.left + a.width / 2 - left))}px ${down ? '-8px' : 'calc(100% + 8px)'}`;
  // 指でなぞって選べるのは、一覧がスクロールしない時だけ
  scroll.classList.toggle('is-long', scroll.scrollHeight > scroll.clientHeight + 1);

  // ── 水がふくらむように、ボタンの所から出る ──
  // ガラスの親は半透明にしない（ぼかしが消える）ので、濃さは層ごとに変える
  if (menu.animate && !calm()) {
    menu.animate([
      { transform: 'scale(.24, .12)', easing: 'cubic-bezier(.2,.9,.3,1)' },
      { transform: 'scale(1.03, 1.035)', offset: 0.62, easing: 'ease-in-out' },
      { transform: 'none' },
    ], { duration: 340 });
    scroll.animate([{ opacity: 0 }, { opacity: 0, offset: 0.2 }, { opacity: 1 }], { duration: 260 });
  }

  const shut = () => {
    if (close !== shut) return;
    close = null;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', shut);
    layer.classList.add('is-closing');
    const now = document.getElementById(id);      // 画面が作り直されていれば、新しいボタン
    now?.setAttribute('aria-expanded', 'false');
    now?.focus({ preventScroll: true });
    if (!menu.animate || calm()) { layer.remove(); return; }
    menu.animate([{ transform: 'none' }, { transform: 'scale(.5, .3)' }], { duration: 180, easing: 'cubic-bezier(.4,0,.8,.4)', fill: 'forwards' });
    menu.querySelectorAll('.glass-menu-glass, .glass-menu-scroll').forEach(el =>
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-in', fill: 'forwards' }));
    setTimeout(() => layer.remove(), 180);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); shut(); return; }
    o.onKey?.(e);
  };

  layer.addEventListener('click', e => { if (e.target === layer) shut(); });
  // 後ろのページを動かさない・引っ張って更新に渡さない
  for (const t of ['touchstart', 'touchmove', 'touchend'] as const) {
    layer.addEventListener(t, e => {
      e.stopPropagation();
      if (t === 'touchmove' && e.cancelable && !(e.target as HTMLElement).closest('.glass-menu-scroll.is-long, .mp-grid.is-years')) e.preventDefault();
    }, { passive: false });
  }
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', shut);
  close = shut;
  return { scroll, shut };
}
