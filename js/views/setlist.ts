// ============================================
// setlist — 公演のセトリ、聴いた曲と回数
//
//   公演の詳細の行 → セトリ（その人の何回目かも出す）→ 曲（聴いた公演の一覧）
//   トップの「聴いた曲」→ 曲ごとの回数
//   見つからない公演は「まだありません」と出し、貼り付けて入れられる
// ============================================

import { getLiveById, getLives, getMembers, getDayAttendanceStatus, buildAttendanceLookup } from '../store.js';
import { showModal, showConfirm, showToast, shortLiveName } from '../utils.js';
import { glassPickHtml, bindGlassPick, type Pick } from '../components/GlassMenu.js';
import { lastSeatMember } from '../seats.js';
import { esc, dayText, nick, color, CHEVRON } from './seat.js';
import {
  loadSetlists, setlistsReady, setlistsFor, canHaveSetlist, heardBy, songsOf, pickShows, pickedShows, todayStr,
  saveOwnSetlist, removeOwnSetlist, inFile, parseSetlist, setlistText,
  type SetShow, type SetItem, type Song, type Heard, type HeardShow, type Place as LivePlace,
} from '../setlists.js';
import type { Live, Member } from '../types.js';

/** back は「公演の詳細」で戻る先（ツアーから開いた時はツアー） */
interface Place { liveId: string; date: string; back?: string }

