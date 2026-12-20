// ============================================
// BottomTabBar — iOS 26 風 リキッドグラスのタブバー
//
//   - 画面下端から浮いたカプセル（透けるガラス）
//   - 選択中のタブには「レンズ」。別のタブへ移る時は浮き上がって透明になり、
//     進む側の端が先に伸びて後ろが付いてくる（ばねで動かす）。
//     レンズの中には同じ並びを拡大して描き、下のアイコンが拡大して見える
//   - 押すとレンズが浮き、そのままなぞると指について動く。離したタブを選ぶ
//   - 見た目は index.css の「Liquid Glass tab bar」節。調整値は TUNING
// ============================================

const SVG        = `class="tab-icon-outline" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
const SVG_FILLED = `class="tab-icon-filled" width="26" height="26" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"`;

export interface TabDef {
  id: string;
  path: string;
  label: string;
  /** 非選択時のアウトラインアイコン */
  svg: string;
  /** 選択時の塗りつぶしアイコン */
  svgFilled: string;
}

/** Tab definitions — single source of truth for IDs, paths, labels, icons */
export const TABS: TabDef[] = [
  {
    id: 'top',
    path: '/',
    label: 'TOP',
    svg: `<svg ${SVG}><rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/></svg>`,
    svgFilled: `<svg ${SVG_FILLED}><rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/></svg>`,
  },
  {
    id: 'tally',
    path: '/tally',
    label: '集計表',
    svg: `<svg ${SVG}><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><line x1="2.5" y1="9.5" x2="21.5" y2="9.5"/><line x1="2.5" y1="15" x2="21.5" y2="15"/><line x1="9" y1="4" x2="9" y2="20"/><line x1="15.5" y1="4" x2="15.5" y2="20"/></svg>`,
    svgFilled: `<svg ${SVG_FILLED}><path d="M4.5 4h15A2.5 2.5 0 0 1 22 6.5V8.6H2V6.5A2.5 2.5 0 0 1 4.5 4Z"/><rect x="2" y="10.1" width="6.4" height="4.4"/><rect x="9.9" y="10.1" width="4.9" height="4.4"/><rect x="16.3" y="10.1" width="5.7" height="4.4"/><path d="M2 16h6.4v4H4.5A2.5 2.5 0 0 1 2 17.5V16Z"/><rect x="9.9" y="16" width="4.9" height="4"/><path d="M16.3 16H22v1.5A2.5 2.5 0 0 1 19.5 20h-3.2V16Z"/></svg>`,
  },
  {
    id: 'lives',
    path: '/lives',
    label: 'ライブ',
    svg: `<svg ${SVG}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
    svgFilled: `<svg ${SVG_FILLED}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  },
  {
    id: 'members',
    path: '/members',
    label: 'メンバー',
    svg: `<svg ${SVG}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    svgFilled: `<svg ${SVG_FILLED}><circle cx="9" cy="7.5" r="4"/><path d="M9 13.5c-4.1 0-7.5 2.1-7.5 4.7V21h15v-2.8c0-2.6-3.4-4.7-7.5-4.7Z"/><circle cx="17.6" cy="8.2" r="3.1"/><path d="M17.6 13.2c-.85 0-1.66.09-2.4.26 1.6 1.2 2.55 2.9 2.55 4.74V21H23v-2.9c0-2.5-2.4-4.9-5.4-4.9Z"/></svg>`,
  },
  {
    id: 'photos',
    path: '/photos',
    label: '生写真',
    svg: `<svg ${SVG}><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`,
    svgFilled: `<svg ${SVG_FILLED}><path fill-rule="evenodd" d="M9.4 3h5.2a1.5 1.5 0 0 1 1.25.67l.95 1.83H20A2.5 2.5 0 0 1 22.5 8v11a2.5 2.5 0 0 1-2.5 2.5H4A2.5 2.5 0 0 1 1.5 19V8A2.5 2.5 0 0 1 4 5.5h3.2l.95-1.83A1.5 1.5 0 0 1 9.4 3Zm2.6 6a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z"/></svg>`,
  },
];

export interface BottomTabBarOptions {
  container: HTMLElement;
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
}

/** 動きの調整値。数字を変えるだけで手触りが変わる */
export const TUNING = {
  /** 進む側の端のばね（k: 硬さ、c: 減衰） */
  lead:  { k: 360, c: 29 },
  /** 後ろの端のばね。lead より柔らかいほど、移動中に横へ伸びる */
  trail: { k: 165, c: 21 },
  /** 浮き上がり量のばね */
  lift:  { k: 300, c: 24 },
  /** この速さ(px/s)で浮き上がりが最大になる */
  liftSpeed: 900,
  /** 浮いた時に縦・横へ膨らむ量(px) */
  liftGrowY: 16,
  liftGrowX: 14,
  /** 浮いた時に中のアイコンを拡大する率 */
  magnify: 0.2,
  /** レンズの基本の高さ(px)。バーの高さは CSS の --tabbar-height */
  lensHeight: 54,
};

interface Spring { k: number; c: number; }

export default class BottomTabBar {
  private container: HTMLElement;
  activeTab: string;
  private onTabChange: ((tabId: string) => void) | null;

  private nav!: HTMLElement;
  private lens!: HTMLElement;
  private lensRow!: HTMLElement;
  private lensFill!: HTMLElement;
  private lensRim!: HTMLElement;
  private items: HTMLAnchorElement[] = [];
  private lensItems: HTMLElement[] = [];
  private index = 0;

  // ばねの状態（左右の端・浮き上がり）
  private s = { L: 0, R: 0, vL: 0, vR: 0, tL: 0, tR: 0, lift: 0, vLift: 0, press: 0 };
  private running = false;
  private last = 0;
  private dragging = false;
  private grabbed = false;
  private downX = 0;
  /** 押し始めた時に選ばれていたタブ（取り消された時に戻す先） */
  private committed = 0;
  private reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  constructor({ container, activeTab = 'top', onTabChange }: BottomTabBarOptions) {
    this.container   = container;
    this.activeTab   = activeTab;
    this.onTabChange = onTabChange ?? null;
    this.index = Math.max(0, TABS.findIndex(t => t.id === activeTab));
    this.render();
  }

  // ── Public API ──────────────────────────────────────────────────────────

  /** Activate tab by ID. No-op if already active. */
  setActive(tabId: string): void {
    const i = TABS.findIndex(t => t.id === tabId);
    if (i < 0 || this.activeTab === tabId) return;
    this.select(i, true);
    this.onTabChange?.(tabId);
  }

  /** Activate tab by route path, e.g. '/tally' */
  setActiveByPath(path: string): void {
    const tab = TABS.find(t => path === t.path || path.startsWith(t.path + '/'));
    if (tab) this.setActive(tab.id);
  }

  // ── 描画 ────────────────────────────────────────────────────────────────

  private render(): void {
    const nav = document.createElement('nav');
    nav.className = 'bottom-nav';
    nav.id = 'bottom-nav';
    nav.setAttribute('aria-label', 'メインナビゲーション');

    const bg = document.createElement('div');
    bg.className = 'bottom-nav-bg';
    nav.appendChild(bg);

    const row = document.createElement('div');
    row.className = 'bottom-nav-row';
    TABS.forEach((tab, i) => {
      const a = document.createElement('a');
      a.href = `#${tab.path}`;
      a.className = 'bottom-nav-item';
      a.draggable = false;
      a.dataset.tabId = tab.id;
      a.setAttribute('aria-label', tab.label);
      a.innerHTML = itemInner(tab);
      // キーボード（Enter）での選択。指・マウスは pointer イベントで扱う
      a.addEventListener('click', e => {
        e.preventDefault();
        if (e.detail === 0) this.choose(i);
      });
      this.items.push(a);
      row.appendChild(a);
    });
    nav.appendChild(row);

    // レンズ: 中に同じ並びを置き、拡大して映す
    const lens = document.createElement('div');
    lens.className = 'tab-lens';
    lens.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('div');
    fill.className = 'tab-lens-fill';
    const lensRow = document.createElement('div');
    lensRow.className = 'bottom-nav-row tab-lens-row';
    TABS.forEach(tab => {
      const d = document.createElement('div');
      d.className = 'bottom-nav-item';
      d.innerHTML = itemInner(tab);
      this.lensItems.push(d);
      lensRow.appendChild(d);
    });
    const rim = document.createElement('div');
    rim.className = 'tab-lens-rim';
    lens.append(fill, lensRow, rim);
    nav.appendChild(lens);

    this.nav = nav; this.lens = lens; this.lensRow = lensRow; this.lensFill = fill; this.lensRim = rim;
    this.container.appendChild(nav);
    this.markActive();
    this.bindPointer();

    requestAnimationFrame(() => { this.snap(); this.draw(); });
    window.addEventListener('resize', () => { this.snap(); this.draw(); });
  }

  private markActive(): void {
    const set = (el: HTMLElement, i: number) => el.classList.toggle('active', i === this.index);
    this.items.forEach((el, i) => {
      set(el, i);
      if (i === this.index) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
    this.lensItems.forEach(set);
  }

  private slot(i: number): { l: number; r: number } {
    const el = this.items[i];
    return { l: el.offsetLeft, r: el.offsetLeft + el.offsetWidth };
  }

  private snap(): void {
    const { l, r } = this.slot(this.index);
    const s = this.s;
    s.L = s.tL = l; s.R = s.tR = r; s.vL = s.vR = 0;
  }

  /** 見た目だけ選択を移す（ルーティングはしない） */
  private select(i: number, animate: boolean): void {
    this.index = i;
    this.activeTab = TABS[i].id;
    this.markActive();
    const { l, r } = this.slot(i);
    this.s.tL = l; this.s.tR = r;
    if (!animate || this.reduceMotion) { this.snap(); this.draw(); return; }
    this.kick();
  }

  /** ユーザーが選んだ: 見た目を移し、画面を切り替える */
  private choose(i: number): void {
    const changed = TABS[i].id !== this.activeTab;
    this.select(i, true);
    if (changed) this.onTabChange?.(TABS[i].id);
    if (window.location.hash !== `#${TABS[i].path}`) window.location.hash = TABS[i].path;
  }

  // ── ばね ────────────────────────────────────────────────────────────────

  private kick(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(t => this.step(t));
  }

  private step(now: number): void {
    const s = this.s;
    let dt = Math.min(0.032, (now - this.last) / 1000);
    this.last = now;
    const movingRight = (s.tL + s.tR) > (s.L + s.R);
    const kL: Spring = movingRight ? TUNING.trail : TUNING.lead;
    const kR: Spring = movingRight ? TUNING.lead : TUNING.trail;
    const n = 4; dt /= n;   // 細かく刻んで積分する（硬いばねでも暴れない）
    for (let i = 0; i < n; i++) {
      s.vL += (kL.k * (s.tL - s.L) - kL.c * s.vL) * dt; s.L += s.vL * dt;
      s.vR += (kR.k * (s.tR - s.R) - kR.c * s.vR) * dt; s.R += s.vR * dt;
      const speed = Math.abs(s.vL + s.vR) / 2;
      const liftTarget = Math.max(s.press, Math.min(1, speed / TUNING.liftSpeed));
      s.vLift += (TUNING.lift.k * (liftTarget - s.lift) - TUNING.lift.c * s.vLift) * dt;
      s.lift += s.vLift * dt;
    }
    this.draw();
    const settled = Math.abs(s.tL - s.L) < 0.3 && Math.abs(s.tR - s.R) < 0.3
      && Math.abs(s.vL) + Math.abs(s.vR) < 4
      && Math.abs(s.lift - s.press) < 0.004 && Math.abs(s.vLift) < 0.02;
    if (settled && !this.dragging) {
      s.L = s.tL; s.R = s.tR; s.lift = s.press;
      this.draw();
      this.running = false;
      return;
    }
    requestAnimationFrame(t => this.step(t));
  }

  private draw(): void {
    const s = this.s;
    const barH = this.nav.clientHeight || 62;
    const baseH = TUNING.lensHeight;
    const lift = Math.max(0, s.lift);
    const cur = this.slot(this.index);
    const w = Math.max(baseH, s.R - s.L);
    // 横に伸びている時は少し潰れる（水滴のような弾性）
    const stretch = Math.min(1, Math.max(0, (s.R - s.L) - (cur.r - cur.l)) / 90);
    const h = baseH + TUNING.liftGrowY * lift - 6 * stretch;
    const extraW = TUNING.liftGrowX * lift;
    const left = s.L - extraW / 2;
    const width = w + extraW;
    const top = (barH - h) / 2;

    const st = this.lens.style;
    st.left = `${left}px`; st.top = `${top}px`;
    st.width = `${width}px`; st.height = `${h}px`;

    // 中の並びを、レンズの中心を基準に拡大して描く
    const m = 1 + TUNING.magnify * lift;
    const cx = width / 2, cy = h / 2;
    this.lensRow.style.width = `${this.nav.clientWidth}px`;
    this.lensRow.style.height = `${barH}px`;
    this.lensRow.style.transform =
      `translate(${cx}px,${cy}px) scale(${m}) translate(${-cx}px,${-cy}px) translate(${-left}px,${-top}px)`;

    // 沈んでいる時は明るい楕円、浮くほど透明なガラスになる
    const f = 0.15 * (1 - lift) + 0.03;
    this.lensFill.style.background =
      `radial-gradient(120% 90% at 50% 0%, rgba(255,255,255,${f + 0.05}), rgba(255,255,255,${f}) 60%, rgba(255,255,255,${f * 0.7}))`;
    this.lensRim.style.boxShadow =
      `inset 0 ${1 + lift}px 0 rgba(255,255,255,${0.22 + 0.5 * lift}),` +
      `inset ${1 + lift}px 0 0 rgba(255,255,255,${0.08 + 0.3 * lift}),` +
      `inset -1px 0 0 rgba(255,255,255,${0.05 + 0.2 * lift}),` +
      `inset 0 -${1 + lift}px 0 rgba(255,255,255,${0.06 + 0.25 * lift}),` +
      `inset 0 0 ${6 + 10 * lift}px rgba(255,255,255,${0.04 + 0.1 * lift})`;
    st.boxShadow = `0 ${4 + 10 * lift}px ${10 + 22 * lift}px rgba(0,0,0,${0.12 + 0.3 * lift})`;
  }

  // ── 押す・なぞる ─────────────────────────────────────────────────────────

  private nearest(x: number): number {
    let best = 0, d = Infinity;
    this.items.forEach((el, i) => {
      const dd = Math.abs(x - (el.offsetLeft + el.offsetWidth / 2));
      if (dd < d) { d = dd; best = i; }
    });
    return best;
  }

  private bindPointer(): void {
    const nav = this.nav;
    const localX = (e: PointerEvent) => e.clientX - nav.getBoundingClientRect().left;

    nav.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      nav.setPointerCapture(e.pointerId);
      const x = localX(e);
      const i = this.nearest(x);
      this.dragging = true;
      this.downX = x;
      this.committed = this.index;
      // 選択中を掴んだ時だけ指についてくる。ほかのタブなら、そこへ移る
      this.grabbed = i === this.index;
      this.s.press = this.reduceMotion ? 0 : 1;
      if (!this.grabbed) this.select(i, true); else this.kick();
    });

    nav.addEventListener('pointermove', e => {
      if (!this.dragging) return;
      const x = localX(e);
      if (!this.grabbed && Math.abs(x - this.downX) < 6) return;
      this.grabbed = true;
      const cur = this.slot(this.index);
      const half = (cur.r - cur.l) / 2;
      const lo = this.slot(0).l, hi = this.slot(this.items.length - 1).r;
      const c = Math.max(lo + half, Math.min(hi - half, x));
      this.s.tL = c - half; this.s.tR = c + half;
      this.kick();
      const i = this.nearest(c);
      if (i !== this.index) { this.index = i; this.markActive(); }
    });

    const release = (commit: boolean) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.s.press = 0;
      if (commit) this.choose(this.index);
      else this.select(this.committed, true);
      this.kick();
    };
    nav.addEventListener('pointerup', () => release(true));
    nav.addEventListener('pointercancel', () => release(false));
    nav.addEventListener('dragstart', e => e.preventDefault());
  }
}

function itemInner(tab: TabDef): string {
  // 純正と同じく、選択中も非選択も塗りつぶしの記号。色だけが変わる
  return `<span class="item-inner"><span class="tab-icon">${tab.svgFilled}</span><span class="nav-label">${tab.label}</span></span>`;
}
