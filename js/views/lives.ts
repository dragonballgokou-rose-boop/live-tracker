// @ts-nocheck — TODO: convert to strict TypeScript incrementally
// ============================================
// Lives Management View
// ============================================
import { getLives, addLive, updateLive, deleteLive, dropTourCopies, getMembers, getDayAttendanceStatus, setDayAttendance, getDatesForLive } from '../store.js';
import { showModal, closeModal, showToast, showConfirm, isJapaneseHoliday, resizeImageToBase64, DEFAULT_ARTIST, resolveDefaultArtistFilter, shortLiveName } from '../utils.js';
import { showLiveDetailsModal, showMemberDetailsModal } from './details.js';
import { glassPickHtml, bindGlassPick, type Pick } from '../components/GlassMenu.js';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

// ---- 日程ごとの開場・開演時間セクション ----
function getDateRange(dateStart, dateEnd) {
  if (!dateStart) return [];
  const start = new Date(dateStart);
  const end = dateEnd ? new Date(dateEnd) : new Date(dateStart);
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  const dates = [];
  const cur = new Date(start);
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

function renderDayTimesSection(dateStart, dateEnd, existingDayTimes, applyAllChecked = false) {
  const section = document.getElementById('live-day-times-section');
  if (!section) return;
  const dates = getDateRange(dateStart, dateEnd);
  if (dates.length === 0) {
    section.innerHTML = '<p style="font-size:12px;color:var(--text-tertiary);margin:4px 0 0;">先に開始日を入力してください</p>';
    return;
  }
  // 既存値をdateをキーにしたマップに
  const existingMap = {};
  (existingDayTimes || []).forEach(dt => { existingMap[dt.date] = dt; });

  const multiDay = dates.length > 1;
  const firstExisting = existingMap[dates[0]] || {};

  let html = '';

  if (multiDay) {
    const commonOpen = firstExisting.openTime || '';
    const commonStart = firstExisting.startTime || '';
    html += `
      <div style="margin-bottom:8px;">
        <label style="display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer;font-size:14px;color:var(--text-primary);user-select:none;-webkit-user-select:none;">
          <span style="flex:1;">全日程に同じ時間を設定</span>
          <span class="glass-switch"><input type="checkbox" id="day-times-apply-all" ${applyAllChecked ? 'checked' : ''} /><i></i></span>
        </label>
      </div>
      <div id="day-times-common-row" style="${applyAllChecked ? '' : 'display:none;'}padding:10px 0;border-bottom:${applyAllChecked ? 'none' : '1px solid var(--border-color)'};">
        <div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:8px;">全日程共通</div>
        <div style="display:flex;gap:12px;">
          <div style="flex:1;">
            <label style="font-size:11px;color:var(--text-tertiary);display:block;margin-bottom:4px;">開場</label>
            <input type="time" class="form-input" id="day-times-common-open" value="${commonOpen}" style="width:100%;box-sizing:border-box;" />
          </div>
          <div style="flex:1;">
            <label style="font-size:11px;color:var(--text-tertiary);display:block;margin-bottom:4px;">開演</label>
            <input type="time" class="form-input" id="day-times-common-start" value="${commonStart}" style="width:100%;box-sizing:border-box;" />
          </div>
        </div>
      </div>
      <div id="day-times-per-day" style="${applyAllChecked ? 'display:none;' : ''}">
    `;
  }

  html += dates.map((dateStr, i) => {
    const d = new Date(dateStr);
    const dateLabel = `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS[d.getDay()]})`;
    const dayLabel = multiDay ? `Day${i + 1}　${dateLabel}` : dateLabel;
    const existing = existingMap[dateStr] || {};
    const openVal = existing.openTime || '';
    const startVal = existing.startTime || '';
    return `<div class="day-time-row" data-date="${dateStr}" style="padding:10px 0;border-bottom:1px solid var(--border-color);">
      <div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:8px;">${dayLabel}</div>
      <div style="display:flex;gap:12px;">
        <div style="flex:1;">
          <label style="font-size:11px;color:var(--text-tertiary);display:block;margin-bottom:4px;">開場</label>
          <input type="time" class="form-input day-time-open" value="${openVal}" style="width:100%;box-sizing:border-box;" />
        </div>
        <div style="flex:1;">
          <label style="font-size:11px;color:var(--text-tertiary);display:block;margin-bottom:4px;">開演</label>
          <input type="time" class="form-input day-time-start" value="${startVal}" style="width:100%;box-sizing:border-box;" />
        </div>
      </div>
    </div>`;
  }).join('');

  if (multiDay) html += `</div>`; // day-times-per-day を閉じる

  section.innerHTML = html;

  // チェックボックスの切り替えイベント
  if (multiDay) {
    const checkbox = document.getElementById('day-times-apply-all');
    const commonRow = document.getElementById('day-times-common-row');
    const perDayDiv = document.getElementById('day-times-per-day');
    checkbox?.addEventListener('change', () => {
      const checked = checkbox.checked;
      commonRow.style.display = checked ? '' : 'none';
      commonRow.style.borderBottom = checked ? 'none' : '1px solid var(--border-color)';
      perDayDiv.style.display = checked ? 'none' : '';
    });
  }

  // 最後のrowのborder-bottomを消す
  const rows = section.querySelectorAll('.day-time-row');
  if (rows.length > 0) rows[rows.length - 1].style.borderBottom = 'none';
}

let livesFilter = 'upcoming'; // 'all' | 'upcoming' | 'past'
let livesTypeFilter = 'all';  // 'all' | 'live' | 'event'
let livesViewMode = 'tl';     // 'tl' | 'calendar'
let livesCalendarDate = new Date();
let activeFilterMemberIds = new Set();
let activeTourFilterId = null;     // null = 全て、string = ツアーIDで絞り込み
let activeArtistFilter = '';       // '' = 全て、文字列 = アーティスト名で絞り込み
let artistFilterInitialized = false; // 初回描画で既定アーティストを適用したか

// 折りたたみ状態（ツアーID→展開中かどうか）
const tourExpandState = new Map();

export function renderLives() {
  const content = document.getElementById('page-content');
  const allLives = getLives();

  // 初回のみ既定アーティスト（乃木坂46）で絞り込む。以降はユーザーの選択を尊重する。
  if (!artistFilterInitialized) {
    activeArtistFilter = resolveDefaultArtistFilter(allLives);
    artistFilterInitialized = true;
  }
  const members = getMembers();
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  // 子lives（parentId あり）をツアー別にまとめる
  const childrenByTour = new Map();
  allLives.forEach(l => {
    if (l.parentId) {
      if (!childrenByTour.has(l.parentId)) childrenByTour.set(l.parentId, []);
      childrenByTour.get(l.parentId).push(l);
    }
  });
  childrenByTour.forEach(arr => arr.sort((a, b) => new Date(a.dateStart || a.date || 0) - new Date(b.dateStart || b.date || 0)));

  // ツアーの実効的な終了日（子lives の最終日 or 自身の dateEnd）
  function tourEffectiveEnd(tour) {
    const children = childrenByTour.get(tour.id) || [];
    if (children.length > 0) {
      const last = children[children.length - 1];
      return new Date(last.dateEnd || last.dateStart || last.date || 0);
    }
    return tour.dateEnd ? new Date(tour.dateEnd) : (tour.dateStart ? new Date(tour.dateStart) : new Date(0));
  }

  // トップレベルのlives（parentId なし）だけを対象にフィルタ
  const topLevel = allLives.filter(l => !l.parentId);

  function effectiveStart(l) {
    if (l.dateStart || l.date) return new Date(l.dateStart || l.date);
    if (l.eventType === 'tour') {
      const children = childrenByTour.get(l.id) || [];
      if (children.length > 0) return new Date(children[0].dateStart || children[0].date || 0);
    }
    return new Date(0);
  }

  function effectiveEnd(l) {
    if (l.eventType === 'tour') return tourEffectiveEnd(l);
    const d = l.dateEnd || l.dateStart || l.date;
    return d ? new Date(d) : new Date(0);
  }

  const upcoming = topLevel.filter(l => { const e = effectiveEnd(l); e.setHours(0,0,0,0); return e >= now; })
    .sort((a, b) => effectiveStart(a) - effectiveStart(b));
  const past = topLevel.filter(l => { const e = effectiveEnd(l); e.setHours(0,0,0,0); return e < now; })
    .sort((a, b) => effectiveStart(b) - effectiveStart(a));
  const all = [...topLevel].sort((a, b) => effectiveStart(b) - effectiveStart(a));

  // ツアーフィルター適用時は子livesを直接表示
  let filtered;
  if (activeTourFilterId) {
    const tourChildren = childrenByTour.get(activeTourFilterId) || [];
    filtered = tourChildren.filter(l => {
      const e = effectiveEnd(l); e.setHours(0,0,0,0);
      if (livesFilter === 'upcoming') return e >= now;
      if (livesFilter === 'past') return e < now;
      return true;
    }).sort((a, b) => effectiveStart(a) - effectiveStart(b));
  } else {
    filtered = livesFilter === 'upcoming' ? upcoming
             : livesFilter === 'past'     ? past
             : all;
  }

  // メンバーフィルター（AND: 選択した全員が参戦しているライブ/ツアーのみ）
  if (activeFilterMemberIds.size > 0) {
    filtered = filtered.filter(live => {
      const candidates = live.eventType === 'tour'
        ? (childrenByTour.get(live.id) || [])
        : [live];
      return [...activeFilterMemberIds].every(memberId =>
        candidates.some(l => {
          const liveDates = getDatesForLive(l);
          return liveDates.some(d => getDayAttendanceStatus(l.id, d.dateStr, memberId) === 'going');
        })
      );
    });
  }

  // タイプフィルター（すべて/ライブ/イベント/ツアー/舞台）
  if (livesTypeFilter !== 'all') {
    filtered = filtered.filter(l => {
      const t = String(l.eventType || '').toLowerCase();
      const isTour  = t === 'tour'  || t === 'ツアー';
      const isEvent = t === 'event' || t === 'イベント';
      const isStage = t === 'stage' || t === '舞台';
      if (livesTypeFilter === 'tour')  return isTour;
      if (livesTypeFilter === 'stage') return isStage;
      if (livesTypeFilter === 'event') return isEvent;
      // 'live': 通常ライブ（ツアー/舞台/イベント以外）かつ ツアー子公演でないもの
      return !isTour && !isEvent && !isStage && !l.parentId;
    });
  }

  // アーティストフィルター
  if (activeArtistFilter) {
    filtered = filtered.filter(l => (l.artist || '') === activeArtistFilter);
  }

  // カウント（ツアー自体は除いて子livesを数える）
  // アーティストで絞り込み中は、表示中の一覧と数が食い違わないよう同じ条件で数える
  const countScopedLives = activeArtistFilter
    ? allLives.filter(l => (l.artist || '') === activeArtistFilter)
    : allLives;
  const countLives = l => l.eventType !== 'tour';
  const upcomingCount = countScopedLives.filter(l => countLives(l) && (() => { const e = new Date(l.dateEnd || l.dateStart || l.date || 0); e.setHours(0,0,0,0); return e >= now; })()).length;
  const pastCount    = countScopedLives.filter(l => countLives(l) && (() => { const e = new Date(l.dateEnd || l.dateStart || l.date || 0); e.setHours(0,0,0,0); return e < now; })()).length;

  /** ツアーの日程と場所を1行で（例: 7/3〜9/5・北海道、宮城 ほか5） */
  function tourSummary(tour) {
    const shows = childrenByTour.get(tour.id) || [];
    const s = effectiveStart(tour), e = shows.length ? new Date(Math.max(...shows.map(l => +effectiveEnd(l)))) : effectiveEnd(tour);
    const md = d => `${d.getMonth() + 1}/${d.getDate()}`;
    const parts = [];
    if (+s > 0) parts.push(md(s) === md(e) ? md(s) : `${md(s)}〜${s.getFullYear() === e.getFullYear() ? '' : `${e.getFullYear()}/`}${md(e)}`);
    const places = [...new Set(shows.map(l => (l.prefecture || extractPrefecture(l.venue || '') || '').replace(/[都府県]$/, '')).filter(Boolean))];
    const venues = [...new Set(shows.map(l => (l.venue || '').trim()).filter(Boolean))];
    if (places.length > 0) parts.push(places.length > 3 ? `${places.slice(0, 2).join('、')} ほか${places.length - 2}` : places.join('、'));
    else if (venues.length > 0) parts.push(venues.length > 2 ? `${venues[0]} ほか${venues.length - 1}` : venues.join('、'));
    return parts.join('・');
  }

  // ---- エントリHTMLビルダー ----
  function buildEntryHtml(live, isChild = false) {
    if (!live.dateStart && !live.date && live.eventType !== 'tour') return '';
    const hasDate = !!(live.dateStart || live.date);
    const startD = hasDate ? new Date(live.dateStart || live.date) : null;
    if (startD) startD.setHours(0, 0, 0, 0);
    const endD = live.dateEnd ? new Date(live.dateEnd) : null;
    if (endD) endD.setHours(0, 0, 0, 0);
    const lastDay = endD && startD && +endD > +startD ? endD : null;   // 1日だけの公演に「〜17」を付けない
    const lastD = endD || startD || new Date(0);
    const isPast = lastD < now;
    const isOngoing = startD && startD <= now && lastD >= now;
    const isWeekend = startD && (startD.getDay() === 0 || startD.getDay() === 6);

    const metaParts = [];
    if (live.artist && !isChild) metaParts.push(escapeHtml(live.artist));
    if (live.venue) {
      const pref = live.prefecture || extractPrefecture(live.venue);
      metaParts.push(pref ? `${escapeHtml(live.venue)}（${pref}）` : escapeHtml(live.venue));
    }
    let inlineTimePart = '';
    {
      // 時間表示（単日 or 全日程同一時間の場合にインライン表示）
      const liveDates = getDatesForLive(live);
      let openTime = '';
      let startTime = '';
      if (liveDates.length === 1) {
        const dt = (live.dayTimes || []).find(t => t.date === liveDates[0].dateStr);
        openTime  = dt?.openTime  || live.openTime  || '';
        startTime = dt?.startTime || live.startTime || '';
      } else if (liveDates.length > 1 && live.dayTimes?.length > 0) {
        const first = live.dayTimes[0];
        const allSame = live.dayTimes.every(dt =>
          dt.openTime === first.openTime && dt.startTime === first.startTime
        );
        if (allSame) {
          openTime  = first.openTime  || '';
          startTime = first.startTime || '';
        }
      }
      if (openTime || startTime) {
        const tp = [];
        if (openTime)  tp.push(`開場 ${escapeHtml(openTime)}`);
        if (startTime) tp.push(`開演 ${escapeHtml(startTime)}`);
        inlineTimePart = tp.join('　');
      }
    }
    // 複数日で日ごとに異なる時間の場合、連続する同じ時間をまとめて1行ずつ表示
    let perDayTimesHtml = '';
    {
      const liveDates2 = getDatesForLive(live);
      if (liveDates2.length > 1 && live.dayTimes?.length > 0) {
        const first = live.dayTimes[0];
        const allSame = live.dayTimes.every(dt =>
          dt.openTime === first.openTime && dt.startTime === first.startTime
        );
        if (!allSame) {
          // 連続する同じ時間のDayをグループ化
          const groups = [];
          let i = 0;
          while (i < live.dayTimes.length) {
            const cur = live.dayTimes[i];
            let j = i + 1;
            while (
              j < live.dayTimes.length &&
              live.dayTimes[j].openTime === cur.openTime &&
              live.dayTimes[j].startTime === cur.startTime
            ) j++;
            groups.push({ start: i, end: j - 1, dt: cur });
            i = j;
          }
          const lines = groups.map(g => {
            const tp = [];
            if (g.dt.openTime)  tp.push(`開場 ${escapeHtml(g.dt.openTime)}`);
            if (g.dt.startTime) tp.push(`開演 ${escapeHtml(g.dt.startTime)}`);
            if (!tp.length) return '';
            const dayLabel = g.start === g.end
              ? `Day${g.start + 1}`
              : `Day${g.start + 1}〜${g.end + 1}`;
            return `<div style="white-space:nowrap;">${dayLabel} ${tp.join(' ')}</div>`;
          }).filter(Boolean);
          if (lines.length > 0) {
            perDayTimesHtml = `<div style="font-size:11px;color:var(--text-tertiary);margin-bottom:4px;">${lines.join('')}</div>`;
          }
        }
      }
    }

    const statusBadge = isOngoing
      ? `<span class="badge badge-today" style="font-size:10px;padding:1px 8px;">開催中</span>`
      : !isPast
        ? `<span class="badge badge-upcoming" style="font-size:10px;padding:1px 8px;">予定</span>`
        : `<span class="badge badge-past" style="font-size:10px;padding:1px 8px;">終了</span>`;

    // 参戦メンバーチップ
    const liveDates = getDatesForLive(live);
    const goingChips = members.map(m => {
      const isGoing = liveDates.some(d => getDayAttendanceStatus(live.id, d.dateStr, m.id) === 'going');
      if (!isGoing) return '';
      const dot = m.avatar
        ? `<img src="${m.avatar}" style="width:14px;height:14px;border-radius:50%;object-fit:cover;flex-shrink:0;" />`
        : `<span style="width:8px;height:8px;border-radius:50%;background:${m.color};display:inline-block;flex-shrink:0;"></span>`;
      return `<span class="history-member-chip" style="background:${m.color}20;border-color:${m.color}55;color:${m.color};">${dot}${escapeHtml(m.nickname || m.name)}</span>`;
    }).join('');

    const liveColor = live.color || '#8B5CF6';
    const iconHtml = getLiveIconHtml(live, 22);
    const typeBadge = !isChild ? getEventTypeBadge(live) : '';

    if (isChild) {
      return `
        <div class="tour-child-entry${isPast ? ' history-entry-past' : ''}" style="--tint:${liveColor};" data-id="${live.id}">
          <div class="history-entry-date" style="min-width:36px;">
            ${startD ? `<span class="history-date-num" style="font-size:14px;">${startD.getDate()}</span>` : ''}
            ${startD ? `<span class="history-date-wd${isWeekend ? ' weekend' : ''}" style="font-size:10px;">${WEEKDAYS[startD.getDay()]}</span>` : ''}
            ${lastDay ? `<span class="history-date-end" style="font-size:10px;">〜${lastDay.getDate()}</span>` : ''}
          </div>
          <div class="history-entry-body" style="padding:6px 8px;">
            <div class="history-entry-title" onclick="showLiveDetailsModal('${live.id}')" style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;font-size:13px;">
              ${iconHtml}${escapeHtml(live.name)}
              <span style="margin-left:2px;">${statusBadge}</span>
            </div>
            ${metaParts.length > 0 ? `<div class="history-entry-meta">${metaParts.join(' · ')}</div>` : ''}
            ${inlineTimePart ? `<div class="history-entry-meta">${inlineTimePart}</div>` : ''}
            ${perDayTimesHtml}
            ${goingChips ? `<div class="history-entry-members">${goingChips}</div>` : ''}
            <div class="lives-entry-actions">
              <button class="btn btn-sm btn-secondary edit-live-btn" data-id="${live.id}" style="font-size:11px;padding:2px 8px;">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                編集
              </button>
              <button class="btn btn-sm btn-danger delete-live-btn" data-id="${live.id}" style="font-size:11px;padding:2px 8px;">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                削除
              </button>
            </div>
          </div>
        </div>`;
    }

    return `
      <div class="history-entry${isPast ? ' history-entry-past' : ''}" style="--tint:${liveColor};">
        ${hasDate ? `<div class="history-entry-date">
          <span class="history-date-num">${startD.getDate()}</span>
          <span class="history-date-wd${isWeekend ? ' weekend' : ''}">${WEEKDAYS[startD.getDay()]}</span>
          ${lastDay ? `<span class="history-date-end">〜${lastDay.getDate()}</span>` : ''}
        </div>` : `<div class="history-entry-date" style="min-width:36px;"></div>`}
        <div class="history-entry-body">
          <div class="history-entry-title" onclick="showLiveDetailsModal('${live.id}')" style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;">
            ${iconHtml}${escapeHtml(live.name)}
            ${typeBadge}
            <span style="margin-left:2px;">${statusBadge}</span>
          </div>
          ${metaParts.length > 0 ? `<div class="history-entry-meta">${metaParts.join(' · ')}</div>` : ''}
          ${inlineTimePart ? `<div class="history-entry-meta">${inlineTimePart}</div>` : ''}
          ${perDayTimesHtml}
          ${goingChips ? `<div class="history-entry-members">${goingChips}</div>` : ''}
          <div class="lives-entry-actions">
            <button class="btn btn-sm btn-secondary edit-live-btn" data-id="${live.id}">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              編集
            </button>
            <button class="btn btn-sm btn-danger delete-live-btn" data-id="${live.id}">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              削除
            </button>
          </div>
        </div>
      </div>`;
  }

  // ツアーエントリHTML（子livesを内包）- childrenを明示的に受け取る
  function buildTourGroupHtml(tour, children) {
    const liveColor = tour.color || '#8B5CF6';
    const allTourChildren = childrenByTour.get(tour.id) || [];
    // このスライスの最終日で過去判定
    const sliceLastD = children.length > 0 ? effectiveEnd(children[children.length - 1]) : tourEffectiveEnd(tour);
    const isPast    = sliceLastD < now;
    const isExpanded = tourExpandState.get(tour.id) !== false;
    const iconHtml  = getLiveIconHtml(tour, 18);

    // 日付範囲：各公演の日程を列挙（1公演1行）
    const fmtD = (d, showMonth = true) =>
      `${showMonth ? `${d.getMonth()+1}/` : ''}${d.getDate()}（${WEEKDAYS[d.getDay()]}）`;
    const dateRanges = children.map(c => {
      const cs = new Date(effectiveStart(c)); cs.setHours(0,0,0,0);
      const ce = new Date(effectiveEnd(c));   ce.setHours(0,0,0,0);
      const pref = c.prefecture || extractPrefecture(c.venue || '');
      const dateStr = cs.getTime() === ce.getTime()
        ? fmtD(cs)
        : `${fmtD(cs)}~${fmtD(ce, ce.getMonth() !== cs.getMonth())}`;
      return pref ? `${escapeHtml(pref)} · ${dateStr}` : dateStr;
    });

    // 全公演数（月をまたぐ場合も含めた合計）
    const totalCount = allTourChildren.length;
    const countLabel = totalCount !== children.length
      ? `${children.length}/${totalCount}公演`
      : `${children.length}公演`;

    const artistMeta = tour.artist ? `<div class="tour-group-meta-row"><span class="tour-group-meta">${escapeHtml(tour.artist)}</span></div>` : '';
    const datesMeta = dateRanges.map(r => `<div class="tour-group-meta-row"><span class="tour-group-meta">${r}</span></div>`).join('');

    const childrenHtml = children.map(c => buildEntryHtml(c, true)).join('');
    const addChildBtn = `<button class="btn btn-sm btn-secondary add-tour-child-btn" data-tour-id="${tour.id}">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      公演を追加
    </button>`;

    return `
      <div class="tour-group${isPast ? ' tour-group-past' : ''}" style="--tour-color:${liveColor};" data-tour-id="${tour.id}">
        <div class="tour-group-header" data-toggle-tour="${tour.id}">
          <span class="tour-expand-icon">${isExpanded ? '▾' : '▸'}</span>
          <div class="tour-group-title-area">
            <div class="tour-group-name-row">
              ${iconHtml}
              <span class="tour-group-name">${escapeHtml(tour.name)}</span>
              <span class="tour-group-count">${countLabel}</span>
            </div>
            ${artistMeta}${datesMeta}
          </div>
          <div class="tour-group-actions">
            <button class="btn btn-sm btn-secondary edit-live-btn" data-id="${tour.id}">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              編集
            </button>
            <button class="btn btn-sm btn-danger delete-live-btn" data-id="${tour.id}">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              削除
            </button>
          </div>
        </div>
        <div class="tour-children${isExpanded ? '' : ' tour-children-hidden'}">
          ${childrenHtml}
          ${addChildBtn}
        </div>
      </div>`;
  }

  // 年月グループ化（TL用）
  // ツアーは子livesを月ごとに分割して配置 → 同じツアーが複数月にまたがる場合も正確に表示
  // groups[key] = Array<{ type:'live', live } | { type:'tour', tour, children, sortDate }>
  const groups = {};
  const dateKey = d => (!d || d.getTime() === 0)
    ? '0000-00'
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

  filtered.forEach(live => {
    if (!activeTourFilterId && live.eventType === 'tour') {
      // ツアー：子livesを月ごとに振り分け
      const tourChildren = childrenByTour.get(live.id) || [];
      if (tourChildren.length === 0) {
        // 子なしツアーはツアー自身の日付で配置
        const key = dateKey(effectiveStart(live));
        if (!groups[key]) groups[key] = [];
        groups[key].push({ type: 'tour', tour: live, children: [], sortDate: effectiveStart(live) || new Date(0) });
      } else {
        // 月ごとに子をまとめ、それぞれの月にツアーグループを置く
        const childrenByMonth = {};
        tourChildren.forEach(c => {
          const key = dateKey(effectiveStart(c));
          if (!childrenByMonth[key]) childrenByMonth[key] = [];
          childrenByMonth[key].push(c);
        });
        Object.entries(childrenByMonth).forEach(([key, mc]) => {
          if (!groups[key]) groups[key] = [];
          groups[key].push({ type: 'tour', tour: live, children: mc, sortDate: effectiveStart(mc[0]) || new Date(0) });
        });
      }
    } else {
      const d = effectiveStart(live);
      const key = dateKey(d);
      if (!groups[key]) groups[key] = [];
      groups[key].push({ type: 'live', live, sortDate: d || new Date(0) });
    }
  });

  // 各月内をsortDateで昇順ソート
  Object.values(groups).forEach(arr => arr.sort((a, b) => a.sortDate - b.sortDate));

  const sortedKeys = (livesFilter === 'upcoming' || activeTourFilterId)
    ? Object.keys(groups).sort()
    : Object.keys(groups).sort().reverse();

  const timelineHtml = sortedKeys.map(key => {
    const [year, mon] = key.split('-');
    const entries = groups[key].map(entry => {
      if (entry.type === 'tour') return buildTourGroupHtml(entry.tour, entry.children);
      return buildEntryHtml(entry.live, !!activeTourFilterId);
    }).join('');
    const monthLabel = key === '0000-00' ? '未定' : `${year}年${parseInt(mon)}月`;

    return `
      <div class="history-month-group">
        <div class="history-month-label">${monthLabel}</div>
        <div class="history-month-entries">${entries}</div>
      </div>
    `;
  }).join('');

  // 絞り込み: アーティスト・ツアー・メンバー。横に並べず、押すと縦の一覧が開く
  const artistCounts = new Map();
  allLives.forEach(l => {
    const a = (l.artist || '').trim();
    if (!a) return;
    artistCounts.set(a, (artistCounts.get(a) || 0) + 1);
  });
  const artists = [...artistCounts.entries()].sort((a, b) => b[1] - a[1]);
  // 絞り込み中は必ず出す（既定で絞られた状態から「すべて」に戻せるように）
  const showArtistPick = artists.length > 1 || (activeArtistFilter !== '' && artists.length >= 1);
  // ツアーは、選んでいるアーティストの分だけを新しい順に。名前が似ていても日程と場所で見分けられるようにする
  const tours = allLives
    .filter(l => l.eventType === 'tour' && (!activeArtistFilter || (l.artist || '').trim() === activeArtistFilter))
    .sort((a, b) => effectiveStart(b) - effectiveStart(a));
  const picks: Pick[] = [];
  if (showArtistPick) picks.push({
    id: 'pick-artist', label: 'アーティスト', allLabel: 'すべて',
    options: artists.map(([name, count]) => ({ value: name, label: name, note: `${count}件` })),
    selected: activeArtistFilter ? [activeArtistFilter] : [],
    onChange: ([v]) => {
      activeArtistFilter = v || '';
      const tour = allLives.find(l => l.id === activeTourFilterId);
      if (tour && activeArtistFilter && (tour.artist || '').trim() !== activeArtistFilter) activeTourFilterId = null;
      renderLives();
    },
  });
  if (tours.length > 0) picks.push({
    id: 'pick-tour', label: 'ツアー', allLabel: 'すべて',
    options: tours.map(t => ({
      value: t.id,
      label: activeArtistFilter ? shortLiveName(t.name, t.artist) : t.name,
      sub: tourSummary(t),
      group: +effectiveStart(t) > 0 ? `${effectiveStart(t).getFullYear()}年` : '日程未定',
    })),
    selected: activeTourFilterId ? [activeTourFilterId] : [],
    onChange: ([v]) => {
      activeTourFilterId = v || null;
      // 「予定」を見ている時に終わったツアーを選ぶと空になるので、「全て」に切り替える
      const shows = childrenByTour.get(activeTourFilterId) || [];
      if (shows.length > 0 && livesFilter !== 'all' && !shows.some(l => (effectiveEnd(l) >= now) === (livesFilter === 'upcoming'))) livesFilter = 'all';
      renderLives();
    },
  });
  if (members.length > 0) picks.push({
    id: 'pick-member', label: 'メンバー', allLabel: '全員', multi: true,
    options: members.map(m => ({ value: m.id, label: m.nickname || m.name, color: m.color })),
    selected: [...activeFilterMemberIds],
    onChange: ids => { activeFilterMemberIds = new Set(ids); renderLives(); },
  });
  const picksHtml = picks.length ? `<div class="glass-picks">${picks.map(glassPickHtml).join('')}</div>` : '';

  const viewToggleHtml = `
    <div class="view-mode-toggle">
      <button class="view-mode-btn${livesViewMode === 'tl' ? ' active' : ''}" data-view="tl" title="タイムライン">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
      </button>
      <button class="view-mode-btn${livesViewMode === 'calendar' ? ' active' : ''}" data-view="calendar" title="カレンダー">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
      </button>
    </div>
  `;

  const allNonTourCount = countScopedLives.filter(l => l.eventType !== 'tour').length;

  // 「誤ってツアー化されて子公演が無い」tours を検知して復旧バナーを出す
  const orphanTours = allLives.filter(l =>
    l.eventType === 'tour' && !(childrenByTour.get(l.id)?.length),
  );
  const orphanBannerHtml = orphanTours.length > 0 ? `
    <div class="orphan-tour-banner">
      <div class="orphan-tour-banner-text">
        ⚠ 公演が 0 件のツアーが ${orphanTours.length} 件あります。<br>
        <span style="color:var(--text-tertiary);font-size:11px;">誤ってツアー化されて参戦記録・会場が見えなくなっている可能性があります。</span>
      </div>
      <button type="button" id="revert-orphan-tours-btn" class="btn btn-secondary btn-sm">
        ライブに一括復元
      </button>
    </div>
  ` : '';

  content.innerHTML = `
    ${orphanBannerHtml}
    <div class="section-header">
      <div style="display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="live-filter-bar">
            <button class="live-filter-btn${livesFilter === 'all' ? ' active' : ''}" data-filter="all">
              全て <span class="filter-count">${allNonTourCount}</span>
            </button>
            <button class="live-filter-btn${livesFilter === 'upcoming' ? ' active' : ''}" data-filter="upcoming">
              予定 <span class="filter-count">${upcomingCount}</span>
            </button>
            <button class="live-filter-btn${livesFilter === 'past' ? ' active' : ''}" data-filter="past">
              終了 <span class="filter-count">${pastCount}</span>
            </button>
          </div>
          ${viewToggleHtml}
        </div>
        <div class="history-filter" style="gap:6px;flex-wrap:wrap;">
          <button class="history-chip${livesTypeFilter === 'all' ? ' history-chip-active' : ''}" data-type="all">すべて</button>
          <button class="history-chip${livesTypeFilter === 'live' ? ' history-chip-active' : ''}" data-type="live">ライブ</button>
          <button class="history-chip${livesTypeFilter === 'event' ? ' history-chip-active' : ''}" data-type="event">イベント</button>
          <button class="history-chip${livesTypeFilter === 'tour' ? ' history-chip-active' : ''}" data-type="tour">ツアー</button>
          <button class="history-chip${livesTypeFilter === 'stage' ? ' history-chip-active' : ''}" data-type="stage">舞台</button>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;gap:6px;">
          <button id="add-record-btn" class="btn btn-secondary btn-sm" style="flex:1;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            参戦記録を追加
          </button>
          <button id="add-tour-btn" class="btn btn-secondary btn-sm" style="flex:1;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l19-9-9 19-2-8-8-2z"/></svg>
            ツアーを作成
          </button>
        </div>
        <button id="add-live-btn" class="btn btn-primary" style="width:100%;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          ライブを追加
        </button>
      </div>
    </div>

    ${picksHtml}

    ${livesViewMode === 'calendar'
      ? `<div class="card" style="padding:var(--space-md);"><div id="cal-container"></div></div>`
      : filtered.length > 0
        ? `<div class="history-timeline">${timelineHtml}</div>`
        : `<div class="card empty-state">
            <div class="empty-state-icon"><svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>
            <p class="empty-state-text">${activeTourFilterId ? 'このツアーの公演がありません' : activeFilterMemberIds.size > 0 ? '該当するライブがありません' : livesFilter === 'upcoming' ? '予定のライブがありません' : livesFilter === 'past' ? '終了したライブはありません' : 'まだライブが登録されていません'}</p>
            ${livesFilter === 'upcoming' && activeFilterMemberIds.size === 0 && !activeTourFilterId ? '<p style="color:var(--text-tertiary);font-size:14px;">「ライブを追加」ボタンから登録しましょう！</p>' : ''}
          </div>`
    }
  `;

  // ステータスフィルターボタン（全て/予定/終了）
  content.querySelectorAll('.live-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      livesFilter = btn.dataset.filter;
      renderLives();
    });
  });

  // タイプフィルターボタン（すべて/ライブ/イベント）
  content.querySelectorAll('[data-type]').forEach(btn => {
    btn.addEventListener('click', () => {
      livesTypeFilter = btn.dataset.type;
      renderLives();
    });
  });

  // ビューモード切替（TL ↔ カレンダー）
  content.querySelectorAll('.view-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      livesViewMode = btn.dataset.view;
      if (livesViewMode === 'calendar') {
        livesCalendarDate = new Date(); // 今月にリセット
      }
      renderLives();
    });
  });

  // カレンダー描画
  if (livesViewMode === 'calendar') {
    renderLivesCalendar(filtered, members, now, content);
  }

  picks.forEach(bindGlassPick);

  document.getElementById('add-record-btn')?.addEventListener('click', () => openQuickRecordModal(members));
  document.getElementById('add-tour-btn')?.addEventListener('click', () => openTourModal());
  document.getElementById('add-live-btn')?.addEventListener('click', () => openLiveModal());

  // 「公演 0 件のツアーを一括でライブに戻す」ボタン
  document.getElementById('revert-orphan-tours-btn')?.addEventListener('click', () => {
    const orphans = getLives().filter(l =>
      l.eventType === 'tour' &&
      !getLives().some(c => c.parentId === l.id),
    );
    if (orphans.length === 0) return;
    const names = orphans.slice(0, 5).map(l => `・${l.name}`).join('\n');
    const more = orphans.length > 5 ? `\n…他 ${orphans.length - 5} 件` : '';
    showConfirm(
      `${orphans.length} 件をライブに戻す`,
      `以下のツアーを通常のライブに戻します:\n\n${names}${more}\n\n` +
      `元々正しく公演が紐づいているツアーは対象外です。\n参戦記録・日程は保持されます。`,
      () => {
        for (const t of orphans) {
          updateLive(t.id, { eventType: 'live' });
        }
        showToast(`${orphans.length} 件をライブに戻しました`, 'success');
        renderLives();
      },
      '戻す',
    );
  });

  window.showLiveDetailsModal = showLiveDetailsModal;
  window.showMemberDetailsModal = showMemberDetailsModal;

  content.querySelectorAll('.edit-live-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const live = getLives().find(l => l.id === btn.dataset.id);
      if (!live) return;
      if (live.eventType === 'tour') openTourModal(live);
      else openLiveModal(live);
    });
  });

  content.querySelectorAll('.delete-live-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const live = getLives().find(l => l.id === btn.dataset.id);
      const isTour = live?.eventType === 'tour';
      const msg = isTour
        ? 'このツアーを削除しますか？\n（各公演は削除されず、単独のライブとして残ります）\nこの操作は取り消せません。'
        : 'このライブと関連する参戦記録を削除しますか？\nこの操作は取り消せません。';
      showConfirm(isTour ? 'ツアーを削除' : 'ライブを削除', msg, () => {
        if (isTour) {
          dropTourCopies(btn.dataset.id);
          // 子livesの parentId をクリア
          getLives().filter(l => l.parentId === btn.dataset.id).forEach(l => updateLive(l.id, { parentId: null }));
        }
        deleteLive(btn.dataset.id);
        showToast((isTour ? 'ツアー' : 'ライブ') + 'を削除しました', 'success');
        renderLives();
      });
    });
  });

  // ロゴ画像タップで拡大表示
  content.querySelectorAll('[data-live-logo]').forEach(img => {
    img.addEventListener('click', (e) => {
      e.stopPropagation();
      const src = img.dataset.liveLogo;
      if (src) showLiveLogoModal(src);
    });
  });

  // ツアー折りたたみ
  content.querySelectorAll('[data-toggle-tour]').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('button')) return; // 編集/削除ボタンは無視
      const tourId = el.dataset.toggleTour;
      const current = tourExpandState.get(tourId) !== false;
      tourExpandState.set(tourId, !current);
      const group = content.querySelector(`.tour-group[data-tour-id="${tourId}"]`);
      if (group) {
        group.querySelector('.tour-expand-icon').textContent = !current ? '▾' : '▸';
        group.querySelector('.tour-children').classList.toggle('tour-children-hidden', current);
      }
    });
  });

  // ツアーへの公演追加
  content.querySelectorAll('.add-tour-child-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tourId = btn.dataset.tourId;
      const tour = getLives().find(l => l.id === tourId);
      openLiveModal(null, tourId, tour);
    });
  });
}

