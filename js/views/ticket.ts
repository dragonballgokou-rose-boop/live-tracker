// ============================================
// ticket — チケットの日時（先行の申込・当落・入金、一般発売とリセールの開始）
//   TOP の一覧、公演の詳細の行、見る・入れる画面、知らせ方の設定
// ============================================
import { getLiveById, getLives, getMembers, getOfficialLink, shownLiveId } from '../store.js';
import { showModal, showConfirm, showToast, shortLiveName } from '../utils.js';
import { glassPickHtml, bindGlassPick, type Pick } from '../components/GlassMenu.js';
import {
  getTickets, getTicket, saveTicket, newTicketId, markTicket, markOf as markBy, removeTickets, getTicketPrefs, saveTicketPrefs,
  syncTickets, ticketCloud, TICKETS_CHANGED,
} from '../tickets.js';
import {
  KEYS, KIND_NAME, WHEN, keyName, isLive, reminders, message, nextDate, timeOf, dateText, dayText, leftText, jst,
  type DateKey, type Group, type Mark, type Ticket, type TicketKind, type When,
} from '../ticketTimes.js';
import { ROUND_KINDS, applyKinds, decide, importOfficialTickets, isAuto, officialDiff, officialOf, toCheck } from '../officialTickets.js';
import { currentEndpoint, ensurePush, sendTestPush } from '../push.js';
import type { Live } from '../types.js';

const esc = (s?: string | null) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const svg = (d: string, n = 18) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TICKET = '<path d="M3 9.5V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2.5a2.5 2.5 0 0 0 0 5V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2.5a2.5 2.5 0 0 0 0-5z"/><path d="M14 5v2.5M14 10.8v2.4M14 16.5V19"/>';
const BELL = '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>';
/** 公式の案内から自動で入れた印 */
const AUTO = '<path d="M20 11a8 8 0 0 0-14.3-4M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4M20 20v-4h-4"/>';
const EYE = '<path d="M12 8.5v4.5M12 16.2v.1"/><circle cx="12" cy="12" r="9"/>';
const CHEVRON = '<svg width="8" height="14" viewBox="0 0 8 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 1.5 7 7l-5.5 5.5"/></svg>';

/** この端末でチケットの通知がオンか。null は確かめている間 */
let pushOn: boolean | null = null;

const me = () => getTicketPrefs().member;
const nameOf = (id: string) => { const m = getMembers().find(x => x.id === id); return m?.nickname || m?.name || ''; };
const markOf = (t: Ticket): Mark | null => markBy(t, me());
const isTour = (l?: Live | null) => l?.eventType === 'tour';
const roundName = (t: Ticket) => t.name || KIND_NAME[t.kind];
const liveName = (l: Live) => shortLiveName(l.name, l.artist);

const MARKS: Record<Mark, string> = { applied: '申込済み', won: '当選', lost: '落選', paid: '入金済み', skip: '見送り' };
const markText = (t: Ticket, m: Mark) => (m === 'won' && t.kind !== 'lottery' ? '買えた' : MARKS[m]);
/** 通知が届かない間は、その理由を必ず出す。届く時は空 */
function notYet(): string {
  switch (ticketCloud()) {
    case 'missing': return '通知を送る設定がまだ済んでいません。日時は残せますが、通知はまだ届きません。';
    case 'stopped': return '通知を送る仕組みが動いていません。今は通知が届きません。';
    case 'off': return 'クラウドにつながっていません。合言葉を入れて同期できると、通知が届くようになります。';
    default: return pushOn === false ? 'この端末の通知はオフです。「知らせ方」でオンにすると届きます。' : '';
  }
}
const notYetHtml = () => { const s = notYet(); return s ? `<p class="ticket-warn">${s}</p>` : ''; };

const over = (l?: Live | null) => !!l && (l.dateEnd || l.dateStart || '9999').slice(0, 10) < jst(Date.now()).d;

/** 先行の受付が、まだ始まっていない時の始まり */
const opens = (t: Ticket) => { const f = isAuto(t) ? officialOf(t.id)?.from : undefined; return f && timeOf(f) > Date.now() ? f : null; };

/** 当落が出ているのに、まだ結果を付けていない */
const awaiting = (t: Ticket) => {
  const r = t.dates.result, m = markOf(t);
  return t.kind === 'lottery' && !!r && m === 'applied' && timeOf(r) <= Date.now();
};

// ---------- 行 ----------

