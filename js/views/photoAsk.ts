// ============================================
// アプリに聞く画面（右下の丸いボタンから開くシート）
// ============================================
// 答えを作るのは js/photoAsk.ts（生写真の値段）、js/liveAsk.ts（これからのライブと締切）、js/nogifraAsk.ts（乃木フラ）、
// js/recordAsk.ts（参戦、席、セトリ）、js/planAsk.ts（推しメンの予定、ブログ、プロフィール）。どれで答えるかは js/askRoute.ts。
// ここは入力欄と答えの見た目だけ。決まった読み取り方でアプリのデータから探すだけで、外の AI には何も送らない。
import {
  ask, parse, settle, newest, searchUrl, sameName,
  NICKNAMES, withCutListings, type Answer, type AskContext, type CutItem, type CutStat, type Line, type LookupTarget, type Price, type Query,
} from '../photoAsk.js';
import { lookup, macAsleep, remembered, type LookupResult } from '../photoLookup.js';
import { fetchOfficialMembers } from '../officialMembers.js';
import { askLive, isLiveQuestion, type LiveAnswer, type LiveContext, type ShowEntry } from '../liveAsk.js';
import { getDayAttendanceStatus, getLiveById, getLives, getMembers } from '../store.js';
import { slotsOf, slotStatus } from '../daySlots.js';
import { isYes, slotKeyOf } from '../showSlots.js';
import { getTicketPrefs, getTickets, markOf } from '../tickets.js';
import { fetchPhotoRates, type RatesFile } from '../photoRates.js';
import { showModal } from '../utils.js';
import { PRICE } from '../liveAsk.js';
import { genOf } from '../liveCasts.js';
import { K, findTitle, plain, type Say, type SayRow } from '../askWords.js';
import { HELP_SAY, isFollow, talk, topicOf, type Topic } from '../askRoute.js';
import { askNogifra, isNogifra, type NfContext, type NfFile, type NfQuery } from '../nogifraAsk.js';
import { askRecord, type RecordQuery } from '../recordAsk.js';
import { askPlan, askProgram, oshiNames, type PlanQuery } from '../planAsk.js';
import { allShows, loadSetlists, setlistsReady, songsOf } from '../setlists.js';
import { loadPics, picOf } from '../cardPics.js';
import { faceFit } from '../picPack.js';
import { defaultWho } from './setlist.js';
import { MODES, ROLES, rowsFor, SHOW_NOGIFRA } from './nogifra.js';
import { MEMBER_GROUPS, onNogifra } from './photos.js';

interface SoldItem { id: string; seriesId: string; member: string; price: number; title: string; firstSeenAt: string; }
interface CutFile { updatedAt: string; stats: CutStat[]; items?: CutItem[]; }

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const yen = (n: number) => `¥${n.toLocaleString()}`;
const SEND = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/></svg>';
const OUT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5h11v11M19 5L5 19"/></svg>';

const DOTS = '<i class="ask-dots" aria-hidden="true"><i></i><i></i><i></i></i>';

/** 開いた時に出す、聞ける事の例。今いる画面に合わせる */
const START: Record<string, string[]> = {
  '/photos': ['賀喜遥香のコンプ、いくら？', '誰が一番高い？', '次のライブいつ？', '申込の締切は？', 'かっきーは有明いつ出る？'],
  '/': ['次のライブいつ？', '申込の締切は？', '去年何回行った？', '推しの次の予定は？', '誰が一番高い？'],
  '/lives': ['次のライブいつ？', 'かっきーは有明いつ出る？', '最近のライブのセトリ', '前回の席は？', '申込の締切は？'],
  '/tally': ['去年何回行った？', '一番行った会場は？', '最後に行ったライブは？', 'いちばん聴いた曲は？', '誰が一番行ってる？'],
  '/members': ['推しの次の予定は？', '工事中は次いつ？', '新しいブログは？', '誕生日が近いのは？'],
};
const LIVE_START = START['/photos'].slice(2);
const modeName = (id: string, at: number) => (MODES.find(m => m.id === id) ?? MODES[at] ?? MODES[0]).label;
/** 乃木フラの画面の例。カードを開いていれば、そのカードのこと */
const nfStart = (open: boolean) => (open ? ['このカードの使い方は？', 'このカードはどこに置く？', 'このカードと相性がいいのは？'] : []).concat([`${modeName('produce', 1)}に強いのは？`, `${modeName('match', 2)}でサポート枠に置くなら誰？`, ...(open ? [] : ['賀喜遥香のカード一覧', 'デバフのカードは？', '新しいカードは？'])]);

