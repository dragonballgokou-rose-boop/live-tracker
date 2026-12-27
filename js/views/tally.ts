// @ts-nocheck — TODO: convert to strict TypeScript incrementally
// ============================================
// Tally View (集計表) - 日程別参戦対応
// ============================================
import { getLives, getLiveById, getMembers, getDatesForLive, setDayAttendance, setSlotAttendance, buildAttendanceLookup, lookupDayAttendance } from '../store.js';
import { showToast, resolveDefaultArtistFilter, shortLiveName } from '../utils.js';
import { slotsOf, slotStatus, slotLine } from '../daySlots.js';
import { STATUS_WORD, applySlotPick, slotAskHtml } from './slotAsk.js';
import { formatDateRange, extractPrefecture, getLiveIconHtml, getEventTypeBadgeExport } from './lives.js';

let tallyStatusFilter = 'upcoming'; // デフォルトは予定。大量ライブ時の負荷軽減

function getTallyUrlParams() {
  const hash = window.location.hash || '';
  const qIdx = hash.indexOf('?');
  if (qIdx === -1) return {};
  const p = new URLSearchParams(hash.slice(qIdx + 1));
  return { status: p.get('status') || '', month: p.get('month') || '', search: p.get('search') || '', artist: p.get('artist') || '' };
}

function updateTallyUrl() {
  const search = document.getElementById('tally-filter-live')?.value || '';
  const month  = document.getElementById('tally-filter-month')?.value  || '';
  const artist = document.getElementById('tally-filter-artist')?.value || '';
  const p = new URLSearchParams();
  if (tallyStatusFilter !== 'all') p.set('status', tallyStatusFilter);
  if (month)  p.set('month',  month);
  if (search) p.set('search', search);
  if (artist) p.set('artist', artist);
  const qs = p.toString();
  history.replaceState(null, '', `#/tally${qs ? '?' + qs : ''}`);
}

function liveIconHtml(live, size = 16) {
  return getLiveIconHtml(live, size);
}

/**
 * getDatesForLive の安全ラッパー。
 * スクレイプ由来などで dateStart/dateEnd が極端に離れているライブは
 * 何千日分のセルを作って UI を固まらせるので、50 日超なら初日のみに切り詰める。
 */
function safeGetDates(live) {
  const start = live.dateStart || live.date;
  const end   = live.dateEnd   || live.date || start;
  if (!start) return [];
  const s = new Date(start);
  const e = new Date(end);
  if (isNaN(s) || isNaN(e)) return getDatesForLive(live);
  const days = (e - s) / 86400000;
  if (!isFinite(days) || days > 50) {
    // 異常なスパンは初日だけ扱う
    return getDatesForLive({ ...live, dateEnd: start });
  }
  return getDatesForLive(live);
}

// ---- 昼夜2公演の日 ----

const STATUS_MARK = { going: '✓', planned: '◯', not_going: '✕', undecided: '？' };
const NEXT_STATUS = { undecided: 'planned', planned: 'going', going: 'not_going', not_going: 'undecided' };

/** 1日の行を、昼夜2公演なら公演ごとの行に分ける。at … その人の状態と、昼夜未選択か */
function splitRow(row, attMap) {
  const slots = slotsOf(row.live, row.dateStr);
  if (!slots.length) return [{ ...row, at: id => ({ status: lookupDayAttendance(attMap, row.live.id, row.dateStr, id), pending: null }) }];
  const seen = new Map();
  const of = id => { if (!seen.has(id)) seen.set(id, slotStatus(row.live, row.dateStr, id, slots)); return seen.get(id); };
  return slots.map((slot, i) => ({ ...row, slot, isFirstDay: row.isFirstDay && i === 0, isLastDay: row.isLastDay && i === slots.length - 1,
    at: id => ({ status: of(id).of[slot.key], pending: of(id).pending }) }));
}

/** 押した時の次の状態。昼夜未選択の人は、付けてあった状態をその公演に付ける */
function tap(el) {
  const { live, date, member, slot, status, pending } = el.dataset;
  const next = pending && status === 'undecided' ? pending : NEXT_STATUS[status] || 'undecided';
  if (slot) setSlotAttendance(live, date, member, { [slot]: next }); else setDayAttendance(live, date, member, next);
  return next;
}