function rowHtml(t: Ticket, showLive: boolean): string {
  const now = Date.now(), m = markOf(t), ask = awaiting(t), n = ask ? null : nextDate(t, m, now), live = getLiveById(shownLiveId(t.liveId));
  const soon = !!n && n.at - now < 86_400_000;
  const head = n ? `${keyName(t.kind, n.key)}` : ask ? '当落は出ましたか？' : m ? markText(t, m) : '受付は終わりました';
  const where = live && showLive ? liveName(live) : isTour(live) ? 'ツアー全体' : '';
  const side = n ? leftText(n.date, now) : '', from = !m && n?.key === 'close' ? opens(t) : null;
  return `<button type="button" class="seat-row ticket-row${soon || ask ? ' is-soon' : ''}${n || ask ? '' : ' is-done'}" data-ticket="${esc(t.id)}">
    <span class="seat-row-icon">${svg(TICKET)}</span>
    <span><b>${esc(head)}${n ? `<em>${esc(dateText(n.date))}</em>` : ''}</b><small>${esc([roundName(t), where].filter(Boolean).join('　'))}${m && n ? `　${esc(markText(t, m))}` : ''}${from ? `　${esc(dateText(from))}から受付` : ''}${isAuto(t) ? `<em class="ticket-auto">${svg(AUTO, 12)}自動</em>` : ''}</small></span>
    ${side ? `<i class="ticket-left">${esc(side)}</i>` : ''}${CHEVRON}</button>`;
}

/** 次の日時が近い順。やることが残っていない物は後ろ */
function sorted(list: Ticket[]): Ticket[] {
  const now = Date.now();
  const key = (t: Ticket) => (awaiting(t) ? 0 : nextDate(t, markOf(t), now)?.at ?? Infinity);
  return [...list].sort((a, b) => { const x = key(a), y = key(b); return x === y ? b.updatedAt.localeCompare(a.updatedAt) : x < y ? -1 : 1; });
}
const waiting = (t: Ticket) => awaiting(t) || !!nextDate(t, markOf(t), Date.now());

function bindRows(root: ParentNode, back?: string): void {
  root.querySelectorAll<HTMLElement>('[data-ticket]').forEach(b => b.addEventListener('click', () => openTicket(b.dataset.ticket!, back)));
}

// ---------- 公式の日時を確かめる ----------

const KEY_ORDER: DateKey[] = ['close', 'result', 'start', 'pay'];
const datesText = (kind: TicketKind, d: Ticket['dates']) => KEY_ORDER.filter(k => d[k]).map(k => `${keyName(kind, k)} ${dateText(d[k]!)}`).join('、');

/** おかしい所があって、勝手には入れなかった受付 */
const checkRowsHtml = (liveIds?: Set<string>) => toCheck().filter(x => !liveIds || liveIds.has(x.live.id)).map(({ round: r, live }) =>
  `<button type="button" class="seat-row ticket-row is-soon" data-check="${esc(r.id)}"><span class="seat-row-icon">${svg(EYE)}</span><span><b>日時を確かめてください</b><small>${esc(r.name)}　${esc(liveName(live))}</small></span>${CHEVRON}</button>`).join('');
const bindChecks = (root: ParentNode, back?: string) => root.querySelectorAll<HTMLElement>('[data-check]').forEach(b => b.addEventListener('click', () => openCheck(b.dataset.check!, back)));

const sourceLink = (url: string) => (/^https:\/\/(www\.nogizaka46|sakurazaka46)\.com\//.test(url)
  ? `<a class="btn btn-secondary ticket-link" href="${esc(url)}" target="_blank" rel="noopener">公式の案内を開く</a>` : '');

export function openCheck(id: string, back?: string): void {
  const x = toCheck().find(c => c.round.id === id);
  if (!x) return;
  const { round: r, live } = x;
  showModal('日時を確かめる', `<div class="ticket-view">
    <p class="seat-sub">${esc(liveName(live))}</p>
    <p class="seat-number">${esc(r.name)}</p>
    <p class="ticket-warn">${esc(r.check)}。自動では入れていません。</p>
    <ul class="ticket-dates">${KEYS[r.kind].filter(k => r.dates[k]).map(k => `<li><span>${keyName(r.kind, k)}</span><b>${esc(dateText(r.dates[k]!))}</b><i></i></li>`).join('')}</ul>
    <h4 class="seat-head">公式の案内</h4>
    <p class="ticket-quote">${esc(r.quote)}</p>
    <div class="seat-acts">${sourceLink(r.url)}</div>
    <div class="seat-acts ticket-acts"><button type="button" class="btn btn-primary" id="check-use">この日時で入れる</button><button type="button" class="btn btn-secondary" id="check-edit">直して入れる</button><button type="button" class="btn btn-secondary" id="check-no">入れない</button></div>
  </div>`, { detent: 'large' });
  const root = document.querySelector<HTMLElement>('.ticket-view')!;
  root.querySelector('#check-use')!.addEventListener('click', () => { decide(id, true); showToast('チケットの日時を入れました', 'success'); openTicket(id, back); });
  root.querySelector('#check-edit')!.addEventListener('click', () => { decide(id, true); editTicket(getTicket(id), back ?? live.id); });
  root.querySelector('#check-no')!.addEventListener('click', () => { decide(id, false); showToast('入れないでおきます', 'info'); toDetails(back ?? live.id); });
}

