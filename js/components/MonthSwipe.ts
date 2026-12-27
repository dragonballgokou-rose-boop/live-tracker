// ============================================
// MonthSwipe — カレンダーを左右に払って、月を移る
//
//   左に払うと翌月、右に払うと先月。指を付けた所からそのまま動き、離すと、ばねで収まる。
//   ‹ › のボタンも同じ動きを使う（move）。
//
//   使う側の形:  <div class="cal-swipe"><div class="cal-pane">その月のマスと一覧</div></div>
//   隣の月は、横へ動かし始めた時に pane(±1) で作って横に並べる。収まったら、その月の物をそのまま残す
//   （作り直さないので、画像や帯の文字がちらつかない）。
//
//   じゃまをしないための決まり:
//   - 縦のスクロールは画面に任せる（touch-action: pan-y）。縦に動き始めた指は、最後まで見ない
//   - 画面の端から始めた指は見ない（iPhone の「戻る」）
//   - 払った後の click は捨てる（日や公演を押したことにしない）
// ============================================

export const SWIPE_TUNING = {
  /** 離した後のばね（k が大きいほど速く、c が大きいほど行き過ぎない） */
  spring: { k: 270, c: 31 },
  /** 横に払ったと決めるまでの距離(px)と、縦に対する傾き */
  slop: 10, slope: 1.3,
  /** 画面の端から、この幅(px)で始まった指は見ない */
  edge: 24,
  /** 指を離した速さを、何ミリ秒先まで伸ばして行き先を決めるか。幅のこの割合を超えていれば、隣の月へ */
  project: 200, turn: 0.32,
  /** 選べる月の端で、これ以上は動かない距離(px) */
  rubber: 56,
};

export interface MonthSwipeOptions {
  /** 今の月から by か月先の中身（HTML） */
  pane(by: number): string;
  /** 月を by か月動かす。月の名前もここで替える。中身はこちらで動かすので、描き直さない */
  set(by: number): void;
  /** その月へ動けるか。無ければ、どこまでも動ける */
  can?(by: number): boolean;
  /** 収まった後。カレンダーの外（その日の一覧など）を描く。pane は今の月の中身で、もう画面にある */
  done?(pane: HTMLElement): void;
}

