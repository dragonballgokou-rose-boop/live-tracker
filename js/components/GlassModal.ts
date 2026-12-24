// ============================================
// GlassModal — iOS 26 風 リキッドグラスのモーダル（全モーダル共通）
//
//   形は中身に合わせて自動で決まる:
//   - シート … 下から出る。中身が短ければ浮いたガラス、長ければ半分の高さで止まり、
//              引き上げると画面の端まで広がって不透明になる。入力フォームは最初から広い
//   - アラート … 確認。中央に出る小さなガラス（showConfirm）
//   - カード … 広い画面（iPad・PC）では中央に出る
//
//   指の動き: 下へ払うと閉じる。中身が一番上にある時は、中身を引き下げても閉じる。
//   入力の途中で払った時は、捨てるかどうかを聞く。
//
//   呼び出し側は showModal / closeModal / showConfirm だけを使う（js/utils.ts から）。
//   見た目は index.css の「Liquid Glass modal」節。動きの調整値は MODAL_TUNING。
// ============================================

/** 動きの調整値。数字を変えるだけで手触りが変わる */
export const MODAL_TUNING = {
  /** 浮いたシートとアラートのばね（少しだけ行き過ぎて戻る） */
  float:  { k: 300, c: 28 },
  /** 画面の端に付くシートのばね（行き過ぎると下にすき間が出るので、行き過ぎない） */
  solid:  { k: 260, c: 33 },
  /** 閉じる時のばね */
  close:  { k: 280, c: 34 },
  /** 半分で止まる高さ（画面の高さに対する割合） */
  medium: 0.56,
  /** 中身がこの割合より短ければ、その高さの浮いたシートにする */
  fit:    0.74,
  /** 浮いている時の、画面の端からの距離(px) */
  inset:  8,
  /** 角の丸み(px)。下は画面の角に沿わせるため大きめ */
  radiusTop: 38,
  radiusBottom: 46,
  /** 指を離した速さを、何ミリ秒先まで伸ばして行き先を決めるか */
  project: 260,
};

export interface ModalOptions {
  /** 'large' にすると、長い中身でも半分で止めず最初から広げる */
  detent?: 'auto' | 'large';
}

type Kind = 'sheet' | 'alert' | 'card';
interface Spring { k: number; c: number; }

const WIDE = '(min-width: 700px) and (min-height: 500px)';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** ばねの動きを 0→1 の並びにする。compositor に任せられるので、画面を作っている間も止まらない */
function springCurve({ k, c }: Spring, v0 = 0): { points: number[]; ms: number } {
  const dt = 1 / 240, step = 4;
  const points = [0];
  let x = 0, v = v0, t = 0;
  while (t < 1.2) {
    for (let i = 0; i < step; i++) { v += (k * (1 - x) - c * v) * dt; x += v * dt; t += dt; }
    points.push(x);
    if (Math.abs(1 - x) < 0.0008 && Math.abs(v) < 0.02) break;
  }
  points[points.length - 1] = 1;
  return { points, ms: t * 1000 };
}

class GlassModal {
  private root!: HTMLElement;
  private backdrop!: HTMLElement;
  private sheet!: HTMLElement;
  private solid!: HTMLElement;
  private inner!: HTMLElement;
  private scroller!: HTMLElement;
  private titleEl!: HTMLElement;
  private body!: HTMLElement;
  private closeBtn!: HTMLButtonElement;
  private doneBtn!: HTMLButtonElement;
  private grabber!: HTMLElement;
  private ask: HTMLElement | null = null;
  private ready = false;

  private kind: Kind = 'sheet';
  private state: 'hidden' | 'open' | 'closing' = 'hidden';
  private large = false;
  private title = '';
  private dirty = false;
  private submitBtn: HTMLButtonElement | null = null;
  private lastFocus: HTMLElement | null = null;
  private focusTimer = 0;
  private closeTimer = 0;
  private anims: Animation[] = [];

  // シートの寸法と状態（px）
  private viewH = 0;
  private maxH = 0;
  private detents: number[] = [];
  private at = 0;
  /** 見えている高さ。detents[0] を下回った分は、下へずらして表す */
  private pos = 0;
  private vel = 0;
  private raf = 0;
  private keyboard = false;