// 公演の詳細で昼夜を選んだら、後ろの表も合わせる
window.addEventListener('livetracker:slots-picked', () => { if (document.getElementById('tally-cards-container')) renderTally(); });

export function renderTally() {
  const content = document.getElementById('page-content');
  const lives = getLives().filter(l => l.eventType !== 'tour');
  const members = getMembers();

  // アーティスト一覧（ドロップダウン用 — 重複除去・ソート）
  const artistSet = new Set(lives.map(l => l.artist).filter(Boolean));
  const artists = [...artistSet].sort((a, b) => a.localeCompare(b, 'ja'));

  // URL params から初期フィルター状態を復元
  const urlParams = getTallyUrlParams();
  if (urlParams.status) tallyStatusFilter = urlParams.status;

  // アーティスト絞り込みは URL 指定が最優先、無ければ既定（乃木坂46）
  const selectedArtist = urlParams.artist || resolveDefaultArtistFilter(lives);

  if (lives.length === 0 || members.length === 0) {
    content.innerHTML = `
      <div class="card empty-state">
        <div class="empty-state-icon"><svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/><line x1="2" y1="20" x2="22" y2="20"/></svg></div>
        <p class="empty-state-text">
          ${lives.length === 0 ? 'ライブを追加してください' : 'メンバーを追加してください'}
        </p>
        <a href="#/${lives.length === 0 ? 'lives' : 'members'}" class="btn btn-primary">
          ${lives.length === 0 ? 'ライブを追加' : 'メンバーを追加'}
        </a>
      </div>
    `;
    return;
  }

  // ステータスフィルター適用
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const upcomingLives = lives.filter(l => { const d = new Date(l.dateEnd || l.dateStart || l.date); d.setHours(0,0,0,0); return d >= now; });
  const pastLives     = lives.filter(l => { const d = new Date(l.dateEnd || l.dateStart || l.date); d.setHours(0,0,0,0); return d < now; });
  const filteredLives = tallyStatusFilter === 'upcoming' ? upcomingLives
                      : tallyStatusFilter === 'past'     ? pastLives
                      : lives;

  // メモリ保護: あまりに多い場合は警告を表示して描画を抑える
  const totalRowEstimate = filteredLives.reduce((sum, l) => sum + Math.max(1, safeGetDates(l).length), 0);
  if (totalRowEstimate > 500) {
    content.innerHTML = `
      <div class="card empty-state">
        <p class="empty-state-text" style="color:var(--accent-amber);">
          表示対象が多すぎます（${totalRowEstimate}行）。<br>
          「予定」や「終了」で絞り込むか、月指定で表示してください。
        </p>
        <div class="live-filter-bar" style="margin-top:16px;">
          <button class="live-filter-btn${tallyStatusFilter === 'all'      ? ' active' : ''}" data-status-filter="all">全て <span class="filter-count">${lives.length}</span></button>
          <button class="live-filter-btn${tallyStatusFilter === 'upcoming' ? ' active' : ''}" data-status-filter="upcoming">予定 <span class="filter-count">${upcomingLives.length}</span></button>
          <button class="live-filter-btn${tallyStatusFilter === 'past'     ? ' active' : ''}" data-status-filter="past">終了 <span class="filter-count">${pastLives.length}</span></button>
        </div>
      </div>
    `;
    document.querySelectorAll('[data-status-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        tallyStatusFilter = btn.dataset.statusFilter;
        updateTallyUrl();
        renderTally();
      });
    });
    return;
  }

  content.innerHTML = `
    <!-- ステータスフィルター -->
    <div class="live-filter-bar" style="margin-bottom:10px;">
      <button class="live-filter-btn${tallyStatusFilter === 'all'      ? ' active' : ''}" data-status-filter="all">
        全て <span class="filter-count">${lives.length}</span>
      </button>
      <button class="live-filter-btn${tallyStatusFilter === 'upcoming' ? ' active' : ''}" data-status-filter="upcoming">
        予定 <span class="filter-count">${upcomingLives.length}</span>
      </button>
      <button class="live-filter-btn${tallyStatusFilter === 'past'     ? ' active' : ''}" data-status-filter="past">
        終了 <span class="filter-count">${pastLives.length}</span>
      </button>
    </div>

    <!-- Filter -->
    <div class="tally-filter-bar">
      <input type="text" id="tally-filter-live" class="form-input" placeholder="ライブ名を検索" value="${urlParams.search || ''}" />
      ${artists.length > 1 ? `
        <select id="tally-filter-artist" class="form-input" style="min-width:120px;">
          <option value="">全アーティスト</option>
          ${artists.map(a => `<option value="${escapeAttr(a)}" ${selectedArtist === a ? 'selected' : ''}>${escapeHtml(a)}</option>`).join('')}
        </select>
      ` : '<input type="hidden" id="tally-filter-artist" value="" />'}
      <input type="month" id="tally-filter-month" class="form-input" value="${urlParams.month || ''}" />
      <button id="tally-filter-clear" class="btn btn-secondary btn-sm">クリア</button>
    </div>

    <!-- Legend -->
    <div class="tally-legend">
      <span class="tally-legend-item">
        <span class="tally-cell tally-cell-sm" data-status="going">✓</span>
        参戦
      </span>
      <span class="tally-legend-item">
        <span class="tally-cell tally-cell-sm" data-status="planned">◯</span>
        参戦予定
      </span>
      <span class="tally-legend-item">
        <span class="tally-cell tally-cell-sm" data-status="not_going">✕</span>
        不参戦
      </span>
      <span class="tally-legend-item">
        <span class="tally-cell tally-cell-sm" data-status="undecided">？</span>
        未定
      </span>
      <span class="tally-legend-hint">※ セルをタップで切り替え</span>
    </div>

    <!-- Table (desktop) -->
    <div class="tally-table-container" id="tally-table-container">
      ${filteredLives.length > 0 ? buildTallyTable(filteredLives, members) : '<p style="padding:24px;color:var(--text-tertiary);text-align:center;">該当するライブがありません</p>'}
    </div>

    <!-- Cards (mobile) -->
    <div class="tally-cards-container" id="tally-cards-container">
      ${filteredLives.length > 0 ? buildTallyCards(filteredLives, members) : ''}
    </div>
  `;

  setupTallyEvents(members, filteredLives);

  // URL params / 既定アーティストがある場合は初期フィルターを適用
  if (urlParams.search || urlParams.month || selectedArtist) applyFilters();
}

