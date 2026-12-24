// ============================================
// seat — 席番号の記録と、会場の席表
//
//   見る … 席表の上に自分の席のあたりを示す。同じ会場で前に座った席も薄く出す
//   入れる … 席番号を入れるか、図を押して選ぶ
//   図の正確さは会場と階で違うので、「だいたい」「列まで」「ブロックまで」を必ず言葉で添える（seatMaps.ts）
// ============================================

import { getLiveById, getMembers, getDayAttendanceStatus, getEffectiveDatesForLive, copiesOf } from '../store.js';
import { showModal, showConfirm, showToast } from '../utils.js';
import { glassPickHtml, bindGlassPick, type Pick } from '../components/GlassMenu.js';
import { getSeats, saveSeat, removeSeats, lastSeatMember, seatsShared, type Seat } from '../seats.js';
import { findVenue, locate, outline, middle, seatText, type Pt, type SeatRecord, type SeatSection, type SeatSpot, type VenueMap } from '../seatMaps.js';
import type { Member } from '../types.js';

/** 席を開く場所。back は「公演の詳細」で戻る先（ツアーから開いた時はツアー） */
export interface SeatPlace { liveId: string; date: string; back?: string }

const esc = (s?: string | null) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const WEEK = '日月火水木金土';
const dayText = (d: string, year = false) => {
  const [y, m, dd] = d.split('-').map(Number) as [number, number, number];
  return `${year ? `${y}/` : ''}${m}/${dd}(${WEEK[new Date(y, m - 1, dd).getDay()]})`;
};
const nick = (m?: Member | null) => m?.nickname || m?.name || '';
const color = (m?: Member | null) => (/^#[0-9a-f]{3,8}$/i.test(m?.color || '') ? m!.color! : '#a78bfa');

const SEAT_ICON = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 11V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v6"/><path d="M4 10.5a1.8 1.8 0 0 1 3.5.6V14h9v-2.9a1.8 1.8 0 0 1 3.5-.6V16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M7 18v3M17 18v3"/></svg>`;
const CHEVRON = `<svg width="8" height="14" viewBox="0 0 8 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 1.5 7 7l-5.5 5.5"/></svg>`;

// ---------- 記録を探す ----------

/** まとめて隠している写しに付いた席も、見えている公演の物として扱う */
const seatsAt = (liveId: string, date: string): Seat[] => {
  const ids = [liveId, ...copiesOf(liveId)];
  return getSeats().filter(s => ids.includes(s.liveId) && s.date === date);
};

// ---------- 図 ----------

const path = (p: Pt[], open = false) => `M${p.map(q => q.join(' ')).join('L')}${open ? '' : 'Z'}`;

function inside(p: Pt[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[i]!, [bx, by] = p[j]!;
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

const short = (id: string) => id.replace(/入口$/, '').replace(/^バックネット側$/, 'ネット裏');

/** 区画からはみ出さない文字の大きさ。入らなければ 0 */
function labelSize(s: SeatSection, text: string, max: number, min: number): number {
  const shape = outline(s), [cx, cy] = middle(s);
  const em = [...text].reduce((n, c) => n + (c.charCodeAt(0) < 256 ? 0.6 : 1), 0);
  for (let size = max; size >= min; size -= 2) {
    const w = (em * size) / 2 + 2, h = size * 0.42;
    if ([[-w, -h], [w, -h], [-w, h], [w, h], [0, -h], [0, h]].every(([dx, dy]) => inside(shape, cx + dx!, cy + dy!))) return size;
  }
  return 0;
}

const ZOOM = 2.7;
const top = (v: VenueMap) => (v.stage && v.stage.at[1] < 20 ? v.stage.at[1] - 26 : 0);
const wholeBox = (v: VenueMap): number[] => [0, top(v), v.w, v.h - top(v)];
function zoomBox(v: VenueMap, at?: Pt): number[] {
  const [x0, y0, w, h] = wholeBox(v) as [number, number, number, number];
  const zw = w / ZOOM, zh = h / ZOOM, [x, y] = at ?? [v.w / 2, v.h / 2];
  const keep = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
  return [keep(x - zw / 2, x0, x0 + w - zw), keep(y - zh / 2, y0, y0 + h - zh), zw, zh];
}

/** その席の印（点・列の帯・自分で置いた印） */
function markHtml(spot: SeatSpot | null, faint = false): string {
  if (!spot?.point) return '';
  const [x, y] = spot.point;
  if (faint) return spot.exact === 'none' ? '' : `<circle class="seat-past" cx="${x}" cy="${y}" r="11"/>`;
  if (spot.exact === 'seat') return `<circle class="seat-halo" cx="${x}" cy="${y}" r="42"/><circle class="seat-dot" cx="${x}" cy="${y}" r="13"/>`;
  if (spot.exact === 'pin') return `<circle class="seat-halo" cx="${x}" cy="${y}" r="42"/><circle class="seat-pin" cx="${x}" cy="${y}" r="15"/>`;
  if (spot.exact === 'row' && spot.band) return `<path class="seat-band" d="${path(spot.band, true)}"/>`;
  return '';
}

function mapSvg(v: VenueMap, spot: SeatSpot | null, level: string | undefined, past: SeatSpot[], tap: boolean): string {
  const blocks: string[] = [], labels: string[] = [];
  v.levels.forEach((l, li) => {
    const off = !!level && l.id !== level;
    // 半分も入らない階は、ばらばらに出さず、選んだ区画だけに名前を出す
    const sizes = l.sections.map(s => labelSize(s, short(s.id), 32, 26)), most = sizes.filter(Boolean).length > sizes.length * 0.6;
    l.sections.forEach((s, i) => {
      const on = spot?.level.id === l.id && spot.section?.id === s.id;
      blocks.push(`<path class="seat-block lv${li % 4}${off ? ' is-off' : ''}${on ? ' is-on' : ''}" d="${path(outline(s))}" data-level="${esc(l.id)}" data-section="${esc(s.id)}"/>`);
      const t = short(s.id), [x, y] = middle(s);
      // 印が名前に重なる時は、名前を出さない（席の言葉は図の外にもある）
      const at = spot?.point, near = on && at && spot.exact !== 'area' && Math.abs(at[0] - x) < 52;
      if (near && Math.abs(at[1] - y) < 34) return;
      const big = on ? labelSize(s, t, 32, 14) : most ? sizes[i]! : 0, small = labelSize(s, t, 16, 8);
      const cls = `${off ? ' is-off' : ''}${on ? ' is-on' : ''}`;
      if (big) labels.push(`<text class="seat-label at-whole${cls}" x="${x}" y="${y}" font-size="${big}">${esc(t)}</text>`);
      if (small) labels.push(`<text class="seat-label at-zoom${cls}" x="${x}" y="${y}" font-size="${small}">${esc(t)}</text>`);
    });
  });
  const floor = v.levels.find(l => l.floor);
  const onFloor = !!floor && level === floor.id;
  const mid: Pt = [v.floor.reduce((a, p) => a + p[0], 0) / (v.floor.length || 1), v.floor.reduce((a, p) => a + p[1], 0) / (v.floor.length || 1)];
  const name = spot?.section ? `${spot.level.id} ${spot.section.id}` : '';
  return `<svg class="seat-map" viewBox="${wholeBox(v).join(' ')}" role="img" aria-label="${esc(`${v.name}の席表${name ? `。${name}のあたり` : ''}`)}"${tap ? ' data-tap' : ''}>
    ${v.floor.length ? `<path class="seat-floor${onFloor ? ' is-on' : ''}" d="${path(v.floor)}"${floor ? ` data-level="${esc(floor.id)}"` : ''}/>` : ''}
    ${blocks.join('')}
    ${floor && v.floor.length ? `<text class="seat-label is-floor" x="${mid[0]}" y="${mid[1]}" font-size="${v.id === 'saitama-super-arena' ? 17 : 30}">${esc(floor.id.replace(/（.*/, ''))}</text>` : ''}
    ${v.stage ? `<text class="seat-label is-stage" x="${v.stage.at[0]}" y="${v.stage.at[1]}" font-size="30">${esc(v.stage.label)}</text>` : ''}
    ${labels.join('')}
    ${past.map(p => markHtml(p, true)).join('')}
    <g class="seat-mark">${markHtml(spot)}</g>
  </svg>`;
}

const TABS = `<div class="event-type-tabs seat-zoom">
  <button type="button" class="event-type-tab active" data-zoom="0">全体</button>
  <button type="button" class="event-type-tab" data-zoom="1">拡大</button>
</div>`;

/** 全体と拡大を、なめらかに行き来する */
function moveTo(svg: SVGSVGElement, to: number[]): void {
  const from = svg.getAttribute('viewBox')!.split(' ').map(Number);
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const run = String(Math.random());
  svg.dataset.run = run;
  const t0 = performance.now(), ms = 420;
  const step = () => {
    if (svg.dataset.run !== run || !svg.isConnected) return;
    const k = calm ? 1 : Math.min(1, (performance.now() - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    svg.setAttribute('viewBox', from.map((a, i) => (a + (to[i]! - a) * e).toFixed(1)).join(' '));
    if (k < 1) requestAnimationFrame(step);
  };
  step();
}

/** 図の正確さを、そのまま言葉にする */
function honest(v: VenueMap, spot: SeatSpot | null, edit = false): string {
  if (!spot) return edit ? '席の種類を選ぶか、図を押してください。' : '';
  if (spot.mismatch) return `この番号は${v.name}の図に見つかりません。番号はこのまま残せます。${spot.section ? 'ブロックだけを示しています。' : ''}`;
  const src = `（番号の並びは${v.source}で確認）`;
  if (spot.level.floor) {
    return spot.exact === 'pin'
      ? '自分で置いた印です。床の席の並びは公演ごとに変わるため、番号からは場所を出していません。'
      : `床の席の並びは公演ごとに変わり、この公演の配置は確かめられていません。${edit ? '図の床を押すと、だいたいの場所に印を置けます。' : '番号だけを残しています。'}`;
  }
  if (spot.exact === 'pin') return `${spot.section ? `${spot.section.id}の中で、` : ''}自分で置いた印です。`;
  if (spot.exact === 'seat') return `番号から計算した、だいたいの場所です。1席ずつの正確な位置ではありません${src}。`;
  if (spot.exact === 'row') return '列までの場所です。番の位置は確かめられていないので、列の帯で示しています。';
  if (spot.exact === 'none') return spot.level.byNumber ? '番号を入れると、場所が出ます。' : `${spot.level.word ?? 'ブロック'}を選ぶか、図を押してください。`;
  return spot.level.exact === 'area'
    ? `ブロックまでの場所です。番号の並びは確かめられていません。${edit ? '図を押した所に印を置けます。' : ''}`
    : `ブロックの場所です。${edit ? '列と番を入れると、もう少し細かく出ます。' : ''}`;
}

function bindZoom(root: HTMLElement, v: VenueMap, at: () => Pt | undefined): { redraw: () => void } {
  let zoomed = false;
  const svg = () => root.querySelector<SVGSVGElement>('.seat-map')!;
  const show = () => { svg().classList.toggle('is-zoomed', zoomed); moveTo(svg(), zoomed ? zoomBox(v, at()) : wholeBox(v)); };
  root.querySelectorAll<HTMLButtonElement>('.seat-zoom .event-type-tab').forEach(b => b.addEventListener('click', () => {
    root.querySelectorAll('.seat-zoom .event-type-tab').forEach(x => x.classList.toggle('active', x === b));
    zoomed = b.dataset.zoom === '1';
    show();
  }));
  // 図を描き直した後も、拡大したままにする
  return { redraw: () => { if (!zoomed) return; svg().setAttribute('viewBox', zoomBox(v, at()).join(' ')); svg().classList.add('is-zoomed'); } };
}

// ---------- 見る ----------

export function openSeat(place: SeatPlace, memberId?: string): void {
  const found = seatsAt(place.liveId, place.date);
  const s = memberId ? found.find(x => x.memberId === memberId) : undefined;
  if (s) showSeat(place, s); else editSeat(place, memberId);
}

const venueOf = (liveId: string) => getLiveById(liveId)?.venue || '';

function showSeat(place: SeatPlace, s: Seat): void {
  const live = getLiveById(place.liveId);
  if (!live || !s.seat) return;
  const members = getMembers(), who = members.find(m => m.id === s.memberId);
  const v = findVenue(live.venue), spot = v && locate(v, s.seat);
  // 同じ会場で、同じ人が座った席（新しい順）
  const others = v ? getSeats()
    .filter(o => o.id !== s.id && o.memberId === s.memberId && getLiveById(o.liveId) && findVenue(venueOf(o.liveId))?.id === v.id)
    .sort((a, b) => b.date.localeCompare(a.date)) : [];
  const past = v ? others.map(o => locate(v, o.seat!)).filter((x): x is SeatSpot => !!x) : [];

  showModal('席', `
    <div class="seat-view" style="--seat:${color(who)};">
      <p class="seat-sub">${esc(dayText(s.date, true))}　${esc(live.venue || live.name)}</p>
      <p class="seat-number">${esc(seatText(s.seat))}</p>
      <p class="seat-who"><i></i>${esc(nick(who))}<span>${esc(live.name)}</span></p>
      ${v ? `<div class="seat-canvas">${mapSvg(v, spot, spot?.level.id, past, false)}</div>${spot?.point ? TABS : ''}
        <p class="seat-note">${esc(honest(v, spot))}</p>
        ${v.note ? `<p class="seat-note">${esc(v.note)}</p>` : ''}${v.stage ? '' : '<p class="seat-note">ステージの場所は公演で変わるため、図には入れていません。</p>'}`
      : '<p class="seat-note">この会場の席表はまだありません。番号だけを残しています。</p>'}
      ${others.length ? `<h4 class="seat-head">この会場で前に座った席</h4>
        <div class="seat-list">${others.map((o, i) => `<button type="button" class="seat-row" data-other="${i}">
          <span><b>${esc(seatText(o.seat!))}</b><small>${esc(dayText(o.date, true))}　${esc(getLiveById(o.liveId)?.name)}</small></span>${CHEVRON}</button>`).join('')}</div>` : ''}
      <div class="seat-acts">
        <button type="button" class="btn btn-secondary" id="seat-edit">直す</button>
        <button type="button" class="btn btn-secondary" id="seat-back">公演の詳細</button>
        <button type="button" class="btn btn-danger" id="seat-delete">消す</button>
      </div>
    </div>`, { detent: 'large' });

  const root = document.querySelector<HTMLElement>('.seat-view')!;
  if (v) bindZoom(root, v, () => spot?.point);
  root.querySelector('#seat-edit')!.addEventListener('click', () => editSeat(place, s.memberId));
  root.querySelector('#seat-back')!.addEventListener('click', () => window.showLiveDetailsModal(place.back ?? place.liveId));
  root.querySelector('#seat-delete')!.addEventListener('click', () => showConfirm(
    '席の記録を消す', `${esc(dayText(s.date))}の${esc(nick(who))}の席（${esc(seatText(s.seat!))}）を消しますか？`,
    () => { removeSeats(x => x.id === s.id); showToast('席の記録を消しました', 'info'); refresh(place); }, '消す'));
  root.querySelectorAll<HTMLElement>('[data-other]').forEach(b => b.addEventListener('click', () => {
    const o = others[+b.dataset.other!]!;
    showSeat({ liveId: o.liveId, date: o.date }, o);
  }));
}

/** 消した後は、公演の詳細に戻る */
function refresh(place: SeatPlace): void {
  setTimeout(() => window.showLiveDetailsModal(place.back ?? place.liveId), 0);
}

// ---------- 入れる ----------

function editSeat(place: SeatPlace, memberId?: string): void {
  const live = getLiveById(place.liveId);
  const members = getMembers();
  if (!live || !members.length) return;
  const v = findVenue(live.venue);
  const days = getEffectiveDatesForLive(live).map(d => d.dateStr);
  const status = (d: string, m: Member) => getDayAttendanceStatus(place.back ?? place.liveId, d, m.id) === 'going' || getDayAttendanceStatus(place.liveId, d, m.id) === 'going';

  let date = place.date;
  const going = members.filter(m => status(date, m));
  const last = lastSeatMember();
  let who = memberId ?? (last && members.some(m => m.id === last) ? last : going.length === 1 ? going[0]!.id : '');
  const load = (): SeatRecord => ({ ...(seatsAt(place.liveId, date).find(s => s.memberId === who)?.seat ?? {}) });
  let seat = load();

  showModal('席を記録', `
    <form class="seat-view" id="seat-form" autocomplete="off">
      <p class="seat-sub">${esc(live.name)}　${esc(live.venue || '')}</p>
      <div id="seat-who"></div>
      ${v ? `<div class="seat-canvas" id="seat-canvas"></div>${TABS}
        <p class="seat-note" id="seat-honest" aria-live="polite"></p>
        <div id="seat-where"></div>
        <div class="seat-nums">
          <div class="form-group"><label class="form-label" for="seat-row">列</label><input class="form-input" id="seat-row" maxlength="12" autocapitalize="characters" autocorrect="off" enterkeyhint="next" /></div>
          <div class="form-group"><label class="form-label" for="seat-num">番</label><input class="form-input" id="seat-num" maxlength="12" inputmode="numeric" enterkeyhint="done" /></div>
        </div>
        ${v.note ? `<p class="seat-note">${esc(v.note)}</p>` : ''}`
      : `<div class="form-group"><label class="form-label" for="seat-text">席番号（チケットに書いてあるとおり）</label><input class="form-input" id="seat-text" maxlength="60" placeholder="例：2階 B列 12番" /></div>
        <p class="seat-note">この会場の席表はまだありません。番号は残せます。</p>`}
      <p class="seat-note">${seatsShared() ? '同期の合言葉を知っている人にも見えます。' : 'この端末だけに残ります。'}共有ボタンで送る中身には入りません。</p>
      <div class="form-actions"><button type="submit" class="btn btn-primary">保存</button></div>
    </form>`, { detent: 'large' });

  const form = document.getElementById('seat-form') as HTMLFormElement;
  const $ = <T extends HTMLElement>(id: string) => form.querySelector<T>(`#${id}`);
  const spot = () => (v ? locate(v, seat) : null);
  const zoom = v && bindZoom(form, v, () => spot()?.point);
  const changed = () => form.dispatchEvent(new CustomEvent('glass-change', { bubbles: true }));

  const drawMap = () => {
    if (!v) return;
    const s = spot();
    $('seat-canvas')!.innerHTML = mapSvg(v, s, seat.level, [], true);
    $('seat-honest')!.textContent = honest(v, s, true);
    zoom!.redraw();
  };
  const fill = () => {
    if (v) { $<HTMLInputElement>('seat-row')!.value = seat.row ?? ''; $<HTMLInputElement>('seat-num')!.value = seat.num ?? ''; }
    else $<HTMLInputElement>('seat-text')!.value = seat.text ?? seatText(seat);
  };
  const picks = (box: string, list: Pick[]) => {
    $(box)!.innerHTML = list.length ? `<div class="glass-picks seat-picks">${list.map(glassPickHtml).join('')}</div>` : '';
    list.forEach(bindGlassPick);
  };

  const drawWho = () => {
    form.style.setProperty('--seat', color(members.find(m => m.id === who)));
    const list: Pick[] = [];
    if (days.length > 1) list.push({
      id: 'seat-pick-day', label: '日', allLabel: dayText(place.date), selected: [date],
      options: days.map(d => ({ value: d, label: dayText(d, true) })),
      onChange: ([d]) => { date = d ?? place.date; seat = load(); drawAll(); },
    });
    list.push({
      id: 'seat-pick-who', label: 'だれの席', allLabel: '選んでください', selected: who ? [who] : [],
      options: [...members].sort((a, b) => +status(date, b) - +status(date, a))
        .map(m => ({ value: m.id, label: nick(m), color: color(m), note: status(date, m) ? '参戦' : '' })),
      onChange: ([m]) => {
        const kept = seat;
        who = m ?? '';
        seat = load();
        // まだ記録の無い人に変えた時は、書きかけの席を残す
        if (!seat.level && !seat.text) seat = kept;
        drawAll();
      },
    });
    picks('seat-who', list);
  };

  const drawWhere = () => {
    if (!v) return;
    const level = v.levels.find(l => l.id === seat.level);
    const list: Pick[] = [{
      id: 'seat-pick-level', label: '席の種類', allLabel: '選んでください', selected: level ? [level.id] : [],
      options: v.levels.map(l => ({ value: l.id, label: l.id, sub: l.floor ? '並びは公演ごとに変わります' : '' })),
      onChange: ([l]) => { seat = { ...seat, level: l, section: undefined, pin: undefined }; changed(); drawWhere(); drawMap(); },
    }];
    if (level && level.sections.length > 1) list.push({
      id: 'seat-pick-section', label: level.word ?? '場所', allLabel: level.byNumber ? '番号から自動' : '選んでください',
      selected: seat.section ? [seat.section] : [], options: level.sections.map(s => ({ value: s.id, label: s.id })),
      onChange: ([s]) => { seat = { ...seat, section: s, pin: undefined }; changed(); drawWhere(); drawMap(); },
    });
    picks('seat-where', list);
    if (level?.floor) {
      $('seat-where')!.insertAdjacentHTML('beforeend', `<div class="form-group"><label class="form-label" for="seat-block">ブロック</label><input class="form-input" id="seat-block" maxlength="12" autocapitalize="characters" autocorrect="off" placeholder="例：A5" value="${esc(seat.section)}" /></div>`);
      $<HTMLInputElement>('seat-block')!.addEventListener('input', e => { seat.section = (e.target as HTMLInputElement).value.trim(); });
    }
    const rows = level?.sections.find(s => s.id === seat.section)?.rows ?? level?.sections[0]?.rows;
    const ends = rows && (/^\D/.test(rows[0]!) && /^\d/.test(rows.at(-1)!) // A〜H の後に 1〜32 と続く会場
      ? `A〜${rows.filter(r => /\D/.test(r)).at(-1)}、1〜${rows.at(-1)}` : `${rows[0]}〜${rows.at(-1)}`);
    $<HTMLInputElement>('seat-row')!.placeholder = ends ?? '';
  };

  const drawAll = () => { drawWho(); drawWhere(); fill(); drawMap(); };
  drawAll();

  for (const [id, key] of [['seat-row', 'row'], ['seat-num', 'num'], ['seat-text', 'text']] as const) {
    $<HTMLInputElement>(id)?.addEventListener('input', e => { seat[key] = (e.target as HTMLInputElement).value.trim(); drawMap(); });
  }

  // 図を押して選ぶ。床と、番号の並びが分からない席は、押した所に印も置く
  $('seat-canvas')?.addEventListener('click', e => {
    const hit = (e.target as Element).closest<SVGElement>('[data-level]');
    const svg = form.querySelector<SVGSVGElement>('.seat-map');
    if (!hit || !svg || !v) return;
    const m = svg.getScreenCTM();
    if (!m) return;
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const level = v.levels.find(l => l.id === hit.dataset.level)!;
    const pin: Pt | undefined = level.exact === 'area' ? [Math.round((at.x / v.w) * 1000) / 1000, Math.round((at.y / v.h) * 1000) / 1000] : undefined;
    const section = level.floor ? (v.levels.find(l => l.id === seat.level)?.floor ? seat.section : undefined) : hit.dataset.section;
    seat = { ...seat, level: level.id, section, pin };
    changed(); drawWhere(); drawMap();
  });

  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!who) { showToast('だれの席かを選んでください', 'error'); return; }
    const keep: SeatRecord = v
      ? { level: seat.level, section: seat.section || undefined, row: seat.row || undefined, num: seat.num || undefined, pin: seat.pin }
      : { text: seat.text || undefined };
    // 番号だけで場所が決まる席は、分かった区画も一緒に残す
    if (v && !keep.section) { const s = locate(v, keep); if (s?.section && !s.mismatch && s.level.sections.length > 1) keep.section = s.section.id; }
    if (v ? !keep.level : !keep.text) { showToast(v ? '席の種類を選んでください' : '席番号を入れてください', 'error'); return; }
    saveSeat(place.liveId, date, who, JSON.parse(JSON.stringify(keep)));
    showToast('席を記録しました', 'success');
    openSeat({ ...place, date }, who);
  });
}

// ---------- 公演の詳細に出す行 ----------

/** その日の席の一覧と、席を入れるボタン */
export function seatRowsHtml(place: SeatPlace): string {
  const members = getMembers(), found = seatsAt(place.liveId, place.date);
  const rows = members.flatMap(m => found.filter(s => s.memberId === m.id).map(s => ({ m, s })));
  const data = `data-seat-live="${esc(place.liveId)}" data-seat-date="${esc(place.date)}"`;
  return `<div class="seat-rows">${rows.map(({ m, s }) => `<button type="button" class="seat-row" ${data} data-seat-member="${esc(m.id)}" style="--seat:${color(m)};">
      <span class="seat-row-icon">${SEAT_ICON}</span><span><b>${esc(seatText(s.seat!))}</b><small>${esc(nick(m))}</small></span>${CHEVRON}</button>`).join('')}
    <button type="button" class="seat-row is-add" ${data}><span class="seat-row-icon">${SEAT_ICON}</span><span>${rows.length ? 'ほかの人の席を入れる' : '席番号を入れる'}</span></button></div>`;
}

export function bindSeatRows(back: string): void {
  document.querySelectorAll<HTMLElement>('.modal-body [data-seat-live]').forEach(b => b.addEventListener('click', () => {
    const place = { liveId: b.dataset.seatLive!, date: b.dataset.seatDate!, back };
    if (b.dataset.seatMember) openSeat(place, b.dataset.seatMember); else editSeat(place);
  }));
}