// ---- ライブアイコン & カラー ----
const LIVE_ICONS = [
  '🎵', '🎶', '🎸', '🎹', '🎺', '🎻', '🥁', '🎤',
  '🎼', '🎧', '🎭', '🎪', '🏟', '✨', '⭐', '🌟',
  '💫', '🔥', '💎', '👑', '🎊', '🎉', '🌸', '🌺',
  '🌙', '☀️', '🌈', '❤️', '💜', '💙', '🤍', '🖤',
];

// パステルカラーパレット（ライブの雰囲気に合わせやすい柔らかいトーン）
const LIVE_COLORS = [
  '#FFB3C1', '#FFCBA4', '#FFE5A0', '#B5EAD7', '#AED6F1',
  '#C9B8F7', '#F9C6DD', '#F2B8B8', '#C8E6C9', '#B3D9FF',
  '#FFDCD1', '#D4F1C0', '#BCE3F5', '#E8D5F7', '#FFEAA7',
  '#F8C8D4', '#C2F0E8', '#D6CCFF', '#FCDFB2', '#D1F2EB',
  '#FF9AA2', '#FFCC99', '#B9FBC0', '#98F5E1', '#C0CAFF',
  '#F0B8D4', '#B8DCF0', '#D4B8F0', '#F0D4B8', '#B8F0D4',
];