// ---- Desktop: Table layout ----

function buildTallyTable(lives, members) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  // 大量のセル走査前に attendance を 1 回だけ読んで Map 化する
  const attMap = buildAttendanceLookup();

  const rows = [];
  lives.forEach(live => {
    // 極端に長い日程範囲（50日以上）はデータ不整合として初日のみ扱う
    const dates = safeGetDates(live);
    const isMultiDay = dates.length > 1;

    dates.forEach(({ dateStr, dayNum, date }) => {
      rows.push({
        live,
        dateStr,
        dayNum,
        date,
        isMultiDay,
        totalDays: dates.length,
        isFirstDay: dayNum === 1,
        isLastDay: dayNum === dates.length
      });
    });
  });

  const colTotals = {};
  members.forEach(m => { colTotals[m.id] = 0; });
  let grandTotal = 0;

  // 合計は、昼夜2公演の日も1回と数える（今までと同じ）
  rows.forEach(row => {
    members.forEach(member => {
      const status = lookupDayAttendance(attMap, row.live.id, row.dateStr, member.id);
      if (status === 'going') {
        colTotals[member.id]++;
        grandTotal++;
      }
    });
  });

  const weekdays = ['日', '月', '火', '水', '木', '金', '土'];

  return `
    <table class="tally-table">
      <thead>
        <tr>
          <th>ライブ / 日程</th>
          ${members.map(m => `
            <th style="text-align: center;">
              <div style="display: flex; flex-direction: column; align-items: center; gap: 2px; cursor: pointer;" onclick="showMemberDetailsModal('${m.id}')" title="メンバー詳細を見る">
                <div class="member-avatar" style="background: ${m.color}; width: 28px; height: 28px; font-size: 11px; line-height: 28px;">
                  ${m.avatar ? `<img src="${m.avatar}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;" />` : m.name.charAt(0)}
                </div>
                <span style="font-size: 11px; max-width: 60px; overflow: hidden; text-overflow: ellipsis; text-decoration: underline; text-decoration-color: rgba(255,255,255,0.2);">${escapeHtml(m.nickname || m.name)}</span>
              </div>
            </th>
          `).join('')}
          <th style="text-align: center;">合計</th>
        </tr>
      </thead>
      <tbody>
        ${rows.flatMap(row => splitRow(row, attMap)).map(row => {
    const d = row.date;
    const dayOfWeek = weekdays[d.getDay()];
    const isPast = d < now;
    const pref = row.live.prefecture || (row.live.venue ? extractPrefecture(row.live.venue) : '');
    let rowTotal = 0;

    const cells = members.map(member => {
      const { status, pending } = row.at(member.id);
      if (status === 'going') rowTotal++;
      const display = STATUS_MARK[status] || '？';
      return `
              <td>
                <span class="tally-cell" data-status="${status}" data-live="${row.live.id}" data-date="${row.dateStr}" data-member="${member.id}"${row.slot ? ` data-slot="${row.slot.key}"` : ''}${pending ? ` data-pending="${pending}" title="昼夜未選択（${STATUS_WORD[pending]}）"` : ''} role="button" tabindex="0">
                  ${display}
                </span>
              </td>
            `;
    }).join('');

    let label;
    if (row.isMultiDay) {
      if (row.isFirstDay) {
        label = `
                <div style="display: flex; flex-direction: column; gap: 2px; cursor: pointer;" onclick="showLiveDetailsModal('${row.live.id}')" title="ライブ詳細を見る">
                  <span style="font-weight: 600; font-size: 13px; text-decoration: underline; text-decoration-color: rgba(255,255,255,0.2); display:flex; align-items:center; gap:4px;">${liveIconHtml(row.live, 15)}${escapeHtml(row.live.name)}${getEventTypeBadgeExport(row.live)}</span>
                  <span style="font-size: 11px; color: var(--text-tertiary);">
                    ${escapeHtml(row.live.artist || '')} · ${formatDateRange(row.live)}
                  </span>
                  <span style="font-size: 11px; color: var(--text-tertiary); display: flex; align-items: center; gap: 4px;">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-right:2px;"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>${escapeHtml(row.live.venue || '会場未定')}${pref ? `（${pref}）` : ''}
                    ${isPast ? '<span class="badge badge-past" style="font-size: 10px;">終了</span>' : ''}
                  </span>
                  <span class="day-label" style="margin-top: 4px;">
                    <span class="day-label-tag">Day${row.dayNum}</span>
                    ${d.getMonth() + 1}/${d.getDate()}(${dayOfWeek})
                  </span>
                </div>`;
      } else {
        label = `
                <div class="day-sub-row">
                  <span class="day-label">
                    <span class="day-label-tag">Day${row.dayNum}</span>
                    ${d.getMonth() + 1}/${d.getDate()}(${dayOfWeek})
                  </span>
                </div>`;
      }
    } else {
      const dateStr = `${d.getMonth() + 1}/${d.getDate()}(${dayOfWeek})`;
      label = `
                <div style="display: flex; flex-direction: column; gap: 2px; cursor: pointer;" onclick="showLiveDetailsModal('${row.live.id}')" title="ライブ詳細を見る">
                  <span style="font-weight: 600; font-size: 13px; text-decoration: underline; text-decoration-color: rgba(255,255,255,0.2); display:flex; align-items:center; gap:4px;">${liveIconHtml(row.live, 15)}${escapeHtml(row.live.name)}${getEventTypeBadgeExport(row.live)}</span>
                  <span style="font-size: 11px; color: var(--text-tertiary);">
                    ${dateStr} · ${escapeHtml(row.live.artist || '')}
                  </span>
                  <span style="font-size: 11px; color: var(--text-tertiary); display: flex; align-items: center; gap: 4px;">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-right:2px;"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>${escapeHtml(row.live.venue || '会場未定')}${pref ? `（${pref}）` : ''}
                    ${isPast ? '<span class="badge badge-past" style="font-size: 10px;">終了</span>' : ''}
                  </span>
                </div>`;
    }

    const rowClasses = [
      isPast ? 'tally-row-past' : '',
      row.isMultiDay && row.isFirstDay ? 'tally-row-group-start' : '',
      row.isMultiDay && !row.isFirstDay ? 'tally-row-day-sub' : '',
      row.isMultiDay && row.isLastDay ? 'tally-row-group-end' : ''
    ].filter(Boolean).join(' ');

    return `
            <tr class="${rowClasses}" data-live-name="${escapeAttr(row.live.name || '')}" data-date="${row.dateStr}" data-artist="${escapeAttr(row.live.artist || '')}">
              <td>
                ${label}${row.slot ? slotLine(row.slot) : ''}
              </td>
              ${cells}
              <td class="row-total">${rowTotal}</td>
            </tr>
          `;
  }).join('')}
      </tbody>
      <tfoot>
        <tr>
          <td class="col-total" style="font-weight: 700;">合計</td>
          ${members.map(m => `
            <td class="col-total">${colTotals[m.id]}</td>
          `).join('')}
          <td class="col-total" style="background: rgba(139, 92, 246, 0.12);">${grandTotal}</td>
        </tr>
      </tfoot>
    </table>
  `;
}

