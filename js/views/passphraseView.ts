// ============================================
// passphraseView — この端末に残っている、同期の合言葉を見る画面
//
//   Mac や新しい端末で合言葉を聞かれた時のため。入口は、右上の雲の画面に置く。
//   ふだんは伏せておき、「見る」を押した時だけ出す。閉じた時とアプリを離れた時は、伏せた形に戻す。
//   合言葉は、画面とコピーの先にしか渡さない（送信・記録・書き出し・シェアには入れない）。
// ============================================

import { getPassphrase, PASSPHRASE_REQUIRED_EVENT } from '../passphrase.js';
import { showModal, showToast } from '../utils.js';
import { CHEVRON } from './seat.js';

const KEY = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15.5" r="4.5"/><path d="M11.3 12.2 20 3.5M16.2 7.3l3 3"/></svg>';
/** 伏せた形。長さも分からないように、いつも同じ数にする */
const HIDDEN = '••••••••';

/** 右上の雲の画面に置く入口 */
export function passphraseEntry(): string {
  return `<button type="button" class="seat-row seat-entry" id="pass-open"><span class="seat-row-icon">${KEY}</span><span><b>同期の合言葉</b><small>${getPassphrase() ? '見る、コピーする' : 'この端末にはまだ入っていません'}</small></span>${CHEVRON}</button>`;
}

export function bindPassphraseEntry(): void {
  document.getElementById('pass-open')?.addEventListener('click', showPassphrase);
}

export function showPassphrase(): void {
  if (!getPassphrase()) {
    showModal('同期の合言葉', `
      <div class="seat-view" id="pass-view">
        <p class="seat-number">この端末には、まだ入っていません</p>
        <p class="seat-note">もう使っている端末があれば、その端末の同じ画面で見られます。どこにも残っていない時は、合言葉を決めた人に聞いてください。</p>
        <div class="seat-acts"><button type="button" class="btn btn-primary" id="pass-enter">合言葉を入れる</button></div>
      </div>`);
    document.getElementById('pass-enter')!.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent(PASSPHRASE_REQUIRED_EVENT, { detail: { reason: 'missing' } }));
    });
    return;
  }

  showModal('同期の合言葉', `
    <div class="seat-view" id="pass-view">
      <p class="pass-text" id="pass-text">${HIDDEN}</p>
      <div class="seat-acts">
        <button type="button" class="btn btn-secondary" id="pass-show" aria-pressed="false">見る</button>
        <button type="button" class="btn btn-primary" id="pass-copy">コピー</button>
      </div>
      <p class="seat-note pass-note">この端末に残っている物を出すだけで、どこにも送りません。知っている人は、記録を見たり変えたりできます。</p>
    </div>`);
  const text = document.getElementById('pass-text')!, show = document.getElementById('pass-show')!;
  const set = (on: boolean) => {
    text.textContent = on ? getPassphrase() ?? '' : HIDDEN;
    text.classList.toggle('is-shown', on);
    show.textContent = on ? '隠す' : '見る';
    show.setAttribute('aria-pressed', String(on));
  };
  show.addEventListener('click', () => set(!text.classList.contains('is-shown')));
  document.getElementById('pass-copy')!.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getPassphrase() ?? '');
      showToast('合言葉をコピーしました', 'success');
    } catch {
      set(true);
      showToast('コピーできませんでした。文字を長押ししてコピーしてください', 'error');
    }
  });

  // 閉じ始めた時と、アプリを離れた時（アプリの切り替え画面に写らないように）は伏せる
  const root = document.getElementById('modal-container')!;
  const leave = () => { if (document.hidden) set(false); };
  const watch = new MutationObserver(() => {
    if (text.isConnected && !root.matches('.is-closing, .hidden')) return;
    set(false);
    watch.disconnect();
    document.removeEventListener('visibilitychange', leave);
  });
  watch.observe(root, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
  document.addEventListener('visibilitychange', leave);
}