let nfFile: Promise<NfFile | null> | null = null, nfData: NfFile | null = null;
/** 乃木フラのカード。1回読めば覚えておき、読めなかった時は次に読み直す */
const loadNf = () => (nfFile ??= fetch('./nogifra.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null), () => null).then(d => { nfData = d; if (!d) nfFile = null; return d; }));
/** 前に出したカード。「この2枚」で使うので、閉じても覚えておく */
let nfSeen: number[] = [];

/** これより少ない件数は「まだ少ない」と書く */
const FEW = 3;

function when(iso?: string | null): string {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: false }).formatToParts(d).map(x => [x.type, x.value]));
  return `${p.month}/${p.day} ${p.hour}:${p.minute}`;
}
function explain(p: Price): string {
  if (p.state === 'rank') return 'この枠は、売れた値段を集めていません。';
  const range = p.n! > 1 && p.low !== p.high ? `${yen(p.low!)}〜${yen(p.high!)}` : '';
  if (p.state === 'listing') return `出品中の${p.n}件${p.n! > 1 ? 'の平均' : 'の値段'}です。まだ売れた値段ではありません。${range}`;
  return p.n === 1 ? '売れたのは1件だけなので、目安です。' : `売れた${p.n}件の真ん中の値段。${range}${p.n! < FEW ? '（まだ少ないので、目安です）' : ''}`;
}
const short = (p: Price) => (p.yen == null ? (p.state === 'rank' ? `ランク${p.rank}` : '売れた例なし') : yen(p.yen));
const count = (p: Price) => (p.yen == null ? '' : p.state === 'listing' ? `出品中${p.n}件の平均` : `売れた${p.n}件`);

const linesHtml = (lines: Line[]) => `<ul class="ask-lines">${lines.map(l => `<li><span>${esc(l.label)}</span><b${l.price.yen == null ? ' class="is-none"' : ''}>${short(l.price)}</b><small>${count(l.price)}</small></li>`).join('')}</ul>`;
const link = (t: { member: string; costume: string; what: Query['what']; cuts: Query['cuts'] }) =>
  `<a class="ask-link" href="${esc(searchUrl(t))}" target="_blank" rel="noopener">メルカリで見る${OUT}</a>`;
/** 値段が無い時は、待たずに自分でも見られるように、大きいボタンにする */
const goNow = (t: Parameters<typeof link>[0]) =>
  `<a class="btn btn-primary ask-go" href="${esc(searchUrl(t))}" target="_blank" rel="noopener">メルカリで売れた物を見る${OUT}</a>`;

const quiet = async <T,>(u: string): Promise<T | null> => { try { const r = await fetch(`${u}?v=${Date.now()}`, { cache: 'no-store' }); return r.ok ? await r.json() as T : null; } catch { return null; } };

let stop: (() => void) | null = null;