// ---- Mobile: Card layout ----

function buildTallyCards(lives, members) {
  const attMap = buildAttendanceLookup();
  const rows = [];
  lives.forEach(live => {
    const dates = safeGetDates(live);
    const isMultiDay = dates.length > 1;
    dates.forEach(({ dateStr, dayNum, date }) => {
      rows.push({ live, dateStr, dayNum, date, isMultiDay });
    });
  });

  // 昼夜未選択の人がいる日は、その日のカードの上で選んでもらう
  return rows.map(row => `${askCard(row.live, row.dateStr, members)}${splitRow(row, attMap).map(x => cardHtml(x, members)).join('')}`).join('');
}

const dataOf = (live, dateStr) => `data-live-name="${escapeAttr(live.name || '')}" data-date="${dateStr}" data-artist="${escapeAttr(live.artist || '')}"`;

function askCard(live, dateStr, members, done) {
  const html = slotAskHtml(live, dateStr, members, done);
  return `<div class="slot-ask" ${dataOf(live, dateStr)} data-ask="${live.id}|${dateStr}"${html ? '' : ' hidden'}>${html}</div>`;
}

const PIN = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';

function cardHtml(row, members) {
  const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const { live, slot, date: d } = row, isPast = d < now, isToday = d.getTime() === now.getTime();
  const people = members.map(member => ({ member, ...row.at(member.id) }));
  const total = people.filter(p => p.status === 'going').length;
  const order = { going: 0, planned: 1, undecided: 2, not_going: 3 };
  people.sort((a, b) => order[a.status] - order[b.status]);

  const buttons = people.map(({ member, status, pending }) => `
        <button type="button" class="tally-card-member"
          data-status="${status}"
          data-live="${live.id}"
          data-date="${row.dateStr}"
          data-member="${member.id}"${slot ? `
          data-slot="${slot.key}"` : ''}${pending ? `
          data-pending="${pending}"` : ''}
          title="${escapeAttr(member.name)}">
          <div class="tally-card-avatar-wrap">
            <div class="tally-card-avatar" style="background: ${member.color}">${member.avatar ? `<img src="${member.avatar}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;" />` : member.name.charAt(0)}</div>
            <span class="tally-card-status-dot" data-status="${status}">${STATUS_MARK[status] || '？'}</span>
          </div>
          <span class="tally-card-member-name">${escapeHtml(member.nickname || member.name)}</span>
        </button>
      `).join('');

  const pref = live.prefecture || (live.venue ? extractPrefecture(live.venue) : '');
  const venue = live.venue ? `${escapeHtml(live.venue)}${pref ? `（${pref}）` : ''}` : pref;
  const badge = isPast ? '<span class="badge badge-past">終了</span>' : isToday ? '<span class="badge badge-today">今日！</span>' : '<span class="badge badge-upcoming">予定</span>';
  return `
      <div class="tally-card ${isPast ? 'tally-card-past' : ''}" ${dataOf(live, row.dateStr)} data-card="${live.id}|${row.dateStr}" style="${live.color ? `--tint:${live.color};` : ''}">
        <div class="tally-card-header" onclick="showLiveDetailsModal('${live.id}','${row.dateStr}')">
          <span class="tally-card-name">${liveIconHtml(live, 18)}<span>${escapeHtml(shortLiveName(live.name, live.artist))}</span></span>
          ${slot ? slotLine(slot) : ''}
          <span class="tally-card-line"><b>${d.getMonth() + 1}/${d.getDate()}(${weekdays[d.getDay()]})</b>${row.isMultiDay ? `<span>Day${row.dayNum}</span>` : ''}${getEventTypeBadgeExport(live)}${badge}</span>
          <span class="tally-card-line"><span class="tally-card-count">参戦 <b class="tally-card-total">${total}</b> 人</span>${venue ? `<span class="tally-card-venue">${PIN}${venue}</span>` : ''}</span>
        </div>
        <div class="tally-card-members">${buttons}</div>
      </div>
    `;
}