// ---- SVGイベントアイコン ----
const EVENT_SVG_ICONS = [
  { id: 'camera',    label: '撮影会',   svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>` },
  { id: 'handshake', label: '握手会',   svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>` },
  { id: 'star',      label: '記念',     svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>` },
  { id: 'gift',      label: 'バースデー', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><path d="M12 22V7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>` },
  { id: 'award',     label: '授賞式',   svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg>` },
  { id: 'mic',       label: 'トーク',   svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>` },
  { id: 'heart',     label: '応援',     svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>` },
  { id: 'flag',      label: 'イベント', svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>` },
  { id: 'film',      label: '映画',     svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="17" x2="22" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/></svg>` },
  { id: 'tv',        label: '出演',     svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="15" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>` },
  { id: 'calendar',  label: '記念日',   svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>` },
  { id: 'map-pin',   label: '公演',     svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>` },
];

// アイコンHTML生成（絵文字 / SVG / 画像 を統一的に扱う）
// 子ライブで iconImg 未設定のときは 親ツアーの iconImg を優先的に継承する
// （子が 'svg:flag' 等のデフォルトアイコンを持っていても親の画像があればそちらを使う）
export function getLiveIconHtml(live, size = 22) {
  let eff = live;
  if (live.parentId && !live.iconImg) {
    const parent = getLives().find(l => l.id === live.parentId);
    if (parent?.iconImg) {
      eff = { ...live, iconImg: parent.iconImg };
    } else if (parent?.icon && !live.icon) {
      eff = { ...live, icon: parent.icon, color: live.color || parent.color };
    }
  }
  if (eff.iconImg) {
    return `<img src="${eff.iconImg}" class="live-icon-img" data-live-logo="${eff.iconImg}" style="width:${size}px;height:${size}px;border-radius:5px;object-fit:cover;flex-shrink:0;margin-right:5px;vertical-align:middle;cursor:zoom-in;" />`;
  }
  if (eff.icon && eff.icon.startsWith('svg:')) {
    const def = EVENT_SVG_ICONS.find(i => i.id === eff.icon.slice(4));
    if (def) {
      const color = eff.color || 'currentColor';
      const svgWithSize = def.svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
      return `<span style="width:${size}px;height:${size}px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;margin-right:5px;color:${color};">${svgWithSize}</span>`;
    }
  }
  if (eff.icon) return `<span style="margin-right:4px;">${eff.icon}</span>`;
  return '';
}