  private drag: null | {
    id: number; x: number; y: number; from: number; header: boolean;
    mode: 'undecided' | 'drag' | 'native'; samples: { t: number; y: number }[]; path: HTMLElement[];
  } = null;
  private swipeVelocity = 0;

  // ── 公開 ────────────────────────────────────────────────────────────────

  open(title: string, html: string, kind: 'sheet' | 'alert', opts: ModalOptions = {}): void {
    if (!this.setup()) return;
    const wasOpen = this.state === 'open', live = this.state !== 'hidden';
    const nextKind: Kind = kind === 'alert' ? 'alert' : window.matchMedia?.(WIDE).matches ? 'card' : 'sheet';
    const swap = wasOpen && nextKind === this.kind;
    /** 同じモーダルの描き直し（読み込み完了、一覧の更新など）。位置を変えない */
    const refresh = swap && title === this.title;
    const keep = refresh ? this.scroller.scrollTop : 0;

    if (swap) { cancelAnimationFrame(this.raf); this.raf = 0; }   // 開く途中で中身が届いても、開く動きは続ける
    else {
      if (live) this.leaveGhost();
      this.stop();
    }
    if (!live) this.lastFocus = document.activeElement as HTMLElement | null;

    this.closeAsk();
    this.kind = nextKind;
    this.large = opts.detent === 'large';
    this.title = title;
    this.dirty = false;
    this.state = 'open';
    this.root.dataset.kind = this.sheet.dataset.kind = nextKind;
    this.sheet.setAttribute('role', nextKind === 'alert' ? 'alertdialog' : 'dialog');
    this.titleEl.textContent = title;
    this.titleEl.classList.toggle('is-long', title.length > 13);
    this.body.innerHTML = html;
    this.root.classList.remove('hidden', 'is-closing');
    document.body.classList.add('modal-open');
    this.liftActions();
    this.scroller.scrollTop = keep;

    if (nextKind === 'sheet') {
      const from = this.pos;
      this.measure(!swap);
      const to = this.detents[this.at];
      this.inner.style.height = `${Math.max(to, from)}px`;
      if (swap) { this.pos = from; this.springTo(to); }
      else { this.place(to); this.settle(); this.enter(live); }
    } else {
      this.clearPlace();
      if (!swap) this.enter(live);
    }
    if (swap && !refresh && !reduceMotion()) {
      this.body.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    if (!refresh) this.autofocus();
  }

  close(velocity = 0): void {
    if (this.state !== 'open') return;
    const from = this.kind === 'sheet' ? this.currentOffset() : 0;
    this.stop();
    this.closeAsk();
    this.state = 'closing';
    this.root.classList.add('is-closing');
    clearTimeout(this.focusTimer);
    const active = document.activeElement as HTMLElement | null;
    if (active && this.sheet.contains(active)) active.blur();   // キーボードをしまう
    const ms = this.leave(this.sheet, this.kind, from, velocity);
    this.fade(this.backdrop, 0, Math.min(ms, 320));
    const done = () => {
      if (this.state !== 'closing') return;
      clearTimeout(this.closeTimer);
      this.state = 'hidden';
      this.root.classList.add('hidden');
      this.root.classList.remove('is-closing');
      document.body.classList.remove('modal-open');
      this.stop();
      this.clearPlace();
      this.setKeyboard();
      const back = this.lastFocus;
      this.lastFocus = null;
      if (back?.isConnected && back !== document.body) back.focus({ preventScroll: true });
    };
    this.closeTimer = window.setTimeout(done, ms);
  }

  // ── 準備 ────────────────────────────────────────────────────────────────

  private setup(): boolean {
    if (this.ready) return true;
    const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
    const root = $('modal-container');
    if (!root) return false;
    root.innerHTML = `
      <div class="modal-backdrop"></div>
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1">
        <div class="modal-glass" aria-hidden="true"><div class="modal-solid"></div></div>
        <div class="modal-clip">
          <div class="modal-inner">
            <div class="modal-header">
              <div class="modal-grabber" aria-hidden="true"></div>
              <button type="button" id="modal-close" class="modal-round-btn" aria-label="閉じる">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5.5 5.5l13 13M18.5 5.5l-13 13"/></svg>
              </button>
              <h2 id="modal-title" class="modal-title"></h2>
              <button type="button" id="modal-done" class="modal-round-btn modal-done" hidden>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.8l4.6 4.7L19 7"/></svg>
              </button>
            </div>
            <div class="modal-scroll"><div id="modal-body" class="modal-body"></div></div>
          </div>
        </div>
        <div class="modal-rim" aria-hidden="true"></div>
      </div>`;
    const q = (s: string) => root.querySelector<HTMLElement>(s)!;
    this.root = root;
    this.backdrop = q('.modal-backdrop');
    this.sheet = q('.modal');
    this.solid = q('.modal-solid');
    this.inner = q('.modal-inner');
    this.scroller = q('.modal-scroll');
    this.titleEl = q('#modal-title');
    this.body = q('#modal-body');
    this.closeBtn = q('#modal-close') as HTMLButtonElement;
    this.doneBtn = q('#modal-done') as HTMLButtonElement;
    this.grabber = q('.modal-grabber');

    this.closeBtn.addEventListener('click', () => {
      const v = this.swipeVelocity;
      this.swipeVelocity = 0;
      this.close(v);
    });
    this.backdrop.addEventListener('click', () => this.dismiss(0));
    this.doneBtn.addEventListener('click', () => this.submitBtn?.click());
    this.grabber.addEventListener('click', () => {
      if (this.detents.length > 1) this.moveTo(this.at === 0 ? this.detents.length - 1 : 0);
    });

    // 入力や選択があったら「途中」とみなす
    const touch = (e: Event) => {
      if ((!e.isTrusted && e.type !== 'glass-change') || !(e.target as Element).closest?.('form')) return;
      if (e.type === 'click' && (!(e.target as Element).closest('button, [role="button"], [data-color]')
        || (e.target as Element).closest('.form-actions'))) return;
      this.dirty = true;
    };
    for (const t of ['input', 'change', 'click', 'glass-change']) this.body.addEventListener(t, touch);

    this.bindTouch();
    document.addEventListener('keydown', e => this.onKey(e));
    window.addEventListener('resize', () => this.relayout());
    window.visualViewport?.addEventListener('resize', () => this.setKeyboard());
    window.visualViewport?.addEventListener('scroll', () => this.setKeyboard());
    // 後から届いた中身（画像・グラフなど）で高さが変わったら、合わせ直す
    if ('ResizeObserver' in window) new ResizeObserver(() => this.relayout()).observe(this.body);
    this.ready = true;
    return true;
  }

  /** フォームの「キャンセル／保存」を、iOS と同じ左上の × と右上の ✓ にまとめる */
  private liftActions(): void {
    this.submitBtn = null;
    this.doneBtn.hidden = true;
    if (this.kind !== 'sheet') return;
    const row = this.body.querySelector<HTMLElement>('form .form-actions');
    const submit = row?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!row || !submit) return;
    submit.classList.add('is-lifted');
    row.querySelectorAll('button[onclick*="modal-close"]').forEach(b => b.classList.add('is-lifted'));
    row.classList.toggle('is-lifted', !row.querySelector('button:not(.is-lifted)'));
    this.submitBtn = submit;
    this.doneBtn.hidden = false;
    this.doneBtn.setAttribute('aria-label', submit.textContent?.trim() || '完了');
  }

