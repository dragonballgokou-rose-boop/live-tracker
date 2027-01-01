// ============================================
// Nogifra View — 乃木坂的フラクタルの「目安の強さ」ランキング（生写真の画面の中の切り替え）
// ============================================
//
// public/nogifra.json（scripts/nogifra/build.mjs が1日1回つくる）を並べる。
// 点は、カードの効果の文面から数えた目安。実戦の強さではないので、画面でもそう書く。
// 効果は、短く言いかえた行（scripts/nogifra/explain.mjs）で見せる。図鑑の文は載せず、そのカードのページへ案内する。

import { isScreen, keepCrop, lastCrop, loadPics, picCount, picOf, readImage, removePic, savePic, setSource, sourceOf, type Crop } from '../cardPics.js';
import { autoCut, faceFit, readPack, type PackItem } from '../picPack.js';
import { openCrop } from '../components/CropBox.js';
import { showModal, closeModal } from '../components/GlassModal.js';
import { showToast } from '../utils.js';
import { fetchOfficialMembers } from '../officialMembers.js';
import { glassPickHtml, bindGlassPick, closeGlassMenu, type Pick } from '../components/GlassMenu.js';

/**
 * 乃木フラの画面を出すか。図鑑の作者から取り下げを頼まれたら、ここを false にして public/nogifra.json を消す。
 * 切り替えごと消え、自動の取り込み（scripts/nogifra/build.mjs）もここを見て止まる。
 */
export const SHOW_NOGIFRA = true;

type Role = 'attack' | 'defense' | 'heal' | 'buff' | 'disrupt';
type Mode = 'challenge' | 'produce' | 'match' | 'tour' | 'encore';
type Axis = 'total' | Role | Mode;
interface Card {
  id: string; name: string; costume: string; type: '努力' | '感謝' | '笑顔'; tier: string; added: string; left?: boolean; same: number;
  score: Record<Axis, number>; skills: [plain: number, full: number][]; kind: Role[]; part?: number;
}
/** 効果の1行: どこで（1と2=スキル、3=パッシブ、4=アドバンス、5=アンコール）、役割の番号、だれに、選び方、何を、条件など */
type Fx = [place: number, role: number, who: string, how: string, what: string, notes: string[]];
/** 置く場所の目安: 場所、理由、チャレンジでの場所と理由（同じなら空） */
type Where = [slot: string, why: string, challenge: string, bench?: string];
/** 相性のいいカード: 相手の番号（Card.same）、順番（0=相手が先、1=このカードが先）、先のカードがすること、後のカードが良くなること */
type Mate = [same: number, order: 0 | 1, give: string, take: string];
interface NogifraFile { updatedAt: string; source: { name: string; url: string }; cards: Card[]; fx?: Record<string, [tip: string, lines: Fx[], more: 0 | 1, mates: Mate[], avoid: string, where: Where | 0]>; }

/** 5つの役割。カードの「型」も同じ言葉を使う。決め方は scripts/nogifra/score.mjs の typesOf */
const ROLES: [Role, string][] = [['attack', 'アタック'], ['defense', 'ディフェンス'], ['heal', 'サポート'], ['buff', 'バフ'], ['disrupt', 'デバフ']];
const ROLE_ICON: Record<Role, string> = {
  attack: 'M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2',
  defense: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  heal: 'M12 20S4.5 15.4 4.5 10A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z',
  buff: 'M6 12l6-6 6 6M6 19l6-6 6 6',
  disrupt: 'M6 5l6 6 6-6M6 12l6 6 6-6',
};
/** 遊び方ごとの見方。重さは scripts/nogifra/score.mjs の MODES とそろえる */
const MODES: { id: Mode; label: string; sub: string; state: string; rule: string; weight: string }[] = [
  { id: 'challenge', label: 'チャレンジ', sub: '相手のHPを割合で削る力', state: '公式では未確認',
    rule: 'ステージごとの相手を倒して進みます。相手はHPが多く、2〜3人が基本で、節目のボスは5人くらいの時もあります。20ターンを超えると相手が強くなるので、それまでに大きく削れる、HPの割合で削る効果がいちばん効きます。「混乱」も効きます（遊んでいる人の話。2021年、2023年、2027年1月）。点は、相手を3人として数えています。', weight: '相手のHPを割合で削る45、アタック15、ディフェンス15、デバフ15、サポートとバフ10' },
  { id: 'produce', label: 'プロデュース', sub: '大人数を早く、安定して倒す力', state: '公式では未確認',
    rule: 'ふだん自動で続くライブです。複数の相手を早く倒すほど経験値の効率が上がり（攻略サイト、2021年）、回復や軽減で倒れないことも大事です（遊んでいる人の話、2025年12月）。', weight: '3人以上へのアピール50、長くもつ力20、アタック15、ディフェンス15' },
  { id: 'match', label: 'お見立て会', sub: '人のチームに撃ち勝つ力', state: '公式では未確認',
    rule: 'ほかの人のチームと戦います。決まったターンまでに勝てないと失敗ですが（攻略サイトの説明、2023年3月）、その前に決着が付くので、ターンの制限はほぼ気にしなくて大丈夫です（遊んでいる人の話、2027年1月）。アタック、デバフ、ディフェンスを同じくらいに見ています。', weight: 'アタック35、デバフ35、ディフェンス30' },
  { id: 'tour', label: '対抗ツアー', sub: '連戦で長くもつ力', state: '一部だけ確認',
    rule: '会場入り1回ごとに、復活や無効化の回数が戻ります（カードの効果の文で確認）。HPは次の戦いに引き継がれ、100コンボを超えるとスタミナが下がって倒しやすくなります（遊んでいる人の話、2027年1月。勝ち続けた側のスタミナのことと読みました）。仕掛けた側が先に動きます（攻略サイト、2022年3月）。この順位が実戦と合うかは、確かめられていません。', weight: '長くもつ力40、ディフェンス25、アタック25、デバフ10' },
  { id: 'encore', label: 'アンコールライブ', sub: 'HPを残して進む力', state: 'ルール確認済み',
    rule: 'ライブが終わってもHPとSPが引き継がれ、その状態で全ステージのクリアを目指します（公式のお知らせ、2025年10月）。', weight: '長くもつ力40、サポートとバフ30、ディフェンス15、アタック15' },
];
const LABEL: Record<Axis, string> = Object.fromEntries([['total', '総合'], ...ROLES, ...MODES.map(m => [m.id, m.label])]) as Record<Axis, string>;
const AXIS_SUB: Record<'total' | Role, string> = { total: '得意な役割を重く数える', attack: 'アピールの大きさ', defense: '倒れにくさ', heal: '味方の回復と、不調の解除', buff: '味方を強くする', disrupt: '相手を弱める、止める' };
const TYPE_COLOR: Record<Card['type'], string> = { 努力: '#f87171', 感謝: '#a78bfa', 笑顔: '#fbbf24' };
const PAGE = 30;
/** 図鑑をまとめて入れていた日（8月〜10月）は、カードが出た日と関係ないので「新しく入った」に出さない */
const DAILY_FROM = '2026-10-13';