/** 公式の日時を読んで入れる。新しく入った時だけ、一言出す */
export async function refreshOfficialTickets(force = false): Promise<void> {
  const n = await importOfficialTickets(force);
  if (n) showToast(`公式の案内から、受付の日時を${n}件入れました`, 'success');
}

// ---------- TOP ----------

async function checkPush(): Promise<void> {
  const on = getTicketPrefs().on && !!(await currentEndpoint().catch(() => null));
  if (on !== pushOn) { pushOn = on; drawTop(); }
}

export const ticketSectionHtml = (): string => '<div id="ticket-top"></div>';

function drawTop(): void {
  const box = document.getElementById('ticket-top');
  if (!box) return;
  const list = sorted(getTickets().filter(waiting));
  const checks = checkRowsHtml();
  if (!list.length && !checks) { drawEmptyTop(box); return; }
  box.innerHTML = `<div class="upcoming-section">
    <div class="section-header">
      <h2 class="section-title ticket-title">${svg(TICKET)}チケットの締切</h2>
      <button type="button" class="btn btn-secondary btn-sm" id="ticket-bell">${svg(BELL, 15)}知らせ方</button>
    </div>
    <div class="card ticket-card">
      ${checks}${list.slice(0, 3).map(t => rowHtml(t, true)).join('')}
      ${notYet() ? `<button type="button" class="seat-row is-add" id="ticket-off"><span class="seat-row-icon">${svg(BELL)}</span><span>${ticketCloud() === 'ok' || ticketCloud() === 'unknown' ? '通知がオフです。オンにする' : '通知はまだ届きません。わけを見る'}</span></button>` : ''}
      ${getTickets().length > 3 || list.length > 3 ? '<button type="button" class="seat-row is-add" id="ticket-all"><span class="seat-row-icon"></span><span>すべて見る</span></button>' : ''}
    </div></div>`;
  bindRows(box);
  bindChecks(box);
  box.querySelector('#ticket-bell')!.addEventListener('click', () => openTicketSettings());
  box.querySelector('#ticket-off')?.addEventListener('click', () => openTicketSettings());
  box.querySelector('#ticket-all')?.addEventListener('click', () => openAllTickets());
}
/** 締切が1つも無い時も、入れる所と知らせ方へ行けるようにする */
function drawEmptyTop(box: HTMLElement): void {
  box.innerHTML = `<div class="upcoming-section">
    <div class="section-header">
      <h2 class="section-title ticket-title">${svg(TICKET)}チケットの締切</h2>
      <button type="button" class="btn btn-secondary btn-sm" id="ticket-bell">${svg(BELL, 15)}知らせ方</button>
    </div>
    <div class="card ticket-card">
      <button type="button" class="seat-row" id="ticket-first"><span class="seat-row-icon">${svg(TICKET)}</span><span><b>申込や発売の日時を入れる</b><small>締切の前に、この端末へ知らせます</small></span>${CHEVRON}</button>
      ${getTickets().length ? '<button type="button" class="seat-row is-add" id="ticket-all"><span class="seat-row-icon"></span><span>済んだものを見る</span></button>' : ''}
    </div></div>`;
  box.querySelector('#ticket-bell')!.addEventListener('click', () => openTicketSettings());
  box.querySelector('#ticket-first')!.addEventListener('click', openTicketLives);
  box.querySelector('#ticket-all')?.addEventListener('click', () => openAllTickets());
}

/** どの公演の日時を入れるかを選ぶ。これからの公演を日付の近い順に出す */
function openTicketLives(): void {
  const day = (l: Live) => (l.dateStart || l.date || '').slice(0, 10);
  const list = getLives().filter(l => day(l) && !over(l)).sort((a, b) => day(a).localeCompare(day(b)) || Number(isTour(b)) - Number(isTour(a)));
  const when = (l: Live) => { const a = day(l), z = (l.dateEnd || '').slice(0, 10); return z && z !== a ? `${dayText(a)}から${dayText(z)}` : dayText(a); };
  showModal('どの公演のチケットですか？', `<div class="ticket-view">
    ${list.length ? `<div class="seat-list">${list.map(l => `<button type="button" class="seat-row" data-live="${esc(l.id)}">
      <span class="seat-row-icon">${svg(TICKET)}</span><span><b>${esc(liveName(l))}</b><small>${esc([when(l), isTour(l) ? 'ツアー全体' : l.venue].filter(Boolean).join('　'))}</small></span>${CHEVRON}</button>`).join('')}</div>`
    : '<p class="seat-note">これからの公演がありません。ライブの画面で公演を足すと、日時を入れられます。</p>'}
  </div>`, { detent: 'large' });
  document.querySelectorAll<HTMLElement>('.ticket-view [data-live]').forEach(b => b.addEventListener('click', () => editTicket(null, b.dataset.live!)));
}

