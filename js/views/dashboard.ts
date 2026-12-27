// @ts-nocheck — TODO: convert to strict TypeScript incrementally
// ============================================
// Dashboard View
// ============================================
import { getLives, getMembers, getStats, getDayAttendanceStatus, getDatesForLive, buildAttendanceLookup, lookupDayAttendance } from '../store.js';
import { formatDateRange, getLiveIconHtml, getEventTypeBadgeExport } from './lives.js';
import { showLiveDetailsModal, showMemberDetailsModal } from './details.js';
import { openHeard } from './setlist.js';
import { glassPickHtml, bindGlassPick, type Pick } from '../components/GlassMenu.js';
import { isJapaneseHoliday, memberAvatarHtml, resolveDefaultArtistFilter, shortLiveName } from '../utils.js';
import { calendarShows } from '../calendarShows.js';
import { ticketSectionHtml, bindTicketSection } from './ticket.js';
import { fetchPhotoRates, getMemberRateHistory, rankClass as photoRankClass } from '../photoRates.js';
import { monthSwipe, showPane } from '../components/MonthSwipe.js';
import { bindMonthPick, liveRange, monthButtonHtml, ymOf } from '../components/MonthPick.js';

let dashboardViewMode = 'tl';      // 'tl' | 'calendar'
let dashboardCalendarDate = null;  // null = use current month on first load
let activeArtistFilter = '';       // '' = 全て、文字列 = アーティスト名で絞り込み
let artistFilterInitialized = false;