/** ロゴ画像を大きく表示するモーダルを開く */
export function showLiveLogoModal(imgSrc: string) {
  if (!imgSrc) return;
  const html = `
    <div style="display:flex;align-items:center;justify-content:center;padding:8px 0;">
      <img src="${escapeAttr(imgSrc)}" alt="" style="max-width:100%;max-height:70vh;border-radius:12px;box-shadow:0 8px 40px rgba(0,0,0,0.5);object-fit:contain;" />
    </div>
  `;
  showModal('ロゴ', html);
}

// イベントタイプバッジ
function getEventTypeBadge(live) {
  if (live.eventType === 'tour')  return `<span class="badge-event-type badge-event-tour">ツアー</span>`;
  if (live.eventType === 'event') return `<span class="badge-event-type badge-event-event">イベント</span>`;
  if (live.eventType === 'stage') return `<span class="badge-event-type badge-event-stage">舞台</span>`;
  return '';
}

export function getEventTypeBadgeExport(live) { return getEventTypeBadge(live); }

// ---- ツアー追加・編集モーダル ----
function openTourModal(tour = null) {
  const isEdit = !!tour;
  const selIcon  = tour?.icon || 'svg:map-pin';
  const selColor = tour?.color || '#C9B8F7';
  const isSvgIcon = selIcon.startsWith('svg:');
  const svgDef = isSvgIcon ? EVENT_SVG_ICONS.find(i => i.id === selIcon.slice(4)) : null;
  const previewContent = tour?.iconImg
    ? `<img id="live-icon-preview-img" src="${tour.iconImg}" style="width:100%;height:100%;object-fit:cover;" />`
    : isSvgIcon && svgDef
      ? `<span id="live-icon-preview-emoji" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:${selColor};">${svgDef.svg.replace('<svg ', '<svg width="32" height="32" ')}</span>`
      : `<span id="live-icon-preview-emoji" style="font-size:28px;">${selIcon}</span>`;

  showModal(isEdit ? 'ツアーを編集' : 'ツアーを作成', `
    <form id="live-form">
      <div class="form-group">
        <label class="form-label" for="live-name">ツアー名 <span style="color: var(--accent-red)">*</span></label>
        <input type="text" id="live-name" class="form-input" placeholder="例: SUMMER TOUR 2026" value="${isEdit ? escapeAttr(tour.name) : ''}" required />
      </div>
      <div class="form-row" style="gap:12px;align-items:flex-start;">
        <div class="form-group" style="flex:0 0 auto;">
          <label class="form-label">アイコン・カラー</label>
          <div style="display:flex;gap:10px;align-items:flex-start;">
            <div id="live-icon-preview" style="width:56px;height:56px;border-radius:8px;background:rgba(255,255,255,0.06);border:2px solid ${selColor};display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;font-size:28px;cursor:pointer;" title="クリックして画像を選択">
              ${previewContent}
            </div>
            <div class="avatar-upload-actions" style="display:flex;flex-direction:column;gap:6px;">
              <button type="button" class="btn btn-secondary btn-sm" id="live-icon-upload-btn">画像を選択</button>
              ${tour?.iconImg ? `<button type="button" class="btn btn-sm btn-danger" id="live-icon-remove-btn">削除</button>` : ''}
            </div>
          </div>
          <input type="file" id="live-icon-file-input" accept="image/*" style="display:none;" />
          <input type="hidden" id="live-iconImg" value="${tour?.iconImg ? escapeAttr(tour.iconImg) : ''}" />
        </div>
        <div style="flex:1;min-width:0;">
          <div class="form-group" style="margin-bottom:6px;">
            <div class="live-icon-picker" id="live-icon-picker" style="max-height:74px;overflow-y:auto;">
              ${LIVE_ICONS.map(ic => `<button type="button" class="live-icon-option${ic === selIcon ? ' selected' : ''}" data-icon="${ic}">${ic}</button>`).join('')}
            </div>
          </div>
          <div class="form-group" style="margin-bottom:8px;">
            <div class="svg-icon-picker" id="svg-icon-picker">
              ${EVENT_SVG_ICONS.map(ic => `<button type="button" class="svg-icon-option${selIcon === 'svg:'+ic.id ? ' selected' : ''}" data-svg-icon="${ic.id}" title="${ic.label}">${ic.svg.replace('<svg ', `<svg width="18" height="18" `)}</button>`).join('')}
            </div>
          </div>
          <input type="hidden" id="live-icon" value="${escapeAttr(selIcon)}" />
          <div class="form-group" style="margin-bottom:0;">
            <div class="color-picker" id="live-color-picker" style="grid-template-columns:repeat(10,26px);gap:5px;">
              ${LIVE_COLORS.map(c => `<div class="color-option${c === selColor ? ' selected' : ''}" style="width:26px;height:26px;background:${c}" data-color="${c}"></div>`).join('')}
            </div>
            <input type="hidden" id="live-color" value="${escapeAttr(selColor)}" />
          </div>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="live-artist">アーティスト</label>
        <input type="text" id="live-artist" class="form-input" placeholder="例: 乃木坂46" value="${isEdit ? escapeAttr(tour.artist || '') : escapeAttr(DEFAULT_ARTIST)}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="live-memo">メモ</label>
        <textarea id="live-memo" class="form-input" rows="2" placeholder="備考があれば入力">${isEdit ? escapeHtml(tour.memo || '') : ''}</textarea>
      </div>
      <input type="hidden" id="live-event-type" value="tour" />
      <input type="hidden" id="live-date-start" value="" />
      <input type="hidden" id="live-date-end" value="" />
      <input type="hidden" id="live-pref" value="${isEdit ? escapeAttr(tour.prefecture || '') : ''}" />
      <input type="hidden" id="live-venue" value="${isEdit ? escapeAttr(tour.venue || '') : ''}" />
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">キャンセル</button>
        ${isEdit ? `<button type="button" class="btn btn-secondary" id="tour-to-live-btn" style="color:var(--accent-amber);">ライブに戻す</button>` : ''}
        <button type="submit" class="btn btn-primary">${isEdit ? '更新' : 'ツアーを作成'}</button>
      </div>
    </form>
  `);

  setupIconColorPickers(tour);

  document.getElementById('live-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const data = {
      name: document.getElementById('live-name').value.trim(),
      artist: document.getElementById('live-artist').value.trim(),
      dateStart: '', dateEnd: '', venue: '', prefecture: '',
      memo: document.getElementById('live-memo').value.trim(),
      icon: document.getElementById('live-icon').value || 'svg:map-pin',
      iconImg: document.getElementById('live-iconImg').value || '',
      color: document.getElementById('live-color').value || '#C9B8F7',
      eventType: 'tour',
      parentId: null,
    };
    if (!data.name) { showToast('ツアー名は必須です', 'error'); return; }
    if (isEdit) {
      updateLive(tour.id, data);
      showToast('ツアーを更新しました', 'success');
    } else {
      addLive(data);
      showToast('ツアーを作成しました', 'success');
    }
    closeModal();
    renderLives();
  });

  // 「ライブに戻す」: ツアー化で参戦記録・会場が見えなくなった場合の復旧用。
  // ツアー親は通常 venue / prefecture が空なので、子公演から継承して戻す。
  document.getElementById('tour-to-live-btn')?.addEventListener('click', () => {
    if (!isEdit) return;
    const children = getLives()
      .filter(l => l.parentId === tour.id)
      .sort((a, b) => (a.dateStart || '').localeCompare(b.dateStart || ''));

    const first = children[0];
    const dates = children.map(c => c.dateStart).filter(Boolean).sort();

    const confirmMsg = children.length > 0
      ? `このツアーを通常のライブに戻します。\n` +
        `・子公演 ${children.length} 件は削除され、ツアー本体に吸収されます\n` +
        `・会場・都道府県・日程は最初の子公演から引き継ぎます\n` +
        `・参戦記録は ID 紐付けなので残ります\n\n戻しますか？`
      : `このツアーを通常のライブに戻します。\n` +
        `・参戦記録はそのまま残ります\n\n戻しますか？`;

    showConfirm('ツアーをライブに戻す', confirmMsg, () => {
      // 親の空フィールドを子から補完
      const updates: Partial<typeof tour> = { eventType: 'live', parentId: null };
      if (!tour.venue      && first?.venue)      updates.venue      = first.venue;
      if (!tour.prefecture && first?.prefecture) updates.prefecture = first.prefecture;
      if (!tour.dateStart  && dates.length > 0)  updates.dateStart  = dates[0];
      if (!tour.dateEnd    && dates.length > 0)  updates.dateEnd    = dates[dates.length - 1];

      dropTourCopies(tour.id);
      updateLive(tour.id, updates);

      // 子公演は削除（親が同じ日程を持つようになったので重複を避ける）
      for (const child of children) {
        deleteLive(child.id);
      }

      closeModal();
      showToast(`ライブに戻しました${children.length ? `（子公演 ${children.length} 件を吸収）` : ''}`, 'success');
      renderLives();
    }, '戻す');
  });
}