export function bindTicketSection(): void {
  drawTop();
  void checkPush();
  if (ticketCloud() === 'unknown') void syncTickets();
}
window.addEventListener(TICKETS_CHANGED, () => drawTop());

export function openAllTickets(): void {
  const all = sorted(getTickets()), on = all.filter(waiting), done = all.filter(t => !waiting(t)), checks = checkRowsHtml();
  showModal('チケットの締切', `<div class="ticket-view">
    ${checks ? `<div class="seat-list">${checks}</div>` : ''}
    ${on.length ? `<div class="seat-list">${on.map(t => rowHtml(t, true)).join('')}</div>` : '<p class="seat-note">これからの締切はありません。</p>'}
    ${done.length ? `<h4 class="seat-head">済んだもの</h4><div class="seat-list">${done.map(t => rowHtml(t, true)).join('')}</div>` : ''}
  </div>`);
  bindRows(document.querySelector('.ticket-view')!);
  bindChecks(document.querySelector('.ticket-view')!);
}

// ---------- 公演の詳細 ----------

export function ticketRowsHtml(live: Live): string {
  const kids = new Set(isTour(live) ? getLives().filter(l => l.parentId === live.id).map(l => l.id) : []);
  const list = sorted(getTickets().filter(t => { const id = shownLiveId(t.liveId); return id === live.id || id === live.parentId || kids.has(id); }));
  if (!list.length && over(live)) return '';
  return `<div class="ticket-box"><h4>チケット</h4><div class="seat-rows">
    ${checkRowsHtml(new Set([live.id, live.parentId ?? '', ...kids]))}${list.map(t => rowHtml(t, kids.has(shownLiveId(t.liveId)))).join('')}
    ${over(live) ? '' : `<button type="button" class="seat-row is-add" id="ticket-add"><span class="seat-row-icon">${svg(TICKET)}</span><span>${list.length ? 'ほかの受付を入れる' : '申込や発売の日時を入れる'}</span></button>`}
  </div></div>`;
}
export function bindTicketRows(liveId: string): void {
  const box = document.querySelector('.modal-body .ticket-box');
  if (!box) return;
  bindRows(box, liveId);
  bindChecks(box, liveId);
  box.querySelector('#ticket-add')?.addEventListener('click', () => editTicket(null, liveId));
}

// ---------- 見る ----------

const toDetails = (id: string) => window.showLiveDetailsModal(id);

