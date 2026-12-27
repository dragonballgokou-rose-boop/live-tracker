// ============================================
// logoPick — ロゴの画像を、ツアー全体と会場ごとに付ける（ライブ・ツアーの編集の中）
//
//   リンクを貼るか、端末の画像を選ぶ → 大きく見せる → どれに付けるかを選ぶ → 「付ける」を押した時だけ保存する。
//   リンクの時に保存するのは画像のアドレス（iconImg）だけ。公式の一覧から入る画像と同じ欄で、同じ出し方。画像は写さない。
//   会場に画像が無ければ、ツアーの画像が出る。リンクの文字から、付ける先を決めることはしない。
//   ほかのサイトのページの中は、ブラウザの決まりで読めない。だから、ページではなく画像そのもののリンクが要る。
// ============================================

const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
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

export const logoPickHtml = (): string => `<div class="form-group logo-pick" id="logo-pick">
    <label class="form-label" for="logo-link">画像のリンクから付ける</label>
    <div class="logo-link-row">${LINK}<input type="text" inputmode="url" id="logo-link" class="form-input" placeholder="https://" autocomplete="off" autocapitalize="off" spellcheck="false" /></div>
    <div id="logo-new" aria-live="polite"></div>
    <div id="logo-places"></div>
  </div>`;

/** 付ける先。own … そこだけに付けた画像（無ければ空。会場ならツアーの画像が出る） */
export interface LogoPlace { id: string; name: string; when: string; own: string }

export interface LogoPickOptions {
  /** 編集している物の id。新しく作る時は無し */
  current?: string;
  /** ツアーと、その中の会場。ツアーに入っていないライブと、新しく作る時は null */
  /** official … ツアーに画像が無い時に出る、公式の一覧の画像 */
  places(): { tour: LogoPlace; venues: LogoPlace[]; official?: string } | null;
  /** 選んだ所に付ける。ids が空なら、編集している物だけ */
  save(ids: string[], src: string): void;
  remove(id: string): void;
  /** その画像を入れた小さな絵 */
  thumb(id: string, src: string): string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function bindLogoPick(o: LogoPickOptions): { offer(src: string): void } {
  const input = document.getElementById('logo-link') as HTMLInputElement;
  const box = document.getElementById('logo-new')!, list = document.getElementById('logo-places')!;
  let turn = 0, src = '';
  const sel = new Set<string>();
  const say = (msg: string, more = '') => { src = ''; sel.clear(); box.innerHTML = msg ? `<p class="logo-msg">${msg}</p>${more}` : ''; draw(); };

  /** 付ける先の一覧。画像を選んでいる間は、付けた後の見え方を小さな絵に出す */
  function draw() {
    const p = o.places();
    if (!p) { list.innerHTML = ''; return; }
    const own = (x: LogoPlace) => (src && sel.has(x.id) ? src : x.own), all = own(p.tour) || p.official || '';
    const row = (x: LogoPlace, isTour: boolean) => {
      const mine = own(x), now = mine || all;
      const note = isTour ? '会場だけの画像がない所に出ます' : `${esc(x.when)}<i>${mine ? 'この会場だけの画像' : own(p.tour) ? 'ツアーの画像' : all ? '公式の画像' : '画像なし'}</i>`;
      const body = `${o.thumb(x.id, now)}<span class="logo-place-name">${isTour ? 'ツアー全体' : esc(x.name)}<small>${note}</small></span>`;
      return src ? `<button type="button" class="logo-place" role="checkbox" aria-checked="${sel.has(x.id)}" data-id="${esc(x.id)}">${body}<span class="logo-check">${CHECK}</span></button>`
        : `<div class="logo-place">${body}${x.own ? `<button type="button" class="btn btn-secondary btn-sm" data-off="${esc(x.id)}" aria-label="${isTour ? 'ツアー全体' : esc(x.name)}の画像を外す">外す</button>` : ''}</div>`;
    };
    const me = p.venues.find(v => v.id === o.current);
    const hint = !src && me && !me.own && p.tour.own ? '<p class="logo-how">この会場には、今はツアーの画像が出ています。この会場だけの画像も付けられます。</p>' : '';
    list.innerHTML = `${hint}<p class="logo-title">${src ? 'どれに付ける？' : '今の画像'}</p><div>${row(p.tour, true)}${p.venues.map(v => row(v, false)).join('')}</div>
      ${src ? `<div class="logo-act"><button type="button" class="btn btn-primary" data-do="save"${sel.size ? '' : ' disabled'}>${sel.size > 1 ? `${sel.size}か所に付ける` : '付ける'}</button><button type="button" class="btn btn-secondary" data-do="stop">やめる</button></div><p class="logo-how">付けた画像は、合言葉を知っている人にも見えます。</p>` : ''}`;
  }

  /** 選んだ画像を大きく見せて、付ける先を選んでもらう */
  function offer(next: string, img: HTMLImageElement = Object.assign(new Image(), { src: next })) {
    turn++; src = next; sel.clear();
    const p = o.places();
    if (p && o.current && p.venues.some(v => v.id === o.current)) sel.add(o.current);
    img.alt = '選んだ画像';
    box.innerHTML = `<div class="logo-big"></div>${p ? '' : '<div class="logo-act"><button type="button" class="btn btn-primary" data-do="save">このライブに付ける</button><button type="button" class="btn btn-secondary" data-do="stop">やめる</button></div><p class="logo-how">付けた画像は、合言葉を知っている人にも見えます。</p>'}`;
    box.firstElementChild!.append(img);
    draw();
    // 貼った後のキーボードを閉じて、付ける先の一覧まで見える所へ動かす
    input.blur();
    (p ? list : box).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  document.getElementById('logo-pick')!.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-id], [data-off], [data-do]');
    if (!b) return;
    if (b.dataset.id) {
      const id = b.dataset.id;
      sel.has(id) ? sel.delete(id) : sel.add(id);
      draw(); list.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    } else if (b.dataset.off) { o.remove(b.dataset.off); draw(); }
    else {
      const add = b.dataset.do === 'save', ids = [...sel], use = src;
      input.value = '';
      if (add) o.save(ids, use);
      turn++; say(add && !o.current ? '付けました。保存するまで、ライブにはまだ入りません' : '');
    }
  });

  const HOW = '<p class="logo-how">ページのリンクでは、中の画像を読めません。画像を長押しして「コピー」し、ここに貼ってください。</p>';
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
    img.onload = () => { clearTimeout(late); if (mine === turn && box.isConnected) offer(url, img); };
    img.src = url;
  };

  let wait = 0;
  input.addEventListener('input', () => { clearTimeout(wait); wait = window.setTimeout(() => look(input.value), 500); });
  input.addEventListener('paste', e => {
    const text = e.clipboardData && pastedText(e.clipboardData);
    if (!text) { if (e.clipboardData?.types.includes('Files')) { turn++; say('コピーされたのは画像だけで、リンクが入っていませんでした', '<p class="logo-how">画像だけを別のタブで開き、上のアドレスをコピーして貼ってください。</p>'); } return; }
    e.preventDefault(); clearTimeout(wait);
    input.value = readIconUrl(text).url ?? text.trim(); look(text);
  });
  // ここで Enter を押しても、ライブの保存にはしない
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); clearTimeout(wait); look(input.value); } });
  draw();
  return { offer };
}