export function renderDashboard() {
  const stats = getStats();
  // ツアー全体と中の公演が両方並ぶと同じ物に見えるので、公演に分かれているツアーは公演の方だけ出す
  const saved = getLives();
  const parentIds = new Set(saved.map(l => l.parentId).filter(Boolean));
  const allLives = saved.filter(l => l.eventType !== 'tour' || !parentIds.has(l.id));
  const members = getMembers();

  // 初回のみ既定アーティスト（乃木坂46）で絞り込む。以降はユーザーの選択を尊重する。
  if (!artistFilterInitialized) {
    activeArtistFilter = resolveDefaultArtistFilter(allLives);
    artistFilterInitialized = true;
  }

  // 日程まわりの表示（直近のライブ / カレンダー / 月別スケジュール）は絞り込み後を使う。
  // 上部の統計カードは「総ライブ数」等の全体値なので絞り込まない。
  const lives = activeArtistFilter
    ? allLives.filter(l => (l.artist || '').trim() === activeArtistFilter)
    : allLives;
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  // レンダリング中ずっと同じ参戦データを参照するので、一度だけ Map 化して使い回す
  const attMap = buildAttendanceLookup();

  if (!dashboardCalendarDate) dashboardCalendarDate = new Date(now.getFullYear(), now.getMonth(), 1);

  const upcomingLives = lives
    .filter(l => new Date(l.dateEnd || l.dateStart || l.date) >= now)
    .slice(0, 5);

  // アーティストの絞り込み（絞り込み中は必ず出して「すべて」に戻せるようにする）
  const artistCounts = new Map();
  allLives.forEach(l => {
    const a = (l.artist || '').trim();
    if (!a) return;
    artistCounts.set(a, (artistCounts.get(a) || 0) + 1);
  });
  const artists = [...artistCounts.entries()].sort((a, b) => b[1] - a[1]);
  const artistPick: Pick | null = artists.length > 1 || (activeArtistFilter !== '' && artists.length >= 1) ? {
    id: 'pick-artist', label: 'アーティスト', allLabel: 'すべて',
    options: artists.map(([name, count]) => ({ value: name, label: name, note: `${count}件` })),
    selected: activeArtistFilter ? [activeArtistFilter] : [],
    onChange: ([v]) => { activeArtistFilter = v || ''; renderDashboard(); },
  } : null;
  const artistFilterHtml = artistPick ? `<div class="glass-picks">${glassPickHtml(artistPick)}</div>` : '';

  const viewToggleHtml = `
    <div class="view-mode-toggle">
      <button class="view-mode-btn${dashboardViewMode === 'tl' ? ' active' : ''}" data-view="tl" title="リスト">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
      </button>
      <button class="view-mode-btn${dashboardViewMode === 'calendar' ? ' active' : ''}" data-view="calendar" title="カレンダー">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
      </button>
    </div>
  `;

  const content = document.getElementById('page-content');
  content.innerHTML = `
    ${ticketSectionHtml()}
    <!-- Stats -->
    <div class="stats-grid">
      <a href="#/lives" class="card stat-card" style="--stat-color: var(--accent-purple)">
        <div class="stat-label"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:5px;"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>総ライブ数</div>
        <div class="stat-value">${stats.totalLives}</div>
        <div class="stat-meta">予定: ${stats.upcomingLives} / 終了: ${stats.pastLives}</div>
      </a>
      <a href="#/members" class="card stat-card" style="--stat-color: var(--accent-cyan)">
        <div class="stat-label"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:5px;"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>メンバー数</div>
        <div class="stat-value">${stats.totalMembers}</div>
      </a>
      <a href="#/tally" class="card stat-card" style="--stat-color: var(--accent-green)">
        <div class="stat-label"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:5px;"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/><line x1="2" y1="20" x2="22" y2="20"/></svg>総参戦数</div>
        <div class="stat-value">${stats.totalGoing}</div>
      </a>
      <a href="#/tally" class="card stat-card" style="--stat-color: var(--accent-amber)">
        <div class="stat-label"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:5px;"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/><line x1="2" y1="20" x2="22" y2="20"/></svg>参戦率</div>
        <div class="stat-value">${stats.attendanceRate}%</div>
      </a>
    </div>

    <!-- 聴いた曲・真夏の全国ツアー2026 セトリまとめ -->
    <div class="upcoming-section">
      ${members.length > 0 ? `<button type="button" class="card heard-card" id="open-heard">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h11M3 11h11M3 16h6"/><path d="M17 17V7l4 2"/><circle cx="14.5" cy="17" r="2.5"/></svg>
        <span><b>聴いた曲</b><small>参戦した公演のセトリから、曲ごとの回数を数えます</small></span>
        <span class="heard-open">開く →</span>
      </button>` : ''}
      <a href="setlist-natsu-2026.html?app=1" class="card" style="display:flex;align-items:center;gap:12px;text-decoration:none;background:linear-gradient(135deg,rgba(23,162,154,.18),rgba(232,119,34,.18));">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;color:var(--accent-amber);"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:14px;">真夏の全国ツアー2026 セトリまとめ</div>
          <div style="font-size:12px;color:var(--text-secondary);">全7都市14公演のセットリスト・事件簿・日程表</div>
        </div>
        <span style="margin-left:auto;font-size:12px;color:var(--text-secondary);flex-shrink:0;">開く →</span>
      </a>
    </div>

    <!-- Date-based Schedule -->
    ${lives.length > 0 && members.length > 0 ? `
    <div class="upcoming-section">
      <div class="section-header">
        <div style="display:flex;align-items:center;gap:10px;">
          <h2 class="section-title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px;margin-right:6px;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>日付別 参加スケジュール</h2>
          ${viewToggleHtml}
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <button id="cal-prev" class="btn btn-secondary btn-sm">‹</button>
          ${monthButtonHtml('cal-month', '', 'cal-month-label')}
          <button id="cal-next" class="btn btn-secondary btn-sm">›</button>
        </div>
      </div>
      <div class="card" style="padding:0;overflow:hidden;">
        <div id="date-schedule"></div>
      </div>
    </div>
    ` : ''}

    <!-- Member Ranking -->
    ${members.length > 0 ? `
    <div class="upcoming-section">
      <div class="section-header">
        <h2 class="section-title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px;margin-right:6px;"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>メンバー別参戦数</h2>
      </div>
      <div class="card">
        <div class="member-ranking">
          ${getMemberRanking(members, lives, attMap)}
        </div>
      </div>
    </div>
    ` : ''}

    <!-- Upcoming Lives -->
    <div class="upcoming-section">
      ${artistFilterHtml}
      <div class="section-header">
        <h2 class="section-title"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-4px;margin-right:6px;"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>直近のライブ</h2>
        ${upcomingLives.length > 0 ? `<a href="#/lives" class="btn btn-secondary btn-sm">すべて見る →</a>` : ''}
      </div>
      ${upcomingLives.length > 0 ? `
        <div class="live-list">
          ${upcomingLives.map(live => renderLiveCard(live)).join('')}
        </div>
      ` : `
        <div class="card empty-state">
          <div class="empty-state-icon"><svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>
          <p class="empty-state-text">${activeArtistFilter ? `${escapeHtml(activeArtistFilter)}のライブがありません` : 'まだライブが登録されていません'}</p>
          <a href="#/lives" class="btn btn-primary">ライブを追加する</a>
        </div>
      `}
    </div>
  `;

  if (artistPick) bindGlassPick(artistPick);
  bindTicketSection();
  document.getElementById('open-heard')?.addEventListener('click', openHeard);

  if (lives.length > 0 && members.length > 0) {
    // View toggle
    content.querySelectorAll('.view-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        dashboardViewMode = btn.dataset.view;
        renderDashboard();
      });
    });

    // Month navigation helper
    let swipe = null;
    const showLabel = () => {
      const label = document.getElementById('cal-month-label');
      if (label) {
        const y = dashboardCalendarDate.getFullYear();
        const m = dashboardCalendarDate.getMonth() + 1;
        label.textContent = `${y}年${m}月`;
      }
    };
    const updateSchedule = () => {
      showLabel();
      if (dashboardViewMode === 'calendar') {
        swipe = renderDashboardCalendar(lives, members, now, attMap, showLabel);
      } else {
        renderDateSchedule(dashboardCalendarDate, lives, members, now, attMap);
      }
    };

    document.getElementById('cal-prev')?.addEventListener('click', () => {
      if (swipe) { swipe.move(-1); return; }
      dashboardCalendarDate = new Date(dashboardCalendarDate.getFullYear(), dashboardCalendarDate.getMonth() - 1, 1);
      updateSchedule();
    });
    document.getElementById('cal-next')?.addEventListener('click', () => {
      if (swipe) { swipe.move(1); return; }
      dashboardCalendarDate = new Date(dashboardCalendarDate.getFullYear(), dashboardCalendarDate.getMonth() + 1, 1);
      updateSchedule();
    });
    bindMonthPick('cal-month', {
      value: () => ymOf(dashboardCalendarDate), range: liveRange,
      onPick: ym => { dashboardCalendarDate = new Date(`${ym}-01T00:00:00`); updateSchedule(); showPane(document.getElementById('date-schedule')); },
    });

    updateSchedule();
  }

  // ランキング行のレート sparkline を非同期で埋める（メンバーがいる時のみ）
  if (members.length > 0) {
    renderDashboardMemberRateTrends();
  }
}

