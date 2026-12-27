// ============================================
// seatBackup — 席番号をクラウドに残す画面
//
//   最初に聞く … この端末の席を見せて、残すかどうかを本人に決めてもらう
//   席番号のバックアップ … 何件残っているか、まだの席、ぶつかった席、残すかどうかの切り替え
//   ぶつかった席 … 2つの端末で違う席が入っていた時に、どちらを残すか選んでもらう
//   席の画面と公演の詳細には、残っているかどうかの短い印を出す
// ============================================

import { getLiveById, getMembers } from '../store.js';
import { showModal, showToast } from '../utils.js';
import { seatText } from '../seatMaps.js';
import {
  seatBackup, setSeatBackup, seatStates, seatConflicts, resolveSeat, seatBackupAsked, markSeatBackupAsked,
  SEATS_EVENT, type Seat, type SeatConflict, type SeatState,
} from '../seats.js';
import { seatSlot } from '../showSlots.js';
import { shownSeats, openSeat, whenText, nick, color, esc, CHEVRON, type ShownSeat } from './seat.js';

const cloudIcon = (mark: string) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 19a5 5 0 0 1-.8-9.94 6.2 6.2 0 0 1 11.9 1.02A4.5 4.5 0 0 1 17.5 19z"/>${mark}</svg>`;
const ICON: Record<SeatState, string> = {
  cloud: cloudIcon('<path d="m9.3 13.6 2 2 3.6-3.8"/>'),
  waiting: cloudIcon('<path d="M12 16.4v-5M9.9 13.3 12 11.2l2.1 2.1"/>'),
  device: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2.8" width="10" height="18.4" rx="2.6"/><path d="M11 18.2h2"/></svg>',
  conflict: cloudIcon('<path d="M12 11v2.6M12 16.2v.01"/>'),
};

const clock = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const who = (s: Seat) => getMembers().find(m => m.id === s.memberId);
/** 画面に出る席（消えた公演や人の物は数えない） */
const listed = (): ShownSeat[] => shownSeats()
  .filter(s => getLiveById(s.liveId) && who(s)).sort((a, b) => b.date.localeCompare(a.date));
const shownConflicts = (): SeatConflict[] => {
  const ids = new Set(listed().map(s => s.src));
  return seatConflicts().filter(c => ids.has(c.id));
};

const seatLine = (s: Seat, attr = '', small = '') => {
  const live = getLiveById(s.liveId), m = who(s);
  const inner = `<span class="seat-who-dot"></span><span><b>${esc(seatText(s.seat!))}</b><small>${esc(`${whenText(s, true)}　${live?.venue || live?.name || ''}　${nick(m)}`)}${small ? `<br>${small}` : ''}</small></span>`;
  return attr ? `<button type="button" class="seat-row" ${attr} style="--seat:${color(m)};">${inner}${CHEVRON}</button>`
    : `<div class="seat-row is-still" style="--seat:${color(m)};">${inner}</div>`;
};
const NOTES = `<p class="seat-note">機種変更をした時や別の端末では、同期の合言葉を入れると席が戻ります。</p>
  <p class="seat-note">合言葉を知っている人にも、残した席が見えます。</p>`;

// ---------- 最初に聞く ----------

/** 起動して同期が済んだ後に呼ぶ。この端末だけの席があり、まだ決めていない時に、一度だけ聞く */
export function askSeatBackup(): void {
  const b = seatBackup();
  if (!document.getElementById('modal-container')?.classList.contains('hidden')) return;
  if (b.ready && shownConflicts().length) showToast(`席が2つある公演が${shownConflicts().length}件あります。右上の雲から選べます`, 'info');
  if (!b.ready || b.choice || seatBackupAsked() || !own().length) return;
  markSeatBackupAsked();
  askSheet();
}

/** まだクラウドに無い、この端末の席 */
const own = () => { const state = seatStates(); return listed().filter(s => state(s.src) !== 'cloud'); };

function askSheet(): void {
  const list = own();
  showModal('席番号のバックアップ', `
    <div class="seat-view" id="seat-ask">
      <p class="seat-number">この端末の席${list.length}件を、クラウドに残しますか？</p>
      <p class="seat-note">今は、この端末だけに残っています。機種変更をすると消えることがあります。</p>
      <div class="seat-list">${list.slice(0, 2).map(s => seatLine(s)).join('')}</div>
      ${list.length > 2 ? `<p class="seat-note">ほか${list.length - 2}件</p>` : ''}
      ${NOTES}
      <div class="seat-acts">
        <button type="button" class="btn btn-secondary" id="seat-ask-off">この端末だけ</button>
        <button type="button" class="btn btn-primary" id="seat-ask-on">クラウドに残す</button>
      </div>
    </div>`);
  document.getElementById('seat-ask-on')!.addEventListener('click', () => { void setSeatBackup(true); showSeatBackup(); });
  document.getElementById('seat-ask-off')!.addEventListener('click', () => { void setSeatBackup(false); showSeatBackup(); });
}