export function openTicket(id: string, back?: string): void {
  const t = getTicket(id);
  if (!t) return;
  const live = getLiveById(shownLiveId(t.liveId)), now = Date.now(), m = markOf(t), n = nextDate(t, m, now);
  const rows = KEYS[t.kind].filter(k => t.dates[k]).map(k => {
    const x = t.dates[k]!, past = timeOf(x) <= now, idle = !isLive(t.kind, k, m), isNext = n?.key === k;
    return `<li class="${isNext ? 'is-next' : past || idle ? 'is-past' : ''}"><span>${keyName(t.kind, k)}</span><b>${esc(dateText(x))}</b><i>${isNext || !past && !idle ? esc(leftText(x, now)) : k === 'close' && m ? '申込済み' : k === 'pay' && m === 'paid' ? '入金済み' : past ? '過ぎました' : ''}</i></li>`;
  }).join('');

  const from = opens(t), src = isAuto(t) ? officialOf(t.id) : null, diff = src && officialDiff(t);
  const first = from ? `<li><span>受付の開始</span><b>${esc(dateText(from))}</b><i>${esc(leftText(from, now))}</i></li>` : '';

  const acts: [Mark, string][] = [];
  let ask = '';
  if (t.kind === 'lottery') {
    const out = !!t.dates.result && timeOf(t.dates.result) <= now;
    if (!m && !out && !(t.dates.close && timeOf(t.dates.close) <= now)) acts.push(...(from ? [] : [['applied', '申し込んだ']] as [Mark, string][]), ['skip', '見送る']);
    else if (!m && !out) { ask = '申し込んでありますか？'; acts.push(['applied', '申し込んだ'], ['skip', '見送った']); }
    else if (!m || m === 'applied') {
      if (out || !t.dates.result) { ask = '当落はどうでしたか？'; acts.push(['won', '当選した'], ['lost', '落選した']); }
      else ask = '発表の時刻に知らせます。';
    }
  } else if (!m) acts.push(['won', '買えた'], ['skip', '見送る']);
  if (m === 'won' && t.dates.pay) acts.push(['paid', '入金した']);

  const others = Object.entries(t.marks).filter(([k, v]) => v.s && k !== me() && nameOf(k)).map(([k, v]) => `${nameOf(k)} ${markText(t, v.s!)}`);
  const coming = reminders(t, m, getTicketPrefs().timing).filter(r => r.at > now);

  showModal('チケット', `<div class="ticket-view">
    <p class="seat-sub">${esc(live ? `${liveName(live)}${isTour(live) ? '（ツアー全体）' : ''}` : '')}</p>
    <p class="seat-number">${esc(roundName(t))}</p>
    ${m ? `<p class="ticket-state">${esc(markText(t, m))}<button type="button" id="ticket-undo">取り消す</button></p>` : ''}
    <ul class="ticket-dates">${first}${rows}</ul>
    ${m === 'won' && !t.dates.pay && t.kind === 'lottery' ? `<p class="ticket-ask">入金の締切は、当選のメールに書いてあります。入れておくと、前もって知らせます。</p><div class="seat-acts ticket-acts"><button type="button" class="btn btn-primary" id="ticket-pay">入金の締切を入れる</button></div>` : ''}
    ${ask ? `<p class="ticket-ask">${ask}</p>` : ''}
    ${acts.length ? `<div class="seat-acts ticket-acts">${acts.map(([k, text], i) => `<button type="button" class="btn ${i ? 'btn-secondary' : 'btn-primary'}" data-mark="${k}">${text}</button>`).join('')}</div>` : ''}
    <h4 class="seat-head">これから届く通知</h4>
    ${coming.length ? `<ul class="ticket-coming">${coming.map(r => { const a = jst(r.at); return `<li>${svg(BELL, 15)}<b>${dayText(a.d)} ${a.t.replace(/^0/, '')}</b><span>${esc(message(t, r, '').title)}</span></li>`; }).join('')}</ul>` : '<p class="seat-note">この受付で知らせることは、もうありません。</p>'}
    ${coming.length ? notYetHtml() : ''}
    ${src ? `<h4 class="seat-head">公式の案内</h4>
      ${diff ? `<p class="ticket-warn">今の公式の案内は、${esc(datesText(t.kind, diff))}です。</p>` : ''}
      <p class="ticket-quote">${esc(src.quote)}</p>
      <p class="seat-note">${src.was?.length ? `${dayText(jst(Date.parse(src.at)).d)}に、日時が変わったのを見つけて直しました。` : '公式の案内から自動で入れました。'}${t.kind === 'lottery' && !t.dates.result ? '当落の発表日は、まだ案内にありません。' : ''}</p>
      <div class="seat-acts">${sourceLink(src.url)}${diff ? '<button type="button" class="btn btn-secondary" id="ticket-follow">公式の日時に合わせる</button>' : ''}</div>` : ''}
    ${others.length ? `<p class="seat-note">ほかの人：${esc(others.join('、'))}</p>` : ''}
    <div class="seat-acts ticket-foot">
      <button type="button" class="btn btn-secondary" id="ticket-edit">直す</button>
      <button type="button" class="btn btn-secondary" id="ticket-how">知らせ方</button>
      <button type="button" class="btn btn-secondary" id="ticket-back">公演の詳細</button>
      <button type="button" class="btn btn-danger" id="ticket-delete">消す</button>
    </div></div>`, { detent: 'large' });

  const root = document.querySelector<HTMLElement>('.ticket-view')!;
  const set = (k: Mark | null) => {
    if (!me()) { openTicketSettings(() => openTicket(id, back), 'だれの端末かを選ぶと、申込や当落を付けられます。'); return; }
    markTicket(id, me(), k);
    openTicket(id, back);
  };
  root.querySelectorAll<HTMLElement>('[data-mark]').forEach(b => b.addEventListener('click', () => set(b.dataset.mark as Mark)));
  root.querySelector('#ticket-undo')?.addEventListener('click', () => set(m === 'paid' ? 'won' : (m === 'won' || m === 'lost') && t.kind === 'lottery' ? 'applied' : null));
  root.querySelector('#ticket-pay')?.addEventListener('click', () => { editTicket(t, back ?? t.liveId); document.querySelector('[data-key="pay"][data-part="d"]')?.closest('.ticket-when')?.scrollIntoView({ block: 'center' }); });
  root.querySelector('#ticket-follow')?.addEventListener('click', () => { saveTicket({ ...t, dates: { ...diff, ...(t.dates.pay ? { pay: t.dates.pay } : {}) } }); openTicket(id, back); });
  root.querySelector('#ticket-edit')!.addEventListener('click', () => editTicket(t, back ?? t.liveId));
  root.querySelector('#ticket-how')!.addEventListener('click', () => openTicketSettings(() => openTicket(id, back)));
  root.querySelector('#ticket-back')!.addEventListener('click', () => toDetails(back ?? shownLiveId(t.liveId)));
  root.querySelector('#ticket-delete')!.addEventListener('click', () => showConfirm('チケットの日時を消す', `${esc(roundName(t))}の日時を消しますか？通知も届かなくなります。`, () => {
    removeTickets(x => x.id === id);
    showToast('チケットの日時を消しました', 'info');
    if (live) setTimeout(() => toDetails(back ?? live.id), 0);
  }, '消す'));
}