// アイコン・カラーピッカーの共通セットアップ
function setupIconColorPickers(existingItem = null) {
  document.getElementById('live-icon-upload-btn')?.addEventListener('click', () => {
    document.getElementById('live-icon-file-input').click();
  });
  document.getElementById('live-icon-file-input')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    resizeImageToBase64(file, 200, (base64) => {
      document.getElementById('live-iconImg').value = base64;
      const preview = document.getElementById('live-icon-preview');
      preview.innerHTML = `<img id="live-icon-preview-img" src="${base64}" style="width:100%;height:100%;object-fit:cover;" />`;
      if (!document.getElementById('live-icon-remove-btn')) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.id = 'live-icon-remove-btn'; btn.className = 'btn btn-sm';
        btn.style.cssText = 'color:#ff8f8f;';
        btn.textContent = '削除';
        btn.addEventListener('click', removeLiveIconFn);
        document.querySelector('.avatar-upload-actions').appendChild(btn);
      }
    });
  });
  function removeLiveIconFn() {
    document.getElementById('live-iconImg').value = '';
    const icon = document.getElementById('live-icon').value;
    const isSvg = icon.startsWith('svg:');
    if (isSvg) {
      const def = EVENT_SVG_ICONS.find(i => i.id === icon.slice(4));
      const color = document.getElementById('live-color').value || '#C9B8F7';
      document.getElementById('live-icon-preview').innerHTML = def
        ? `<span id="live-icon-preview-emoji" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:${color};">${def.svg.replace('<svg ', `<svg width="32" height="32" `)}</span>`
        : `<span id="live-icon-preview-emoji" style="font-size:28px;">${icon}</span>`;
    } else {
      document.getElementById('live-icon-preview').innerHTML = `<span id="live-icon-preview-emoji" style="font-size:28px;">${icon}</span>`;
    }
    document.getElementById('live-icon-remove-btn')?.remove();
  }
  document.getElementById('live-icon-remove-btn')?.addEventListener('click', removeLiveIconFn);
  document.getElementById('live-icon-preview')?.addEventListener('click', () => {
    document.getElementById('live-icon-file-input').click();
  });
  document.querySelectorAll('.live-icon-option').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.live-icon-option').forEach(b => b.classList.remove('selected'));
      document.querySelectorAll('.svg-icon-option').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      document.getElementById('live-icon').value = btn.dataset.icon;
      if (!document.getElementById('live-iconImg').value) {
        const el = document.getElementById('live-icon-preview-emoji');
        if (el) { el.textContent = btn.dataset.icon; el.style.color = ''; }
        else document.getElementById('live-icon-preview').innerHTML = `<span id="live-icon-preview-emoji" style="font-size:28px;">${btn.dataset.icon}</span>`;
      }
    });
  });
  document.querySelectorAll('.svg-icon-option').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.live-icon-option').forEach(b => b.classList.remove('selected'));
      document.querySelectorAll('.svg-icon-option').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      const svgId = btn.dataset.svgIcon;
      document.getElementById('live-icon').value = 'svg:' + svgId;
      if (!document.getElementById('live-iconImg').value) {
        const color = document.getElementById('live-color').value || '#C9B8F7';
        const def = EVENT_SVG_ICONS.find(i => i.id === svgId);
        if (def) {
          document.getElementById('live-icon-preview').innerHTML = `<span id="live-icon-preview-emoji" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:${color};">${def.svg.replace('<svg ', `<svg width="32" height="32" `)}</span>`;
        }
      }
    });
  });
  document.querySelectorAll('#live-color-picker .color-option').forEach(opt => {
    opt.addEventListener('click', () => {
      document.querySelectorAll('#live-color-picker .color-option').forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      document.getElementById('live-color').value = opt.dataset.color;
      document.getElementById('live-icon-preview').style.borderColor = opt.dataset.color;
      const iconVal = document.getElementById('live-icon').value;
      if (iconVal.startsWith('svg:') && !document.getElementById('live-iconImg').value) {
        const el = document.getElementById('live-icon-preview-emoji');
        if (el) el.style.color = opt.dataset.color;
      }
    });
  });
}