  private autofocus(): void {
    clearTimeout(this.focusTimer);
    // 開く動きが落ち着いてから。途中でキーボードが出ると動きが引っかかる
    this.focusTimer = window.setTimeout(() => {
      if (this.state !== 'open') return;
      const first = this.body.querySelector<HTMLElement>('input:not([type=checkbox]):not([type=hidden]):not([type=file]):not(.os-merge-search), textarea');
      (first ?? this.sheet).focus({ preventScroll: true });
    }, 420);
  }

  // ── 寸法 ────────────────────────────────────────────────────────────────

  private measure(reset: boolean): void {
    const T = MODAL_TUNING;
    this.viewH = this.root.clientHeight || window.innerHeight;
    const top = parseFloat(getComputedStyle(this.root).paddingTop) || 0;
    this.maxH = Math.max(160, this.viewH - top);
    this.inner.style.width = `${(this.root.clientWidth || window.innerWidth) - T.inset * 2}px`;
    const content = this.body.offsetHeight;
    const stay = !reset && this.detents.length > 1 && this.at === this.detents.length - 1;
    if (content <= this.maxH * T.fit || (this.keyboard && content <= this.maxH - T.inset)) this.detents = [content];
    else if (this.large || this.keyboard || this.body.querySelector('form')) this.detents = [this.maxH];
    else this.detents = [Math.round(this.viewH * T.medium), this.maxH];
    this.at = stay ? this.detents.length - 1 : 0;
    this.root.classList.toggle('has-detents', this.detents.length > 1);
  }

