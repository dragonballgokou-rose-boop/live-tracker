// ============================================
// 画面の下端に置く物（タブバーなど）を、いつも本当の下端に保つ
//
//   iOS 26 以降のホーム画面アプリでは、キーボードをしまった後も
//   「画面の高さ」がキーボードの分だけ短いまま（または上へずれたまま）残ることがある。
//   その間 position: fixed; bottom は、画面の途中を下端とみなす（WebKit bug 297779）。
//
//   1. キーボードが閉じて落ち着いたら、iOS に測り直させる
//   2. それでもずれていたら、ずれた分を --screen-drop に入れる
//
//   使い方: 下端に置く物は、bottom から --screen-drop を引く。JS は要らない。
//     bottom: calc(var(--tabbar-inset) - var(--screen-drop, 0px));
//   ずれていない時は 0px。ホーム画面から開いた iPhone / iPad 以外では何もしない。
// ============================================

const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]), textarea, select, [contenteditable]';
/** これより短く見えていたら、キーボードが出ているとみなす */
const KEYBOARD = 120;
/** これ以下の差は直さない */
const SLACK = 8;

const isHomeScreenIOS = (): boolean => (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function initScreenBottom(): void {
  const vv = window.visualViewport;
  if (!vv || !isHomeScreenIOS()) return;

  // 補正をかけない物差し。iOS が今どこを下端とみなしているかを、ここで読む
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1;';
  document.body.appendChild(probe);

  /** キーボードが出る直前の、正しい下端。画面の向きごとに、幅で分けて覚える */
  const good = new Map<number, number>();
  let drop = 0, frame = 0, quiet = 0, watch = 0;
  let timers: number[] = [];

  const editing = () => !!document.activeElement?.matches(FIELD);
  const zoomed = () => Math.abs(vv.scale - 1) > 0.01;
  const bottomNow = () => probe.getBoundingClientRect().bottom - vv.offsetTop;

  const setDrop = (px: number) => {
    if (px === drop) return;
    drop = px;
    if (px) document.documentElement.style.setProperty('--screen-drop', `${px}px`);
    else document.documentElement.style.removeProperty('--screen-drop');
    // iOS が知らせずに直った時に、下げたままにしない
    clearInterval(watch);
    if (px) watch = window.setInterval(check, 400);
  };

  /** 今のずれを測って、補正を合わせる。入力中は測らない（キーボードの分をずれと間違える） */
  const check = () => {
    if (zoomed()) return;
    const bottom = good.get(window.innerWidth);
    if (bottom === undefined) { setDrop(0); return; }
    if (editing() && bottom - vv.height > KEYBOARD) return;
    const off = Math.round(bottom - bottomNow());
    setDrop(off > SLACK ? off : 0);
  };

  /** iOS に画面の大きさを測り直させる。同じ瞬間に戻すので、見た目には何も起きない */
  const remeasure = () => {
    if (editing()) return;
    const els = [probe, document.getElementById('bottom-nav')].filter((el): el is HTMLElement => !!el);
    const was = els.map(el => el.style.display);
    els.forEach(el => { el.style.display = 'none'; });
    void document.documentElement.offsetHeight;
    els.forEach((el, i) => { el.style.display = was[i] ?? ''; });
    void document.documentElement.offsetHeight;
    check();
    if (!drop) return;
    const y = window.scrollY;
    window.scrollTo(window.scrollX, y > 0 ? y - 1 : 1);
    window.scrollTo(window.scrollX, y);
    check();
  };

  /** キーボードのしまわれる動きが終わる頃に。遅い時のために、もう一度 */
  const settle = () => {
    timers.forEach(clearTimeout);
    timers = [350, 700, 1400].map(ms => window.setTimeout(remeasure, ms));
  };

  /** 直している間は、動きに合わせてすぐ追う。ふだんは、動きが止まってから一度だけ確かめる */
  const moved = () => {
    if (drop) { frame ||= requestAnimationFrame(() => { frame = 0; check(); }); return; }
    if (!good.size) return;
    clearTimeout(quiet);
    quiet = window.setTimeout(check, 350);
  };

  // キーボードが出る前の位置を覚える。すでにずれている時や、欄から欄へ移った時は覚え直さない
  document.addEventListener('focusin', e => {
    if (drop || zoomed() || !(e.target as Element).matches?.(FIELD)) return;
    if (vv.offsetTop > 1 || window.innerHeight - vv.height > SLACK) return;
    good.set(window.innerWidth, Math.max(bottomNow(), good.get(window.innerWidth) ?? 0));
  });
  document.addEventListener('focusout', settle);
  vv.addEventListener('resize', moved);
  vv.addEventListener('scroll', moved);
  window.addEventListener('resize', moved);
  window.addEventListener('scroll', moved, { passive: true });
  window.addEventListener('orientationchange', settle);
  window.addEventListener('pageshow', settle);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) settle(); });
}