// ---- ライブ追加・編集モーダル ----
function openLiveModal(live = null, defaultParentId = null, parentTour = null) {
  const isEdit = !!live;
  const selEventType = live?.eventType || 'live';
  const selIcon  = live?.icon || (selEventType === 'event' ? 'svg:flag' : '🎵');
  const selColor = live?.color || (parentTour?.color || '#C9B8F7');
  const selParentId = live?.parentId || defaultParentId || '';

  // 既存ツアー一覧（自分以外）
  const allLives = getLives();
  const tours = allLives.filter(l => l.eventType === 'tour' && l.id !== live?.id);

  // 毎年ある名前や似た名前を見分けるため、名前に年が無いツアーには年を添える
  const tourYear = t => {
    const y = (t.dateStart || allLives.find(l => l.parentId === t.id)?.dateStart || '').slice(0, 4);
    return y && !t.name.includes(y) ? `（${y}年）` : '';
  };
  const isSvgIcon = selIcon.startsWith('svg:');
  const svgDef = isSvgIcon ? EVENT_SVG_ICONS.find(i => i.id === selIcon.slice(4)) : null;
  const previewContent = live?.iconImg
    ? `<img id="live-icon-preview-img" src="${live.iconImg}" style="width:100%;height:100%;object-fit:cover;" />`
    : isSvgIcon && svgDef
      ? `<span id="live-icon-preview-emoji" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:${selColor};">${svgDef.svg.replace('<svg ', '<svg width="32" height="32" ')}</span>`
      : `<span id="live-icon-preview-emoji" style="font-size:28px;">${selIcon}</span>`;

  const title = isEdit
    ? (selEventType === 'event' ? 'イベントを編集' : 'ライブを編集')
    : (defaultParentId ? `公演を追加（${parentTour?.name || 'ツアー'}）` : 'ライブを追加');

  // ツアー選択オプション
  const tourOptions = tours.length > 0
    ? `<select id="live-parent-id" class="form-input">
        <option value="">─ ツアーなし（単独） ─</option>
        ${tours.map(t => `<option value="${escapeAttr(t.id)}"${selParentId === t.id ? ' selected' : ''}>${escapeHtml(t.name)}${tourYear(t)}</option>`).join('')}
      </select>`
    : `<div style="color:var(--text-tertiary);font-size:13px;padding:6px 0;">
        ツアーがまだありません。<button type="button" id="create-tour-link" class="btn btn-sm btn-secondary" style="margin-left:6px;">ツアーを作成</button>
      </div>
      <input type="hidden" id="live-parent-id" value="${escapeAttr(selParentId)}" />`;

  showModal(title, `
    <form id="live-form">
      <!-- 種別タブ（ライブ / イベント） -->
      <div class="form-group" style="margin-bottom:12px;">
        <label class="form-label" style="margin-bottom:6px;">種別</label>
        <div class="event-type-tabs" id="event-type-tabs">
          <button type="button" class="event-type-tab${selEventType !== 'event' ? ' active' : ''}" data-type="live"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>ライブ</button>
          <button type="button" class="event-type-tab${selEventType === 'event' ? ' active' : ''}" data-type="event"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/></svg>イベント</button>
        </div>
        <input type="hidden" id="live-event-type" value="${selEventType === 'event' ? 'event' : 'live'}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="live-name">名前 <span style="color: var(--accent-red)">*</span></label>
        <input type="text" id="live-name" class="form-input" placeholder="例: SUMMER SONIC 2026" value="${isEdit ? escapeAttr(live.name) : (defaultParentId && parentTour ? escapeAttr(parentTour.name + ' ') : '')}" required />
      </div>
      <!-- アイコン・カラー -->
      <div class="form-row" style="gap:12px;align-items:flex-start;">
        <div class="form-group" style="flex:0 0 auto;">
          <label class="form-label">アイコン・カラー</label>
          <div style="display:flex;gap:10px;align-items:flex-start;">
            <div id="live-icon-preview" style="width:56px;height:56px;border-radius:8px;background:rgba(255,255,255,0.06);border:2px solid ${selColor};display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;font-size:28px;cursor:pointer;" title="クリックして画像を選択">
              ${previewContent}
            </div>
            <div class="avatar-upload-actions" style="display:flex;flex-direction:column;gap:6px;">
              <button type="button" class="btn btn-secondary btn-sm" id="live-icon-upload-btn">画像を選択</button>
              ${live?.iconImg ? `<button type="button" class="btn btn-sm btn-danger" id="live-icon-remove-btn">削除</button>` : ''}
            </div>
          </div>
          <input type="file" id="live-icon-file-input" accept="image/*" style="display:none;" />
          <input type="hidden" id="live-iconImg" value="${live?.iconImg ? escapeAttr(live.iconImg) : ''}" />
        </div>
        <div style="flex:1;min-width:0;">
          <div class="form-group" style="margin-bottom:6px;">
            <div class="live-icon-picker" id="live-icon-picker" style="max-height:74px;overflow-y:auto;">
              ${LIVE_ICONS.map(ic => `<button type="button" class="live-icon-option${ic === selIcon ? ' selected' : ''}" data-icon="${ic}">${ic}</button>`).join('')}
            </div>
          </div>
          <div class="form-group" style="margin-bottom:8px;">
            <div class="svg-icon-picker" id="svg-icon-picker">
              ${EVENT_SVG_ICONS.map(ic => `<button type="button" class="svg-icon-option${selIcon === 'svg:'+ic.id ? ' selected' : ''}" data-svg-icon="${ic.id}" title="${ic.label}">${ic.svg.replace('<svg ', `<svg width="18" height="18" `)}</button>`).join('')}
            </div>
          </div>
          <input type="hidden" id="live-icon" value="${escapeAttr(selIcon)}" />
          <div class="form-group" style="margin-bottom:0;">
            <div class="color-picker" id="live-color-picker" style="grid-template-columns:repeat(10,26px);gap:5px;">
              ${LIVE_COLORS.map(c => `<div class="color-option${c === selColor ? ' selected' : ''}" style="width:26px;height:26px;background:${c}" data-color="${c}"></div>`).join('')}
            </div>
            <input type="hidden" id="live-color" value="${escapeAttr(selColor)}" />
          </div>
        </div>
      </div>
      <!-- アーティスト -->
      <div class="form-group">
        <label class="form-label" for="live-artist">アーティスト</label>
        <input type="text" id="live-artist" class="form-input" placeholder="例: 乃木坂46" value="${isEdit ? escapeAttr(live.artist || '') : escapeAttr(DEFAULT_ARTIST)}" />
      </div>
      <!-- 日付 -->
      <div class="form-group">
        <label class="form-label" for="live-date-start">開始日 <span style="color: var(--accent-red);">*</span></label>
        <input type="date" id="live-date-start" class="form-input" value="${isEdit ? toDateInputValue(live.dateStart || live.date) : ''}" required />
      </div>
      <div class="form-group">
        <label class="form-label" for="live-date-end">終了日 <span style="color: var(--text-tertiary); font-size: 12px;">(複数日の場合)</span></label>
        <input type="date" id="live-date-end" class="form-input" value="${isEdit ? toDateInputValue(live.dateEnd) : ''}" />
      </div>
      <!-- 開場・開演時間（日程ごと）-->
      <div class="form-group">
        <label class="form-label">開場・開演時間</label>
        <div id="live-day-times-section"></div>
      </div>
      <!-- 会場 -->
      <div class="form-row">
        <div class="form-group" style="flex: 2;">
          <label class="form-label" for="live-venue">会場</label>
          <input type="text" id="live-venue" class="form-input" placeholder="例: 幕張メッセ" value="${isEdit ? escapeAttr(live.venue || '') : ''}" />
        </div>
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="live-pref">都道府県 <span style="color: var(--text-tertiary); font-size: 11px;">（自動検出）</span></label>
          <input type="text" id="live-pref" class="form-input" placeholder="例: 神奈川" value="${isEdit ? escapeAttr(live.prefecture || '') : ''}" />
        </div>
      </div>
      <!-- ツアー選択 -->
      <div class="form-group" id="live-parent-section">
        <label class="form-label" for="live-parent-id">
          ツアー
          <span style="font-size:11px;color:var(--text-tertiary);margin-left:4px;">（任意）</span>
        </label>
        ${tourOptions}
      </div>
      <!-- メモ -->
      <div class="form-group">
        <label class="form-label" for="live-memo">メモ</label>
        <textarea id="live-memo" class="form-input" rows="2" placeholder="備考があれば入力">${isEdit ? escapeHtml(live.memo || '') : ''}</textarea>
      </div>
      ${isEdit ? buildAttendanceSection(live) : ''}
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">キャンセル</button>
        <button type="submit" class="btn btn-primary">${isEdit ? '更新' : '追加'}</button>
      </div>
    </form>
  `);

  if (isEdit) setupAttendanceToggles();
  setupIconColorPickers(live);

  // 種別タブ切替（ライブ / イベント）
  document.querySelectorAll('.event-type-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.event-type-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('live-event-type').value = tab.dataset.type;
    });
  });

  // 日程ごとの時間セクション初期描画とイベント設定
  {
    const initDayTimes = isEdit ? (live.dayTimes || (live.openTime || live.startTime
      ? [{ date: live.dateStart || live.date || '', openTime: live.openTime || '', startTime: live.startTime || '' }]
      : [])) : [];
    // 全日程が同じ時間の場合は「全日程に同じ時間を設定」を自動チェック
    const initApplyAll = initDayTimes.length > 1 && initDayTimes.every(dt =>
      dt.openTime === initDayTimes[0].openTime && dt.startTime === initDayTimes[0].startTime
    );
    renderDayTimesSection(
      document.getElementById('live-date-start').value,
      document.getElementById('live-date-end').value,
      initDayTimes,
      initApplyAll
    );
    const refreshDayTimes = () => {
      // 現在入力済みの値を保持して再描画
      const applyAll = document.getElementById('day-times-apply-all')?.checked || false;
      const currentVals = {};
      if (applyAll) {
        const commonOpen = document.getElementById('day-times-common-open')?.value || '';
        const commonStart = document.getElementById('day-times-common-start')?.value || '';
        getDateRange(
          document.getElementById('live-date-start').value,
          document.getElementById('live-date-end').value
        ).forEach(dateStr => {
          currentVals[dateStr] = { date: dateStr, openTime: commonOpen, startTime: commonStart };
        });
      } else {
        document.querySelectorAll('#live-day-times-section .day-time-row').forEach(row => {
          currentVals[row.dataset.date] = {
            date: row.dataset.date,
            openTime: row.querySelector('.day-time-open')?.value || '',
            startTime: row.querySelector('.day-time-start')?.value || '',
          };
        });
      }
      renderDayTimesSection(
        document.getElementById('live-date-start').value,
        document.getElementById('live-date-end').value,
        Object.values(currentVals),
        applyAll
      );
    };
    document.getElementById('live-date-start')?.addEventListener('change', refreshDayTimes);
    document.getElementById('live-date-end')?.addEventListener('change', refreshDayTimes);
  }

  // 会場入力で都道府県を自動検出
  document.getElementById('live-venue')?.addEventListener('blur', () => {
    const venue = document.getElementById('live-venue').value;
    const prefInput = document.getElementById('live-pref');
    if (venue && !prefInput.value) { const pref = extractPrefecture(venue); if (pref) prefInput.value = pref; }
  });

  // ツアーなしの場合「ツアーを作成」ボタン
  document.getElementById('create-tour-link')?.addEventListener('click', () => {
    closeModal();
    openTourModal();
  });

  document.getElementById('live-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const eventType = document.getElementById('live-event-type').value || 'live';
    const dateStart = document.getElementById('live-date-start').value;
    const dateEnd = document.getElementById('live-date-end').value;
    const parentId = document.getElementById('live-parent-id')?.value || '';

    // 日程ごとの時間を収集
    const dayTimesData = [];
    const applyAll = document.getElementById('day-times-apply-all')?.checked || false;
    if (applyAll) {
      const commonOpen = document.getElementById('day-times-common-open')?.value || '';
      const commonStart = document.getElementById('day-times-common-start')?.value || '';
      getDateRange(dateStart, dateEnd).forEach(dateStr => {
        dayTimesData.push({ date: dateStr, openTime: commonOpen, startTime: commonStart });
      });
    } else {
      document.querySelectorAll('#live-day-times-section .day-time-row').forEach(row => {
        const date = row.dataset.date;
        const openTime = row.querySelector('.day-time-open')?.value || '';
        const startTime = row.querySelector('.day-time-start')?.value || '';
        if (date) dayTimesData.push({ date, openTime, startTime });
      });
    }
    // 後方互換: 1日目の値をトップレベルにも保持
    const firstDay = dayTimesData[0] || {};

    const data = {
      name: document.getElementById('live-name').value.trim(),
      artist: document.getElementById('live-artist').value.trim(),
      dateStart: dateStart || '',
      dateEnd: dateEnd || '',
      venue: document.getElementById('live-venue').value.trim(),
      prefecture: document.getElementById('live-pref').value.trim(),
      openTime: firstDay.openTime || '',
      startTime: firstDay.startTime || '',
      dayTimes: dayTimesData,
      memo: document.getElementById('live-memo').value.trim(),
      icon: document.getElementById('live-icon').value || '🎵',
      iconImg: document.getElementById('live-iconImg').value || '',
      color: document.getElementById('live-color').value || '#C9B8F7',
      eventType,
      parentId: parentId || null,
    };

    if (!data.name) { showToast('名前は必須です', 'error'); return; }
    if (!data.dateStart) { showToast('開始日は必須です', 'error'); return; }
    if (data.dateEnd && data.dateStart && data.dateEnd < data.dateStart) {
      showToast('終了日は開始日以降にしてください', 'error'); return;
    }

    const typeLabel = eventType === 'event' ? 'イベント' : 'ライブ';
    if (isEdit) {
      updateLive(live.id, data);
      showToast(`${typeLabel}を更新しました`, 'success');
    } else {
      addLive(data);
      showToast(`${typeLabel}を追加しました`, 'success');
    }

    closeModal();
    renderLives();
  });
}