// ---------- 入れる ----------

const NAME_HINT: Record<TicketKind, string> = { lottery: '例：モバイル会員先行', sale: '例：一般発売', resale: '例：公式リセール' };

export function editTicket(old: Ticket | null, from: string): void {
  const here = getLiveById(shownLiveId(from)), tour = here?.parentId ? getLiveById(here.parentId) : null;
  if (!here) return;
  const t: Ticket = old ? { ...old, dates: { ...old.dates } } : { id: newTicketId(), liveId: here.id, kind: 'lottery', name: '', dates: {}, marks: {}, updatedAt: '' };

  showModal(old ? 'チケットの日時を直す' : 'チケットの日時', `<form class="ticket-view" id="ticket-form" autocomplete="off">
    <p class="seat-sub">${esc(liveName(here))}</p>
    <div class="event-type-tabs" id="ticket-kind">${(Object.keys(KIND_NAME) as TicketKind[]).map(k => `<button type="button" class="event-type-tab${k === t.kind ? ' active' : ''}" data-kind="${k}">${KIND_NAME[k]}</button>`).join('')}</div>
    <div id="ticket-where"></div>
    <div class="form-group"><label class="form-label" for="ticket-name">受付の名前（なくてもかまいません）</label><input class="form-input" id="ticket-name" maxlength="40" enterkeyhint="done" value="${esc(t.name)}" /></div>
    <div id="ticket-when"></div>
    <p class="seat-note">分かっている所だけで保存できます。時刻を空けると、その日の朝9時に知らせます。</p>
    <p class="seat-note">通知を送るために、日時はクラウドに残します。同期の合言葉を知っている人にも見えます。</p>
    <div id="ticket-preview" aria-live="polite"></div>
    <div class="form-actions"><button type="submit" class="btn btn-primary">保存</button></div>
  </form>`, { detent: 'large' });

  const form = document.getElementById('ticket-form') as HTMLFormElement;
  const $ = <T extends HTMLElement>(id: string) => form.querySelector<T>(`#${id}`)!;
  const changed = () => form.dispatchEvent(new CustomEvent('glass-change', { bubbles: true }));

  const preview = () => {
    const mark = markOf(t), now = Date.now(), list = reminders(t, mark, getTicketPrefs().timing).filter(r => r.at > now);
    const has = KEYS[t.kind].map(k => t.dates[k]).filter(x => x?.d), order = has.map(x => timeOf(x!));
    const warn = order.some((x, i) => i > 0 && x < order[i - 1]!) ? '日時の順番が前後しています。' : has.length && order.every(x => x <= now) ? 'どれも過ぎた日時です。' : '';
    $('ticket-preview').innerHTML = `${warn ? `<p class="ticket-warn">${warn}</p>` : ''}${list.length ? `<h4 class="seat-head">届く通知</h4>${notYetHtml()}<ul class="ticket-coming">${list.map(r => { const a = jst(r.at); return `<li>${svg(BELL, 15)}<b>${dayText(a.d)} ${a.t.replace(/^0/, '')}</b><span>${esc(message(t, r, '').title)}</span></li>`; }).join('')}</ul>` : ''}`;
  };
  const drawWhen = () => {
    $<HTMLInputElement>('ticket-name').placeholder = NAME_HINT[t.kind];
    $('ticket-when').innerHTML = KEYS[t.kind].map(k => `<div class="ticket-when" role="group" aria-label="${keyName(t.kind, k)}"><h4>${keyName(t.kind, k)}</h4>
      <label><span>日付</span><input type="date" class="form-input" data-key="${k}" data-part="d" value="${esc(t.dates[k]?.d)}" /></label>
      <label><span>時刻</span><input type="time" class="form-input" data-key="${k}" data-part="t" value="${esc(t.dates[k]?.t)}" /></label></div>`).join('');
    preview();
  };
  $('ticket-when').addEventListener('input', () => {
    for (const k of KEYS[t.kind]) {
      const v = (p: string) => form.querySelector<HTMLInputElement>(`[data-key="${k}"][data-part="${p}"]`)!.value;
      if (v('d')) t.dates[k] = v('t') ? { d: v('d'), t: v('t').slice(0, 5) } : { d: v('d') }; else delete t.dates[k];
    }
    preview();
  });
  form.querySelectorAll<HTMLElement>('[data-kind]').forEach(b => b.addEventListener('click', () => {
    t.kind = b.dataset.kind as TicketKind;
    form.querySelectorAll('[data-kind]').forEach(x => x.classList.toggle('active', x === b));
    changed();
    drawWhen();
  }));
  // ツアーの公演では、この公演だけか、ツアー全体の受付かを選べる
  const drawWhere = () => {
    if (!tour) return;
    const all = shownLiveId(t.liveId) === tour.id;
    const p: Pick = {
      id: 'ticket-pick-where', label: 'どの公演の受付', allLabel: 'この公演だけ', selected: all ? ['tour'] : [],
      options: [{ value: 'tour', label: 'ツアー全体', sub: liveName(tour) }],
      onChange: ([v]) => { t.liveId = v ? tour.id : here.id; changed(); drawWhere(); },
    };
    $('ticket-where').innerHTML = `<div class="glass-picks">${glassPickHtml(p)}</div>`;
    bindGlassPick(p);
  };
  drawWhere();
  drawWhen();

  form.addEventListener('submit', e => {
    e.preventDefault();
    t.name = $<HTMLInputElement>('ticket-name').value.trim();
    // 種類を変えた時に、前の種類の日時を残さない
    t.dates = Object.fromEntries(KEYS[t.kind].flatMap(k => (t.dates[k] ? [[k, t.dates[k]]] : [])));
    if (!Object.keys(t.dates).length) {
      const lone = form.querySelector<HTMLInputElement>('[data-part="t"]');
      showToast(lone?.value ? '日付も入れてください' : '日付を1つ入れてください', 'error');
      return;
    }
    if (old && old.kind !== t.kind) t.marks = {};
    saveTicket(t);
    showToast('チケットの日時を保存しました', 'success');
    openTicket(t.id, from);
  });
}

