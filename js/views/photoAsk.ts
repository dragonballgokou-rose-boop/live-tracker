// ============================================
// 生写真の値段を聞く欄（生写真レートの画面の上）
// ============================================
// 答えを作るのは js/photoAsk.ts。ここは入力欄と答えの見た目だけ。
import {
  ask, settle, searchUrl, sameName, EXAMPLES,
  type Answer, type AskContext, type CutStat, type Line, type LookupTarget, type Price, type Query,
} from '../photoAsk.js';
import { lookup, macAsleep, type LookupResult } from '../photoLookup.js';
import { fetchOfficialMembers } from '../officialMembers.js';
import { getMembers } from '../store.js';
import type { RatesFile } from '../photoRates.js';

interface SoldItem { id: string; seriesId: string; member: string; price: number; title: string; firstSeenAt: string; }
interface CutFile { updatedAt: string; stats: CutStat[]; items?: SoldItem[]; }
interface Options { data: RatesFile; sold: SoldItem[]; open: () => string | null | undefined; }

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const yen = (n: number) => `¥${n.toLocaleString()}`;
const FIND = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/></svg>';
const SEND = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/></svg>';
const OUT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5h11v11M19 5L5 19"/></svg>';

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

let last: { query: Query; open: string | null } | null = null;
let stop: (() => void) | null = null;

export async function mountPhotoAsk(host: HTMLElement, opt: Options): Promise<void> {
  stop?.(); stop = null; last = null;
  host.innerHTML = `
    <form class="ask-bar" autocomplete="off">
      ${FIND}
      <input id="photo-ask" type="text" enterkeyhint="search" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="値段を聞く" placeholder="${esc(EXAMPLES[0])}" />
      <button type="submit" class="ask-send" aria-label="聞く">${SEND}</button>
    </form>
    <div class="ask-answer" aria-live="polite"></div>`;
  const input = host.querySelector<HTMLInputElement>('input')!, box = host.querySelector<HTMLElement>('.ask-answer')!;
  const quiet = async <T,>(u: string): Promise<T | null> => { try { const r = await fetch(`${u}?v=${Date.now()}`, { cache: 'no-store' }); return r.ok ? await r.json() as T : null; } catch { return null; } };
  const [cutFile, listed, official] = await Promise.all([quiet<CutFile>('./photo-cuts.json'), quiet<{ items: AskContext['listings'] }>('./mercari-listings.json'), fetchOfficialMembers().catch(() => null)]);
  const nick = new Map(getMembers().map((m: { name?: string; nickname?: string | null }) => [String(m.name || '').replace(/\s/g, ''), m.nickname]));
  const members = (official?.members || []).filter(m => m.name).map(m => ({ name: m.name!, kana: m.kana, graduated: m.graduated, group: m.group, nickname: nick.get(m.name!.replace(/\s/g, '')) }));

  const context = (): AskContext => {
    const open = opt.open() ?? null;
    return { data: opt.data, cuts: cutFile?.stats || [], cutsAsOf: cutFile?.updatedAt, listings: listed?.items, members, open, prev: last && last.open === open ? last.query : null };
  };

  const show = (a: Answer) => {
    stop?.(); stop = null;
    if ('query' in a) last = { query: a.query, open: opt.open() ?? null };
    box.innerHTML = `<div class="ask-card">${html(a)}</div>`;
    if (a.type === 'choose') {
      const pick = (q: Query) => show(settle(q, context()));
      box.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach(b => b.addEventListener('click', () => pick(a.choices[Number(b.dataset.choice)].query)));
      box.querySelector<HTMLSelectElement>('select')?.addEventListener('change', e => { const v = (e.target as HTMLSelectElement).value; if (v) pick(a.all[Number(v)].query); });
    }
    box.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach(b => b.addEventListener('click', () => { input.value = b.dataset.ask!; go(); }));
    if (a.type === 'one' && a.price.state === 'none' && a.lookup) look(a.lookup);
  };
  /** 無かった時に調べに行く。結果は同じカードの中に出す */
  const look = (t: LookupTarget) => {
    const slot = box.querySelector<HTMLElement>('.ask-look');
    if (!slot) return;
    stop = lookup(t, r => { if (slot.isConnected) { slot.innerHTML = lookHtml(r); slot.dataset.state = r.state; } });
  };

  const evidence = (seriesId: string, member: string, p: Price): string => {
    const from = p.ids ? (cutFile?.items || []).filter(i => p.ids!.includes(i.id)) : opt.sold.filter(i => i.seriesId === seriesId && sameName(i.member, member));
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
      ${p.state === 'none' ? `<p class="ask-none">まだ売れた例がありません</p>${a.lookup ? '<div class="ask-look"></div>' : ''}`
        : `<p class="ask-yen">${p.state === 'listing' ? '<small>出品中</small>' : ''}${short(p)}</p><p class="ask-sub">${a.place ? `${esc(a.place)}。` : ''}${explain(p)}</p>`}
      ${a.listing ? linesHtml([{ label: '今の出品', price: a.listing }]) : ''}
      ${a.refs.length ? `<p class="ask-ref">売れた例のある物</p>${linesHtml(a.refs)}` : ''}
      ${evidence(a.seriesId, a.member, p)}
      <p class="ask-foot">${p.asOf || a.refs[0]?.price.asOf ? `${when(p.asOf || a.refs[0].price.asOf)}に取得` : ''}${link(t)}</p>`;
  };

  function go(): void {
    const q = input.value.trim();
    if (!q) { input.focus(); return; }
    input.blur();
    show(ask(q, context()));
  }
  host.querySelector('form')!.addEventListener('submit', e => { e.preventDefault(); go(); });
  // 初めの1回だけ、聞き方の例を出す
  box.innerHTML = `<div class="ask-choices is-hint">${EXAMPLES.map(x => `<button type="button" data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
  box.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach(b => b.addEventListener('click', () => { input.value = b.dataset.ask!; go(); }));
}

function lookHtml(r: LookupResult): string {
  const dots = '<i class="ask-dots" aria-hidden="true"><i></i><i></i><i></i></i>';
  const found = (p: NonNullable<LookupResult['sold']>, state: 'sold' | 'listing') => {
    const price: Price = { state, yen: p.median, low: p.low, high: p.high, n: p.n };
    return `<p class="ask-yen">${state === 'listing' ? '<small>出品中</small>' : ''}${yen(p.median)}</p><p class="ask-sub">${explain(price)}</p><p class="ask-foot">${r.checkedAt ? `${when(r.checkedAt)}に調べました` : ''}</p>`;
  };
  switch (r.state) {
    case 'waiting': return macAsleep(r)
      ? `<p class="ask-sub">Macが寝ているようです。起きたら調べて、ここに出します。急ぐ時は、下のリンクからメルカリで見られます。</p>`
      : `<p class="ask-wait">${dots}調べに行きます。長くて6分ほどです。</p>`;
    case 'running': return `<p class="ask-wait">${dots}メルカリを調べています。</p>`;
    case 'done': return r.sold ? found(r.sold, 'sold') : r.listing ? found(r.listing, 'listing') : '';
    case 'none': return `<p class="ask-sub">${r.checkedAt ? `${when(r.checkedAt)}に` : ''}メルカリも調べましたが、売れた物も出品もありませんでした。</p>`;
    case 'stopped': return '<p class="ask-sub">メルカリに断られたので、今日はもう調べません。下のリンクから見られます。</p>';
    case 'limit': return '<p class="ask-sub">今日調べられる回数を使い切りました。下のリンクから見られます。</p>';
    default: return '';
  }
}