  /** 0 = 浮いている、1 = 画面の端まで広がっている */
  private expansion(h: number): number {
    const lo = this.detents[0], hi = this.maxH;
    if (this.detents.length > 1) return clamp((h - lo) / (hi - lo), 0, 1);
    return lo >= hi ? 1 : 0;
  }

  /** 高さ v の所に置く */
  private place(v: number): void {
    const T = MODAL_TUNING;
    const lo = this.detents[0];
    const h = Math.max(v, lo), down = Math.max(0, lo - v);
    const e = this.expansion(h), gap = T.inset * (1 - e);
    this.pos = v;
    const s = this.sheet.style;
    s.height = `${h}px`;
    s.left = s.right = s.bottom = `${gap}px`;
    const rb = T.radiusBottom * (1 - e);
    s.borderRadius = `${T.radiusTop}px ${T.radiusTop}px ${rb}px ${rb}px`;
    s.transform = down ? `translate3d(0,${down}px,0)` : '';
    this.solid.style.opacity = `${e}`;
    if (e < 1) this.sheet.classList.remove('is-solid');
    this.backdrop.style.opacity = `${(0.72 + 0.28 * e) * clamp(1 - down / Math.max(1, lo), 0, 1)}`;
  }

  /** 動きが終わったら、中身のスクロール範囲を見えている高さに合わせる */
  private settle(): void {
    this.inner.style.height = `${this.detents[this.at]}px`;
    this.sheet.classList.toggle('is-solid', this.expansion(this.detents[this.at]) === 1);
  }

  private clearPlace(): void {
    this.sheet.classList.remove('is-solid');
    this.sheet.removeAttribute('style');
    this.inner.removeAttribute('style');
    this.solid.removeAttribute('style');
    this.backdrop.removeAttribute('style');
    this.root.classList.remove('has-detents');
    this.detents = [];
    this.pos = 0;
  }

  private relayout(): void {
    if (this.state !== 'open' || this.kind !== 'sheet' || this.drag?.mode === 'drag') return;
    const before = `${this.detents}|${this.viewH}|${this.inner.style.width}`;
    this.measure(false);
    if (before === `${this.detents}|${this.viewH}|${this.inner.style.width}`) return;
    const to = this.detents[this.at];
    this.inner.style.height = `${Math.max(to, this.pos)}px`;
    this.springTo(to);
  }

  /** キーボードが出ている間は、見えている範囲だけを使う */
  private setKeyboard(): void {
    const vv = window.visualViewport;
    if (!vv) return;
    const up = this.state === 'open' && vv.scale < 1.05 && window.innerHeight - vv.height > 120;
    if (!up && !this.keyboard) return;
    this.keyboard = up;
    const s = this.root.style;
    s.top = up ? `${vv.offsetTop}px` : '';
    s.bottom = up ? 'auto' : '';
    s.height = up ? `${vv.height}px` : '';
    this.root.classList.toggle('has-keyboard', up);
    this.relayout();
    if (up) this.revealFocused();
  }

  private revealFocused(): void {
    const el = document.activeElement as HTMLElement | null;
    if (!el || !this.body.contains(el)) return;
    const view = this.scroller.getBoundingClientRect(), r = el.getBoundingClientRect();
    const bottom = view.top + this.detents[this.at] - 20, top = view.top + 88;
    if (r.bottom > bottom) this.scroller.scrollTop += r.bottom - bottom;
    else if (r.top < top) this.scroller.scrollTop -= top - r.top;
  }

  // ── 出る・消える ─────────────────────────────────────────────────────────

  private run(el: Element, frames: Keyframe[], o: KeyframeAnimationOptions): Animation | null {
    if (!el.animate) return null;
    const a = el.animate(frames, o);
    this.anims.push(a);
    if (o.fill !== 'forwards') a.onfinish = () => { this.anims = this.anims.filter(x => x !== a); };
    return a;
  }

  private fade(el: HTMLElement, to: number, duration: number): void {
    const from = getComputedStyle(el).opacity;
    this.run(el, [{ opacity: from }, { opacity: to }], { duration, easing: 'ease-out', fill: 'forwards' });
  }