// ---------- Helper: day number class ----------
function dayClass(dow, dateStr) {
  const isHol = isJapaneseHoliday(dateStr);
  if (isHol || dow === 0) return 'weekend';
  if (dow === 6) return 'saturday';
  return '';
}

// ---------- TL View (list of dates with events) ----------
function renderDateSchedule(month, lives, members, now, attMap) {
  const container = document.getElementById('date-schedule');
  if (!container) return;

  const year = month.getFullYear();
  const mon = month.getMonth();

  const dateMap = {};
  lives.forEach(live => {
    const start = new Date(live.dateStart || live.date);
    const end = live.dateEnd ? new Date(live.dateEnd) : new Date(start);
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);
    const cursor = new Date(start);
    let dayNum = 1;
    const totalDays = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
    while (cursor <= end) {
      if (cursor.getFullYear() === year && cursor.getMonth() === mon) {
        const ds = toDateStr(cursor);
        if (!dateMap[ds]) dateMap[ds] = [];
        dateMap[ds].push({ live, dayLabel: totalDays > 1 ? `Day${dayNum}` : null });
      }
      cursor.setDate(cursor.getDate() + 1);
      dayNum++;
    }
  });

  const sortedDates = Object.keys(dateMap).sort();

  if (sortedDates.length === 0) {
    // ライブのある、いちばん近い前後の月へ移れるようにする
    const ym = d => d.getFullYear() * 12 + d.getMonth(), cur = year * 12 + mon;
    const at = lives.flatMap(l => { const s = l.dateStart || l.date; return s ? [ym(new Date(s)), ym(new Date(l.dateEnd || s))] : []; });
    const prev = Math.max(...at.filter(x => x < cur)), next = Math.min(...at.filter(x => x > cur));
    const go = (x, text) => (isFinite(x) ? `<button type="button" class="btn btn-secondary btn-sm" data-go-month="${x}">${text(`${Math.floor(x / 12)}年${x % 12 + 1}月`)}</button>` : '');
    container.innerHTML = `<div style="padding:28px 16px;text-align:center;color:var(--text-tertiary);font-size:14px;">この月のライブはありません
      <div style="display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin-top:12px;">${go(prev, m => `‹ ${m}`)}${go(next, m => `${m} ›`)}</div></div>`;
    container.querySelectorAll('[data-go-month]').forEach(b => b.addEventListener('click', () => {
      const x = Number(b.dataset.goMonth);
      dashboardCalendarDate = new Date(Math.floor(x / 12), x % 12, 1);
      const label = document.getElementById('cal-month-label');
      if (label) label.textContent = `${Math.floor(x / 12)}年${x % 12 + 1}月`;
      renderDateSchedule(dashboardCalendarDate, lives, members, now, attMap);
    }));
    return;
  }

  const weekdays = ['日', '月', '火', '水', '木', '金', '土'];

  container.innerHTML = sortedDates.map(dateStr => {
    const d = new Date(dateStr + 'T00:00:00');
    const dow = d.getDay();
    const wdCls = dayClass(dow, dateStr);
    const isToday = d.getTime() === now.getTime();
    const isPast = d < now;
    const entries = dateMap[dateStr];

    return `
      <div class="date-row ${isToday ? 'date-row-today' : ''} ${isPast ? 'date-row-past' : ''}">
        <div class="date-row-date">
          <span class="date-row-day">${d.getDate()}</span>
          <span class="date-row-weekday ${wdCls}">${weekdays[dow]}</span>
          ${isToday ? '<span class="badge badge-today" style="font-size:9px;padding:1px 6px;">TODAY</span>' : ''}
        </div>
        <div class="date-row-events">
          ${entries.map(({ live, dayLabel }) => {
            const goingMembers = members.filter(m => lookupDayAttendance(attMap, live.id, dateStr, m.id) === 'going');
            return `
              <div class="date-event">
                <div class="date-event-info" style="cursor:pointer;${live.color ? `--tint:${live.color};` : ''}" onclick="window.showLiveDetailsModal('${live.id}')">
                  <span class="date-event-name" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">${liveIconHtml(live, 14)}<span style="flex:1;min-width:0;">${escapeHtml(live.name)}</span>${getEventTypeBadgeExport(live)}${dayLabel ? ` <span class="date-event-day-label">${dayLabel}</span>` : ''}</span>
                  <span class="date-event-meta">${escapeHtml(live.artist || '')} · ${escapeHtml(live.venue || '')}</span>
                </div>
                <div class="date-event-members">
                  ${goingMembers.length > 0 ? `
                    <div class="date-member-group going">
                      ${goingMembers.map(m => `
                        <span class="date-member-chip going" title="${escapeHtml(m.name)}">
                          <span class="date-member-dot" style="background:${m.color};"></span>
                          ${escapeHtml(m.nickname || m.name)}
                        </span>
                      `).join('')}
                    </div>
                  ` : `<span style="font-size:11px;color:var(--text-tertiary);">参加者なし</span>`}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');
}

// ---------- Calendar Grid View ----------
function dashboardMonthHtml(month, lives, members, now, attMap) {
  const year = month.getFullYear();
  const mon = month.getMonth();
  const firstDow = new Date(year, mon, 1).getDay();
  const daysInMonth = new Date(year, mon + 1, 0).getDate();
  const nowStr = toDateStr(now);

  // Build dateStr → [live] map
  const dayMap = {};
  lives.forEach(live => {
    getDatesForLive(live).forEach(({ dateStr }) => {
      const [y, m] = dateStr.split('-').map(Number);
      if (y !== year || m - 1 !== mon) return;
      if (!dayMap[dateStr]) dayMap[dateStr] = [];
      if (!dayMap[dateStr].find(l => l.id === live.id)) dayMap[dateStr].push(live);
    });
  });

  const cal = calendarShows(lives, year, mon);
  let cells = '';
  for (let i = 0; i < firstDow; i++) cells += '<div class="cal-day cal-day-empty"></div>';

  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${year}-${String(mon + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dow = new Date(year, mon, d).getDay();
    const isToday = ds === nowStr;
    const numCls = dayClass(dow, ds);

    const dayLives = cal.on(ds, dayMap[ds] || []);
    const events = dayLives.map(live => {
      const lastD = new Date(live.dateEnd || live.dateStart || live.date);
      lastD.setHours(0, 0, 0, 0);
      const isPast = lastD < now;
      const goingDots = members
        .filter(m => lookupDayAttendance(attMap, live.id, ds, m.id) === 'going')
        .slice(0, 5)
        .map(m => m.avatar
          ? `<img src="${m.avatar}" style="width:6px;height:6px;border-radius:50%;object-fit:cover;" />`
          : `<span style="width:5px;height:5px;border-radius:50%;background:${m.color};display:inline-block;flex-shrink:0;"></span>`)
        .join('');
      return cal.event(live, ds, { past: isPast, dots: goingDots });
    }).join('');

    cells += `<div class="cal-day${isToday ? ' cal-day-today' : ''}${dayLives.length ? ' cal-day-has-event' : ''}">
      <span class="cal-day-num${numCls ? ' ' + numCls : ''}">${d}</span>
      ${events}
    </div>`;
  }

  return `<div class="cal-grid">${cells}</div>${cal.caption()}`;
}

function renderDashboardCalendar(lives, members, now, attMap, showLabel) {
  const container = document.getElementById('date-schedule');
  if (!container) return null;
  const from = by => new Date(dashboardCalendarDate.getFullYear(), dashboardCalendarDate.getMonth() + by, 1);
  const pane = by => dashboardMonthHtml(from(by), lives, members, now, attMap);
  const wdHeaders = ['日', '月', '火', '水', '木', '金', '土'].map((w, i) => {
    const cls = i === 0 ? ' weekend' : i === 6 ? ' saturday' : '';
    return `<div class="cal-wd${cls}">${w}</div>`;
  }).join('');
  container.innerHTML = `<div style="padding:12px 8px;">
    <div class="cal-weekdays">${wdHeaders}</div>
    <div class="cal-swipe"><div class="cal-pane">${pane(0)}</div></div>
  </div>`;
  return monthSwipe(container.querySelector('.cal-swipe'), { pane, set: by => { dashboardCalendarDate = from(by); showLabel(); } });
}

// ---------- Member Ranking ----------
function getMemberRanking(members, lives, attMap) {
  const tourChildIds = new Set(lives.filter(l => l.parentId).map(l => l.parentId));
  const countableLives = lives.filter(l => l.eventType !== 'tour' || !tourChildIds.has(l.id));
  const ranked = members.map(member => {
    let goingCount = 0;
    countableLives.forEach(live => {
      const dates = getDatesForLive(live);
      dates.forEach(d => {
        if (lookupDayAttendance(attMap, live.id, d.dateStr, member.id) === 'going') goingCount++;
      });
    });
    return { ...member, goingCount };
  }).sort((a, b) => b.goingCount - a.goingCount);

  // レート sparkline は非同期で埋める（renderDashboardMemberRateTrends が担当）
  return `
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${ranked.map((member, idx) => `
        <div style="display:flex;align-items:center;gap:12px;padding:8px 12px;border-radius:8px;background:${idx < 3 ? 'rgba(139,92,246,0.06)' : 'transparent'};">
          <span style="width:24px;text-align:center;font-weight:700;color:${idx === 0 ? 'var(--accent-amber)' : idx === 1 ? 'var(--text-secondary)' : idx === 2 ? '#CD7F32' : 'var(--text-tertiary)'};font-size:14px;">${idx + 1}</span>
          <div style="cursor:pointer;" onclick="showMemberDetailsModal('${member.id}')">${memberAvatarHtml(member, 32)}</div>
          <span style="flex:1;min-width:0;font-weight:500;font-size:14px;cursor:pointer;text-decoration:underline;text-decoration-color:rgba(255,255,255,0.2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" onclick="showMemberDetailsModal('${member.id}')">${escapeHtml(member.name)}</span>
          <span class="dashboard-rate-trend" data-member-name="${escapeHtml(member.name)}" style="display:flex;gap:2px;align-items:center;"></span>
          <span style="font-weight:700;color:var(--accent-purple-light);font-size:14px;">${member.goingCount}</span>
          <span style="color:var(--text-tertiary);font-size:12px;">参戦</span>
        </div>
      `).join('')}
    </div>
  `;
}

// ダッシュボード上のメンバー行にレート sparkline を埋める（非同期）
async function renderDashboardMemberRateTrends() {
  const slots = document.querySelectorAll('.dashboard-rate-trend');
  if (slots.length === 0) return;
  const data = await fetchPhotoRates();
  if (!data) return;
  slots.forEach(slot => {
    const name = slot.getAttribute('data-member-name');
    if (!name) return;
    const points = getMemberRateHistory(data, name, 24);
    if (points.length === 0) return;
    // 直近 4 件を新しい→古い順に並べて sparkline 化
    const recent = points.slice(-4).reverse();
    slot.innerHTML = recent.map(p =>
      `<span class="rate-rank-badge ${photoRankClass(p.rank)}" style="min-width:22px;font-size:10px;padding:1px 4px;line-height:1.5;" title="${escapeHtml(p.seriesLabel)} (${p.saleDate})">${escapeHtml(p.rank)}</span>`
    ).join('');
  });
}

// ---------- Live Card ----------
function renderLiveCard(live) {
  const startDate = new Date(live.dateStart || live.date);
  const endDate = live.dateEnd ? new Date(live.dateEnd) : null;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const sDate = new Date(live.dateStart || live.date);
  sDate.setHours(0, 0, 0, 0);
  const eDate = endDate ? new Date(live.dateEnd) : new Date(sDate);
  eDate.setHours(0, 0, 0, 0);

  let badgeClass = 'badge-upcoming', badgeText = '予定';
  if (sDate <= now && eDate >= now) {
    badgeClass = 'badge-today';
    badgeText = sDate.getTime() === now.getTime() && eDate.getTime() === now.getTime() ? '今日！' : '開催中！';
  } else if (eDate < now) {
    badgeClass = 'badge-past'; badgeText = '終了';
  }

  return `
    <div class="card live-card" style="cursor:pointer;" onclick="showLiveDetailsModal('${live.id}')">
      <div class="live-date-badge">
        <span class="month">${months[startDate.getMonth()]}</span>
        <span class="day">${startDate.getDate()}</span>
        ${eDate > sDate ? `<span style="font-size:9px;color:rgba(255,255,255,0.7);margin-top:2px;">〜${endDate.getMonth() + 1}/${endDate.getDate()}</span>` : ''}
      </div>
      <div class="live-info">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;min-width:0;">
          <div class="live-name" style="text-decoration:underline;text-decoration-color:rgba(255,255,255,0.2);flex:1;min-width:0;display:flex;align-items:center;gap:6px;">${liveIconHtml(live, 18)}<span class="live-name-text">${escapeHtml(live.artist ? shortLiveName(live.name, live.artist) : live.name)}</span>${getEventTypeBadgeExport(live)}</div>
          <span class="badge ${badgeClass}" style="flex-shrink:0;">${badgeText}</span>
        </div>
        <div class="live-meta">
          <span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:3px;"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>${escapeHtml(live.artist || '未設定')}</span>
          <span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:3px;"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>${escapeHtml(live.venue || '未設定')}</span>
          <span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;margin-right:3px;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>${formatDateRange(live)}</span>
        </div>
      </div>
    </div>
  `;
}

// ---------- Utilities ----------
function toDateStr(d) {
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

function liveIconHtml(live, size = 14) {
  return getLiveIconHtml(live, size);
}
