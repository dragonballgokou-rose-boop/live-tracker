// ============================================
// AskButton — どの画面でも右下に浮く、丸いリキッドグラスのボタン
//
//   - 下のタブの少し上。押すと onPress（聞く画面を開く）
//   - 下へ読み進めている間は引っ込み、上へ戻るか一番下に着くと出てくる
//     （一覧の値段の列に重なったままにしないため）
//   - 画面の入力欄に文字を入れている間も引っ込む（キーボードの上に残らない）
//   - 見た目は index.css の「アプリに聞く」節
// ============================================
const ICON = '<svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.6c5 0 9 3.4 9 7.7s-4 7.7-9 7.7c-1 0-2-.14-2.9-.4L4.6 20.4l1-3.6C4 15.4 3 13.5 3 11.3 3 7 7 3.6 12 3.6Z"/><path d="M9.9 9.3a2.2 2.2 0 1 1 3.2 2c-.7.4-1.1.8-1.1 1.5"/><path d="M12 15.4v.01"/></svg>';

/** この量(px)より小さい動きは、向きが変わったとみなさない */
const STEP = 10;
const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea';

export function mountAskButton(onPress: () => void): HTMLButtonElement {
  document.querySelector('.ask-button')?.remove();
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ask-button';
  b.setAttribute('aria-label', 'アプリに聞く');
  b.setAttribute('aria-haspopup', 'dialog');
  b.innerHTML = ICON;
  // 指で押した時は、シートを閉じた後にボタンへ選択の輪を残さない（キーボードの操作では残す）
  b.addEventListener('click', e => { if (e.detail > 0) b.blur(); onPress(); });
  document.body.appendChild(b);
  document.body.classList.add('has-ask-button');

  let y = window.scrollY, down = false, typing = false;
  const paint = () => b.classList.toggle('is-away', down || typing);
  window.addEventListener('scroll', () => {
    if (document.body.classList.contains('modal-open')) return;
    const now = window.scrollY, end = document.documentElement.scrollHeight - window.innerHeight;
    if (now < 40 || now > end - 24) { down = false; y = now; }
    else if (Math.abs(now - y) >= STEP) { down = now > y; y = now; }
    paint();
  }, { passive: true });
  // 別の画面へ移ったら、必ず出す
  window.addEventListener('hashchange', () => { down = typing = false; y = 0; paint(); });
  document.addEventListener('focusin', e => { typing = !!(e.target as Element).matches?.(TYPING) && !(e.target as Element).closest('#modal-container'); paint(); });
  document.addEventListener('focusout', () => { typing = false; paint(); });
  return b;
}