// ---- Events ----

function setupTallyEvents(members, filteredLives) {
  // ステータスフィルターボタン
  document.querySelectorAll('[data-status-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      tallyStatusFilter = btn.dataset.statusFilter;
      updateTallyUrl();
      renderTally();
    });
  });
  /** その日のカードだけを描き直す */
  const redrawCards = (liveId, dateStr) => {
    const live = getLiveById(liveId), old = [...document.querySelectorAll('#tally-cards-container [data-card]')].filter(x => x.dataset.card === `${liveId}|${dateStr}`);
    const dates = live ? safeGetDates(live) : [], at = dates.find(x => x.dateStr === dateStr);
    if (!old.length || !at) return;
    old[0].insertAdjacentHTML('beforebegin', splitRow({ live, dateStr, dayNum: at.dayNum, date: at.date, isMultiDay: dates.length > 1 }, buildAttendanceLookup()).map(x => cardHtml(x, members)).join(''));
    old.forEach(x => x.remove());
  };
  /** 片方の公演を付けた後、もう片方の「昼夜未選択」の印を今の記録に合わせる */
  const syncPending = (box, el, sel) => {
    const live = getLiveById(el.dataset.live);
    if (!live) return;
    const { pending } = slotStatus(live, el.dataset.date, el.dataset.member, slotsOf(live, el.dataset.date));
    box.querySelectorAll(sel).forEach(x => {
      if (x.dataset.live !== el.dataset.live || x.dataset.date !== el.dataset.date || x.dataset.member !== el.dataset.member) return;
      if (pending) x.dataset.pending = pending; else { delete x.dataset.pending; if (sel === '.tally-cell') x.removeAttribute('title'); }
    });
  };
  // Table cell clicks
  const tableContainer = document.getElementById('tally-table-container');
  if (tableContainer) {
    tableContainer.addEventListener('click', (e) => {
      const cell = e.target.closest('.tally-cell');
      if (!cell) return;

      const nextStatus = tap(cell);
      cell.dataset.status = nextStatus;
      cell.textContent = STATUS_MARK[nextStatus];
      if (cell.dataset.slot) syncPending(tableContainer, cell, '.tally-cell');

      cell.style.transform = 'scale(1.3)';
      setTimeout(() => { cell.style.transform = ''; }, 150);

      updateTotals(members);
    });
  }

  // Card member button clicks
  const cardsContainer = document.getElementById('tally-cards-container');
  if (cardsContainer) {
    /** 上の「昼と夜のどちらに」を描き直す。done … 選び終えた人と、その答え */
    const drawAsk = (liveId, dateStr, done = new Map()) => {
      const box = [...cardsContainer.querySelectorAll('[data-ask]')].find(x => x.dataset.ask === `${liveId}|${dateStr}`), live = getLiveById(liveId);
      if (!box || !live) return;
      box.innerHTML = slotAskHtml(live, dateStr, members, done);
      box.hidden = !box.innerHTML;
    };
    cardsContainer.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-pick]');
      if (pick) {
        const done = applySlotPick(pick);
        if (!done) return;
        redrawCards(pick.dataset.live, pick.dataset.date);
        drawAsk(pick.dataset.live, pick.dataset.date, done);
        return;
      }
      const btn = e.target.closest('.tally-card-member');
      if (!btn) return;

      const nextStatus = tap(btn);
      btn.dataset.status = nextStatus;

      const dot = btn.querySelector('.tally-card-status-dot');
      if (dot) {
        dot.dataset.status = nextStatus;
        dot.textContent = STATUS_MARK[nextStatus];
      }

      // Update card total
      const card = btn.closest('.tally-card');
      if (card) {
        const total = card.querySelectorAll('.tally-card-member[data-status="going"]').length;
        const totalEl = card.querySelector('.tally-card-total');
        if (totalEl) totalEl.textContent = total;
      }
      if (btn.dataset.slot) { syncPending(cardsContainer, btn, '.tally-card-member'); drawAsk(btn.dataset.live, btn.dataset.date); }

      btn.style.transform = 'scale(1.2)';
      setTimeout(() => { btn.style.transform = ''; }, 150);
    });
  }

  // Filter events
  const filterLive   = document.getElementById('tally-filter-live');
  const filterMonth  = document.getElementById('tally-filter-month');
  const filterArtist = document.getElementById('tally-filter-artist');
  const filterClear  = document.getElementById('tally-filter-clear');

  filterLive.addEventListener('input', () => { applyFilters(); updateTallyUrl(); });
  filterMonth.addEventListener('change', () => { applyFilters(); updateTallyUrl(); });
  filterArtist?.addEventListener('change', () => { applyFilters(); updateTallyUrl(); });
  filterClear.addEventListener('click', () => {
    filterLive.value = '';
    filterMonth.value = '';
    if (filterArtist) filterArtist.value = '';
    applyFilters();
    updateTallyUrl();
  });
}