  /** ガラスの親を半透明にすると後ろのぼかしが消えるので、層ごとに薄くする */
  private fadeLayers(el: HTMLElement, from: number, to: number, duration: number): void {
    el.querySelectorAll('.modal-glass, .modal-clip, .modal-rim').forEach(layer =>
      this.run(layer, [{ opacity: from }, { opacity: to }], { duration, easing: 'ease-out', fill: to ? 'none' : 'forwards' }));
  }

  private enter(overOther: boolean): void {
    const T = MODAL_TUNING;
    if (!overOther) this.run(this.backdrop, [{ opacity: 0 }, {}], { duration: 280, easing: 'ease-out' });
    if (reduceMotion()) { this.fadeLayers(this.sheet, 0, 1, 180); return; }
    if (this.kind === 'sheet') {
      const solid = this.expansion(this.detents[this.at]) === 1;
      const { points, ms } = springCurve(solid ? T.solid : T.float);
      const dist = this.pos + 40, shrink = solid ? 0 : 0.05;
      this.run(this.sheet, points.map(p => ({ transform: `translate3d(0,${(1 - p) * dist}px,0) scale(${1 - shrink * (1 - p)})` })), { duration: ms });
    } else {
      const start = this.kind === 'alert' ? 1.14 : 0.94;
      const { points, ms } = springCurve(T.float);
      this.run(this.sheet, points.map(p => ({ transform: `scale(${start + (1 - start) * p})` })), { duration: ms });
      this.fadeLayers(this.sheet, 0, 1, 180);
    }
  }

  /** 消える動きを付けて、かかる時間(ms)を返す */
  private leave(el: HTMLElement, kind: Kind, from: number, velocity: number): number {
    if (reduceMotion() || !el.animate) { this.fadeLayers(el, 1, 0, 160); return 170; }
    if (kind === 'sheet') {
      const dist = Math.max(1, el.offsetHeight + 40 - from);
      const { points } = springCurve(MODAL_TUNING.close, clamp(velocity * 1000 / dist, 0, 24));
      // 画面の外に出た後の細かい動きは見えないので待たない
      const end = points.findIndex(p => p > 0.985) + 1 || points.length;
      const ms = end * (4 / 240) * 1000;
      this.run(el, points.slice(0, end).map(p => ({ transform: `translate3d(0,${from + dist * p}px,0)` })), { duration: ms, fill: 'forwards' });
      return ms;
    }
    this.run(el, [{ transform: 'scale(1)' }, { transform: 'scale(.95)' }], { duration: 200, easing: 'ease-out', fill: 'forwards' });
    this.fadeLayers(el, 1, 0, 180);
    return 200;
  }

  /** 別の形のモーダルに替わる時、前の見た目だけを残して退場させる */
  private leaveGhost(): void {
    const from = this.kind === 'sheet' ? this.currentOffset() : 0;
    const ghost = this.sheet.cloneNode(true) as HTMLElement;
    ghost.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    ghost.removeAttribute('aria-modal');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('inert', '');
    ghost.classList.add('is-ghost');
    if (this.kind !== 'sheet') {
      const r = this.sheet.getBoundingClientRect(), o = this.root.getBoundingClientRect();
      ghost.style.cssText = `left:${r.left - o.left}px;top:${r.top - o.top}px;width:${r.width}px;height:${r.height}px`;
    }
    this.root.insertBefore(ghost, this.sheet);
    const scroll = ghost.querySelector('.modal-scroll');
    if (scroll) scroll.scrollTop = this.scroller.scrollTop;
    const keep = this.anims; this.anims = [];
    const ms = this.leave(ghost, this.kind, from, 0);
    this.anims = keep;
    setTimeout(() => ghost.remove(), ms);
  }