/** open: 開いている枠。null は「すべて」、undefined は枠の画面ではない（最新の枠で答える）。route: 今いる画面 */
export async function showPhotoAsk(open?: string | null, route = '/photos'): Promise<void> {
  const inNf = route === '/photos' && onNogifra(), openCard = inNf ? Number(document.querySelector<HTMLElement>('.nf-row.is-open')?.dataset.nf ?? NaN) : NaN;
  if (inNf) open = undefined;
  const starts = inNf ? nfStart(!isNaN(openCard)) : START[route] ?? START['/'];
  stop?.(); stop = null;
  // form にすると、閉じる時に「入力した内容を破棄しますか？」と聞かれるので、使わない
  showModal('アプリに聞く', `
    <div class="photo-ask" role="search">
      <div class="ask-bar">
        <input id="photo-ask" type="text" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="聞きたいこと" placeholder="聞きたいことを入れる" />
        <button type="button" class="ask-send" aria-label="聞く">${SEND}</button>
      </div>
      <div class="ask-answer" aria-live="polite"><p class="ask-wait">${DOTS}読み込んでいます</p></div>
    </div>`);
  const host = document.querySelector<HTMLElement>('#modal-body .photo-ask');
  if (!host) return;
  const input = host.querySelector<HTMLInputElement>('input')!, box = host.querySelector<HTMLElement>('.ask-answer')!;
  /** 1つ前の質問。ライブの方は、人だけ替えて聞き直せるように文で覚える */
  let last: Query | null = null, lastLive = '', ready = false, early = false;
  /** ほかの話題の、1つ前の質問 */
  let topic: Topic | null = null, turn = 0, nfPrev: NfQuery | null = null, recPrev: RecordQuery | null = null, planPrev: PlanQuery | null = null;
  const send = () => { if (ready) void go(); else early = true; };
  host.querySelector('.ask-send')!.addEventListener('click', send);
  // 変換を決める Enter では聞かない（Safari は決めた後の Enter も届くので、229 も見る）
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } });

  if (SHOW_NOGIFRA) void loadNf();
  void loadSetlists();
  const [rates, soldFile, cutFile, listed, official, shows] = await Promise.all([
    fetchPhotoRates({ noCache: true }).catch(() => null) as Promise<RatesFile | null>, quiet<{ items: SoldItem[] }>('./mercari-sold.json'),
    quiet<CutFile>('./mercari-cuts.json'), quiet<{ items: AskContext['listings'] }>('./mercari-listings.json'), fetchOfficialMembers().catch(() => null), quiet<{ lives: ShowEntry[] }>('./official-shows.json')]);
  if (!host.isConnected) return;
  const data: RatesFile = rates ?? { version: '', updatedAt: '', series: [] } as unknown as RatesFile;
  const sold = soldFile?.items ?? [];
  const nick = new Map(getMembers().map((m: { name?: string; nickname?: string | null }) => [String(m.name || '').replace(/\s/g, ''), m.nickname]));
  const members = (official?.members || []).filter(m => m.name).map(m => ({ name: m.name!, kana: m.kana, graduated: m.graduated, group: m.group, nickname: nick.get(m.name!.replace(/\s/g, '')) }));
  const slot = open === undefined ? newest(data.series.filter(s => s.rates.length))?.id ?? null : open;
  const slotName = data.series.find(s => s.id === slot)?.label;

  const cutStats = withCutListings(cutFile?.stats || [], cutFile?.items);
  const context = (): AskContext => ({ data, cuts: cutStats, cutsAsOf: cutFile?.updatedAt, listings: listed?.items, members, open: slot, prev: last });

  const liveContext = (): LiveContext => {
    const me = getTicketPrefs().member, people = me ? [me] : getMembers().map((m: { id: string }) => m.id);
    return {
      lives: getLives(), entries: shows?.lives ?? [], tickets: getTickets(), now: Date.now(),
      mark: t => (me ? markOf(t, me) : null),
      // 昼夜2公演の日は、行く方の公演だけ。昼夜未選択の人がいれば両方
      going: (id, d, slot) => people.some((p: string) => {
        const live = slot ? getLiveById(id) : null, slots = live ? slotsOf(live, d) : [];
        if (!live || !slots.length) return isYes(getDayAttendanceStatus(id, d, p));
        const { of, pending } = slotStatus(live, d, p, slots);
        return isYes(pending) || isYes(of[slotKeyOf(slot, 0)]);
      }),
      members: t => { const p = parse(t, context()); return { found: p.members, other: p.other }; },
    };
  };
  const asks = () => box.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach(b => b.addEventListener('click', () => { input.value = b.dataset.ask!; void go(); }));
  const showLive = (text: string, who?: string) => {
    stop?.(); stop = null; last = null;
    const a = askLive(text, liveContext(), who);
    lastLive = a.type === 'info' ? text : '';
    box.innerHTML = `<div class="ask-card">${liveHtml(a)}</div>`;
    if (a.type === 'who') box.querySelectorAll<HTMLButtonElement>('[data-who]').forEach(b => b.addEventListener('click', () => showLive(text, a.names[Number(b.dataset.who)])));
    asks();
  };

  const show = (a: Answer) => {
    lastLive = '';
    stop?.(); stop = null;
    if ('query' in a) last = a.query;
    box.innerHTML = `<div class="ask-card">${html(a)}</div>`;
    if (a.type === 'choose') {
      const pick = (q: Query) => show(settle(q, context()));
      box.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach(b => b.addEventListener('click', () => pick(a.choices[Number(b.dataset.choice)].query)));
      box.querySelector<HTMLSelectElement>('select')?.addEventListener('change', e => { const v = (e.target as HTMLSelectElement).value; if (v) pick(a.all[Number(v)].query); });
    }
    asks();
    if (a.type === 'one' && a.price.state === 'none' && a.lookup) look(a.lookup);
  };
  /** 無かった時に調べに行く。結果は同じカードの中に出す */
  const look = (t: LookupTarget) => {
    const at = box.querySelector<HTMLElement>('.ask-look');
    if (!at) return;
    // 前に調べた値段があれば、先に出す。6時間より前の物は、出したまま調べ直す
    const old = remembered(t);
    const draw = (r: LookupResult) => {
      const wait = r.state !== 'done';
      at.innerHTML = old && wait ? lookHtml(old.result) + (r.state === 'waiting' || r.state === 'running' ? againHtml(r) : '') : lookHtml(r);
      at.dataset.state = old ? 'done' : r.state;
    };
    if (old) draw(old.result);
    if (old?.fresh) return;
    stop = lookup(t, r => { if (at.isConnected && document.body.classList.contains('modal-open')) draw(r); else { stop?.(); stop = null; } });
  };

  const evidence = (seriesId: string, member: string, p: Price): string => {
    const from = p.ids ? (cutFile?.items || []).filter(i => p.ids!.includes(i.id)) : sold.filter(i => i.seriesId === seriesId && sameName(i.member, member));
    if (p.state !== 'sold' || !from.length) return '';
    return `<details class="ask-proof"><summary>売れた商品を見る</summary>${from.slice(0, 8).map(i => `<a href="https://jp.mercari.com/item/${encodeURIComponent(i.id)}" target="_blank" rel="noopener"><span>${esc(i.title)}</span><b>${yen(i.price)}</b></a>`).join('')}</details>`;
  };

  const html = (a: Answer): string => {
    if (a.type === 'sorry') return `<p class="ask-say">${esc(a.text)}</p><div class="ask-choices">${a.examples.map(x => `<button type="button" data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
    if (a.type === 'choose') return `<p class="ask-say">${esc(a.text)}</p>
      ${a.choices.length ? `<div class="ask-choices">${a.choices.map((c, i) => `<button type="button" data-choice="${i}">${esc(c.label)}${c.sub ? `<small>${esc(c.sub)}</small>` : ''}</button>`).join('')}</div>` : ''}
      ${a.all.length ? `<select class="form-input" aria-label="${a.field === 'member' ? 'メンバー' : 'コーデ'}"><option value="">${a.choices.length ? 'ほかから選ぶ' : a.field === 'member' ? 'メンバーを選ぶ' : 'コーデを選ぶ'}</option>${a.all.map((c, i) => `<option value="${i}">${esc(c.label)}</option>`).join('')}</select>` : ''}`;
    if (a.type === 'list') {
      const at = a.lines.map(l => l.price.asOf).filter(Boolean).sort().pop();
      return `<p class="ask-head">${esc(a.title)}</p>${linesHtml(a.lines)}
        ${a.note ? `<p class="ask-sub">${esc(a.note)}</p>` : ''}
        <p class="ask-foot">${a.more ? `ほか${a.more}人。` : ''}${at ? `${when(at)}に取得` : ''}</p>`;
    }
    const t = { member: a.member, costume: a.costume, what: a.query.what, cuts: a.query.cuts };
    const p = a.price;
    return `<p class="ask-head">${esc(a.member)}<span>${esc(a.costume)}・${esc(a.thing)}</span></p>
      ${p.state === 'none' ? `<p class="ask-none">${a.query.what !== 'comp' ? 'まだ値段のデータがありません' : 'まだ売れた例がありません'}</p>${a.lookup ? '<div class="ask-look"></div>' : ''}${goNow(t)}`
        : `<p class="ask-yen">${p.state === 'listing' ? '<small>出品中</small>' : ''}${short(p)}</p><p class="ask-sub">${a.place ? `${esc(a.place)}。` : ''}${explain(p)}</p>`}
      ${a.listing ? linesHtml([{ label: '今の出品', price: a.listing }]) : ''}
      ${a.refs.length ? `<p class="ask-ref">売れた例のある物</p>${linesHtml(a.refs)}` : ''}
      ${evidence(a.seriesId, a.member, p)}
      <p class="ask-foot">${p.asOf || a.refs[0]?.price.asOf ? `${when(p.asOf || a.refs[0].price.asOf)}に取得` : ''}${p.state === 'none' ? '' : link(t)}</p>`;
  };

  // ── ほかの話題 ──
  const found = (t: string) => { const p = parse(t, context()); return { found: p.members, other: p.other }; };
  const nfContext = (): NfContext => ({ file: nfData!, modes: MODES, roles: ROLES, rows: rowsFor as unknown as NfContext['rows'], members: t => found(t).found, other: t => found(t).other, gen: genOf, open: isNaN(openCard) ? null : openCard, prev: nfPrev, seen: nfSeen });
  const route2 = (q: string) => topicOf(q, {
    nogifra: t => SHOW_NOGIFRA && isNogifra(t, nfData ? nfContext() : { ...nfContext(), file: { updatedAt: '', source: { name: '', url: '' }, cards: [], fx: {} } }, inNf),
    hasMember: t => { const f = found(t); return !!f.found.length || !!f.other; },
  });
  /** 答えられない時に出す、近い質問 */
  const near = (q: string): string[] => {
    const who = found(q).found.find(x => x.length === 1)?.[0]?.replace(/\s/g, ''), song = setlistsReady() ? findTitle(plain(q), [...new Set(allShows().flatMap(s => songsOf(s).map(x => x.title)))], false)?.titles[0] : undefined;
    if (song) return [`${song}、何回聴いた？`, `${song}、最後に披露したのはいつ？`];
    const gone = found(q).other?.replace(/\s/g, '');
    if (gone && nfData?.cards.some(c => c.name === gone)) return [`${gone}のカード一覧`, ...starts.slice(0, 2)];
    return who ? [`${who}の次の予定`, `${who}のカード一覧`, `${who}の誕生日`, `${who}のコンプ、いくら？`] : [...starts.slice(0, 3), '何が聞ける？'];
  };
  const faceUrl = new Map((official?.members ?? []).filter(m => m.group === 'nogi' && m.name && m.imgUrl).map(m => [m.name!.replace(/\s/g, ''), m.imgUrl!]));
  const face = (id?: string) => { const c = id ? nfData?.cards.find(x => x.id === id) : undefined; if (!c) return ''; const own = picOf(c.id), url = faceUrl.get(c.name); return own ? `<i class="nf-face is-pic" aria-hidden="true"><img src="${own.url}" alt=""${own.face ? ` style="${faceFit(own)}"` : ''}></i>` : `<i class="nf-face" style="--c:#8b7fd6" aria-hidden="true">${esc(c.name.slice(0, 1))}${url ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</i>`; };
  const showSay = (a: Say, q: string) => {
    stop?.(); stop = null; last = null; lastLive = '';
    box.innerHTML = `<div class="ask-card">${sayHtml(a.type === 'no' && !a.examples ? { ...a, examples: near(q) } : a, face)}</div>`;
    box.querySelectorAll<HTMLImageElement>('.nf-face img').forEach(i => i.addEventListener('error', () => { i.hidden = true; }));
    box.querySelector<HTMLSelectElement>('select')?.addEventListener('change', e => { const v = (e.target as HTMLSelectElement).value; if (v) { input.value = v; void go(); } });
    asks();
  };
  /** 「賀喜遥香の好きな食べ物は？」のように、名前だけ読めて、聞かれた事が読めていない文か。値段の言葉が無い時だけ見る */
  const stray = (q: string): boolean => {
    const p = parse(q, context());
    if (p.costumes.length || p.cuts.length || p.what || p.intent !== 'price' || !p.members.length) return false;
    let t = plain(q);
    for (const n of p.members.flat()) { const m = members.find(x => x.name === n); for (const w of [n, m?.kana, m?.nickname, ...(NICKNAMES[n] ?? []), ...n.split(/\s/), ...(m?.kana ?? '').split(/\s/)].map(plain).filter(x => x.length > 1).sort((a, b) => b.length - a.length)) t = t.replace(w, ''); }
    return t.replace(/サン|チャン|クン|教エテ|オシエテ|クダサイ|ッテ|デス|[ハガノヲモネヨカトデニ]/g, '').length > 2;
  };
  const wait = () => { box.innerHTML = `<p class="ask-wait">${DOTS}調べています</p>`; };

  async function go(): Promise<void> {
    const q = input.value.trim();
    if (!q) { input.focus(); return; }
    input.blur();
    const me = ++turn, gone = () => me !== turn || !box.isConnected;
    let now = route2(q), follow = false;
    if (topic && (!now || now === topic) && isFollow(q)) { now = topic; follow = true; }
    // 曲名や衣装の名前だけの質問は、読み込んでから見分ける
    if (!now && !PRICE.test(plain(q)) && !isLiveQuestion(q) && (!setlistsReady() || (SHOW_NOGIFRA && !nfData))) { wait(); await Promise.all([loadSetlists(), SHOW_NOGIFRA ? loadNf() : null]); if (gone()) return; now = route2(q); }
    const before = topic;
    topic = now;
    if (now !== before && !follow) { nfPrev = null; recPrev = null; planPrev = null; }
    /** 番組や雑誌の名前だけの質問（「オールナイトニッポン次いつ？」） */
    const program = async (): Promise<boolean> => {
      if (!K(/いつ|何時|次|放送|出る|誰|だれ|ある|やる|番組|ラジオ|テレビ/).test(plain(q)) || PRICE.test(plain(q))) return false;
      wait(); const say = await askProgram(q).catch(() => null); if (gone()) return true;
      if (say) { topic = 'plan'; planPrev = null; showSay(say, q); } return !!say;
    };
    if (now === 'help') { showSay(HELP_SAY, q); return; }
    if (now === 'talk') { showSay(talk(q)!, q); return; }
    if (now === 'outside') { showSay({ type: 'no', text: 'それは、アプリのデータに入っていません。' }, q); return; }
    if (now === 'nogifra') {
      if (!nfData) wait();
      await Promise.all([loadNf(), loadPics().catch(() => null)]);
      if (gone()) return;
      if (!nfData) { showSay({ type: 'no', text: 'カードのデータを読み込めませんでした。時間をおいて、もう一度聞いてください。', examples: [] }, q); return; }
      const r = askNogifra(q, nfContext());
      nfPrev = r.query ?? null;
      if (r.query?.card != null || r.query?.intent === 'compare') nfSeen = [...new Set([...(r.cards ?? []), ...nfSeen])].slice(0, 6);
      showSay(r.say, q);
      return;
    }
    if (now === 'song' || now === 'record' || now === 'seat') {
      if (now === 'song' && !setlistsReady()) { wait(); await loadSetlists(); if (gone()) return; }
      const r = askRecord(q, now, { me: defaultWho(getMembers()), prev: recPrev }, follow);
      recPrev = r.query ?? null;
      showSay(r.say, q);
      return;
    }
    if (now) {
      if (now === 'plan' && !follow && !found(q).found.length && !/推シ/.test(plain(q)) && await program()) return;
      wait();
      const r = await askPlan(q, now, { members: found, groups: MEMBER_GROUPS, prev: planPrev }, follow);
      if (gone()) return;
      planPrev = r.query ?? null;
      showSay(r.say, q);
      return;
    }
    if (isLiveQuestion(q)) { const a = askLive(q, liveContext()); if (a.type === 'no' && /何のことか/.test(a.text) && await program()) return; showLive(q); return; }
    // ライブの答えの後の「井上は？」は、人だけ替えて同じことを聞く
    const p = lastLive ? parse(q, context()) : null;
    if (p && p.bare && p.members.length === 1 && p.members[0]!.length === 1 && !p.what && !p.costumes.length && p.intent === 'price') { showLive(lastLive, p.members[0]![0]); return; }
    if (!data.series.length) { showSay({ type: 'no', text: '値段のデータを読み込めませんでした。時間をおいて、もう一度開いてください。' }, q); return; }
    const a = ask(q, context());
    if (a.type === 'sorry' && await program()) return;
    if (((a.type === 'sorry' && !/集めていません/.test(a.text)) || stray(q)) && !PRICE.test(plain(q))) { showSay({ type: 'no', text: `${(a.type === 'sorry' && /^「.+」が何のことか、/.exec(a.text)?.[0]) || ''}わかりませんでした。別の言い方で聞いてみてください。` }, q); return; }
    show(a);
  }
  // 初めは、聞ける事の例と、値段ならどの枠で答えるかを出す
  const oshi = oshiNames(official?.members ?? [])[0], example = (x: string) => (oshi && nfData?.cards.some(c => c.name === oshi) ? x.replace('賀喜遥香', oshi) : x);
  box.innerHTML = `<div class="ask-choices">${[...starts.map(example), '何が聞ける？'].map(x => `<button type="button" data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <p class="ask-sub">アプリの中のデータから答えます。${route === '/photos' && !inNf ? (slotName ? `値段は、コーデを言わなければ${open === undefined ? 'いちばん新しい' : '今開いている'}「${esc(slotName)}」で答えます。` : '値段は、コーデの名前も入れて聞いてください。') : ''}</p>`;
  asks();
  ready = true;
  if (early) void go();
}

function liveHtml(a: LiveAnswer): string {
  if (a.type === 'no') return `<p class="ask-say">${esc(a.text)}</p><div class="ask-choices">${LIVE_START.map(x => `<button type="button" data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
  if (a.type === 'who') return `<p class="ask-say">${esc(a.text)}</p><div class="ask-choices">${a.names.map((n, i) => `<button type="button" data-who="${i}">${esc(n)}</button>`).join('')}</div>`;
  const safe = a.url && /^https:\/\/(?:www\.nogizaka46|sakurazaka46)\.com\//.test(a.url) ? a.url : '';
  return `<p class="ask-head">${esc(a.title)}${a.sub ? `<span>${esc(a.sub)}</span>` : ''}</p>${a.big ? `<p class="ask-day">${esc(a.big)}</p>` : ''}
    <ul class="ask-lines">${a.lines.map(l => `<li><span>${esc(l.label)}${l.sub ? `<em>${esc(l.sub)}</em>` : ''}</span><b>${esc(l.value)}</b><small>${esc(l.small ?? '')}</small></li>`).join('')}</ul>
    <p class="ask-foot"><span>${a.more ? `ほか${a.more}件。` : ''}${esc(a.note ?? '')}</span>${safe ? `<a class="ask-link" href="${esc(safe)}" target="_blank" rel="noopener">公式の案内${OUT}</a>` : ''}</p>`;
}

/** 改行は、そのまま改行で見せる（.ask-lines em と .ask-tip は pre-line） */
function sayHtml(a: Say, face: (id?: string) => string): string {
  const chips = (l?: string[]) => (l?.length ? `<div class="ask-choices">${l.map(x => `<button type="button" data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : '');
  if (a.type === 'no') return `<p class="ask-say">${esc(a.text)}</p>${chips(a.examples)}`;
  if (a.type === 'pick') return `<p class="ask-say">${esc(a.text)}</p>${a.menu
    ? `<select class="form-input" aria-label="${esc(a.menu)}"><option value="">${esc(a.menu)}</option>${a.options.map(o => `<option value="${esc(o.ask)}">${esc(o.label)}</option>`).join('')}</select>`
    : `<div class="ask-choices">${a.options.map(o => `<button type="button" data-ask="${esc(o.ask)}">${esc(o.label)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</button>`).join('')}</div>`}`;
  const inner = (l: SayRow) => `${face(l.face)}<span>${esc(l.label)}${l.sub ? `<em>${esc(l.sub)}</em>` : ''}</span><b>${esc(l.value ?? '')}</b><small>${esc(l.small ?? '')}</small>`;
  const rows = (list: SayRow[]) => `<ul class="ask-lines">${list.map(l => (l.ask ? `<li class="is-ask${l.face ? ' has-face' : ''}"><button type="button" data-ask="${esc(l.ask)}">${inner(l)}</button></li>` : `<li${l.face ? ' class="has-face"' : ''}>${inner(l)}</li>`)).join('')}</ul>`;
  const url = a.url && /^https:\/\//.test(a.url.href) ? `<a class="ask-link" href="${esc(a.url.href)}" target="_blank" rel="noopener">${esc(a.url.label)}${OUT}</a>` : '', foot = `${a.more ? `ほか${a.more}件。` : ''}${a.note ?? ''}`;
  return `<div class="ask-top">${face(a.face)}<p class="ask-head">${esc(a.title)}${a.sub ? `<span>${esc(a.sub)}</span>` : ''}</p></div>
    ${a.big ? `<p class="ask-day">${esc(a.big)}</p>` : ''}
    ${(a.tips ?? []).map(x => `<div class="ask-tip">${x.head ? `<h4>${esc(x.head)}</h4>` : ''}${x.strong ? `<strong>${esc(x.strong)}</strong>` : ''}${x.text ? `<p>${esc(x.text)}</p>` : ''}</div>`).join('')}
    ${a.rows?.length ? rows(a.rows) : ''}
    ${(a.songs ?? []).map(p => `${p.head ? `<h4 class="ask-songs-head">${esc(p.head)}</h4>` : ''}<ul class="ask-songs">${p.items.map(([n, m]) => `<li><span>${esc(n)}</span><small${m === '初めて' ? ' class="is-first"' : ''}>${esc(m)}</small></li>`).join('')}</ul>`).join('')}
    ${a.fold?.rows.length ? `<details class="ask-proof"><summary>${esc(a.fold.label)}</summary>${rows(a.fold.rows)}</details>` : ''}
    ${foot || url ? `<p class="ask-foot"><span>${esc(foot)}</span>${url}</p>` : ''}${chips(a.chips)}`;
}

const againHtml = (r: LookupResult) => (macAsleep(r) ? '' : `<p class="ask-wait">${DOTS}今の値段も調べています。</p>`);
function lookHtml(r: LookupResult): string {
  const found = (p: NonNullable<LookupResult['sold']>, state: 'sold' | 'listing') => {
    const price: Price = { state, yen: p.median, low: p.low, high: p.high, n: p.n };
    return `<p class="ask-yen">${state === 'listing' ? '<small>出品中</small>' : ''}${yen(p.median)}</p><p class="ask-sub">${explain(price)}</p><p class="ask-foot">${r.checkedAt ? `${when(r.checkedAt)}に調べました` : ''}</p>`;
  };
  switch (r.state) {
    case 'waiting': return macAsleep(r)
      ? `<p class="ask-sub">Macが寝ているか、1日3回の取得の途中です。後でもう一度聞いてください。</p>`
      : `<p class="ask-wait">${DOTS}Macでも調べています。1〜2分かかります。</p>`;
    case 'running': return `<p class="ask-wait">${DOTS}メルカリを読んでいます。1分ほどかかります。</p>`;
    case 'done': return r.sold ? found(r.sold, 'sold') : r.listing ? found(r.listing, 'listing') : '';
    case 'none': return r.skipped ? '' : r.failed ? '<p class="ask-sub">メルカリをうまく読めませんでした。10分ほどたったら、もう一度聞いてください。</p>'
      : `<p class="ask-sub">${r.checkedAt ? `${when(r.checkedAt)}に` : ''}メルカリも調べましたが、合う物は見つかりませんでした。</p>`;
    case 'stopped': return '<p class="ask-sub">メルカリに断られたので、今日はもう調べません。</p>';
    case 'limit': return '<p class="ask-sub">今日調べられる回数を使い切りました。</p>';
    default: return '';
  }
}