const TO_GOING = '集計表で「参戦確定」にすると入ります。';
const WHO_KEY = 'livetracker_setlist_member';
const icon = (body: string, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const LIST_ICON = icon('<path d="M3 6h11M3 11h11M3 16h6"/><path d="M17 17V7l4 2"/><circle cx="14.5" cy="17" r="2.5"/>');

const OUTLET: [RegExp, string][] = [
  [/www\.nogizaka46\.com/, '乃木坂46公式サイト'], [/natalie\.mu/, '音楽ナタリー'], [/thefirsttimes/, 'THE FIRST TIMES'], [/oricon/, 'ORICON NEWS'],
  [/mdpr/, 'モデルプレス'], [/billboard/, 'Billboard JAPAN'], [/realsound/, 'Real Sound'], [/barks/, 'BARKS'], [/pia\.jp/, 'ぴあ'], [/crank-in/, 'クランクイン！'],
  [/mynavi/, 'マイナビニュース'], [/spice\.eplus/, 'SPICE'], [/thetv/, 'WEBザテレビジョン'], [/ototoy/, 'OTOTOY'], [/books\.rakuten/, '楽天ブックス'],
  [/u-ff\.com/, '乃木坂46データ（u-ff）'], [/48pedia/, 'エケペディア'],
];
const outlet = (url: string) => OUTLET.find(([re]) => re.test(url))?.[1] ?? url.replace(/^https?:\/\/(?:www\.)?/, '').split('/')[0]!;
const sources = (s: SetShow) => {
  const seen = new Set<string>();
  return s.src.map(url => (/^https:\/\//.test(url) ? [outlet(url), url] : ['真夏の全国ツアー2026 セトリまとめ', './setlist-natsu-2026.html?app=1']) as [string, string])
    .filter(([n]) => !seen.has(n) && !!seen.add(n));
};
const honest = (s: SetShow): string => [
  s.kind === 'own' ? '自分で入れたセトリです。この端末だけに残ります。' : s.kind === 'fan' ? 'ファンのまとめサイトの情報です。公式や報道では確かめられていないので、違う所があるかもしれません。' : '',
  s.full === 'no' ? '一部の曲だけです。' : s.full === 'unknown' ? '曲の抜けや違いがあるかもしれません。' : '',
].filter(Boolean).join('');

// ---------- だれの回数か ----------

export function defaultWho(members: Member[], near?: Place): string {
  for (const id of [localStorage.getItem(WHO_KEY), lastSeatMember()]) if (id && members.some(m => m.id === id)) return id;
  const going = near ? members.filter(m => getDayAttendanceStatus(near.liveId, near.date, m.id) === 'going') : [];
  if (going.length === 1) return going[0]!.id;
  const n = new Map<string, number>();
  for (const [k, v] of buildAttendanceLookup()) if (v === 'going' && !k.includes('#')) { const id = k.slice(k.lastIndexOf('|') + 1); n.set(id, (n.get(id) ?? 0) + 1); }
  return [...members].sort((a, b) => (n.get(b.id) ?? 0) - (n.get(a.id) ?? 0))[0]?.id ?? '';
}

const whoPick = (members: Member[], who: string, redraw: (id: string) => void): Pick => ({
  id: 'set-pick-who', label: 'だれの回数', allLabel: '出さない', selected: who ? [who] : [],
  options: members.map(m => ({ value: m.id, label: nick(m), color: color(m) })),
  onChange: ([id]) => { if (id) localStorage.setItem(WHO_KEY, id); redraw(id ?? ''); },
});

/** 曲を見て戻った時に、一覧の見ていた所へ戻す */
const scroller = () => document.getElementById('modal-body')?.closest<HTMLElement>('.modal-scroll');
function keepPlace(open: () => void): () => void {
  const y = scroller()?.scrollTop ?? 0;
  return () => { open(); const el = scroller(); if (el) el.scrollTop = y; };
}

// ---------- 公演の詳細に出す行 ----------

export function setlistRowsHtml(liveId: string, date: string): string {
  const live = getLiveById(liveId);
  if (!live || date > todayStr() || (setlistsReady() && !canHaveSetlist(live) && !setlistsFor(live, date, getLives()).length)) return '';
  return `<div class="seat-rows set-rows" data-set-live="${esc(liveId)}" data-set-date="${esc(date)}">${setlistsReady() ? rowHtml(live, date) : ''}</div>`;
}

const counts = (s: SetShow) => {
  const n = songsOf(s).length, en = s.parts.filter(p => /encore/i.test(p.head ?? '')).flatMap(p => p.items).length;
  return `${n}曲${en ? `（アンコール${en}曲）` : ''}`;
};

function rowHtml(live: Live, date: string): string {
  const found = setlistsFor(live, date, getLives());
  if (!found.length && !canHaveSetlist(live)) return '';
  if (!found.length) return `<button type="button" class="seat-row is-add"><span class="seat-row-icon">${LIST_ICON}</span><span>セトリを入れる<small>この日のセトリはまだありません</small></span></button>`;
  return `<button type="button" class="seat-row"><span class="seat-row-icon">${LIST_ICON}</span><span><b>セトリ</b><small>${
    esc(found.length > 1 ? found.map(s => `${s.slot ?? ''}${songsOf(s).length}曲`).join('、') : counts(found[0]!))}</small></span>${CHEVRON}</button>`;
}

export function bindSetlistRows(back: string, root?: ParentNode): void {
  const boxes = [...(root ?? document).querySelectorAll<HTMLElement>(root ? '[data-set-live]' : '.modal-body [data-set-live]')];
  const bind = (b: HTMLElement) => b.querySelector('button')?.addEventListener('click', () => openSetlist({ liveId: b.dataset.setLive!, date: b.dataset.setDate!, back }));
  if (setlistsReady()) { boxes.forEach(bind); return; }
  void loadSetlists().then(ok => boxes.forEach(b => {
    const live = getLiveById(b.dataset.setLive!);
    if (!ok || !b.isConnected || !live) return;
    b.innerHTML = rowHtml(live, b.dataset.setDate!);
    bind(b);
  }));
}

// ---------- セトリを見る ----------

/** その公演で、それぞれの曲がその人の何回目か（同じ公演で2度なら、順に数える） */
function nthIn(heard: Heard, show: SetShow): number[] | null {
  const at = heard.shows.findIndex(h => h.show.id === show.id);
  if (at < 0) return null;
  const n = new Map<string, number>();
  for (const h of heard.shows.slice(0, at)) for (const s of songsOf(h.show)) n.set(s.key, (n.get(s.key) ?? 0) + 1);
  return songsOf(show).map(s => { const x = (n.get(s.key) ?? 0) + 1; n.set(s.key, x); return x; });
}

function listHtml(show: SetShow, heard: Heard | null, nth: number[] | null): string {
  const total = new Map(heard?.songs.map(s => [s.key, s.times.length]));
  let no = 0, i = 0;
  const mark = (s: Song) => {
    const n = nth ? nth[i] : total.get(s.key);
    i++;
    if (!heard || !n) return '';
    return nth ? (n === 1 ? '<em class="is-first">初めて</em>' : `<em>${n}回目</em>`) : `<em>${n}回</em>`;
  };
  const row = (s: Song, label: string) => `<li><button type="button" class="set-song" data-song="${esc(s.key)}"><i>${label}</i><span>${esc(s.title)}${s.ver ? `<small>${esc(s.ver)}</small>` : ''}</span>${mark(s)}</button></li>`;
  const item = (x: SetItem) => ('inst' in x ? `<li class="set-inst"><i></i><span>${esc(x.inst)}</span></li>`
    : 'medley' in x ? `<li class="set-medley"><i>${++no}</i><span>メドレー</span></li>${x.medley.map(s => row(s, '')).join('')}` : row(x, String(++no)));
  return show.parts.map(p => `${p.head ? `<h4 class="set-head">${esc(HEADS[p.head] ?? p.head)}</h4>` : ''}<ol class="set-list">${p.items.map(item).join('')}</ol>`).join('');
}
const HEADS: Record<string, string> = { ENCORE: 'アンコール', 'W ENCORE': 'ダブルアンコール', 'TRIPLE ENCORE': 'トリプルアンコール', 'AFTER配信': 'アフター配信' };

export function openSetlist(place: Place, showId?: string): void {
  if (!setlistsReady()) { void loadSetlists().then(ok => (ok ? openSetlist(place, showId) : showToast('セトリを読み込めませんでした', 'error'))); return; }
  const live = getLiveById(place.liveId);
  if (!live) return;
  const found = setlistsFor(live, place.date, getLives());
  if (!found.length) { editSetlist(place); return; }
  const members = getMembers();
  let who = defaultWho(members, place);
  let show = found.find(s => s.id === showId) ?? pickedShows(live, place.date, who, found)[0] ?? found[0]!;

  showModal('セトリ', `<div class="seat-view set-view is-filling">
      <p class="seat-sub">${esc(dayText(place.date, true))}　${esc(show.venue || live.venue)}</p>
      <p class="set-title">${esc(shortLiveName(live.name, live.artist))}</p>
      ${found.length > 1 ? `<div class="event-type-tabs set-slots">${found.map(s => `<button type="button" class="event-type-tab${s === show ? ' active' : ''}" data-slot="${esc(s.id)}">${esc(s.slot ?? '')}</button>`).join('')}</div>` : ''}
      <div id="set-picks"></div><p class="seat-note" id="set-note" aria-live="polite"></p>
      <div id="set-body"></div>
      <div class="seat-acts">
        <button type="button" class="btn btn-secondary" id="set-back">公演の詳細</button>
        <button type="button" class="btn btn-secondary" id="set-edit">直す</button>
        <button type="button" class="btn btn-danger" id="set-undo">元に戻す</button>
      </div>
    </div>`, { detent: 'large' });
  const root = document.querySelector<HTMLElement>('#modal-body .set-view')!, $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;

  const draw = () => {
    const m = members.find(x => x.id === who), heard = m ? heardBy(who) : null, nth = heard && nthIn(heard, show);
    root.style.setProperty('--seat', color(m));
    const is = (st: string) => !!m && [place.liveId, place.back].some(id => !!id && getDayAttendanceStatus(id, place.date, who) === st);
    const going = is('going'), planned = !going && place.date < todayStr() && is('planned');
    const picks: Pick[] = members.length ? [whoPick(members, who, id => { who = id; draw(); })] : [];
    if (found.length > 1 && going) picks.push({
      id: 'set-pick-show', label: '行った公演', allLabel: '選んでください',
      selected: (p => (p.length > 1 ? ['*'] : p))(pickedShows(live, place.date, who, found).map(s => s.id)),
      options: [...found.map(s => ({ value: s.id, label: s.slot ?? s.name })), { value: '*', label: found.length > 2 ? 'すべて' : '両方' }],
      onChange: ([v]) => {
        pickShows(live, place.date, who, v === '*' ? found.map(s => s.id) : v ? [v] : [], found);
        const to = found.find(s => s.id === v);
        if (to) show = to;
        draw();
      },
    });
    $('set-picks').innerHTML = picks.length ? `<div class="glass-picks seat-picks">${picks.map(glassPickHtml).join('')}</div>` : '';
    picks.forEach(bindGlassPick);
    root.querySelectorAll<HTMLElement>('[data-slot]').forEach(b => b.classList.toggle('active', b.dataset.slot === show.id));
    const first = nth?.filter(n => n === 1).length ?? 0;
    $('set-note').textContent = !m || !heard ? '' : nth ? `${counts(show)}。${nick(m)}が初めて聴いた曲は${first}曲です。`
      : going && found.length > 1 && !pickedShows(live, place.date, who, found).length ? `${counts(show)}。行った公演を選ぶと、聴いた回数に入ります。`
        : planned ? `${counts(show)}。${nick(m)}は「参戦予定」のままなので、聴いた回数に入っていません。${TO_GOING}`
        : is('not_going') || is('not-going') ? `${counts(show)}。${nick(m)}はこの公演に参戦していないので、いままでに聴いた回数を出しています。`
        : `${counts(show)}。${nick(m)}はこの公演が「参戦確定」になっていないので、この公演は回数に入っていません。行った時は、集計表で「参戦確定」にすると入ります。`;
    const src = sources(show), why = honest(show);
    $('set-body').innerHTML = `${listHtml(show, heard, nth)}
      <h4 class="seat-head">${show.kind === 'own' ? 'このセトリについて' : '出典'}</h4>
      ${src.length ? `<p class="seat-note set-src">${src.map(([n, u]) => `<a href="${esc(u)}"${/^https/.test(u) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(n)}</a>`).join('')}</p>` : ''}
      ${why ? `<p class="seat-note">${esc(why)}</p>` : ''}`;
    root.querySelectorAll<HTMLElement>('[data-song]').forEach(b => b.addEventListener('click', () => openSong(b.dataset.song!, who, keepPlace(() => openSetlist(place, show.id)))));
    $('set-undo').hidden = show.kind !== 'own';
    $('set-undo').textContent = inFile(show.id) ? '元に戻す' : '消す';
  };
  draw();
  root.classList.remove('is-filling');
  root.querySelectorAll<HTMLElement>('[data-slot]').forEach(b => b.addEventListener('click', () => { show = found.find(s => s.id === b.dataset.slot)!; draw(); }));
  $('set-back').addEventListener('click', () => window.showLiveDetailsModal(place.back ?? place.liveId));
  $('set-edit').addEventListener('click', () => editSetlist(place, show));
  $('set-undo').addEventListener('click', () => {
    const back = inFile(show.id);
    showConfirm(back ? '元のセトリに戻す' : 'セトリを消す', back ? '直した内容を消して、元のセトリに戻しますか？' : `${esc(dayText(place.date))}に自分で入れたセトリを消しますか？`, () => {
      removeOwnSetlist(show.id);
      setTimeout(() => (back ? openSetlist(place, show.id) : window.showLiveDetailsModal(place.back ?? place.liveId)), 0);
    }, back ? '戻す' : '消す');
  });
}

// ---------- 入れる・直す ----------

function editSetlist(place: Place, show?: SetShow): void {
  const live = getLiveById(place.liveId);
  if (!live) return;
  showModal(show ? 'セトリを直す' : 'セトリを入れる', `
    <form class="seat-view" id="set-form" autocomplete="off">
      <p class="seat-sub">${esc(dayText(place.date, true))}${show?.slot ? `　${esc(show.slot)}` : ''}　${esc(live.venue || '')}</p>
      <p class="set-title">${esc(shortLiveName(live.name, live.artist))}</p>
      <div class="form-group"><label class="form-label" for="set-text">曲名（1行に1曲。貼り付けもできます）</label>
        <textarea class="form-input set-text" id="set-text" rows="12" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="1. 君の名は希望&#10;2. インフルエンサー&#10;アンコール&#10;3. 乃木坂の詩">${esc(show ? setlistText(show) : '')}</textarea></div>
      <p class="seat-note" id="set-read" aria-live="polite"></p>
      <p class="seat-note">頭の番号とMCの行は読み飛ばします。入れた内容は、この端末だけに残ります。</p>
      <div class="form-actions"><button type="submit" class="btn btn-primary">保存</button></div>
    </form>`, { detent: 'large' });
  const form = document.getElementById('set-form') as HTMLFormElement, area = form.querySelector<HTMLTextAreaElement>('#set-text')!, note = form.querySelector<HTMLElement>('#set-read')!;
  const check = () => {
    const r = parseSetlist(area.value);
    note.textContent = !r.count ? '' : `${r.count}曲を読み取りました。${r.unknown.length ? `一覧にない曲名: ${r.unknown.join('、')}。このまま残すこともできます。` : ''}`;
    return r;
  };
  area.addEventListener('input', check);
  check();
  form.addEventListener('submit', e => {
    e.preventDefault();
    const r = check();
    if (!r.count) { showToast('曲名を入れてください', 'error'); return; }
    const id = show?.id ?? `${place.date} own ${place.liveId}`;
    saveOwnSetlist({ id, date: place.date, ...(show?.slot ? { slot: show.slot } : {}), name: show?.name ?? live.name, venue: show?.venue ?? live.venue ?? '', kind: 'own', src: [], parts: r.parts });
    showToast('セトリを保存しました', 'success');
    openSetlist(place, id);
  });
}

// ---------- 曲ごと ----------

const showRow = (h: LivePlace, i: number, attr: string, slot = '') => `<button type="button" class="seat-row" ${attr}="${i}"><span><b>${esc(shortLiveName(h.live.name, h.live.artist))}</b><small>${esc(dayText(h.date, true))}${slot ? `　${esc(slot)}` : ''}　${esc(h.live.venue || '')}</small></span>${CHEVRON}</button>`;

export function openSong(key: string, who: string, back?: () => void): void {
  const m = getMembers().find(x => x.id === who), heard = heardBy(who), song = heard.songs.find(s => s.key === key);
  const title = song?.title ?? document.querySelector(`[data-song="${CSS.escape(key)}"] span`)?.firstChild?.textContent ?? '';
  // 同じ公演で2度歌われた時は、1行にまとめる
  const times: { h: HeardShow; n: number }[] = [];
  for (const h of song?.times ?? []) { const last = times.at(-1); if (last?.h === h) last.n++; else times.push({ h, n: 1 }); }
  times.reverse();
  showModal('曲', `<div class="seat-view set-view" style="--seat:${color(m)};">
      <p class="set-title is-song">${esc(title)}</p>
      <p class="set-count"><b>${song?.times.length ?? 0}</b>回</p>
      <p class="seat-who"><i></i>${esc(nick(m))}が聴いた回数</p>
      ${times.length ? `<h4 class="seat-head">聴いた公演</h4><div class="seat-list">${times.map(({ h, n }, i) => showRow(h, i, 'data-time', [h.show.slot, n > 1 ? `${n}回` : ''].filter(Boolean).join(' '))).join('')}</div>`
      : '<p class="seat-note">まだ聴いていません。</p>'}
      ${back ? '<div class="seat-acts"><button type="button" class="btn btn-secondary" id="set-prev">戻る</button></div>' : ''}
    </div>`, { detent: 'large' });
  const root = document.querySelector<HTMLElement>('#modal-body .set-view')!;
  root.querySelectorAll<HTMLElement>('[data-time]').forEach(b => b.addEventListener('click', () => {
    const { h } = times[+b.dataset.time!]!;
    openSetlist({ liveId: h.live.id, date: h.date }, h.show.id);
  }));
  root.querySelector('#set-prev')?.addEventListener('click', () => back?.());
}

let sort: 'count' | 'recent' | 'name' = 'count';

export function openHeard(): void {
  if (!setlistsReady()) { void loadSetlists().then(ok => (ok ? openHeard() : showToast('セトリを読み込めませんでした', 'error'))); return; }
  const members = getMembers();
  let who = defaultWho(members), find = '';
  showModal('聴いた曲', `<div class="seat-view set-view is-filling">
      <div id="heard-picks"></div>
      <div id="heard-sum"></div>
      <input class="form-input set-find" id="heard-find" type="search" placeholder="曲名をさがす" aria-label="曲名をさがす" enterkeyhint="search" autocomplete="off" />
      <div id="heard-list"></div>
    </div>`, { detent: 'large' });
  const root = document.querySelector<HTMLElement>('#modal-body .set-view')!, $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  let heard: Heard;

  const drawList = () => {
    const q = find.normalize('NFKC').toLowerCase().replace(/\s/g, '');
    const last = (s: { times: HeardShow[] }) => heard.shows.indexOf(s.times.at(-1)!);
    const list = heard.songs.filter(s => !q || s.title.normalize('NFKC').toLowerCase().replace(/\s/g, '').includes(q))
      .sort((a, b) => (sort === 'count' ? b.times.length - a.times.length || last(b) - last(a) : sort === 'recent' ? last(b) - last(a) : 0) || a.title.localeCompare(b.title, 'ja'));
    const rest = (h: string, note: string, places: LivePlace[], attr: string) => (places.length && !q ? `<h4 class="seat-head">${h}</h4><p class="seat-note">${note}</p><div class="seat-list">${places.map((p, i) => showRow(p, i, attr)).join('')}</div>` : '');
    $('heard-list').innerHTML = `
      ${rest('「参戦予定」のままの公演', `終わった公演ですが、回数に入っていません。${TO_GOING}`, heard.planned, 'data-planned')}
      ${rest('行った公演を選ぶ', '同じ日に2公演あります。どちらに行ったかを選ぶと、回数に入ります。', heard.choose, 'data-choose')}
      ${(heard.planned.length || heard.choose.length) && !q && list.length ? '<h4 class="seat-head">曲ごとの回数</h4>' : ''}
      ${list.length ? `<ol class="set-list">${list.map(s => `<li><button type="button" class="set-song is-total" data-song="${esc(s.key)}"><span>${esc(s.title)}<small>最後は${esc(dayText(s.times.at(-1)!.date, true))}</small></span><em>${s.times.length}回</em></button></li>`).join('')}</ol>`
      : `<p class="seat-note">${q ? '見つかりませんでした。' : '参戦した公演のセトリが入ると、ここに曲が並びます。'}</p>`}
      ${rest('セトリがまだない公演', '回数には入っていません。押すと、セトリを入れられます。', heard.missing, 'data-missing')}`;
    const go = (attr: string, places: LivePlace[]) => root.querySelectorAll<HTMLElement>(`[${attr}]`).forEach(b => b.addEventListener('click', () => {
      const p = places[+b.getAttribute(attr)!]!;
      openSetlist({ liveId: p.live.id, date: p.date });
    }));
    go('data-planned', heard.planned);
    go('data-choose', heard.choose);
    go('data-missing', heard.missing);
    root.querySelectorAll<HTMLElement>('[data-song]').forEach(b => b.addEventListener('click', () => openSong(b.dataset.song!, who, keepPlace(openHeard))));
  };
  const draw = () => {
    heard = heardBy(who);
    const picks: Pick[] = [
      ...(members.length ? [{ ...whoPick(members, who, id => { who = id || who; draw(); }), allLabel: '選んでください' }] : []),
      { id: 'set-pick-sort', label: '並び', allLabel: '回数の多い順', selected: sort === 'count' ? [] : [sort], options: [{ value: 'recent', label: '最近聴いた順' }, { value: 'name', label: '曲名の順' }],
        onChange: ([v]) => { sort = (v as typeof sort) || 'count'; draw(); } },
    ];
    root.style.setProperty('--seat', color(members.find(m => m.id === who)));
    $('heard-picks').innerHTML = `<div class="glass-picks seat-picks">${picks.map(glassPickHtml).join('')}</div>`;
    picks.forEach(bindGlassPick);
    $('heard-sum').innerHTML = `<p class="set-count"><b>${heard.songs.length}</b>曲</p><p class="seat-note">セトリのある参戦${heard.shows.length}公演から数えています。${heard.missing.length ? `セトリがまだない${heard.missing.length}公演は、いちばん下にあります。` : ''}</p>`;
    drawList();
  };
  draw();
  root.classList.remove('is-filling');
  $<HTMLInputElement>('heard-find').addEventListener('input', e => { find = (e.target as HTMLInputElement).value; drawList(); });
}