  private currentOffset(): number {
    const t = getComputedStyle(this.sheet).transform;
    const m = /matrix(3d)?\((.+)\)/.exec(t || '');
    if (!m) return 0;
    const n = m[2].split(',').map(Number);
    return Math.max(0, (m[1] ? n[13] : n[5]) || 0);
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.closeTimer);
    this.anims.forEach(a => a.cancel());
    this.anims = [];
  }

  // ── 高さのばね（段の移動・指を離した後） ────────────────────────────────

  private moveTo(i: number, velocity = 0): void {
    this.at = i;
    this.inner.style.height = `${Math.max(this.detents[i], this.pos)}px`;
    this.springTo(this.detents[i], velocity);
  }

  private springTo(to: number, velocity = 0): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (reduceMotion() || Math.abs(to - this.pos) < 0.5) { this.place(to); this.settle(); return; }
    const T = MODAL_TUNING;
    const { k, c } = to >= this.maxH ? T.solid : T.float;
    let last = performance.now();
    this.vel = velocity * 1000;
    const step = (now: number) => {
      const dt = clamp((now - last) / 1000, 0, 0.064);
      last = now;
      const n = Math.max(1, Math.ceil(dt / 0.004));
      let x = this.pos;
      for (let i = 0; i < n; i++) { this.vel += (k * (to - x) - c * this.vel) * (dt / n); x += this.vel * (dt / n); }
      if (Math.abs(to - x) < 0.4 && Math.abs(this.vel) < 8) { this.raf = 0; this.place(to); this.settle(); return; }
      this.place(x);
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  // ── 指 ──────────────────────────────────────────────────────────────────

  private bindTouch(): void {
    const root = this.root;
    root.addEventListener('touchstart', e => {
      e.stopPropagation();          // 後ろのページの「引っ張って更新」を動かさない
      this.drag = null;
      if (this.kind !== 'sheet' || this.state !== 'open' || e.touches.length !== 1) return;
      const t = e.touches[0], el = e.target as HTMLElement;
      if (!this.sheet.contains(el) || this.ask?.contains(el) || (el as HTMLInputElement).type === 'range') return;
      const path: HTMLElement[] = [];
      for (let n: HTMLElement | null = el; n && n !== this.sheet; n = n.parentElement) path.push(n);
      this.drag = {
        id: t.identifier, x: t.clientX, y: t.clientY, from: this.pos,
        header: !!el.closest('.modal-header'), mode: 'undecided', samples: [], path,
      };
    }, { passive: true });

    root.addEventListener('touchmove', e => {
      e.stopPropagation();
      const d = this.drag;
      if (!d) {
        // 後ろのページをスクロールさせない
        const s = this.scroller;
        if (e.cancelable && (!s.contains(e.target as Node) || s.scrollHeight <= s.clientHeight + 1)) e.preventDefault();
        return;
      }
      const t = Array.from(e.touches).find(x => x.identifier === d.id);
      if (!t || e.touches.length > 1) { if (d.mode === 'drag') this.release(); this.drag = null; return; }
      if (d.mode === 'undecided') {
        const dx = t.clientX - d.x, dy = t.clientY - d.y;
        if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
        d.mode = e.cancelable && this.takesDrag(d, dx, dy) ? 'drag' : 'native';
        if (d.mode === 'drag') this.grab(d, t);
      }
      if (d.mode !== 'drag') return;
      if (e.cancelable) e.preventDefault();
      d.samples.push({ t: e.timeStamp, y: t.clientY });
      if (d.samples.length > 8) d.samples.shift();
      let v = d.from - (t.clientY - d.y);
      const top = this.detents[this.detents.length - 1];
      if (v > top) v = top + 26 * (1 - Math.exp(-(v - top) / 90));   // 上は少しだけ伸びる
      this.place(v);
    }, { passive: false });

    const end = (e: TouchEvent) => {
      e.stopPropagation();
      if (this.drag?.mode === 'drag') this.release(e.timeStamp);
      this.drag = null;
    };
    root.addEventListener('touchend', end);
    root.addEventListener('touchcancel', end);
  }

  /** この指の動きで、シートを動かすか（動かさないなら中身のスクロールに任せる） */
  private takesDrag(d: NonNullable<GlassModal['drag']>, dx: number, dy: number): boolean {
    if (d.header) return true;
    if (Math.abs(dx) > Math.abs(dy)) return false;
    const scrollers = d.path.filter(n => n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY));
    if (dy > 0) return scrollers.every(n => n.scrollTop <= 0);
    if (scrollers.some(n => n !== this.scroller)) return false;
    return this.at < this.detents.length - 1 || scrollers.length === 0;
  }

  /** 動いている途中でも、今の位置からつかむ */
  private grab(d: NonNullable<GlassModal['drag']>, t: Touch): void {
    const lo = this.detents[0];
    const offset = this.anims.length ? this.currentOffset() : Math.max(0, lo - this.pos);
    this.stop();
    d.from = offset > 0 ? lo - offset : Math.max(this.pos, lo);
    d.y = t.clientY;
    this.closeAsk();
    this.inner.style.height = `${this.detents[this.detents.length - 1]}px`;
  }

  private release(now = performance.now()): void {
    const s = (this.drag?.samples ?? []).filter(p => now - p.t < 110);
    const a = s[0], b = s[s.length - 1];
    /** 高さの変わる速さ(px/ms)。下へ払うと負 */
    const v = a && b && b.t > a.t ? -(b.y - a.y) / (b.t - a.t) : 0;
    const target = this.pos + v * MODAL_TUNING.project;
    const stops = [0, ...this.detents];
    const i = stops.reduce((best, h, n) => Math.abs(h - target) < Math.abs(stops[best] - target) ? n : best, 0);
    if (i === 0) this.dismiss(-v);
    else this.moveTo(i - 1, v);
  }

  // ── 閉じてよいか ────────────────────────────────────────────────────────

  /** 払う・外側を押す。入力の途中なら聞く */
  private dismiss(velocity: number): void {
    if (this.state !== 'open') return;
    if (this.ask) { this.closeAsk(); return; }
    if (this.dirty && this.kind !== 'alert' && this.body.querySelector('form')) {
      if (this.kind === 'sheet') this.moveTo(this.at);
      this.openAsk();
      return;
    }
    this.swipeVelocity = velocity;
    this.closeBtn.click();    // × と同じ道を通す（× に付いた後始末も動く）
  }

  private openAsk(): void {
    const box = document.createElement('div');
    box.className = 'modal-ask';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-label', '入力した内容を破棄しますか？');
    box.innerHTML = `<p>入力した内容を破棄しますか？</p><button type="button">破棄する</button>`;
    box.querySelector('button')!.addEventListener('click', () => { this.dirty = false; this.closeBtn.click(); });
    this.sheet.appendChild(box);
    this.ask = box;
    if (!reduceMotion() && box.animate) {
      const { points, ms } = springCurve(MODAL_TUNING.float);
      box.animate(points.map(p => ({ transform: `scale(${0.35 + 0.65 * p})`, opacity: clamp(p * 1.6, 0, 1) })), { duration: ms });
    }
    // ほかの所を押したら、続ける
    const away = (e: Event) => {
      if (this.ask === box && box.contains(e.target as Node)) return;
      this.sheet.removeEventListener('pointerdown', away, true);
      if (this.ask === box) this.closeAsk();
    };
    this.sheet.addEventListener('pointerdown', away, true);
    box.querySelector('button')!.focus({ preventScroll: true });
  }

  private closeAsk(): void {
    const box = this.ask;
    this.ask = null;
    if (!box) return;
    if (!box.animate) { box.remove(); return; }
    box.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.8)' }], { duration: 140, easing: 'ease-in', fill: 'forwards' });
    setTimeout(() => box.remove(), 140);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.state !== 'open' || e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); this.dismiss(0); return; }
    if (e.key !== 'Tab') return;
    const items = Array.from(this.sheet.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex="0"]'))
      .filter(n => !(n as HTMLButtonElement).disabled && n.offsetParent !== null);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey ? i <= 0 : i === items.length - 1 || i < 0) {
      e.preventDefault();
      items[e.shiftKey ? items.length - 1 : 0].focus();
    }
  }
}

const modal = new GlassModal();

export function showModal(title: string, bodyHtml: string, opts?: ModalOptions): void {
  modal.open(title, bodyHtml, 'sheet', opts);
}

export function closeModal(): void {
  modal.close();
}

/** 確認。okLabel はボタンに出す言葉（何が起きるかを書く） */
export function showConfirm(title: string, message: string, onConfirm: () => void, okLabel: string = '削除する'): void {
  modal.open(title, `
    <div class="confirm-delete">
      <p>${message.replace(/\n/g, '<br>')}</p>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" id="confirm-cancel">キャンセル</button>
        <button type="button" class="btn btn-danger" id="confirm-ok">${okLabel}</button>
      </div>
    </div>
  `, 'alert');
  document.getElementById('confirm-cancel')?.addEventListener('click', () => closeModal());
  document.getElementById('confirm-ok')?.addEventListener('click', () => {
    closeModal();
    onConfirm();
  });
}