/** 離れた月へ移った時の見せ方。滑らせず、ふわっと替える */
export function showPane(view: Element | null | undefined): void {
  view?.querySelector('.cal-pane')?.animate?.([{ opacity: 0.15 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

interface Drag { id: number; x: number; y: number; from: number; claimed: boolean; samples: { t: number; x: number }[] }

export function monthSwipe(view: HTMLElement, o: MonthSwipeOptions): { move(by: number): void } {
  const can = (by: number) => o.can?.(by) ?? true;
  /** 横に並べた月。番号は、動き始める前の月を0とした月の数。now が今の月 */
  const panes = new Map<number, { el: HTMLElement; h: number }>();
  let now = 0, x = 0, speed = 0, width = 0, frame = 0, moving = false, swiped = false;
  let drag: Drag | null = null;

  const add = (i: number, el: HTMLElement) => { panes.set(i, { el, h: el.offsetHeight }); };
  const make = (by: number) => {
    const el = document.createElement('div');
    el.className = 'cal-pane';
    el.innerHTML = o.pane(by);
    return el;
  };
  /** 隣の月を、無ければ作る */
  const ensure = (i: number) => {
    if (i === now || panes.has(i) || !can(i - now)) return;
    const el = make(i - now);
    el.inert = true;
    view.append(el);
    add(i, el);
  };

  function begin(): void {
    if (moving) return;
    moving = true;
    const box = view.getBoundingClientRect(), card = view.closest('.card, .modal-body')?.getBoundingClientRect();
    // カードの端まで使って動かす。月と月の間は、左右の余白の分だけあける
    const pad = card ? clamp(box.left - card.left, 0, 24) : 0;
    width = view.clientWidth + pad * 2;
    add(0, view.querySelector<HTMLElement>('.cal-pane')!);
    view.style.setProperty('--pad', `${pad}px`);
    view.classList.add('is-swiping');
    place();
  }

  /** いまの位置に並べる。高さも、見えている2つの月の間でなめらかに変える */
  function place(): void {
    const at = width ? -x / width : now, left = Math.floor(at), part = at - left;
    const h = (i: number) => (panes.get(i) ?? panes.get(now)!).h;
    view.style.height = `${h(left) + (h(left + 1) - h(left)) * part}px`;
    for (const [i, { el }] of panes) {
      const off = i - at;
      el.style.transform = `translate3d(${off * width}px,0,0)`;
      el.style.opacity = String(1 - 0.55 * Math.min(1, Math.abs(off)));
    }
  }

  /** 収まった。今の月だけを残して、ふつうの並びに戻す */
  function finish(): void {
    const { el } = panes.get(now)!, turned = now !== 0;
    for (const p of panes.values()) if (p.el !== el) p.el.remove();
    panes.clear();
    el.inert = false;
    el.style.transform = el.style.opacity = view.style.height = '';
    view.classList.remove('is-swiping');
    now = x = speed = 0;
    moving = false;
    if (turned) o.done?.(el);
  }

  function settle(): void {
    cancelAnimationFrame(frame);
    let last = 0;
    const step = (t: number) => {
      if (!view.isConnected) return;               // 途中で画面が変わった
      const { k, c } = SWIPE_TUNING.spring, to = -now * width;
      for (let left = last ? clamp(t - last, 0, 40) : 16; left > 0; left -= 4) {
        const dt = Math.min(left, 4) / 1000;
        speed += (k * (to - x) - c * speed) * dt;
        x += speed * dt;
      }
      last = t;
      if (Math.abs(to - x) < 0.4 && Math.abs(speed) < 20) {
        x = to;
        place();
        if (!drag) finish();                       // 次の指が付いている間は、離れるまで待つ
        return;
      }
      place();
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  /** by か月動く。0 なら元の月へ戻る */
  function go(by: number): void {
    if (by && !can(by)) by = 0;
    if (reduceMotion() && !moving) {
      if (!by) return;
      const el = make(by);
      o.set(by);
      view.querySelector('.cal-pane')!.replaceWith(el);
      el.animate?.([{ opacity: 0.2 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
      o.done?.(el);
      return;
    }
    if (by) {
      begin();
      ensure(now + by);
      o.set(by);
      now += by;
      for (const [i, { el }] of panes) el.inert = i !== now;
    }
    if (moving) settle();
  }

  view.addEventListener('touchstart', e => {
    const t = e.touches[0]!;
    if (drag?.claimed) go(0);                      // 2本目の指。元の月へ戻す
    drag = null;
    if (e.touches.length !== 1 || t.clientX < SWIPE_TUNING.edge || t.clientX > window.innerWidth - SWIPE_TUNING.edge) {
      if (moving && x === -now * width) finish();
      return;
    }
    swiped = false;
    drag = { id: t.identifier, x: t.clientX, y: t.clientY, from: 0, claimed: false, samples: [] };
  }, { passive: true });

  view.addEventListener('touchmove', e => {
    const d = drag, t = d && Array.from(e.touches).find(p => p.identifier === d.id);
    if (!d || !t) return;
    if (!d.claimed) {
      const dx = Math.abs(t.clientX - d.x), dy = Math.abs(t.clientY - d.y);
      if (dx < 3 && dy < 3) return;
      // 縦の動き。シートの中では、シートが先に指を取るので、同じ早さで決める（GlassModal の takesDrag）
      if (!e.cancelable || (dy >= dx && (dy >= SWIPE_TUNING.slop || view.closest('.modal')))) { drop(); return; }
      if (dx < SWIPE_TUNING.slop || dx < dy * SWIPE_TUNING.slope) return;
      d.claimed = swiped = true;
      cancelAnimationFrame(frame);
      if (!reduceMotion()) begin();
      d.x = t.clientX;
      d.from = x;
    }
    if (e.cancelable) e.preventDefault();
    d.samples.push({ t: e.timeStamp, x: t.clientX });
    if (d.samples.length > 8) d.samples.shift();
    if (!moving || !view.isConnected) return;
    let off = clamp(d.from + t.clientX - d.x + now * width, -width, width);
    const by = off < 0 ? 1 : -1;
    if (off && !can(by)) off = Math.sign(off) * SWIPE_TUNING.rubber * (1 - Math.exp(-Math.abs(off) / 130));
    else if (off) ensure(now + by);
    x = off - now * width;
    place();
  }, { passive: false });

  /** この指は見ない */
  function drop(): void {
    drag = null;
    if (moving && x === -now * width) finish();
  }

  const end = (e: TouchEvent) => {
    const d = drag;
    if (!d) return;
    if (!d.claimed) { drop(); return; }
    drag = null;
    setTimeout(() => { swiped = false; }, 400);
    if (!view.isConnected) return;
    const s = d.samples.filter(p => e.timeStamp - p.t < 100), a = s[0], b = s[s.length - 1];
    /** 指の速さ(px/ms) */
    const v = a && b && b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
    const wide = width || view.clientWidth, off = moving ? x + now * width : (d.samples.at(-1)?.x ?? d.x) - d.x;
    const goal = off + v * SWIPE_TUNING.project;
    speed = moving && can(off < 0 ? 1 : -1) ? clamp(v * 1000, -3000, 3000) : 0;
    go(e.type === 'touchend' && off * goal > 0 && Math.abs(goal) > wide * SWIPE_TUNING.turn ? (goal < 0 ? 1 : -1) : 0);
  };
  view.addEventListener('touchend', end);
  view.addEventListener('touchcancel', end);

  view.addEventListener('click', e => {
    if (!swiped) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  return { move: by => { if (!drag?.claimed && can(by)) go(by); } };
}