let axis: Axis = 'total';
let member = '';
let type = '';
let kind = '';
let withLeft = false;
let shown = PAGE;
let openKey: string | null = null;
/** 相性のいいカードから移った時の、元の画面 */
let back: { axis: Axis; member: string; type: string; kind: string; shown: number; openKey: string | null; name: string } | null = null;
let cache: NogifraFile | null = null;
/** 画像を付ける相手。効果が同じカードが何枚かある時に、どれかを選ぶ */
let picFor = '';
/** 外した画像を戻す */
let undo: { id: string; run: () => Promise<void> } | null = null;
/** 公式サイトの顔写真（アプリのほかの画面と同じ、公式のアドレスから出す）。カードの絵は、ゲームの配信ガイドラインで使えない */
let faces = new Map<string, string>();

const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const md = (d: string) => { const [, m, day] = d.split('-').map(Number); return `${m}/${day}`; };
const pct = (n: number) => `${n.toLocaleString('ja-JP')}%`;

/** 全カードの中での順位で段を分ける。上から3%、10%、30%、60% */
function rankOf(share: number): { label: string; cls: string } {
  if (share < 0.03) return { label: 'S+', cls: 'rank-s' };
  if (share < 0.10) return { label: 'S', cls: 'rank-s' };
  if (share < 0.30) return { label: 'A', cls: 'rank-a' };
  if (share < 0.60) return { label: 'B', cls: 'rank-b' };
  return { label: 'C', cls: 'rank-c' };
}

interface Row { key: string; cards: Card[]; place: number; share: number; }

/** 効果が同じカードは1行にまとめ、点の高い順に並べる。同じ点は同じ順位 */
export function rowsFor(cards: Card[], by: Axis, filter: { member?: string; type?: string; kind?: string; withLeft?: boolean }): Row[] {
  const groups = new Map<number, Card[]>();
  for (const c of cards) if (c.score[by] > 0 && (filter.withLeft || !c.left || c.name === filter.member)) groups.set(c.same, [...(groups.get(c.same) ?? []), c]);
  const sorted = [...groups.values()].sort((a, b) => b[0].score[by] - a[0].score[by] || b[0].added.localeCompare(a[0].added));
  let place = 0, last = NaN;
  return sorted
    .map((g, i) => {
      if (g[0].score[by] !== last) { place = i + 1; last = g[0].score[by]; }
      return { key: String(g[0].same), cards: g, place, share: (place - 1) / sorted.length };
    })
    .map(r => ({ ...r, cards: r.cards.filter(c => (!filter.member || c.name === filter.member) && (!filter.type || c.type === filter.type)) }))
    .filter(r => r.cards.length && (!filter.kind || r.cards[0].kind.includes(filter.kind as Role)));
}