// ---------- 席番号のバックアップ ----------

function sheetHtml(): string {
  const b = seatBackup(), state = seatStates(), all = listed();
  const by = (k: SeatState) => all.filter(s => state(s.src) === k);
  const saved = by('cloud'), waiting = by('waiting'), device = by('device'), conflicts = shownConflicts();
  const on = b.choice === 'on';
  const head = !all.length ? '席はまだ入っていません'
    : !on ? (device.length ? `${device.length}件は、この端末だけです` : `${saved.length}件が、クラウドに残っています`)
    : waiting.length ? (b.failed ? `${waiting.length}件を、まだ送れていません` : `${waiting.length}件を送っています`)
    : `${saved.length}件が、クラウドに残っています`;
  const sub = b.failed ? 'クラウドにつながっていません。つながると自動で送ります。'
    : [on && waiting.length && saved.length ? `${saved.length}件は、もう残っています。` : '', !on && device.length && saved.length ? `クラウドには${saved.length}件あります。` : '', b.syncedAt ? `${clock(b.syncedAt)}に確かめました。` : ''].join('');
  return `
    <p class="seat-number">${head}</p>
    <p class="seat-note">${sub}</p>
    ${conflicts.length ? `<h4 class="seat-head">端末とクラウドで席が違います</h4><div class="seat-list">${conflicts.map(c => seatLine(c.mine, `data-conflict="${esc(c.id)}"`, `クラウドは ${esc(seatText(c.cloud.seat!))}`)).join('')}</div>` : ''}
    <div class="event-type-tabs seat-zoom" id="seat-choice">
      <button type="button" class="event-type-tab${on ? ' active' : ''}" data-on="1">クラウドに残す</button>
      <button type="button" class="event-type-tab${on ? '' : ' active'}" data-on="">この端末だけ</button>
    </div>
    ${NOTES}
    <p class="seat-note">「この端末だけ」にすると、これから入れる席を送りません。もうクラウドに残した席は、消えずに残ります。</p>
    ${waiting.length ? `<h4 class="seat-head">まだ送れていない席</h4><div class="seat-list">${waiting.map(s => seatLine(s, `data-open="${esc(s.id)}"`)).join('')}</div>` : ''}
    ${device.length ? `<h4 class="seat-head">この端末だけの席</h4><div class="seat-list">${device.map(s => seatLine(s, `data-open="${esc(s.id)}"`)).join('')}</div>` : ''}
    ${saved.length ? `<h4 class="seat-head">クラウドにある席</h4><div class="seat-list">${saved.map(s => seatLine(s, `data-open="${esc(s.id)}"`)).join('')}</div>` : ''}`;
}

export function showSeatBackup(): void {
  showModal('席番号のバックアップ', `<div class="seat-view" id="seat-backup">${sheetHtml()}</div>`, { detent: 'large' });
  bindSheet(document.getElementById('seat-backup')!);
}

function bindSheet(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('#seat-choice [data-on]').forEach(b => b.addEventListener('click', () => {
    const on = !!b.dataset.on;
    if (on !== (seatBackup().choice === 'on')) void setSeatBackup(on);
  }));
  root.querySelectorAll<HTMLElement>('[data-conflict]').forEach(b => b.addEventListener('click', () => showSeatConflict(b.dataset.conflict!)));
  root.querySelectorAll<HTMLElement>('[data-open]').forEach(b => b.addEventListener('click', () => {
    const s = listed().find(x => x.id === b.dataset.open);
    if (s) openSeat({ liveId: s.liveId, date: s.date, ...(s.slot ? { slot: s.slot } : {}) }, s.memberId);
  }));
}

// ---------- どちらを残すか ----------