function applyFilters() {
  const liveQuery   = document.getElementById('tally-filter-live').value.toLowerCase();
  const monthQuery  = document.getElementById('tally-filter-month').value;
  const artistQuery = document.getElementById('tally-filter-artist')?.value || '';

  const match = (liveName, date, artist) => {
    if (liveQuery && !liveName.toLowerCase().includes(liveQuery)) return false;
    if (monthQuery && !date.startsWith(monthQuery)) return false;
    if (artistQuery && artist !== artistQuery) return false;
    return true;
  };

  document.querySelectorAll('.tally-table tbody tr').forEach(row => {
    row.style.display = match(row.dataset.liveName || '', row.dataset.date || '', row.dataset.artist || '') ? '' : 'none';
  });
  document.querySelectorAll('.tally-card, .slot-ask').forEach(card => {
    card.style.display = match(card.dataset.liveName || '', card.dataset.date || '', card.dataset.artist || '') ? '' : 'none';
  });
}

function updateTotals(members) {
  const colTotals = {};
  members.forEach(m => { colTotals[m.id] = 0; });
  let grandTotal = 0;

  // 合計は日ごと（昼夜2公演の日も1回）
  const attMap = buildAttendanceLookup(), seen = new Set();
  document.querySelectorAll('.tally-table tbody tr').forEach(row => {
    const cells = [...row.querySelectorAll('.tally-cell')];
    cells.forEach(({ dataset: { live, date, member } }) => {
      const key = `${live}|${date}|${member}`;
      if (seen.has(key)) return;
      seen.add(key);
      if (lookupDayAttendance(attMap, live, date, member) !== 'going') return;
      colTotals[member]++;
      grandTotal++;
    });
    const rowTotalCell = row.querySelector('.row-total');
    if (rowTotalCell) rowTotalCell.textContent = cells.filter(c => c.dataset.status === 'going').length;
  });

  const footCells = document.querySelectorAll('.tally-table tfoot .col-total');
  members.forEach((m, idx) => {
    if (footCells[idx + 1]) footCells[idx + 1].textContent = colTotals[m.id];
  });
  if (footCells[members.length + 1]) {
    footCells[members.length + 1].textContent = grandTotal;
  }
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function escapeAttr(text) {
  return text.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