// ---- 参戦状況セクション（編集モーダル用）----
function buildAttendanceSection(live) {
  const members = getMembers();
  if (members.length === 0) return '';
  const dates = getDatesForLive(live);
  if (dates.length === 0) return '';

  const isMulti = dates.length > 1;

  function sty(status) {
    if (status === 'going') return { label: '○', color: 'var(--accent-green)', border: 'var(--accent-green)' };
    if (status === 'planned') return { label: '△', color: '#38bdf8', border: '#38bdf8' };
    if (status === 'not-going' || status === 'not_going') return { label: '×', color: 'var(--accent-red)', border: 'var(--accent-red)' };
    return { label: '?', color: 'var(--text-tertiary)', border: 'var(--border-color)' };
  }

  const daysHtml = dates.map(d => {
    const wd = WEEKDAYS[d.date.getDay()];
    const membersHtml = members.map(m => {
      const status = getDayAttendanceStatus(live.id, d.dateStr, m.id);
      const s = sty(status);
      return `
        <button type="button" class="att-toggle-btn"
          data-live-id="${live.id}" data-date="${d.dateStr}" data-member-id="${m.id}" data-status="${status}"
          style="border-color:${s.border};">
          <span class="att-toggle-avatar" style="background:${m.color};">${m.avatar ? `<img src="${m.avatar}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;" />` : escapeHtml(m.name.charAt(0))}</span>
          <span class="att-toggle-label" style="color:${s.color};">${s.label}</span>
          <span class="att-toggle-name">${escapeHtml(m.nickname || m.name)}</span>
        </button>
      `;
    }).join('');

    return isMulti
      ? `<div class="att-day-row">
          <span class="att-day-head">Day${d.dayNum}<br><small>${parseInt(d.dateStr.slice(5, 7))}/${parseInt(d.dateStr.slice(8))}(${wd})</small></span>
          <div class="att-members-row">${membersHtml}</div>
        </div>`
      : `<div class="att-members-row">${membersHtml}</div>`;
  }).join('');

  return `
    <div class="form-group">
      <label class="form-label">参戦状況 <span style="font-size:11px;color:var(--text-tertiary);">タップで切替（?→△→○→×）</span></label>
      <div class="att-section${isMulti ? ' att-section-multi' : ''}">
        ${daysHtml}
      </div>
    </div>
  `;
}

function setupAttendanceToggles() {
  const cycle = { undecided: 'planned', planned: 'going', going: 'not-going', 'not-going': 'undecided' };
  const display = {
    going: { label: '○', color: 'var(--accent-green)', border: 'var(--accent-green)' },
    planned: { label: '△', color: '#38bdf8', border: '#38bdf8' },
    'not-going': { label: '×', color: 'var(--accent-red)', border: 'var(--accent-red)' },
    undecided: { label: '?', color: 'var(--text-tertiary)', border: 'var(--border-color)' }
  };

  document.querySelectorAll('.att-toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const { liveId, date, memberId } = btn.dataset;
      const next = cycle[btn.dataset.status] || 'going';
      setDayAttendance(liveId, date, memberId, next);
      btn.dataset.status = next;
      const d = display[next];
      btn.querySelector('.att-toggle-label').textContent = d.label;
      btn.querySelector('.att-toggle-label').style.color = d.color;
      btn.style.borderColor = d.border;
    });
  });
}

// ---- 参戦記録を追加（クイックモーダル）----
function openQuickRecordModal(members) {
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const attendanceMap = new Map();

  function calcDates(startVal, endVal) {
    if (!startVal) return [];
    const result = [];
    const cursor = new Date(startVal);
    const last = endVal ? new Date(endVal) : new Date(startVal);
    cursor.setHours(0, 0, 0, 0);
    last.setHours(0, 0, 0, 0);
    if (cursor > last) return [];
    let dayNum = 1;
    while (cursor <= last) {
      const y = cursor.getFullYear();
      const m = String(cursor.getMonth() + 1).padStart(2, '0');
      const d = String(cursor.getDate()).padStart(2, '0');
      result.push({ dateStr: `${y}-${m}-${d}`, dayNum, wd: WEEKDAYS[cursor.getDay()] });
      cursor.setDate(cursor.getDate() + 1);
      dayNum++;
    }
    return result;
  }

  function memberGridHtml(dateStr) {
    const selected = attendanceMap.get(dateStr) || new Set();
    return members.map(m => `
      <button type="button" class="qr-member-btn${selected.has(m.id) ? ' qr-member-btn-selected' : ''}"
        data-member-id="${m.id}" data-date="${dateStr}" style="--qr-color:${m.color};">
        <span class="qr-member-avatar" style="background:${m.color};">${escapeHtml(m.name.charAt(0))}</span>
        <span class="qr-member-name">${escapeHtml(m.nickname || m.name)}</span>
      </button>
    `).join('');
  }

  function renderAttendance() {
    const startVal = document.getElementById('qr-date-start')?.value;
    const endVal = document.getElementById('qr-date-end')?.value;
    const dates = calcDates(startVal, endVal);
    const container = document.getElementById('qr-attendance-container');
    if (!container || !members.length) return;
    const isMulti = dates.length > 1;
    container.innerHTML = `
      <div class="form-group">
        <label class="form-label">${isMulti ? '日程別 参戦メンバー' : '参戦メンバー（複数選択可）'}</label>
        ${dates.map(d => `
          ${isMulti ? `<div class="qr-day-label">Day ${d.dayNum}<span style="font-weight:400;margin-left:4px;">${parseInt(d.dateStr.slice(5,7))}/${parseInt(d.dateStr.slice(8))}(${d.wd})</span></div>` : ''}
          <div class="qr-members-grid" style="${isMulti ? 'margin-bottom:10px;' : ''}">${memberGridHtml(d.dateStr)}</div>
        `).join('')}
      </div>
    `;
    container.querySelectorAll('.qr-member-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const memberId = btn.dataset.memberId;
        const dateStr = btn.dataset.date;
        if (!attendanceMap.has(dateStr)) attendanceMap.set(dateStr, new Set());
        const set = attendanceMap.get(dateStr);
        if (set.has(memberId)) { set.delete(memberId); btn.classList.remove('qr-member-btn-selected'); }
        else { set.add(memberId); btn.classList.add('qr-member-btn-selected'); }
      });
    });
  }

  showModal('参戦記録を追加', `
    <form id="qr-form">
      <div class="form-group">
        <label class="form-label" for="qr-name">ライブ名 <span style="color:var(--accent-red)">*</span></label>
        <input type="text" id="qr-name" class="form-input" placeholder="例: 乃木坂46 32nd Single 握手会" required />
      </div>
      <div class="form-group">
        <label class="form-label" for="qr-artist">アーティスト</label>
        <input type="text" id="qr-artist" class="form-input" placeholder="例: 乃木坂46" value="${escapeAttr(DEFAULT_ARTIST)}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="qr-date-start">日付 <span style="color:var(--accent-red)">*</span></label>
        <input type="date" id="qr-date-start" class="form-input" value="${todayStr}" required />
      </div>
      <div class="form-group">
        <label class="form-label" for="qr-date-end">終了日 <span style="color:var(--text-tertiary);font-size:12px;">(複数日の場合)</span></label>
        <input type="date" id="qr-date-end" class="form-input" />
      </div>
      <div class="form-row">
        <div class="form-group" style="flex:2;">
          <label class="form-label" for="qr-venue">会場</label>
          <input type="text" id="qr-venue" class="form-input" placeholder="例: 幕張メッセ" />
        </div>
        <div class="form-group" style="flex:1;">
          <label class="form-label" for="qr-pref">都道府県</label>
          <input type="text" id="qr-pref" class="form-input" placeholder="例: 千葉" />
        </div>
      </div>
      <div id="qr-attendance-container"></div>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">キャンセル</button>
        <button type="submit" class="btn btn-primary">保存</button>
      </div>
    </form>
  `);

  renderAttendance();
  document.getElementById('qr-date-start')?.addEventListener('change', renderAttendance);
  document.getElementById('qr-date-end')?.addEventListener('change', renderAttendance);
  document.getElementById('qr-venue')?.addEventListener('blur', () => {
    const venue = document.getElementById('qr-venue').value;
    const prefInput = document.getElementById('qr-pref');
    if (venue && !prefInput.value) { const pref = extractPrefecture(venue); if (pref) prefInput.value = pref; }
  });

  document.getElementById('qr-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const dateStart = document.getElementById('qr-date-start').value;
    const dateEnd = document.getElementById('qr-date-end').value;
    if (!document.getElementById('qr-name').value.trim() || !dateStart) {
      showToast('ライブ名と日付は必須です', 'error'); return;
    }
    if (dateEnd && dateEnd < dateStart) { showToast('終了日は開始日以降にしてください', 'error'); return; }
    const newLive = addLive({
      name: document.getElementById('qr-name').value.trim(),
      artist: document.getElementById('qr-artist').value.trim(),
      dateStart, dateEnd: dateEnd || '',
      venue: document.getElementById('qr-venue').value.trim(),
      prefecture: document.getElementById('qr-pref').value.trim(),
      memo: ''
    });
    const dates = calcDates(dateStart, dateEnd);
    let totalGoing = 0;
    dates.forEach(d => {
      (attendanceMap.get(d.dateStr) || new Set()).forEach(memberId => {
        setDayAttendance(newLive.id, d.dateStr, memberId, 'going');
        totalGoing++;
      });
    });
    closeModal();
    showToast(totalGoing > 0 ? '参戦記録を保存しました' : 'ライブを追加しました', 'success');
    livesFilter = 'past'; // 追加後は終了タブへ（過去の記録なら）
    renderLives();
  });
}