// ---------- 知らせ方 ----------

const TIMING: [Group, string, When[]][] = [
  ['limit', '申込と入金の締切', ['d3', 'd1', 'h3', 'h1']],
  ['result', '当落の発表', ['d1', 'h1', 'now']],
  ['start', '発売とリセールの開始', ['d1', 'h1', 'm10', 'now']],
];

export function openTicketSettings(done?: () => void, lead = ''): void {
  showModal('チケットの知らせ方', `<div class="ticket-view ticket-settings">
    ${lead ? `<p class="ticket-ask">${lead}</p>` : ''}
    <div id="ticket-why" aria-live="polite"></div>
    <div class="push-pref-list"><label class="push-pref-row"><span class="push-pref-label"><span class="push-pref-title">チケットの通知</span><span class="push-pref-desc">この端末に知らせます</span></span>
      <span class="glass-switch"><input type="checkbox" id="ticket-push" /><i></i></span></label></div>
    <p class="ticket-warn" id="ticket-trouble" role="alert" hidden></p>
    <div id="ticket-timing"></div>
    <h4 class="seat-head">公式の案内から入れる</h4>
    <div class="push-pref-list"><label class="push-pref-row"><span class="push-pref-label"><span class="push-pref-title">日時を自動で入れる</span><span class="push-pref-desc">乃木坂46と櫻坂46の公式サイトから</span></span>
      <span class="glass-switch"><input type="checkbox" id="ticket-auto" /><i></i></span></label></div>
    <div id="ticket-kinds"></div>
    <p class="seat-note">入金の締切は公式サイトに出ないので、当選した時に入れてください。</p>
    <p class="seat-note">申し込んだ後の締切や、落選した後の入金のように、済んだことは知らせません。</p>
    <p class="seat-note">設定した時刻から5分ほどで届く見込みです。電源が切れている時や圏外では、つながってから届きます。集中モードでは表示されないことがあります。</p>
    <div class="seat-acts"><button type="button" class="btn btn-secondary" id="ticket-test">ためしに1通送る</button>${done ? '<button type="button" class="btn btn-secondary" id="ticket-done">戻る</button>' : ''}</div>
  </div>`, { detent: 'large' });
  const root = document.querySelector<HTMLElement>('.ticket-settings')!, sw = root.querySelector<HTMLInputElement>('#ticket-push')!;
  const why = () => {
    const c = ticketCloud(), box = root.querySelector('#ticket-why')!;
    box.innerHTML = c === 'ok' || c === 'unknown' ? '' : notYetHtml();
  };
  why();
  void syncTickets().then(() => { if (root.isConnected) why(); });

  const draw = () => {
    if (!root.isConnected) return;
    const p = getTicketPrefs();
    const list: Pick[] = [{
      id: 'ticket-pick-me', label: 'この端末を使う人', allLabel: '選んでください', selected: p.member ? [p.member] : [],
      options: getMembers().map(m => ({ value: m.id, label: m.nickname || m.name, color: /^#[0-9a-f]{3,8}$/i.test(m.color || '') ? m.color! : '#a78bfa' })),
      onChange: ([v]) => { saveTicketPrefs({ member: v ?? '' }); applyKinds(); draw(); },
    }, ...TIMING.map(([g, label, opts]): Pick => ({
      id: `ticket-pick-${g}`, label, allLabel: '知らせない', multi: true, selected: p.timing[g],
      options: opts.map(w => ({ value: w, label: WHEN[w] })),
      onChange: v => {
        saveTicketPrefs({ timing: { ...getTicketPrefs().timing, [g]: opts.filter(w => v.includes(w)) } });
        const el = root.querySelector(`#ticket-pick-${g} .glass-pick-value`);
        const names = opts.filter(w => v.includes(w)).map(w => WHEN[w]);
        if (el) el.textContent = names.length > 2 ? `${names[0]} ほか${names.length - 1}` : names.join('、') || '知らせない';
      },
    }))];
    root.querySelector('#ticket-timing')!.innerHTML = `<div class="glass-picks ticket-picks">${list.map(glassPickHtml).join('')}</div>`;
    list.forEach(bindGlassPick);
    // 自分が応募しない受付は、選ばなければ出なくなり、通知も来ない（ほかの人の画面には残る）
    const kinds: Pick = {
      id: 'ticket-pick-kinds', label: '入れる受付', allLabel: 'すべて', multi: true, selected: p.kinds,
      options: ROUND_KINDS.map(([value, label]) => ({ value, label })),
      onChange: v => { saveTicketPrefs({ kinds: v }); applyKinds(); const el = root.querySelector('#ticket-pick-kinds .glass-pick-value'), names = ROUND_KINDS.filter(([k]) => v.includes(k)).map(([, l]) => l); if (el) el.textContent = names.length > 2 ? `${names[0]} ほか${names.length - 1}` : names.join('、') || 'すべて'; },
    };
    root.querySelector('#ticket-kinds')!.innerHTML = p.auto ? `<div class="glass-picks ticket-picks">${glassPickHtml(kinds)}</div>` : '';
    if (p.auto) bindGlassPick(kinds);
  };
  draw();
  const auto = root.querySelector<HTMLInputElement>('#ticket-auto')!;
  auto.checked = getTicketPrefs().auto;
  auto.addEventListener('change', () => {
    saveTicketPrefs({ auto: auto.checked });
    draw();
    if (auto.checked) void refreshOfficialTickets(true);
    else showToast('これからは自動で入れません。入っている日時は残ります', 'info');
  });
  void currentEndpoint().then(e => { pushOn = sw.checked = !!e && getTicketPrefs().on; why(); });
  const say = (text: string) => { const box = root.querySelector<HTMLElement>('#ticket-trouble')!; box.textContent = text; box.hidden = !text; };

  sw.addEventListener('change', async () => {
    const want = sw.checked, member = me();
    if (want && !member) { sw.checked = false; showToast('先に、この端末を使う人を選んでください', 'error'); return; }
    if (want) {
      const o = getOfficialLink(member);
      sw.disabled = true;
      say('登録しています…');
      const r = await ensurePush({ memberId: member, oshiCode: o?.officialCode ?? null, oshiGroup: o?.officialGroup ?? null });
      sw.disabled = false;
      say(r.ok ? '' : r.text);
      if (!r.ok) { sw.checked = false; showToast('通知をオンにできませんでした', 'error'); return; }
    }
    pushOn = want;
    saveTicketPrefs({ on: want });
    await syncTickets();
    if (root.isConnected) why();
    showToast(want ? (ticketCloud() === 'ok' ? 'チケットの通知をオンにしました' : 'オンにしました。設定が済むと届きます') : 'チケットの通知をオフにしました', 'success');
  });
  root.querySelector('#ticket-test')!.addEventListener('click', async () => {
    if (!sw.checked) { showToast('先に、チケットの通知をオンにしてください', 'error'); return; }
    await syncTickets();
    why();
    if (ticketCloud() !== 'ok') { showToast('通知を送る仕組みがまだ動いていません', 'error'); return; }
    const bad = await sendTestPush();
    say(bad);
    showToast(bad ? '送れませんでした' : '1分ほどで届きます', bad ? 'error' : 'info');
  });
  root.querySelector('#ticket-done')?.addEventListener('click', () => done!());
}

// ---------- 通知から開く ----------

/** 通知の行き先（#/?ticket=…）なら、その受付を開く */
export function openTicketFromHash(): void {
  const id = /[?&]ticket=([\w-]+)/.exec(location.hash)?.[1];
  if (!id) return;
  history.replaceState(null, '', '#/');
  if (getTicket(id)) openTicket(id); else if (getTickets().length) openAllTickets();
}