export function showSeatConflict(id: string, then: () => void = showSeatBackup): void {
  const c = seatConflicts().find(x => x.id === id);
  if (!c) { then(); return; }
  const live = getLiveById(c.mine.liveId), m = who(c.mine);
  const card = (keep: 'mine' | 'cloud', title: string, s: Seat) => `<button type="button" class="seat-keep" data-keep="${keep}">
      <small>${title}</small><b>${esc(seatText(s.seat!))}</b><small>${clock(s.updatedAt)}に入れた席</small></button>`;
  showModal('どちらの席を残しますか', `
    <div class="seat-view" id="seat-conflict" style="--seat:${color(m)};">
      <p class="seat-sub">${esc(whenText({ ...c.mine, slot: seatSlot(c.mine.id) }, true))}　${esc(live?.venue || live?.name)}</p>
      <p class="seat-who"><i></i>${esc(nick(m))}<span>${esc(live?.name)}</span></p>
      <div class="seat-keeps">${card('mine', 'この端末の席', c.mine)}${card('cloud', 'クラウドの席（ほかの端末で入れた席）', c.cloud)}</div>
      <p class="seat-note">選んだ席が、どの端末にも出ます。選ばなかった方は消えます。</p>
    </div>`);
  document.querySelectorAll<HTMLElement>('#seat-conflict [data-keep]').forEach(b => b.addEventListener('click', () => {
    void resolveSeat(id, b.dataset.keep as 'mine' | 'cloud');
    showToast('席を1つに決めました', 'success');
    then();
  }));
}

// ---------- ほかの画面に出す印 ----------

/** 席を見る画面の、残っているかどうかの行。押すと、バックアップの画面か、どちらを残すかの画面へ */
export function seatStateHtml(src: string): string {
  const b = seatBackup();
  if (!b.ready) return '<p class="seat-note">この端末だけに残っています。</p>';
  const state = seatStates()(src);
  const [title, sub] = {
    cloud: ['クラウドに残っています', ''],
    waiting: b.failed ? ['まだクラウドに送れていません', 'つながると自動で送ります'] : ['クラウドに送っています', ''],
    device: ['この端末だけに残っています', 'クラウドに残す'],
    conflict: ['ほかの端末では、違う席が入っています', 'どちらを残すか選ぶ'],
  }[state];
  return `<button type="button" class="seat-row is-${state}"><span class="seat-row-icon">${ICON[state]}</span><span>${title}${sub ? `<small>${sub}</small>` : ''}</span>${CHEVRON}</button>`;
}

export function bindSeatState(box: HTMLElement, src: string, back: () => void): void {
  const draw = () => {
    const html = seatStateHtml(src);
    if (box.dataset.html === html) return;
    box.dataset.html = html;
    box.innerHTML = html;
    box.querySelector('button')?.addEventListener('click', () => {
      if (seatStates()(src) === 'conflict') showSeatConflict(src, back); else showSeatBackup();
    });
  };
  draw();
  live(box, draw);
}

/** 公演の詳細の行に出す小さい印。残っている物と、これから送る物、選ぶ物だけ */
export function seatMark(src: string): string {
  const state = seatStates()(src);
  if (!seatBackup().ready || state === 'device') return '';
  const word = { cloud: 'クラウドに残っています', waiting: 'まだクラウドに送れていません', conflict: '席が2つあります' }[state];
  return `<span class="seat-cloud is-${state}" role="img" aria-label="${word}">${ICON[state]}</span>`;
}

/** 右上の雲の画面に置く入口 */
export function seatBackupEntry(): string {
  const b = seatBackup();
  if (!b.ready) return '';
  const all = listed(), state = seatStates(), n = all.filter(s => state(s.src) === 'cloud').length, c = shownConflicts().length;
  const text = c ? `席が2つある公演が${c}件` : b.choice !== 'on' ? 'この端末だけに残っています' : n === all.length ? `${n}件が、クラウドに残っています` : `${all.length - n}件を、まだ送れていません`;
  return `<button type="button" class="seat-row seat-entry" id="seat-backup-open"><span class="seat-row-icon">${ICON[c ? 'conflict' : b.choice !== 'on' ? 'device' : n === all.length ? 'cloud' : 'waiting']}</span><span><b>席番号のバックアップ</b><small>${text}</small></span>${CHEVRON}</button>`;
}

/** 出ている間だけ、席が変わるたびに描き直す */
function live(el: HTMLElement, draw: () => void): void {
  const on = () => { if (el.isConnected) draw(); else window.removeEventListener(SEATS_EVENT, on); };
  window.addEventListener(SEATS_EVENT, on);
}
window.addEventListener(SEATS_EVENT, () => {
  const root = document.getElementById('seat-backup');
  if (root) { root.innerHTML = sheetHtml(); bindSheet(root); }
  document.querySelectorAll<HTMLElement>('[data-seat-mark]').forEach(el => { el.innerHTML = seatMark(el.dataset.seatMark!); });
});