// ---- カレンダービュー ----
function renderLivesCalendar(filteredLives, members, now, content) {
  const year = livesCalendarDate.getFullYear();
  const month = livesCalendarDate.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const nowStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;

  // ツアーを子ライブに展開（カレンダー用）
  const allLivesData = getLives();
  const calItems = [];
  filteredLives.forEach(live => {
    if (live.eventType === 'tour') {
      allLivesData.filter(l => l.parentId === live.id).forEach(child => calItems.push(child));
    } else {
      calItems.push(live);
    }
  });

  // dateStr → lives マップ
  const dayMap = {};
  calItems.forEach(live => {
    getDatesForLive(live).forEach(({ dateStr }) => {
      if (!dayMap[dateStr]) dayMap[dateStr] = [];
      if (!dayMap[dateStr].find(l => l.id === live.id)) dayMap[dateStr].push(live);
    });
  });

  // 選択メンバーの参戦日セットを構築（黄枠強調用）
  const memberHighlightDays = new Set();
  if (activeFilterMemberIds.size > 0) {
    calItems.forEach(live => {
      getDatesForLive(live).forEach(({ dateStr }) => {
        for (const memberId of activeFilterMemberIds) {
          if (getDayAttendanceStatus(live.id, dateStr, memberId) === 'going') {
            memberHighlightDays.add(dateStr);
            break;
          }
        }
      });
    });
  }

  let cells = Array(firstDow).fill('<div class="cal-day cal-day-empty"></div>').join('');
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    const dayLives = dayMap[ds] || [];
    const isToday = ds === nowStr;
    const isMemberHighlight = memberHighlightDays.has(ds);
    const dow = new Date(year, month, d).getDay();
    const events = dayLives.map(live => {
      const lastD = new Date(live.dateEnd || live.dateStart || live.date);
      lastD.setHours(0,0,0,0);
      const isPast = lastD < now;
      const goingDots = members
        .filter(m => getDayAttendanceStatus(live.id, ds, m.id) === 'going')
        .slice(0, 5)
        .map(m => m.avatar
          ? `<img src="${m.avatar}" style="width:6px;height:6px;border-radius:50%;object-fit:cover;" />`
          : `<span style="width:5px;height:5px;border-radius:50%;background:${m.color};display:inline-block;flex-shrink:0;"></span>`)
        .join('');
      const evColor = live.color || 'rgba(139,92,246,0.4)';
      const evBg = isPast ? 'rgba(255,255,255,0.05)' : `${evColor}28`;
      // 親ツアーの iconImg を子公演に継承（getLiveIconHtml と同じロジックを小サイズで）
      let eff = live;
      if (live.parentId && !live.iconImg) {
        const parent = allLivesData.find(l => l.id === live.parentId);
        if (parent?.iconImg) eff = { ...live, iconImg: parent.iconImg };
        else if (parent?.icon && !live.icon) eff = { ...live, icon: parent.icon };
      }
      let evIconHtml = '';
      if (eff.iconImg) {
        evIconHtml = `<img src="${eff.iconImg}" style="width:10px;height:10px;border-radius:2px;object-fit:cover;flex-shrink:0;vertical-align:middle;margin-right:2px;" />`;
      } else if (eff.icon && eff.icon.startsWith('svg:')) {
        const def = EVENT_SVG_ICONS.find(i => i.id === eff.icon.slice(4));
        if (def) {
          const svgSmall = def.svg.replace('<svg ', '<svg width="10" height="10" ');
          evIconHtml = `<span style="display:inline-flex;flex-shrink:0;margin-right:2px;color:${eff.color || 'currentColor'};">${svgSmall}</span>`;
        }
      } else if (eff.icon) {
        evIconHtml = `<span style="font-size:9px;margin-right:1px;">${eff.icon}</span>`;
      }
      return `<div class="cal-event${isPast ? ' cal-event-past' : ''}" onclick="window.showLiveDetailsModal('${live.id}')" title="${escapeAttr(live.name)}" style="background:${evBg};--tint:${evColor};">
        <span class="cal-event-name" style="display:flex;align-items:center;">${evIconHtml}${escapeHtml(live.name)}</span>
        ${goingDots ? `<div class="cal-member-dots">${goingDots}</div>` : ''}
      </div>`;
    }).join('');
    const cellHighlightStyle = isMemberHighlight
      ? (isToday ? 'box-shadow:inset 0 0 0 2px #facc15;' : 'border-color:#facc15;border-width:2px;')
      : '';
    cells += `<div class="cal-day${isToday ? ' cal-day-today' : ''}${dayLives.length ? ' cal-day-has-event' : ''}" style="${cellHighlightStyle}">
      <span class="cal-day-num${(isJapaneseHoliday(ds)||dow===0) ? ' weekend' : dow===6 ? ' saturday' : ''}">${d}</span>
      ${events}
    </div>`;
  }

  const html = `
    <div class="cal-nav">
      <button class="cal-nav-btn" id="cal-prev">‹</button>
      <span class="cal-month-label">${year}年${month+1}月</span>
      <button class="cal-nav-btn" id="cal-next">›</button>
    </div>
    <div class="cal-weekdays">${['日','月','火','水','木','金','土'].map((w,i)=>`<div class="cal-wd${i===0?' weekend':i===6?' saturday':''}">${w}</div>`).join('')}</div>
    <div class="cal-grid">${cells}</div>
  `;

  const container = content.querySelector('#cal-container');
  if (!container) return;
  container.innerHTML = html;
  container.querySelector('#cal-prev')?.addEventListener('click', () => {
    livesCalendarDate = new Date(year, month - 1, 1);
    renderLivesCalendar(filteredLives, members, now, content);
  });
  container.querySelector('#cal-next')?.addEventListener('click', () => {
    livesCalendarDate = new Date(year, month + 1, 1);
    renderLivesCalendar(filteredLives, members, now, content);
  });
}

// ---- Utilities ----
export function extractPrefecture(venue) {
  if (!venue) return '';
  const prefectures = ['北海道','青森','岩手','宮城','秋田','山形','福島','茨城','栃木','群馬','埼玉','千葉','東京','神奈川','新潟','富山','石川','福井','山梨','長野','岐阜','静岡','愛知','三重','滋賀','京都','大阪','兵庫','奈良','和歌山','鳥取','島根','岡山','広島','山口','徳島','香川','愛媛','高知','福岡','佐賀','長崎','熊本','大分','宮崎','鹿児島','沖縄'];
  for (const pref of prefectures) {
    if (venue.includes(pref)) return pref;
  }
  const cityMap = {
    '横浜':'神奈川','川崎':'神奈川','相模原':'神奈川','藤沢':'神奈川','横須賀':'神奈川',
    '幕張':'千葉','船橋':'千葉','柏':'千葉',
    'さいたま':'埼玉','浦和':'埼玉','川越':'埼玉',
    '仙台':'宮城',
    '名古屋':'愛知','豊橋':'愛知','豊田':'愛知',
    '札幌':'北海道','旭川':'北海道',
    '神戸':'兵庫','西宮':'兵庫','尼崎':'兵庫','姫路':'兵庫',
    '堺':'大阪','吹田':'大阪','豊中':'大阪',
    '金沢':'石川',
    '静岡':'静岡','浜松':'静岡',
    '宇都宮':'栃木',
    '那覇':'沖縄','宜野湾':'沖縄',
    '広島':'広島','岡山':'岡山','新潟':'新潟','熊本':'熊本','福岡':'福岡','北九州':'福岡',
  };
  for (const [city, pref] of Object.entries(cityMap)) {
    if (venue.includes(city)) return pref;
  }
  return '';
}

export function formatDateRange(live) {
  const start = new Date(live.dateStart || live.date);
  const startStr = `${start.getMonth() + 1}/${start.getDate()}`;
  if (live.dateEnd) {
    const end = new Date(live.dateEnd);
    if (start.toDateString() === end.toDateString()) return startStr;
    const endStr = (start.getMonth() === end.getMonth())
      ? `${end.getDate()}`
      : `${end.getMonth() + 1}/${end.getDate()}`;
    return `${startStr}〜${endStr}`;
  }
  return startStr;
}

function toDateInputValue(dateStr) {
  if (!dateStr) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}

function escapeAttr(text) {
  return String(text ?? '').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

