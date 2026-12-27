// ============================================
// iconLink — ライブの画像を、リンクで付ける（ライブ・ツアーの編集の中）
//
//   貼る → 大きく見せる → 「付ける」を押した時だけ、そのライブの画像になる。貼っただけでは何も変わらない。
//   保存するのは画像のアドレス（iconImg）だけ。公式の一覧から入る画像と同じ欄で、同じ出し方。画像は写さない。
//   ほかのサイトのページの中は、ブラウザの決まりで読めない。だから、ページではなく画像そのもののリンクが要る。
// ============================================

const LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>';

/** 貼られた文字から、使えるリンクを1つ取り出す。使えない時は、わけを返す */
export function readIconUrl(text: string): { url?: string; error?: string } {
  const raw = /https?:\/\/[^\s"'<>`]+/i.exec(text.trim())?.[0];
  if (!raw) return { error: 'https:// で始まるリンクを貼ってください' };
  let u: URL;
  try { u = new URL(raw); } catch { return { error: 'リンクを読めませんでした' }; }
  if (u.protocol !== 'https:') return { error: 'http:// のリンクは使えません。https:// のリンクを貼ってください' };
  if (u.username || u.password || !u.hostname.includes('.')) return { error: 'このリンクは使えません' };
  u.hash = '';
  // 一覧などで src="…" にそのまま入るので、引用符や <> が残らない形にする
  const url = u.href.replace(/["'<>`\\]/g, c => encodeURIComponent(c).replace(/'/g, '%27'));
  return url.length > 1000 ? { error: 'リンクが長すぎます' } : { url };
}

/** 画像をコピーして貼った時、文字の代わりに入っていることがあるアドレスも見る */
function pastedText(d: DataTransfer): string {
  const plain = d.getData('text/uri-list') || d.getData('text/plain');
  if (/https?:\/\//i.test(plain)) return plain;
  const src = /<img[^>]+src="(https?:[^"]+)"/i.exec(d.getData('text/html'))?.[1];
  return src ? src.replace(/&amp;/g, '&') : plain;
}

export const iconLinkHtml = (): string => `<div class="form-group icon-link">
    <label class="form-label" for="icon-link-input">画像のリンクから付ける</label>
    <div class="icon-link-row">${LINK}<input type="text" inputmode="url" id="icon-link-input" class="form-input" placeholder="https://" autocomplete="off" autocapitalize="off" spellcheck="false" /></div>
    <div id="icon-link-out" aria-live="polite"></div>
  </div>`;

/** attach … 「付ける」を押した時に呼ぶ。band … 帯に入れた時の見え方（画像のアドレスから作る） */
export function bindIconLink(attach: (url: string) => void, band: (url: string) => string): void {
  const input = document.getElementById('icon-link-input') as HTMLInputElement | null;
  const out = document.getElementById('icon-link-out');
  if (!input || !out) return;
  let turn = 0;
  const say = (msg: string, more = '') => { out.innerHTML = msg ? `<p class="icon-link-msg">${msg}</p>${more}` : ''; };
  const HOW = '<p class="icon-link-how">ページのリンクでは、中の画像を読めません。画像を長押しして「コピー」し、ここに貼ってください。</p>';

  const look = (text: string) => {
    const mine = ++turn;
    if (!text.trim()) return say('');
    const { url, error } = readIconUrl(text);
    if (!url) return say(error!);
    say('画像を読んでいます');
    const img = new Image();
    const fail = () => { if (mine === turn) say('画像を読めませんでした', HOW); };
    const late = setTimeout(fail, 12_000);
    img.onerror = () => { clearTimeout(late); fail(); };
    img.onload = () => {
      clearTimeout(late);
      if (mine !== turn || !out.isConnected) return;
      out.innerHTML = `<div class="icon-link-big"></div><div class="icon-link-band">${band(url)}</div>
        <div class="icon-link-act"><button type="button" class="btn btn-primary" data-do="attach">このライブに付ける</button><button type="button" class="btn btn-secondary" data-do="stop">やめる</button></div>
        <p class="icon-link-how">付けた画像は、合言葉を知っている人にも見えます。</p>`;
      img.alt = '貼ったリンクの画像';
      out.querySelector('.icon-link-big')!.append(img);
      out.querySelector('[data-do="stop"]')!.addEventListener('click', () => { turn++; input.value = ''; say(''); });
      out.querySelector('[data-do="attach"]')!.addEventListener('click', () => { turn++; input.value = ''; attach(url); say('付けました。保存するまで、ライブにはまだ入りません'); });
    };
    img.src = url;
  };

  let wait = 0;
  input.addEventListener('input', () => { clearTimeout(wait); wait = window.setTimeout(() => look(input.value), 500); });
  input.addEventListener('paste', e => {
    const text = e.clipboardData && pastedText(e.clipboardData);
    if (!text) { if (e.clipboardData?.types.includes('Files')) { turn++; say('コピーされたのは画像だけで、リンクが入っていませんでした', '<p class="icon-link-how">画像だけを別のタブで開き、上のアドレスをコピーして貼ってください。</p>'); } return; }
    e.preventDefault(); clearTimeout(wait);
    input.value = readIconUrl(text).url ?? text.trim(); look(text);
  });
  // ここで Enter を押しても、ライブの保存にはしない
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); clearTimeout(wait); look(input.value); } });
}