async function load(): Promise<NogifraFile | null> {
  if (cache) return cache;
  try {
    const res = await fetch(`./nogifra.json?v=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) cache = await res.json() as NogifraFile;
  } catch { /* 下で案内する */ }
  return cache;
}

export async function renderNogifra(body: HTMLElement): Promise<void> {
  const [data, official] = await Promise.all([load(), fetchOfficialMembers().catch(() => null), loadPics()]);
  if (official) faces = new Map(official.members.filter(m => m.group === 'nogi' && m.name && m.imgUrl).map(m => [m.name!.replace(/\s/g, ''), m.imgUrl!]));
  if (!body.isConnected) return;
  if (!data) {
    body.innerHTML = '<div class="card" style="padding:20px;text-align:center;color:var(--text-tertiary);">カードのデータを読めませんでした。<br>時間をおいて開き直してください。</div>';
    return;
  }
  shown = PAGE;
  openKey = null;
  back = null;
  draw(data, body);
}

const dot = (t: Card['type']) => `<i class="nf-dot" style="background:${TYPE_COLOR[t]}"></i>`;

/** Xの動画の題名の絵のような横長の画像か */
const isWide = (p: { w: number; h: number }): boolean => p.w / p.h > 1.3;
/** 行の小さい絵で見せる所。題名の絵は左寄りに写真の人がいるので、切り方ごとに合わせる */
const lookAt = (p: { w: number; h: number }): string => { const r = p.w / p.h; return r > 1.3 ? ` style="object-position:${r < 1.65 ? 0 : r < 2.15 ? 17 : 29}% 50%"` : ''; };
/** 自分で入れた画像か、顔写真。読めない時は名前の頭の字が見える */
function faceHtml(c: Card): string {
  const own = picOf(c.id);
  if (own) return `<span class="nf-face is-pic" aria-hidden="true"><img${own.face ? ` style="${faceFit(own)}"` : lookAt(own)} src="${own.url}" alt="" decoding="async"></span>`;
  const url = faces.get(c.name);
  return `<span class="nf-face" style="--c:${TYPE_COLOR[c.type]}" aria-hidden="true">${esc(c.name.slice(0, 1))}${url ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span>`;
}
/** 読めなかった写真は見せない */
const watchFaces = (el: HTMLElement) => el.querySelectorAll<HTMLImageElement>('.nf-face img').forEach(i => i.addEventListener('error', () => { i.hidden = true; }));

/** レアリティ。データに無ければ何も出さない */
const tierHtml = (cs: Card[]) => { const t = [...new Set(cs.map(c => c.tier).filter(Boolean))]; return t.length ? `<small class="nf-tier">${t.map(esc).join('・')}</small>` : ''; };

/** 何型か。絵と言葉の両方で出す */
const kindHtml = (c: Card) => `<span class="nf-kind">${c.kind.map(k => `<span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ROLE_ICON[k]}"/></svg>${LABEL[k]}</span>`).join('')}</span>`;

function nameOf(r: Row): string {
  const [c] = r.cards;
  return r.cards.length > 1 ? `${esc(c.name)} <small>ほか${r.cards.length - 1}人</small>` : esc(c.name);
}

function rowHtml(r: Row): string {
  const [c] = r.cards, rank = rankOf(r.share), open = openKey === r.key;
  const types = [...new Set(r.cards.map(x => x.type))];
  return `
    <button type="button" class="nf-row${open ? ' is-open' : ''}" data-nf="${r.key}" aria-expanded="${open}">
      <span class="nf-place">${r.place}</span>
      ${faceHtml(c)}
      <span class="nf-name"><b>${nameOf(r)}${tierHtml(r.cards)}</b><span>${types.map(dot).join('')}${esc(c.costume)}</span>${kindHtml(c)}</span>
      <span class="nf-score"><span class="rate-rank-badge ${rank.cls}">${rank.label}</span><span>${Math.round(c.score[axis])}<small>点</small></span></span>
    </button>
    ${open ? detailHtml(r) : ''}`;
}

/** explain.mjs の ROLE_KEYS と同じ並び。最後は、命中率など自分だけの細かい物 */
const FX_ROLES: [Role | 'self', string][] = [['attack', 'アピール'], ['defense', 'ディフェンス'], ['heal', 'サポート'], ['buff', 'バフ'], ['disrupt', 'デバフ'], ['self', '能力']];
const PLACES: Record<number, string> = { 1: 'スキル1', 2: 'スキル2', 3: 'パッシブスキル', 4: 'アドバンススキル', 5: 'アンコールスキル' };
const SELF_ICON = 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5';
const roleSvg = (k: Role | 'self') => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${k === 'self' ? SELF_ICON : ROLE_ICON[k]}"/></svg>`;

const fxLine = ([, role, who, how, what, notes]: Fx) => {
  const [k, label] = FX_ROLES[role];
  return `<li>${roleSvg(k)}<div><p><em>${label}</em><b>${esc(who)}</b>${how ? ` <span>${esc(how)}</span>` : ''}</p><p>${esc(what)}</p>${notes.map(n => `<small>${esc(n)}</small>`).join('')}</div></li>`;
};
/** スキルごとに分けて並べる */
const fxGroups = (lines: Fx[]) => [1, 2, 3, 4, 5].map(p => { const l = lines.filter(x => x[0] === p); return l.length ? `<h4>${PLACES[p]}</h4><ul class="nf-fx">${l.map(fxLine).join('')}</ul>` : ''; }).join('');

/** 相性のいいカード。押すと、そのカードを開く */
function matesHtml(mates: Mate[], avoid = ''): string {
  const rows = mates.map(([same, order, give, take]) => {
    const all = cache!.cards.filter(x => x.same === same), o = all.find(x => !x.left) ?? all[0];
    if (!o) return '';
    const other = esc(o.name), steps = order ? [['このカード', give], [other, take]] : [[other, give], ['このカード', take]];
    return `<button type="button" data-mate="${same}">${faceHtml(o)}<span><b>${other}${all.length > 1 ? ` <small>ほか${all.length - 1}人</small>` : ''}</b><span>${dot(o.type)}${esc(o.costume)}</span></span><span class="nf-steps">${steps.map(([w, t], i) => `<span><i>${i ? 'あと' : '先'}</i><span><b>${w}</b> ${esc(t)}</span></span>`).join('')}</span></button>`;
  }).join('');
  if (!rows && !avoid) return '';
  return `<h4>相性のいいカード</h4>${avoid ? `<p class="nf-avoid">${esc(avoid)}</p>` : ''}${rows ? `<div class="nf-mates">${rows}</div>` : ''}`;
}

/** ライブ衣装のカード。公式Xでは何人かまとめて告知していて、1人ずつの投稿は見つかっていない */
const X_LIVE: [RegExp, string][] = [[/^(\d+th)バスラ/, '$1バスラ'], [/^真夏の全国ツアー(\d+)/, '真夏の全国ツアー$1" OR "全ツ$1']];
/**
 * ゲームの公式X（@nogifra。公式サイトからのリンクで確認）を、そのカードの言葉で探すアドレス。押すとXが開くだけで、アプリはXから何も読まない。
 * 投稿の形は「#賀喜遥香 #乃木坂46_Monopoly」。2025年7月までは「#Monopoly」。
 * 新カードの投稿は動画なので、filter:videos で動画の投稿だけにする。欄を選ぶ f= は付けない（iPhoneのXのアプリでは f=video で「画像」の欄が開いた。2027年1月）
 */
export function xSearchUrl(c: CardName): string {
  const live = X_LIVE.find(([r]) => r.test(c.costume));
  const tag = c.costume.replace(/\s*MV$/, '').replace(/[^\p{L}\p{N}ー]/gu, '');
  const q = live ? `from:nogifra ("${c.costume.match(live[0])![0].replace(live[0], live[1])}")` : `from:nogifra filter:videos #${c.name} (#乃木坂46_${tag} OR #${tag} OR "${tag}")`;
  return `https://x.com/search?q=${encodeURIComponent(q)}`;
}
type CardName = { name: string; costume: string };
const canPaste = (): boolean => typeof navigator.clipboard?.read === 'function';

/** 自分で選んだ画像を付ける所 */
const PIC_ICON = 'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5zM4.5 17l4.6-4.6a1.6 1.6 0 0 1 2.3 0L16 17M14 14.5l1.2-1.2a1.6 1.6 0 0 1 2.3 0l2.3 2.3M15.5 8.6h.01';
function picHtml(r: Row): string {
  const c = r.cards.find(x => x.id === picFor) ?? r.cards[0], own = picOf(c.id);
  const who = r.cards.length > 1 ? `<p class="nf-pic-who" role="group" aria-label="だれのカードの画像か">${r.cards.map(x => `<button type="button" data-pic-who="${esc(x.id)}" aria-pressed="${x === c}">${esc(x.name)}</button>`).join('')}</p>` : '';
  const paste = canPaste() ? '<button type="button" data-pic-paste>貼り付ける</button>' : '';
  const x = `<a href="${esc(xSearchUrl(c))}" target="_blank" rel="noopener noreferrer">公式Xで探す</a>`;
  const input = '<input type="file" accept="image/*" data-pic-file hidden aria-hidden="true" tabindex="-1">';
  if (own) return `<div class="nf-pic" data-pic="${esc(c.id)}">${who}<div class="nf-pic-own${isWide(own) ? ' is-wide' : ''}"><img src="${own.url}" width="${own.w}" height="${own.h}" alt="${esc(c.name)}「${esc(c.costume)}」に自分で入れた画像"><div><button type="button" data-pic-add>画像を変える</button>${paste}<button type="button" data-pic-crop>切り取る</button><button type="button" data-pic-off>画像を外す</button>${x}</div></div>${input}</div>`;
  return `<div class="nf-pic" data-pic="${esc(c.id)}">${who}<button type="button" data-pic-add><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PIC_ICON}"/></svg>カードの画像を入れる</button>${paste}${x}${undo?.id === c.id ? '<button type="button" data-pic-undo>外した画像を戻す</button>' : ''}${picCount() ? '' : '<p class="nf-more-note">スクショや保存した画像を選ぶか、コピーした画像を貼り付けます。公式Xの新カードの投稿は動画です。見つからない時は、Xの上の「動画」を押してください。Xの画面を撮った物は、絵の所を自動で切り取ります。画像はこの端末の中だけに残り、どこにも送りません。アプリを消すと一緒に消えるので、もとの画像は写真アプリにも残しておいてください。</p>'}${input}</div>`;
}

/** 選んだ画像を入れる。カードだけの画像はそのまま。画面を撮った物は、Xの投稿の絵なら自動で、ほかは使う所を選んで切り取る（2枚目からは前と同じ所） */
async function addPic(id: string, blob: Blob, redraw: () => void, again = false, from: '' | 'paste' = ''): Promise<void> {
  let img: HTMLImageElement;
  try { img = await readImage(blob); } catch { showToast('この画像は読めませんでした', 'error'); return; }
  const w = img.naturalWidth, h = img.naturalHeight, screen = isScreen(w, h), before = screen ? lastCrop(w, h, from) : undefined, cut = screen ? autoCut(img) : undefined;
  const save = async (c: Crop | undefined, said: string) => {
    try { showToast(await savePic(id, img, c) ? said : '端末に残せませんでした。アプリを閉じると消えます', 'success'); } catch { showToast('画像を入れられませんでした', 'error'); }
    undo = null;
    redraw();
  };
  if (!again) setSource(id, blob);
  if (!again && !screen) { await save(undefined, '画像を入れました'); return; }
  if (!again && cut) { await save(cut, '絵の所を切り取って入れました'); return; }
  if (!again && before) { await save(before, '前と同じ所を切り取って入れました'); return; }
  const wide = 0.84, tall = Math.min(0.7, wide * (w / h) * (4 / 3));
  openCrop(img, cut ?? before ?? (screen ? { x: 0.08, y: (1 - tall) / 2, w: wide, h: tall } : { x: 0.04, y: 0.04, w: 0.92, h: 0.92 }), c => {
    if (c && screen) keepCrop(w, h, c, from);
    void save(c ?? undefined, '画像を入れました');
  });
}

const packSection = (): string => `
    <section class="nf-pack">
      <h3>自分で入れた画像${picCount() ? `<span>${picCount()}枚</span>` : ''}</h3>
      <p>カードごとの画像を並べた1つのファイル（zip）から、まとめて入れられます。画像はこの端末の中だけに残ります。</p>
      <button type="button" data-pack-add><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PIC_ICON}"/></svg>まとめて入れる</button>
      <input type="file" accept=".zip,application/zip" data-pack-file hidden aria-hidden="true" tabindex="-1">
    </section>`;

/** まとめたファイルを読み、何枚入るかを見せてから入れる。もう画像があるカードは、入れ替えるかを聞く */
async function addPack(file: Blob, cards: Card[], redraw: () => void): Promise<void> {
  let items: PackItem[];
  try { items = await readPack(file); } catch { showToast('このファイルは読めませんでした。zipのファイルを選んでください', 'error'); return; }
  const byId = new Map(cards.map(c => [c.id.toLowerCase(), c])), hit = new Map<string, PackItem>(), stray: string[] = [];
  for (const x of items) { const c = byId.get(x.id); if (c && !hit.has(c.id)) hit.set(c.id, x); else stray.push(x.name); }
  const had = [...hit.keys()].filter(id => picOf(id)), fresh = hit.size - had.length;
  const title = (id: string) => { const c = byId.get(id.toLowerCase())!; return `${c.name}「${c.costume}」`; };
  const list = (head: string, names: string[]) => (names.length ? `<details><summary>${head}<b>${names.length}枚</b></summary><p>${names.map(esc).join('<br>')}</p></details>` : '');
  const strayHtml = (names: string[]) => list('カードと合わない', names);
  showModal('まとめて入れる', `
    <div class="nf-packing">
      <p class="nf-pack-say" aria-live="polite">${hit.size ? `新しく入る画像は${fresh}枚です。${had.length ? `もう画像がある${had.length}枚は、どうしますか？` : ''}` : 'カードと合う画像がありませんでした。'}</p>
      ${list('もう画像がある', had.map(title))}${strayHtml(stray)}
      <div class="form-actions">${!hit.size ? '<button type="button" class="btn btn-secondary" data-pack-close>閉じる</button>'
      : had.length ? `<button type="button" class="btn btn-secondary" data-pack-go="all">今の画像も入れ替える</button><button type="button" class="btn btn-primary" data-pack-go="new">${fresh ? '今の画像は残す' : '何もしない'}</button>`
      : '<button type="button" class="btn btn-primary" data-pack-go="all">入れる</button>'}</div>
    </div>`);
  const root = document.querySelector<HTMLElement>('#modal-body .nf-packing')!, say = root.querySelector<HTMLElement>('.nf-pack-say')!, foot = root.querySelector<HTMLElement>('.form-actions')!;
  root.addEventListener('click', async e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    if ('packClose' in b.dataset) { closeModal(); return; }
    const go = [...hit].filter(([id]) => b.dataset.packGo === 'all' || !picOf(id));
    if (!go.length) { closeModal(); return; }
    root.querySelectorAll('details').forEach(x => x.remove());
    foot.hidden = true;
    const bad: string[] = [];
    let done = 0, kept = true;
    for (const [id, x] of go) {
      say.textContent = `${done + bad.length + 1}枚目を入れています（全部で${go.length}枚）`;
      try {
        const img = await readImage(x.blob);
        const cut = isScreen(img.naturalWidth, img.naturalHeight) ? autoCut(img) : undefined;
        kept = await savePic(id, img, cut, cut ? undefined : x.face) && kept;
        URL.revokeObjectURL(img.src);
        done++;
      } catch { bad.push(title(id)); }
    }
    undo = null;
    redraw();
    say.textContent = `${done}枚入りました。${hit.size - go.length ? `${hit.size - go.length}枚は、今の画像を残しました。` : ''}${kept ? '' : '端末に残せない画像がありました。アプリを閉じると消えます。'}`;
    say.insertAdjacentHTML('afterend', list('読めなかった', bad) + strayHtml(stray));
    foot.innerHTML = '<button type="button" class="btn btn-primary" data-pack-close>閉じる</button>';
    foot.hidden = false;
  });
}

function detailHtml(r: Row): string {
  const [c] = r.cards, [tip, lines, more, mates, avoid, where] = cache!.fx?.[String(c.same)] ?? ['', [] as Fx[], 0, [] as Mate[], '', 0];
  // スキルの中の、命中率など自分だけの細かい物はたたむ。パッシブは全部出しておく
  const main = lines.filter(([place, role]) => role !== 5 || place > 2), rest = lines.filter(x => !main.includes(x));
  const total = c.skills.map(([plain, full], i) => (full ? `<span>スキル${i + 1}<b>${pct(plain)}${full > plain ? `〜${pct(full)}` : ''}</b></span>` : '')).join('');
  return `
    <div class="nf-detail">
      ${back ? `<button type="button" class="nf-back" data-back>${esc(back.name)}に戻る</button>` : ''}
      ${picHtml(r)}
      ${r.cards.length > 1 ? `<p>効果が同じ${r.cards.length}人: ${r.cards.map(x => `<span class="nf-who">${dot(x.type)}${esc(x.name)}</span>`).join(' ')}</p>` : ''}
      ${tip ? `<p class="nf-tip"><b>使い方</b>${esc(tip)}</p>` : ''}
      ${where ? `<p class="nf-tip"><b>置く場所の目安</b><strong>${esc(where[0])}</strong>${esc(where[1])}。</p>${where[2] ? `<p class="nf-tip nf-where"><b>チャレンジの時</b><strong>${esc(where[2].split('。')[0])}</strong>${esc(where[2].slice(where[2].indexOf('。') + 1))}。</p>` : ''}${where[3] ? `<p class="nf-tip nf-where"><b>サポート枠に置くなら</b><strong>${esc(where[3].split('。')[0])}</strong>${esc(where[3].slice(where[3].indexOf('。') + 1))}。</p>` : ''}<p class="nf-more-note">${/^フロント/.test(where[0]) ? 'センターを1番目と数えています。' : `サポート枠は、最初の6人のあとに控える6人です。フロントのだれかが倒れると、上から順にその場所へ入ります。${/番目/.test(where[1] + where[2]) ? '番号はセンターを1番目と数えています。' : ''}`}</p>` : ''}
      ${fxGroups(main)}
      ${rest.length ? `<details class="nf-rest"><summary>スキルの細かい効果（${rest.length}）</summary>${fxGroups(rest)}</details>` : ''}
      ${more ? '<p class="nf-more-note">短く言いかえられなかった条件があります。くわしくは図鑑の全文で見られます。</p>' : ''}
      ${matesHtml(mates, avoid)}
      <h4>点</h4>
      <dl>${ROLES.map(([k, label]) => `<div><dt>${label}</dt><dd><i style="width:${Math.max(1, Math.round(c.score[k]))}%"></i></dd><dd>${Math.round(c.score[k])}</dd></div>`).join('')}</dl>
      <p class="nf-modes">${MODES.map(m => `<span>${m.label}<b>${Math.round(c.score[m.id])}</b></span>`).join('')}</p>
      ${total ? `<p class="nf-modes">アピール合計 ${total}</p>` : ''}
      ${c.part ? '<p class="nf-part">数えられなかった効果があります。点は確かめ中です。</p>' : ''}
      ${r.cards.slice(0, 1).map(x => `<a href="${esc(cache!.source.url)}c/${esc(x.id)}/" target="_blank" rel="noopener">効果の全文を図鑑で見る</a>`).join('')}
    </div>`;
}

/** 「LR 369枚、UR 1枚」 */
const tierCount = (cards: Card[]) => { const n = new Map<string, number>(); for (const c of cards) n.set(c.tier, (n.get(c.tier) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]).map(([t, k]) => `${t || 'レアリティ不明'} ${k}枚`).join('、'); };

/** そのカードを開く。今の見方に出ないカードなら、総合に切り替える */
function openCard(data: NogifraFile, body: HTMLElement, c: Card, scroll = false): void {
  const now = scroll && openKey ? data.cards.filter(x => String(x.same) === openKey) : [];
  back = now.length ? { axis, member, type, kind, shown, openKey, name: `${(now.find(x => !x.left) ?? now[0]).name}「${now[0].costume}」` } : null;
  member = c.name; type = ''; kind = ''; shown = PAGE; openKey = String(c.same);
  if (!rowsFor(data.cards, axis, { member, withLeft }).some(r => r.key === openKey)) axis = 'total';
  draw(data, body);
  if (scroll) showOpen(body);
}
function showOpen(body: HTMLElement): void { const row = body.querySelector<HTMLElement>('.nf-row.is-open'); row?.scrollIntoView({ block: 'start' }); row?.focus({ preventScroll: true }); }

function draw(data: NogifraFile, body: HTMLElement): void {
  const rows = rowsFor(data.cards, axis, { member, type, kind, withLeft });
  const names = [...new Map(data.cards.filter(c => withLeft || !c.left || c.name === member).map(c => [c.name, c])).keys()];
  const count = (n: string) => data.cards.filter(c => c.name === n).length;
  const picks: Pick[] = [
    { id: 'nf-axis', label: '見方', allLabel: '', selected: [axis], options: [
      ...([['total', '総合'], ...ROLES] as ['total' | Role, string][]).map(([k, label]) => ({ value: k, label, sub: AXIS_SUB[k], group: '役割' })),
      ...MODES.map(m => ({ value: m.id, label: m.label, sub: m.sub, group: '遊び方' })),
    ], onChange: ([v]) => { axis = (v ?? 'total') as Axis; again(); } },
    { id: 'nf-kind', label: '型', allLabel: 'すべて', selected: kind ? [kind] : [], options: ROLES.map(([k, label]) => ({ value: k, label, sub: AXIS_SUB[k] })), onChange: ([v]) => { kind = v ?? ''; again(); } },
    { id: 'nf-member', label: 'メンバー', allLabel: '全員', selected: member ? [member] : [], options: names.map(n => ({ value: n, label: n, note: `${count(n)}枚` })), onChange: ([v]) => { member = v ?? ''; again(); } },
    { id: 'nf-type', label: 'タイプ', allLabel: 'すべて', selected: type ? [type] : [], options: (Object.keys(TYPE_COLOR) as Card['type'][]).map(t => ({ value: t, label: t, color: TYPE_COLOR[t] })), onChange: ([v]) => { type = v ?? ''; again(); } },
  ];
  const again = () => { shown = PAGE; openKey = null; back = null; draw(data, body); };
  const all = rowsFor(data.cards, axis, { withLeft });
  const fresh = data.cards.filter(c => c.added > DAILY_FROM).sort((a, b) => b.added.localeCompare(a.added)).slice(0, 3);
  const d = new Date(data.updatedAt), mode = MODES.find(m => m.id === axis);

  body.innerHTML = `
    <p class="nf-lead">効果の文面から数えた目安の点です。実戦の強さとは違うことがあります。</p>
    <div class="glass-picks nf-picks">${picks.map(glassPickHtml).join('')}</div>
    ${mode ? `<section class="nf-mode"><h3>${mode.label}<span class="${mode.id === 'encore' ? 'is-ok' : ''}">${mode.state}</span></h3><p>${mode.rule}</p><p>点の重さ（ルールからの見立て）: ${mode.weight}</p></section>` : ''}
    <label class="nf-left"><span>卒業したメンバーも出す</span><span class="glass-switch"><input type="checkbox" id="nf-left"${withLeft ? ' checked' : ''}><i></i></span></label>
    ${!member && !type && !kind ? `
      <section class="card nf-new">
        <h3>新しく入ったカード</h3>
        ${fresh.map(c => { const r = all.find(x => x.key === String(c.same)); return `
          <button type="button" data-new="${esc(c.id)}"><time>${md(c.added)}</time>${faceHtml(c)}<span><b>${esc(c.name)}${tierHtml([c])}</b>${dot(c.type)}${esc(c.costume)}</span><em>${r ? `${LABEL[axis]} ${r.place}位` : '効果なし'}${kindHtml(c)}</em></button>`; }).join('')}
      </section>` : ''}
    <div class="card photos-list-card nf-list">
      ${rows.slice(0, shown).map(rowHtml).join('') || '<p class="nf-none">当てはまるカードがありません。</p>'}
    </div>
    ${rows.length > shown ? `<button type="button" class="btn btn-secondary nf-more">続きを見る（残り${rows.length - shown}）</button>` : ''}
    ${packSection()}
    <details class="nf-rule">
      <summary>点の付け方</summary>
      <ul>
        <li><b>アタック</b>アピール倍率×回数×人数。条件なしの値と、条件が全部そろった値の間をとります。会心は、カードに書いてある会心率と会心アピールの上がり幅の分だけ足します。</li>
        <li><b>ディフェンス</b>倒れにくさです。HPの上がり幅、受けるアピールの減り方、復活や無効化の回数、自動回復で数えます。能力値の「ディフェンス」とは別の点です。</li>
        <li><b>サポート</b>味方の回復と、不調の解除を、人数で。</li>
        <li><b>バフ</b>味方に付ける強化を、人数とターン数で。</li>
        <li><b>デバフ</b>相手を弱める、動きを止める、強化を消す効果を、人数とターン数と確率で。</li>
        <li><b>型</b>この5つで、いちばん点の高い物です。2つ目も80点以上で、差が10点以内なら、両方を出します。</li>
        <li><b>パッシブスキル</b>点に入っています。アピール力とHPの上がり幅、自動回復、HP吸収、復活、ライブの始まりに自分へ付く状態を、ディフェンスとアタックに足します。アピールのたびにのびる状態は、1回の行動で何度も当てるカードなら、上限まで続くとみなします。アドバンススキルは出るターンの分、アンコールスキルは4分の1で数えます。</li>
        <li><b>使い方</b>カードの効果の文から、決まった形で作っています。編成や相手との相性までは見ていません。</li>
        <li><b>置く場所の目安</b>12人編成で、最初に出るフロント6人と、控えのサポート枠6人に分けます。早いうちに使うほど得なカード（デバフ、バフ、ディフェンス、相手のHPが多いほど強いアタック）はフロント、相手のHPや人数が減ってから、デバフが付いてから強いアタックと、HPの減った味方ほど大きく治す回復はサポート枠、差が小さいカードは「どちらでも」です。サポート枠に「あとから強いアタック」を置くのは、遊んでいる人の話です（2027年1月）。フロントの順番は、お見立て会で遊ぶ人の書き込み（2021〜2022年）にある並べ方からです。センターから順番に動くので、止めるデバフ、バフ、アタック、回復の順に並べる、という物です。最初に動くのがセンターなのは、遊んでいる人が2027年1月に確認しました。この並べ方が今もいちばん良いかは分かっていません。公式の説明は見つかっていません。フロントのだれかが倒れると、サポート枠の上から順に、その場所へ入ります（遊んでいる人の話、2027年1月）。「ライブの始まりに」付く効果が、サポート枠から出た時にも付くかは分かっていません。</li>
        <li><b>相性のいいカード</b>片方の効果が、もう片方の条件を満たす組です。効果の文だけで選んでいて、実戦で試した組ではありません。</li>
        <li><b>遊び方</b>上の点に、3人以上へのアピール、相手のHPを割合で削る力、長くもつ力（復活、無効化、回復）を加え、ルールに合わせて重さを変えています。</li>
        <li><b>割合で削る</b>「相手のHP上限の1%」と、行動ごとに残りHPを失う混乱や衰弱を、回数とターン数で。「HP減少分の8%」は自分のアピールの上限で止まるので、ふつうのアピールとして数えます。</li>
        <li><b>総合</b>得意な役割から順に 60・25・10・5 の重さで足します。</li>
      </ul>
      <p>それぞれ、全${data.cards.length}枚の中での位置を0〜100点にしています。サポート、バフ、デバフ、割合で削る力は、持っていないカードが多いので、持っているカードどうしで比べます（持っていなければ0点）。</p>
      <p>「種類数×」「回数×」で増える効果は、書いてある上限まで、上限がなければ3回分で数えます。毎ターン出るアドバンススキルは、出るターンの分だけ足します。固定値の上乗せは、ゲームの計算式が公開されていないので仮の重さです。</p>
      <p>数えていない物: 命中（元の確率が分からない）、C.Rankで増える能力値や演技力などの数（元の値と計算式が分からない）、リフレクト（返す量は相手しだい）、耐性と貫通（相手がその効果を使うかしだい）、SPの消費（図鑑に書いていない）、育て具合、編成の相性。</p>
      <p>キミプロライブ、フラクタルライブ、メンバー育成ライブ、軍団ライブは、どの効果が点になるかを確かめられなかったので、順位を出していません。</p>
      <p>S+は上から3%、Sは10%、Aは30%、Bは60%まで。</p>
    </details>
    <p class="nf-source">データ: <a href="${esc(data.source.url)}" target="_blank" rel="noopener">${esc(data.source.name)}</a>（個人制作・非公式）。${tierCount(data.cards)}、${d.getMonth() + 1}/${d.getDate()}に更新。読み取りの誤りが含まれることがあります。顔写真は乃木坂46公式サイトの物です。</p>`;
  watchFaces(body);

  picks.forEach(bindGlassPick);
  body.querySelector<HTMLInputElement>('#nf-left')!.addEventListener('change', e => { withLeft = (e.target as HTMLInputElement).checked; if (!withLeft && member && data.cards.some(c => c.name === member && c.left)) member = ''; again(); });
  body.querySelector('.nf-more')?.addEventListener('click', () => { shown += PAGE; const y = window.scrollY; draw(data, body); window.scrollTo({ top: y, behavior: 'instant' }); });
  body.querySelectorAll<HTMLElement>('[data-new]').forEach(b => b.addEventListener('click', () => openCard(data, body, data.cards.find(c => c.id === b.dataset.new)!)));
  const list = body.querySelector<HTMLElement>('.nf-list')!;
  /** 画像を入れ替えた後に、同じ所を見せたまま描き直す */
  const refresh = () => { if (!list.isConnected) return; const y = window.scrollY; draw(data, body); window.scrollTo({ top: y, behavior: 'instant' }); };
  const packFile = body.querySelector<HTMLInputElement>('[data-pack-file]')!;
  body.querySelector('[data-pack-add]')!.addEventListener('click', () => packFile.click());
  packFile.addEventListener('change', () => { const file = packFile.files?.[0]; if (file) void addPack(file, data.cards, refresh); packFile.value = ''; });
  list.addEventListener('change', e => {
    const input = e.target as HTMLInputElement, file = input.files?.[0], box = input.closest<HTMLElement>('.nf-pic');
    if (file && box) void addPic(box.dataset.pic!, file, refresh);
    input.value = '';
  });
  list.addEventListener('click', e => {
    if (back && (e.target as HTMLElement).closest('[data-back]')) { ({ axis, member, type, kind, shown, openKey } = back); back = null; draw(data, body); showOpen(body); return; }
    const box = (e.target as HTMLElement).closest<HTMLElement>('.nf-pic');
    if (box) { pressPic(box, e.target as HTMLElement, refresh); return; }
    const mate = (e.target as HTMLElement).closest<HTMLElement>('[data-mate]');
    if (mate) { const all = data.cards.filter(c => c.same === Number(mate.dataset.mate)); openCard(data, body, all.find(c => !c.left) ?? all[0], true); return; }
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-nf]');
    if (!row) return;
    // 押した行は画面の上で動かさない。前に開いていた行だけ閉じる
    const top = row.getBoundingClientRect().top, key = row.dataset.nf!;
    openKey = openKey === key ? null : key;
    back = null;
    list.innerHTML = rows.slice(0, shown).map(rowHtml).join('');
    watchFaces(list);
    const now = list.querySelector<HTMLElement>(`[data-nf="${key}"]`)!;
    window.scrollBy({ top: now.getBoundingClientRect().top - top, behavior: 'instant' });
    now.focus({ preventScroll: true });
  });
}

/** コピーした画像を読む。iPhoneでは、押すと出る「ペースト」を選ぶ */
async function pastePic(id: string, refresh: () => void): Promise<void> {
  let blob: Blob | undefined;
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find(t => t.startsWith('image/'));
      if (type) { blob = await item.getType(type); break; }
    }
  } catch { showToast('貼り付けできませんでした。もう一度押して「ペースト」を選んでください', 'error'); return; }
  if (!blob) { showToast('コピーした画像がありません', 'error'); return; }
  await addPic(id, blob, refresh, false, 'paste');
}

function pressPic(box: HTMLElement, el: HTMLElement, refresh: () => void): void {
  const id = box.dataset.pic!, b = el.closest<HTMLElement>('button');
  if (!b) return;
  if (b.dataset.picWho) { picFor = b.dataset.picWho; refresh(); }
  else if ('picAdd' in b.dataset) box.querySelector<HTMLInputElement>('[data-pic-file]')!.click();
  else if ('picPaste' in b.dataset) void pastePic(id, refresh);
  else if ('picCrop' in b.dataset) { const s = sourceOf(id); if (s) void addPic(id, s, refresh, true); }
  else if ('picOff' in b.dataset) void removePic(id).then(run => { undo = { id, run }; refresh(); });
  else if ('picUndo' in b.dataset && undo) void undo.run().then(() => { undo = null; refresh(); });
}

/** 画面を離れる時に、開いたままのメニューを残さない */
export const leaveNogifra = closeGlassMenu;
