// @ts-nocheck — TODO: convert to strict TypeScript incrementally
// ============================================
// Photos View — 生写真レート一覧 + ユーザ手動編集
// ============================================
//
// public/photo-rates.json (seed) と localStorage 上書き (photoRatesUser) を
// merge して表示する。scraper が止まっていても、ユーザが自分で正確なレートを
// 入力 → 即時反映 / メンバー詳細モーダル・ダッシュボード sparkline にも伝播。

import { renderPhotoTrade, type TradeFile } from './photoTrade';
import { getMembers } from '../store.js';
import { showToast, showModal, closeModal, showConfirm } from '../utils.js';
import { fetchPhotoRates, getPhotoRatesSeedSync } from '../photoRates.js';
import {
  setUserSeries, clearUserSeries, isUserOverridden,
  upsertRate, createSeries,
} from '../photoRatesUser.js';
import { fetchOfficialMembers } from '../officialMembers.js';
import { renderNogifra, leaveNogifra, SHOW_NOGIFRA } from './nogifra.js';
import type { OfficialMember } from '../types.js';

// ── 型（ローカル参照用） ─────────────────────────────────────
interface MarketStats  { median: number; low: number; high: number; n: number; perPhoto?: number; asOf: string; source?: 'listing'; mean?: number; excluded?: number; outlierCutoff?: number;
  splus?: { perPhoto?: number; ratio?: number; slotMedian?: number; fewSales?: boolean };
  splusSkipped?: { ratio: number; slotMedian: number; n: number; minCount: number }; }
interface RateEntry    { memberName: string; rank: Rank; market?: MarketStats; }
interface SeriesEntry  {
  id: string;
  label: string;
  group: 'nogi' | 'saku' | 'hina';
  event?: string;
  saleYear?: number;
  saleDate?: string;
  price?: number;
  sourceUrl?: string;
  source?: 'mercari-sold' | string;
  cutsPerSet?: number;
  officialCategoryId?: string;
  rates: RateEntry[];
  _userOverridden?: boolean;
}
interface RatesFile {
  version: string;
  generatedAt: string;
  sources: string[];
  rankPriceYen: Record<Rank, { low: number; high: number }>;
  series: SeriesEntry[];
}
type Rank = 'S+' | 'S' | 'S-' | 'A+' | 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C';

/** 生写真の画面の中の切り替え。乃木フラは js/views/nogifra.ts */
let screen: 'photos' | 'nogifra' = 'photos';
const screenTabs = () => !SHOW_NOGIFRA ? '' : `
  <div class="event-type-tabs photos-screen-tabs" role="tablist" aria-label="画面">
    ${([['photos', '生写真'], ['nogifra', '乃木フラ']] as const).map(([k, label]) => `<button type="button" role="tab" aria-selected="${screen === k}" data-screen="${k}" class="event-type-tab${screen === k ? ' active' : ''}">${label}</button>`).join('')}
  </div>`;
function bindScreenTabs(content: HTMLElement): void {
  content.querySelectorAll<HTMLElement>('[data-screen]').forEach(b => b.addEventListener('click', () => {
    if (screen === b.dataset.screen) return;
    screen = b.dataset.screen as typeof screen;
    leaveNogifra();
    void renderPhotos();
  }));
}

// ── State ──────────────────────────────────────────────────────
/** null = すべてのシリーズ、undefined = まだ選んでいない（いちばん新しい生写真で開く） */
let activeSeriesFilter: string | null | undefined = undefined;
/** 今開いている枠（値段を聞く画面が引き継ぐ）。null は「すべて」 */
export const openPhotoSeries = (): string | null | undefined => activeSeriesFilter;
/** 乃木フラの画面を開いているか */
export const onNogifra = (): boolean => SHOW_NOGIFRA && screen === 'nogifra';
/** activeSeriesFilter がイベント単位の絞り込みであることを示す接頭辞 */
const EVENT_PREFIX = 'event:';
let watchlistOnly = false;
let editMode = false;
let officialMembersCache: OfficialMember[] = [];
let expandedRowKey: string | null = null;

// ── 根拠データ（無くても本体は表示する） ─────────────────────
interface SeriesCandidate { key: string; label: string; aliases: string[]; memberCount: number; itemCount: number; low: number; median: number; high: number; firstSeenAt: string | null; lastSeenAt: string | null; }
interface CandidatesFile { updatedAt: string; candidates: SeriesCandidate[]; }
let candidatesCache: CandidatesFile | null = null;
interface SoldItem { id: string; seriesId: string; member: string; price: number; title: string; firstSeenAt: string; }
interface OfficialCheck {
  checkedAt: string;
  series: { categoryId: string; name: string; parentName?: string; url: string; yearMonth?: string | null; ended?: boolean; members?: string[] }[];
  comparison: {
    app: { appSeriesId: string; label: string; official: { categoryId: string; name: string; url: string } | null }[];
    missingInApp: { categoryId: string; name: string; parentName?: string; url: string; yearMonth?: string | null }[];
  };
}
let soldItemsCache: SoldItem[] | null = null;
interface ListingItem { id: string; seriesId: string; member: string; price: number; title: string; firstSeenAt: string; lastSeenAt: string; }
let listingItemsCache: ListingItem[] | null = null;
let officialCheckCache: OfficialCheck | null = null;

async function loadJsonQuiet<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${path}?v=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch { return null; }
}

const WATCH_KEY = 'livetracker:photo-watchlist';
const ALL_RANKS: Rank[] = ['S+', 'S', 'S-', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C'];

// ── Watchlist (localStorage) ───────────────────────────────────
function loadWatchlist(): Set<string> {
  try {
    const raw = localStorage.getItem(WATCH_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : new Set();
  } catch {
    return new Set();
  }
}

function saveWatchlist(set: Set<string>): void {
  localStorage.setItem(WATCH_KEY, JSON.stringify([...set]));
}

function watchKey(seriesId: string, memberName: string): string {
  return `${seriesId}::${memberName}`;
}

// ── Rank → 表示 ────────────────────────────────────────────────
function formatRankPrice(rank: Rank, table: RatesFile['rankPriceYen']): string {
  const r = table[rank];
  if (!r) return '—';
  return `¥${r.low.toLocaleString()}〜¥${r.high.toLocaleString()}`;
}

function rankClass(rank: Rank): string {
  if (rank.startsWith('S')) return 'rank-s';
  if (rank.startsWith('A')) return 'rank-a';
  if (rank.startsWith('B')) return 'rank-b';
  return 'rank-c';
}

const RANK_ORDER: Record<Rank, number> = {
  'S+': 0, 'S': 1, 'S-': 2,
  'A+': 3, 'A': 4, 'A-': 5,
  'B+': 6, 'B': 7, 'B-': 8,
  'C':  9,
};

// ── メンバーの組（A〜E、1パック5枚に合わせた組。12/27 こうへいさんが決めた顔ぶれ） ──
// 値段を決めるものではなく、印と絞り込みに使う。衣装ごとの並びは値段順のまま。
export const MEMBER_GROUPS: Record<string, string[]> = {
  A: ['賀喜 遥香', '遠藤 さくら', '瀬戸口 心月', '井上 和', '一ノ瀬 美空', '川﨑 桜', '中西 アルノ', '池田 瑛紗'],
  B: ['大越 ひなの', '五百城 茉央', '菅原 咲月', '小川 彩', '海邉 朱莉', '森平 麗心'],
  C: ['増田 三莉音', '筒井 あやめ', '鈴木 佑捺', '林 瑠奈', '冨里 奈央', '愛宕 心響', '矢田 萌華'],
  D: ['田村 真佑', '岩本 蓮加', '岡本 姫奈', '金川 紗耶', '柴田 柚菜'],
  E: ['小津 玲奈', '奥田 いろは', '弓木 奈於', '伊藤 理々杏', '黒見 明香', '長嶋 凛桜', '川端 晃菜'],
};
const GROUP_KEYS = ['A', 'B', 'C', 'D', 'E'];
let groupByName: Map<string, string> | null = null;
function groupOf(memberName: string): string {
  if (!groupByName) {
    groupByName = new Map();
    for (const [g, names] of Object.entries(MEMBER_GROUPS)) for (const n of names) groupByName.set(normalizeName(n), g);
  }
  return groupByName.get(normalizeName(memberName)) || '';
}
const GROUP_STYLE: Record<string, string> = {
  A: 'background:linear-gradient(135deg,#ffd76a,#f0a93a);color:#3a2600;',
  B: 'background:linear-gradient(135deg,#c9a4ff,#8b6cff);color:#1f1040;',
  C: 'background:linear-gradient(135deg,#8fc3ff,#4f86f0);color:#0b1f45;',
  D: 'background:linear-gradient(135deg,#7fe0c0,#2fae8a);color:#05281d;',
  E: 'background:rgba(255,255,255,0.14);color:var(--text-secondary);',
};
function groupBadge(g: string): string {
  return g ? `<span style="display:inline-block;min-width:16px;text-align:center;border-radius:5px;padding:0 4px;margin-right:6px;font-size:10px;font-weight:800;line-height:16px;vertical-align:2px;${GROUP_STYLE[g]}">${g}</span>` : '';
}
let groupFilter: string | null = null;
let groupTableOpen = false;

/** メンバー別レート表: 組ごとに各メンバーの値段。選んでいる生写真（シリーズ）に合わせて変わる。
 *  1つの生写真なら、その値段（売れた中央値、無ければ出品中の平均）。いくつかまとめて選んでいる時は、1枚あたりの値段の真ん中 */
function renderGroupTable(data: RatesFile, seriesIds: Set<string>, title: string): string {
  const single = seriesIds.size === 1;
  const per = new Map<string, { pp: number[]; price?: number; listing?: boolean; n?: number }>();
  for (const s of data.series) {
    if (!seriesIds.has(s.id)) continue;
    for (const r of s.rates) {
      if (!r.market || r.market.perPhoto == null) continue;
      if (!single && r.market.source === 'listing') continue;
      const k = normalizeName(r.memberName);
      const e = per.get(k) || { pp: [] };
      e.pp.push(r.market.perPhoto);
      if (single) { e.price = r.market.median; e.listing = r.market.source === 'listing'; e.n = r.market.n; }
      per.set(k, e);
    }
  }
  const med = (a: number[]) => { const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : Math.round((b[m - 1] + b[m]) / 2); };
  const sections = GROUP_KEYS.filter(g => !groupFilter || g === groupFilter).map((g, gi) => {
    const rows = MEMBER_GROUPS[g]
      .map(n => ({ n, e: per.get(normalizeName(n)) }))
      .map(x => ({ ...x, v: x.e ? (single ? x.e.price! : med(x.e.pp)) : null }))
      .sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
    return `
      <div style="padding:8px 0;${gi ? 'border-top:1px solid var(--border-color);' : ''}">
        <div style="font-size:12px;font-weight:700;margin-bottom:4px;">${groupBadge(g)}${g}メンバー（${rows.length}人）</div>
        ${rows.map(x => `<div style="display:grid;grid-template-columns:1fr auto 5.2em;column-gap:10px;align-items:baseline;font-size:12px;padding:3px 0 3px 4px;color:var(--text-secondary);font-variant-numeric:tabular-nums;">
          <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(x.n)}</span>
          ${x.v == null ? `<span style="grid-column:2 / 4;text-align:right;color:var(--text-tertiary);">まだ値段なし</span>`
            : `<span style="text-align:right;">${single ? `${x.e!.listing ? '<span style="font-size:10px;color:var(--text-tertiary);margin-right:4px;">出品中</span>' : ''}¥${x.v.toLocaleString()}` : `1枚 ¥${x.v.toLocaleString()}`}</span>
               <span style="color:var(--text-tertiary);">${single ? `${x.e!.listing ? '出品' : '売れた'}${x.e!.n}件` : `${x.e!.pp.length}種類`}</span>`}
          </div>`).join('')}
      </div>`;
  }).join('');
  const note = single
    ? `${escapeHtml(title)}の値段です（売れた値段の真ん中。売れた例が無い人は出品中の平均）。`
    : `${escapeHtml(title)}の中で、生写真ごとの1枚あたりの売れた値段の真ん中です。`;
  return `
    <details id="photos-group-table" class="card" style="padding:10px 14px;margin-bottom:10px;" ${groupTableOpen ? 'open' : ''}>
      <summary style="font-size:13px;font-weight:700;cursor:pointer;">メンバー別レート表</summary>
      <div style="font-size:11px;color:var(--text-tertiary);margin:6px 0 2px;">${note}組は値段ではなく顔ぶれで決めています。</div>
      ${sections}
    </details>`;
}

// ── Render ────────────────────────────────────────────────────
export async function renderPhotos(): Promise<void> {
  const content = document.getElementById('page-content');
  if (!content) return;
  // 画面を開くたびに、いちばん新しい生写真で開く（「すべてのシリーズ」はメニューに残す）
  activeSeriesFilter = undefined;

  if (SHOW_NOGIFRA && screen === 'nogifra') {
    content.innerHTML = `<section class="photos-section">${screenTabs()}<div id="nogifra-body"><div style="text-align:center;padding:40px 0;color:var(--text-tertiary);font-size:13px;">読み込み中...</div></div></section>`;
    bindScreenTabs(content);
    await renderNogifra(document.getElementById('nogifra-body')!);
    return;
  }

  content.innerHTML = `
    <section class="photos-section">
      ${screenTabs()}
      <div class="card" style="padding:16px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
          <h2 style="font-size:16px;font-weight:700;margin:0;">生写真レート</h2>
          <span id="photos-updated" style="margin-left:auto;font-size:11px;color:var(--text-tertiary);"></span>
        </div>
        <p style="font-size:12px;color:var(--text-tertiary);margin:0;line-height:1.55;">
          公式ウェブショップで確認した生写真と、メルカリで実際に売れた値段（直近30日の中央値）。値段の行をタップすると根拠の商品が見られます。編集モードでご自身の情報も入力できます（端末内に保存）。
        </p>
      </div>
      <div id="photos-trade"></div>
      <div id="photos-body">
        <div style="text-align:center;padding:40px 0;color:var(--text-tertiary);font-size:13px;">読み込み中...</div>
      </div>
    </section>
  `;
  bindScreenTabs(content);

  // 公式メンバー一覧（編集 UI のメンバー picker 用）— 失敗しても本体は表示する
  try {
    const f = await fetchOfficialMembers();
    officialMembersCache = (f.members || []).filter(m => !m.graduated);
  } catch { officialMembersCache = []; }

  const [data, sold, official, cands, listing, trade] = await Promise.all([
    fetchPhotoRates({ noCache: true }),
    loadJsonQuiet<{ items: SoldItem[] }>('./mercari-sold.json'),
    loadJsonQuiet<OfficialCheck>('./official-photo-series.json'),
    loadJsonQuiet<CandidatesFile>('./mercari-candidates.json'),
    loadJsonQuiet<{ items: ListingItem[] }>('./mercari-listings.json'),
    loadJsonQuiet<TradeFile>('./trade-rates.json'),
  ]);
  soldItemsCache = sold?.items ?? null;
  listingItemsCache = listing?.items ?? null;
  officialCheckCache = official;
  candidatesCache = cands;
  const body = document.getElementById('photos-body');
  if (!body) return;

  if (!data) {
    body.innerHTML = `
      <div class="card" style="padding:20px;text-align:center;color:var(--text-tertiary);">
        レートデータを取得できませんでした。<br>
        時間をおいて再度お試しください。
      </div>`;
    return;
  }

  const updatedEl = document.getElementById('photos-updated');
  if (updatedEl) {
    const d = new Date(data.generatedAt);
    updatedEl.textContent = `更新: ${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')}`;
  }

  const tradeEl = document.getElementById('photos-trade');
  if (tradeEl) renderPhotoTrade(tradeEl, trade);
  renderBody(data, body);
}

// ユーザ編集後に再レンダ（merge 結果を反映）
async function rerender(): Promise<void> {
  const data = await fetchPhotoRates({ noCache: true });
  const body = document.getElementById('photos-body');
  if (data && body) renderBody(data, body);
}

function renderBody(data: RatesFile, body: HTMLElement): void {
  const watchlist = loadWatchlist();
  const members = getMembers();
  const memberNicknameByName = new Map(
    members.map((m: any) => [normalizeName(m.name || ''), (m.nickname as string | null) || null]),
  );

  // saleDate を取り出す（無ければ saleYear-06 で代替）
  const effectiveSaleDate = (s: SeriesEntry): string => {
    if (s.saleDate && /^\d{4}-\d{2}$/.test(s.saleDate)) return s.saleDate;
    if (s.saleYear) return `${s.saleYear}-06`;
    return '0000-00';
  };

  // まだ選んでいなければ、発売がいちばん新しく値段のあるシリーズを選ぶ（同じ月なら一覧の上にある方。新しい枠は上に足される）
  if (activeSeriesFilter === undefined) {
    let best: SeriesEntry | null = null;
    for (const s of data.series) {
      if (!s.rates.length) continue;
      if (!best || effectiveSaleDate(s) > effectiveSaleDate(best)) best = s;
    }
    activeSeriesFilter = best ? best.id : null;
  }

  // フラット化: 全シリーズの全 rates に seriesId/seriesLabel/saleDate を付与
  const flat = data.series.flatMap(s =>
    s.rates.map(r => ({
      ...r,
      seriesId: s.id,
      seriesLabel: s.label,
      saleYear: s.saleYear ?? 0,
      saleDate: effectiveSaleDate(s),
    })),
  );

  // シリーズ → イベント（プルダウンのまとまり / イベント単位の絞り込み用）
  const eventById = new Map(data.series.map(s => [s.id, s.event || s.label]));
  const eventOf = (seriesId: string): string => eventById.get(seriesId) || '';

  // フィルタ適用（直近2年はスクレイパ側で強制しているのでここでは触らない）
  const filtered = flat.filter(r => {
    if (activeSeriesFilter) {
      if (activeSeriesFilter.startsWith(EVENT_PREFIX)) {
        if (eventOf(r.seriesId) !== activeSeriesFilter.slice(EVENT_PREFIX.length)) return false;
      } else if (r.seriesId !== activeSeriesFilter) return false;
    }
    if (watchlistOnly && !watchlist.has(watchKey(r.seriesId, r.memberName))) return false;
    if (groupFilter && groupOf(r.memberName) !== groupFilter) return false;
    return true;
  });

  // 並び替え: 発売日 新しい順 → 枠ごと → 値段の高い順（出品中だけの人も混ぜる）。値段の無い枠はランク → 名前
  filtered.sort((a, b) => {
    const dd = b.saleDate.localeCompare(a.saleDate);
    if (dd !== 0) return dd;
    if (a.seriesId !== b.seriesId) return a.seriesLabel.localeCompare(b.seriesLabel, 'ja');
    if (a.market && b.market) {
      // 出品中だけの人も売れた人と混ぜて値段順（12/27 こうへいさん「混ぜて値段順にする」）
      if (a.market.median !== b.market.median) return b.market.median - a.market.median;
    } else if (a.market || b.market) return a.market ? -1 : 1;
    const rd = RANK_ORDER[a.rank] - RANK_ORDER[b.rank];
    if (rd !== 0) return rd;
    return a.memberName.localeCompare(b.memberName, 'ja');
  });

  // シリーズ選択: バッジを横に並べると増えるほど探しにくいので、
  // イベントごとにまとめたプルダウン（iPhone では標準のピッカー）にする。
  const groups = new Map<string, { saleDate: string; series: SeriesEntry[] }>();
  for (const sr of data.series) {
    const ev = sr.event || sr.label;
    const g = groups.get(ev) || { saleDate: '0000-00', series: [] };
    g.series.push(sr);
    const d = effectiveSaleDate(sr);
    if (d > g.saleDate) g.saleDate = d;
    groups.set(ev, g);
  }
  const groupList = [...groups.entries()].sort((a, b) => b[1].saleDate.localeCompare(a[1].saleDate));
  const countBy = (pred: (seriesId: string) => boolean) =>
    flat.filter(r => pred(r.seriesId)).length;
  const opt = (value: string, label: string) =>
    `<option value="${escapeHtml(value)}" ${activeSeriesFilter === value || (value === '' && activeSeriesFilter === null) ? 'selected' : ''}>${escapeHtml(label)}</option>`;
  const seriesOptions = [
    opt('', `すべてのシリーズ（${flat.length}）`),
    ...groupList.map(([ev, g]) => {
      const date = /^\d{4}-\d{2}$/.test(g.saleDate) ? `・${g.saleDate.replace('-', '/')}` : '';
      const inner = g.series.map(sr => opt(sr.id, `${sr.label}（${sr.rates.length}）`)).join('');
      const all = g.series.length > 1
        ? opt(`${EVENT_PREFIX}${ev}`, `${ev} すべて（${countBy(id => eventOf(id) === ev)}）`)
        : '';
      return `<optgroup label="${escapeHtml(ev + date)}">${all}${inner}</optgroup>`;
    }),
  ].join('');

  const watchCount = watchlist.size;

  body.innerHTML = `
    ${renderOfficialBanner(data)}
    ${renderCandidatesBanner()}
    <label class="photos-series-select" style="display:block;margin-bottom:10px;">
      <select id="photos-series-select" aria-label="シリーズ" class="form-input" style="width:100%;font-size:15px;font-weight:600;">
        ${seriesOptions}
      </select>
    </label>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;padding:0 2px;flex-wrap:wrap;">
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button id="photos-watch-toggle" class="btn btn-sm ${watchlistOnly ? 'btn-primary' : 'btn-secondary'}">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="${watchlistOnly ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7z"/></svg>
          ウォッチ中${watchCount > 0 ? `（${watchCount}）` : ''}
        </button>
        <button id="photos-edit-toggle" class="btn btn-sm ${editMode ? 'btn-primary' : 'btn-secondary'}">
          ${editMode ? '✓ 完了' : '✎ 編集'}
        </button>
        ${editMode ? `<button id="photos-add-series" class="btn btn-sm btn-secondary">+ シリーズ</button>` : ''}
      </div>
      <span style="font-size:11px;color:var(--text-tertiary);">${filtered.length}件</span>
    </div>

    <div class="event-type-tabs photos-group-tabs" role="tablist" aria-label="メンバーの組で絞る" style="margin-bottom:12px;">
      ${['', ...GROUP_KEYS].map(g => `<button type="button" role="tab" aria-selected="${(groupFilter || '') === g}" data-group-filter="${g}" class="event-type-tab${(groupFilter || '') === g ? ' active' : ''}" style="${g ? 'flex:0.8;' : 'flex:1.3;'}min-width:0;padding:0 2px;font-size:13px;">${g || 'すべて'}</button>`).join('')}
    </div>
    ${(() => {
      const ids = new Set(data.series.filter(s => !activeSeriesFilter
        || (activeSeriesFilter.startsWith(EVENT_PREFIX) ? eventOf(s.id) === activeSeriesFilter.slice(EVENT_PREFIX.length) : s.id === activeSeriesFilter)).map(s => s.id));
      const title = !activeSeriesFilter ? 'すべての生写真'
        : activeSeriesFilter.startsWith(EVENT_PREFIX) ? `${activeSeriesFilter.slice(EVENT_PREFIX.length)}` : (data.series.find(s => s.id === activeSeriesFilter)?.label || '');
      return renderGroupTable(data, ids, title);
    })()}

    ${editMode ? renderEditPanel(data) : ''}

    ${filtered.length === 0 ? `
      <div class="card" style="padding:24px;text-align:center;color:var(--text-tertiary);font-size:13px;">
        ${watchlistOnly ? 'ウォッチリストは空です。♥ ボタンで推しを追加してください。' : '該当するレートがありません。'}
      </div>
    ` : `
      <div class="card photos-list-card" style="padding:0;overflow:hidden;">
        <div id="photos-rate-list">
          ${filtered.map(r => renderRateRow(r, watchlist, data.rankPriceYen, memberNicknameByName, editMode)).join('')}
        </div>
      </div>
    `}

    <p style="font-size:11px;color:var(--text-tertiary);margin:14px 4px 0;line-height:1.6;">
      データ出典：${data.sources.map(s => `<a href="${escapeHtml(s)}" target="_blank" rel="noopener" style="color:var(--text-tertiary);">${escapeHtml(new URL(s).hostname)}</a>`).join('、')}<br>
      編集データは端末内 (localStorage) に保存。scraper の更新で seed が変わっても上書きは保持されます。
    </p>
  `;

  // Events
  body.querySelector<HTMLSelectElement>('#photos-series-select')?.addEventListener('change', e => {
    const v = (e.target as HTMLSelectElement).value;
    activeSeriesFilter = v === '' ? null : v;
    renderBody(data, body);
  });

  body.querySelectorAll<HTMLButtonElement>('[data-group-filter]').forEach(btn => btn.addEventListener('click', () => {
    groupFilter = btn.dataset.groupFilter || null;
    renderBody(data, body);
  }));
  body.querySelector<HTMLDetailsElement>('#photos-group-table')?.addEventListener('toggle', e => {
    groupTableOpen = (e.target as HTMLDetailsElement).open;
  });

  body.querySelector<HTMLButtonElement>('#photos-watch-toggle')?.addEventListener('click', () => {
    watchlistOnly = !watchlistOnly;
    renderBody(data, body);
  });

  body.querySelector<HTMLButtonElement>('#photos-edit-toggle')?.addEventListener('click', () => {
    editMode = !editMode;
    renderBody(data, body);
  });

  body.querySelector<HTMLButtonElement>('#photos-add-series')?.addEventListener('click', () => {
    handleAddSeries();
  });

  body.querySelector<HTMLButtonElement>('#photos-add-rate')?.addEventListener('click', () => {
    handleAddRate(data);
  });

  body.querySelectorAll<HTMLButtonElement>('[data-watch-toggle]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const key = btn.dataset.watchToggle!;
      const set = loadWatchlist();
      if (set.has(key)) {
        set.delete(key);
        showToast('ウォッチを解除しました', 'info');
      } else {
        set.add(key);
        showToast('ウォッチに追加しました', 'success');
      }
      saveWatchlist(set);
      renderBody(data, body);
    });
  });

  // 行タップで根拠（メルカリで売れた商品）を開閉
  body.querySelectorAll<HTMLElement>('[data-row-key]').forEach(row => {
    row.addEventListener('click', (e) => {
      if (editMode) return;
      if ((e.target as HTMLElement).closest('button, select, a')) return;
      toggleEvidence(row, flat);
    });
  });

  // Edit mode: rank 変更
  body.querySelectorAll<HTMLSelectElement>('[data-edit-rank]').forEach(sel => {
    sel.addEventListener('change', () => {
      const seriesId = sel.dataset.seriesId!;
      const memberName = sel.dataset.memberName!;
      const newRank = sel.value as Rank | '';
      const seed = getPhotoRatesSeedSync();
      if (!seed) return;
      upsertRate(seed, seriesId, memberName, newRank ? newRank : null);
      showToast(newRank ? `${memberName} を ${newRank} に変更` : `${memberName} を削除`, 'success');
      rerender();
    });
  });

  body.querySelectorAll<HTMLButtonElement>('[data-edit-delete]').forEach(btn => {
    btn.addEventListener('click', () => {
      const seriesId = btn.dataset.seriesId!;
      const memberName = btn.dataset.memberName!;
      showConfirm('メンバーを削除', `${escapeHtml(memberName)} を削除しますか？`, () => {
        const seed = getPhotoRatesSeedSync();
        if (!seed) return;
        upsertRate(seed, seriesId, memberName, null);
        showToast(`${memberName} を削除しました`, 'info');
        rerender();
      });
    });
  });

  // Edit mode: シリーズ単位の reset (上書きを破棄して seed に戻す)
  body.querySelectorAll<HTMLButtonElement>('[data-edit-reset-series]').forEach(btn => {
    btn.addEventListener('click', () => {
      const seriesId = btn.dataset.editResetSeries!;
      showConfirm('編集を破棄', 'このシリーズの編集を破棄して初期状態に戻しますか？', () => {
        clearUserSeries(seriesId);
        showToast('編集を破棄しました', 'info');
        rerender();
      }, '破棄する');
    });
  });
}

type RowData = { seriesId: string; memberName: string; market?: MarketStats };

/** 根拠を開閉する。一覧は作り直さず、押した行の画面上の位置も動かさない */
function toggleEvidence(row: HTMLElement, rows: RowData[]): void {
  const key = row.dataset.rowKey!;
  const top = row.getBoundingClientRect().top;
  const list = row.parentElement!;
  list.querySelector('.rate-evidence')?.remove();
  list.querySelector('.photo-rate-row.is-open')?.classList.remove('is-open');

  const r = expandedRowKey === key ? undefined : rows.find(x => watchKey(x.seriesId, x.memberName) === key);
  expandedRowKey = r?.market ? key : null;
  if (r?.market) {
    row.classList.add('is-open');
    row.insertAdjacentHTML('afterend', renderSoldEvidence(r.seriesId, r.memberName, r.market));
  }
  // 上で開いていた行が閉じても、押した行がその場に残るようにする
  window.scrollBy({ top: row.getBoundingClientRect().top - top, behavior: 'instant' });
  if (!r?.market) return;

  const ev = row.nextElementSibling as HTMLElement;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!calm) {
    ev.animate(
      [{ height: '0px', opacity: 0 }, { height: `${ev.offsetHeight}px`, opacity: 1 }],
      { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
    );
  }
  // 開いた中身がタブバーの下に隠れる時だけ、見える所まで送る
  const bar = document.getElementById('bottom-nav')?.getBoundingClientRect().top ?? window.innerHeight;
  const hidden = top + row.offsetHeight + ev.scrollHeight + 12 - bar;
  const room = top - 120;
  if (hidden > 0 && room > 0) window.scrollBy({ top: Math.min(hidden, room), behavior: calm ? 'instant' : 'smooth' });
}

function renderRateRow(
  r: { seriesId: string; seriesLabel: string; memberName: string; rank: Rank; market?: MarketStats },
  watchlist: Set<string>,
  rankPrices: RatesFile['rankPriceYen'],
  memberNicknameByName: Map<string, string | null>,
  edit: boolean,
): string {
  const key = watchKey(r.seriesId, r.memberName);
  const watching = watchlist.has(key);
  const nick = memberNicknameByName.get(normalizeName(r.memberName));
  const nickHtml = nick ? `<span style="color:var(--text-tertiary);font-size:11px;margin-left:6px;font-weight:500;">${escapeHtml(nick)}</span>` : '';

  const rankCell = edit
    ? `<select data-edit-rank data-series-id="${escapeHtml(r.seriesId)}" data-member-name="${escapeHtml(r.memberName)}"
         style="background:rgba(255,255,255,0.06);color:var(--text-primary);border-radius:6px;padding:4px 6px;font-size:12px;">
         ${ALL_RANKS.map(rk => `<option value="${rk}" ${rk===r.rank?'selected':''}>${rk}</option>`).join('')}
       </select>`
    : `<span class="rate-rank-badge ${rankClass(r.rank)}">${escapeHtml(r.rank)}</span>`;

  const rightCell = edit
    ? `<button data-edit-delete data-series-id="${escapeHtml(r.seriesId)}" data-member-name="${escapeHtml(r.memberName)}"
        style="color:#ff8f8f;padding:10px 12px;font-size:16px;" aria-label="削除">×</button>`
    : `<button class="rate-watch-btn ${watching ? 'is-watching' : ''}" data-watch-toggle="${escapeHtml(key)}" aria-label="${watching ? 'ウォッチ解除' : 'ウォッチに追加'}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="${watching ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7z"/></svg>
      </button>`;

  return `
    <div class="photo-rate-row${r.market && expandedRowKey === key ? ' is-open' : ''}" data-row-key="${escapeHtml(key)}" style="display:flex;flex-wrap:wrap;align-items:center;gap:0 10px;padding:10px 14px;border-bottom:1px solid var(--border-color);${r.market ? 'cursor:pointer;' : ''}">
      <div style="min-width:46px;text-align:center;">${rankCell}</div>
      <div style="min-width:0;flex:1;">
        <div style="font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${groupBadge(groupOf(r.memberName))}${escapeHtml(r.memberName)}${nickHtml}
        </div>
        <div style="font-size:11px;color:var(--text-tertiary);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(r.seriesLabel)}</div>
      </div>
      <div style="text-align:right;flex:none;white-space:nowrap;">
        ${r.market ? `
          ${r.market.source === 'listing' ? `
          <div style="font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--text-secondary);"><span style="font-size:10px;font-weight:600;color:var(--text-tertiary);margin-right:4px;">出品中</span>¥${r.market.median.toLocaleString()}</div>
          <div style="font-size:10px;color:var(--text-tertiary);margin-top:2px;">出品${r.market.n}件</div>
          ` : `
          <div style="font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;">¥${r.market.median.toLocaleString()}</div>
          <div style="font-size:10px;color:var(--text-tertiary);margin-top:2px;">売れた${r.market.n}件${r.market.excluded ? `（高値${r.market.excluded}件除く）` : ''}</div>
          ${(() => { const L = listingSummary(r.seriesId, r.memberName); return L ? `<div style="font-size:10px;color:var(--text-tertiary);margin-top:1px;">出品中 ¥${L.mean.toLocaleString()}・${L.n}件</div>` : ''; })()}
          `}
        ` : `
          <div style="font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;">${formatRankPrice(r.rank, rankPrices)}</div>
        `}
      </div>
      ${rightCell}
      ${r.market && !edit ? renderRecentLine(r.seriesId, r.memberName, r.market) : ''}
    </div>
    ${r.market && expandedRowKey === key ? renderSoldEvidence(r.seriesId, r.memberName, r.market) : ''}
  `;
}

// ── 編集パネル: シリーズ追加 / メンバー追加 ─────────────────
function renderEditPanel(data: RatesFile): string {
  // 編集済みシリーズ（_userOverridden）には reset ボタンを出す
  const overridden = data.series.filter(s => s._userOverridden);
  return `
    <div class="card" style="padding:12px 14px;margin-bottom:10px;background:rgba(167,139,250,0.10);">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
        <strong style="font-size:13px;">編集モード</strong>
        <span style="font-size:11px;color:var(--text-tertiary);">変更は端末内に保存されます</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        <button id="photos-add-rate" class="btn btn-sm btn-primary">+ メンバーをシリーズに追加</button>
      </div>
      ${overridden.length > 0 ? `
        <div style="margin-top:10px;font-size:11px;color:var(--text-tertiary);">
          編集済みシリーズ:
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">
            ${overridden.map(s => `
              <button data-edit-reset-series="${escapeHtml(s.id)}"
                style="color:var(--tap);padding:8px;font-size:12px;font-weight:600;">
                ${escapeHtml(s.label)} ↻
              </button>`).join('')}
          </div>
        </div>` : ''}
    </div>
  `;
}

// ── 編集 actions ────────────────────────────────────────────
function handleAddSeries(): void {
  showModal('シリーズを追加', `
    <form id="series-form">
      <div class="form-group">
        <label class="form-label" for="series-label">シリーズ名 <span style="color:var(--accent-red)">*</span></label>
        <input type="text" id="series-label" class="form-input" placeholder="例: 38thシングル個別生写真" required />
      </div>
      <div class="form-group">
        <label class="form-label" for="series-date">発売年月</label>
        <input type="month" id="series-date" class="form-input" placeholder="例: 2025-08" />
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">キャンセル</button>
        <button type="submit" class="btn btn-primary">追加</button>
      </div>
    </form>
  `);
  document.getElementById('series-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const label = (document.getElementById('series-label') as HTMLInputElement).value.trim();
    if (!label) return;
    const sd = (document.getElementById('series-date') as HTMLInputElement).value;
    const saleDate = /^\d{4}-\d{2}$/.test(sd) ? sd : undefined;
    // id は label をベースに簡易生成（衝突したら数字を付ける）
    const baseId = `user-${Date.now().toString(36)}`;
    createSeries({ id: baseId, label, saleDate, group: 'nogi' });
    closeModal();
    showToast(`シリーズ「${label}」を追加`, 'success');
    rerender();
  });
}

function handleAddRate(data: RatesFile): void {
  if (data.series.length === 0) {
    showToast('シリーズが無いので先に「+ シリーズ」で作成してください', 'info');
    return;
  }
  showModal('メンバーをシリーズに追加', `
    <form id="rate-form">
      <div class="form-group">
        <label class="form-label" for="rate-series">シリーズ</label>
        <select id="rate-series" class="form-input" required>
          ${data.series.map((s, i) => `<option value="${i}">${escapeHtml(s.label)}${s.saleDate ? `（${escapeHtml(s.saleDate)}）` : ''}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="rate-member">メンバー名 <span style="color:var(--accent-red)">*</span></label>
        <input type="text" id="rate-member" class="form-input" placeholder="例: 鈴木 佑捺" required />
      </div>
      <div class="form-group">
        <label class="form-label" for="rate-rank">ランク <span style="color:var(--accent-red)">*</span></label>
        <select id="rate-rank" class="form-input" required>
          <option value="">選んでください</option>
          ${ALL_RANKS.map(rk => `<option value="${rk}">${rk}</option>`).join('')}
        </select>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" onclick="document.getElementById('modal-close').click()">キャンセル</button>
        <button type="submit" class="btn btn-primary">追加</button>
      </div>
    </form>
  `);
  document.getElementById('rate-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value.trim();
    const series = data.series[Number(val('rate-series'))];
    const memberName = val('rate-member'), rank = val('rate-rank');
    if (!series || !memberName || !ALL_RANKS.includes(rank as Rank)) return;
    closeModal();
    addRate(series, memberName, rank as Rank);
  });
}

function addRate(series: RatesFile['series'][number], memberName: string, rank: Rank): void {
  const seed = getPhotoRatesSeedSync();
  if (!seed) return;
  // seed に無いシリーズへの upsertRate も動くように、まず upsertRate に渡す
  // （ user 専用シリーズの場合、photoRatesUser.ts の upsertRate は seed に無いため
  //   何もしない設計なので、専用 path で直接 setUserSeries で追加する）
  if (seed.series.some(s => s.id === series.id)) {
    upsertRate(seed, series.id, memberName, rank as Rank);
  } else {
    // user 専用シリーズ: 既存 override に追加
    const ov = (function() {
      const all = JSON.parse(localStorage.getItem('livetracker:user-photo-rates') || '{"series":{}}');
      const cur = all.series[series.id];
      if (!cur) return null;
      const idx = cur.rates.findIndex((r: any) => normalizeName(r.memberName) === normalizeName(memberName));
      if (idx >= 0) cur.rates[idx] = { memberName, rank: rank as Rank };
      else cur.rates.push({ memberName, rank: rank as Rank });
      return cur;
    })();
    if (ov) setUserSeries(ov);
  }
  showToast(`${memberName} (${rank}) を「${series.label}」に追加`, 'success');
  rerender();
}

// ── 根拠の表示 ─────────────────────────────────────────────
function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function listingsFor(seriesId: string, memberName: string): ListingItem[] {
  return (listingItemsCache || []).filter(i => i.seriesId === seriesId && normalizeName(i.member) === normalizeName(memberName));
}
function listingSummary(seriesId: string, memberName: string): { mean: number; n: number } | null {
  const ls = listingsFor(seriesId, memberName);
  if (!ls.length) return null;
  return { mean: Math.round(ls.reduce((a, b) => a + b.price, 0) / ls.length), n: ls.length };
}
function renderListingRows(ls: ListingItem[]): string {
  return ls.sort((a, b) => a.price - b.price).slice(0, 8).map(i => `
    <a href="https://jp.mercari.com/item/${encodeURIComponent(i.id)}" target="_blank" rel="noopener"
       style="display:flex;gap:8px;justify-content:space-between;padding:6px 0;border-top:1px solid var(--border-color);color:var(--text-secondary);text-decoration:none;font-size:11px;">
      <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(i.title)}</span>
      <span style="flex-shrink:0;font-variant-numeric:tabular-nums;">出品中・¥${i.price.toLocaleString()}・確認 ${escapeHtml(fmtDate(i.lastSeenAt))}</span>
    </a>`).join('');
}

// ── 最近売れた値段 ─────────────────────────────────────────
// 「確認日」は売れた日時ではなく、売り切れを初めて見つけた日時。だから次の3つを守る:
//  ・集計までの7日に見つけた物だけを「最近」と呼ぶ
//  ・枠を集め始めた最初の1日分は、いつ売れたかわからないので入れない
//  ・同じ回に見つけた物は順番がわからないので、選ばずに幅と件数でまとめる
const RECENT_DAYS = 7;
const RECENT_COUNT = 3;
const RECENT_GAP = 0.2;
/** 最初の1日より後に、まとめて集め直した枠（この日時までは「最近」に入れない） */
const RECENT_FROM: Record<string, string> = { 'mercari-2026-6th-special3-6set-comp': '2026-12-25T12:00:00Z' };
let recentFromCache: { items: SoldItem[]; from: Map<string, number> } | null = null;
function recentFrom(seriesId: string): number {
  if (recentFromCache?.items !== soldItemsCache) {
    const from = new Map<string, number>();
    for (const i of soldItemsCache || []) {
      const t = Date.parse(i.firstSeenAt);
      if (!(from.get(i.seriesId)! <= t)) from.set(i.seriesId, t);
    }
    recentFromCache = { items: soldItemsCache, from };
  }
  const fixed = RECENT_FROM[seriesId];
  return fixed ? Date.parse(fixed) : (recentFromCache!.from.get(seriesId) ?? 0) + 86400000;
}
interface RecentGroup { at: string; low: number; high: number; n: number; }
/** 新しく見つけた順に、合わせて3件になるまで（同じ回の物は切らずに全部） */
function recentSold(seriesId: string, memberName: string, market: MarketStats): RecentGroup[] {
  if (market.source === 'listing') return [];
  const from = Math.max(recentFrom(seriesId), Date.parse(market.asOf) - RECENT_DAYS * 86400000);
  const items = (soldItemsCache || [])
    .filter(i => i.seriesId === seriesId && normalizeName(i.member) === normalizeName(memberName) && Date.parse(i.firstSeenAt) > from)
    .sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt));
  const out: RecentGroup[] = [];
  let count = 0;
  for (const i of items) {
    const g = out[out.length - 1];
    if (g && g.at === i.firstSeenAt) { g.low = Math.min(g.low, i.price); g.high = Math.max(g.high, i.price); g.n++; }
    else if (count >= RECENT_COUNT) break;
    else out.push({ at: i.firstSeenAt, low: i.price, high: i.price, n: 1 });
    count++;
  }
  return out;
}
/** 値段の行の下に出す1行。無い人には何も出さない。売れたのが1件だけなら中央値と同じなので出さない */
function renderRecentLine(seriesId: string, memberName: string, market: MarketStats): string {
  const groups = market.n > 1 ? recentSold(seriesId, memberName, market) : [];
  if (!groups.length) return '';
  const cells = groups.map(g => {
    const dir = g.low >= market.median * (1 + RECENT_GAP) ? 'up' : g.high <= market.median * (1 - RECENT_GAP) ? 'down' : '';
    const mark = dir ? `<svg width="7" height="7" viewBox="0 0 10 10" role="img" aria-label="中央値より${dir === 'up' ? '高い' : '安い'}"><path d="${dir === 'up' ? 'M5 1 9.5 9H.5z' : 'M5 9 .5 1h9z'}" fill="currentColor"/></svg>` : '';
    const price = g.low === g.high ? `¥${g.low.toLocaleString()}` : `¥${g.low.toLocaleString()}〜${g.high.toLocaleString()}`;
    return `<span class="rate-recent-price${dir ? ` is-${dir}` : ''}">${mark}${price}${g.n > 1 ? `<small>${g.n}件</small>` : ''}</span>`;
  }).join('');
  return `<div class="rate-recent"><span class="rate-recent-label">最近</span>${cells}</div>`;
}
function recentNote(seriesId: string, memberName: string, market: MarketStats): string {
  const groups = recentSold(seriesId, memberName, market);
  if (!groups.length) {
    const since = Date.parse(market.asOf) - RECENT_DAYS * 86400000;
    const early = (soldItemsCache || []).some(i => i.seriesId === seriesId && normalizeName(i.member) === normalizeName(memberName) && Date.parse(i.firstSeenAt) > since);
    return early
      ? '集め始めた日に見つけた物だけで、いつ売れたかわからないので、「最近」は出していません。'
      : `集計までの${RECENT_DAYS}日に新しく見つけた売り切れが無いので、「最近」は出していません。`;
  }
  if (market.n < 2) return '';
  return `「最近」は、集計までの${RECENT_DAYS}日に見つけた売り切れを、見つけた順に新しい方から並べた値段です。${groups.some(g => g.n > 1) ? '同じ回に見つけた物は順番がわからないので、幅でまとめています。' : ''}三角は中央値より2割以上高い・安い印です。`;
}

/** S+ の理由（または S+ にしなかった理由）を1行で */
function splusReason(market: MarketStats): string {
  const s = market.splus;
  if (s) {
    const parts: string[] = [];
    if (s.perPhoto) parts.push(`1枚あたり¥${(market.perPhoto ?? 0).toLocaleString()}で、${s.perPhoto.toLocaleString()}円以上`);
    if (s.ratio && s.slotMedian) parts.push(`枠の真ん中¥${Math.round(s.slotMedian).toLocaleString()}の${s.ratio}倍`);
    const why = `S+の理由: ${parts.join('、')}。${s.fewSales ? `売れたのは${market.n}件だけです。` : ''}`;
    return `<div style="font-size:12px;font-weight:700;color:var(--accent-color, #b48cff);margin-bottom:6px;">${escapeHtml(why)}</div>`;
  }
  const k = market.splusSkipped;
  if (k) return `<div style="font-size:12px;color:var(--text-tertiary);margin-bottom:6px;">${escapeHtml(`枠の真ん中の${k.ratio}倍ですが、売れたのが${k.n}件だけなので、S+にしていません（${k.minCount}件以上で使います）。`)}</div>`;
  return '';
}

function renderSoldEvidence(seriesId: string, memberName: string, market: MarketStats): string {
  if (market.source === 'listing') {
    const rowsL = renderListingRows(listingsFor(seriesId, memberName));
    return `
    <div class="rate-evidence">
      ${splusReason(market)}
      <div style="font-size:11px;color:var(--text-tertiary);margin-bottom:4px;">
        まだ売れた例が無いので、メルカリで出品中の${market.n}件${market.n > 1 ? `（¥${market.low.toLocaleString()}〜¥${market.high.toLocaleString()}）` : ''}の平均を出しています。売れたら売れた値段に変わります。集計 ${escapeHtml(fmtDate(market.asOf))}
      </div>
      ${rowsL || '<div style="font-size:11px;color:var(--text-tertiary);">根拠データを読み込めませんでした。</div>'}
    </div>`;
  }
  const items = (soldItemsCache || [])
    .filter(i => i.seriesId === seriesId && normalizeName(i.member) === normalizeName(memberName))
    .slice(0, 8);
  const cutoff = market.outlierCutoff ?? Infinity;
  const rows = items.map(i => {
    const out = i.price >= cutoff;
    return `
    <a href="https://jp.mercari.com/item/${encodeURIComponent(i.id)}" target="_blank" rel="noopener"
       style="display:flex;gap:8px;justify-content:space-between;padding:6px 0;border-top:1px solid var(--border-color);color:var(--text-secondary);text-decoration:none;font-size:11px;${out ? 'opacity:0.5;' : ''}">
      <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(i.title)}</span>
      <span style="flex-shrink:0;font-variant-numeric:tabular-nums;">${out ? '相場から除外・' : ''}¥${i.price.toLocaleString()}・確認日 ${escapeHtml(fmtDate(i.firstSeenAt))}</span>
    </a>`;
  }).join('');
  return `
    <div class="rate-evidence">
      ${splusReason(market)}
      <div style="font-size:11px;color:var(--text-tertiary);margin-bottom:4px;">
        メルカリで売り切れ（直近30日・${market.n}件${market.n > 1 ? `・¥${market.low.toLocaleString()}〜¥${market.high.toLocaleString()}` : ''}）の中央値。${market.excluded ? `中央値の2.5倍（¥${(market.outlierCutoff ?? 0).toLocaleString()}）以上の高値${market.excluded}件は除いています。` : ''}確認日は売れた日時ではなく、売り切れを初めて確認した日時です。集計 ${escapeHtml(fmtDate(market.asOf))}
      </div>
      ${(() => { const t = recentNote(seriesId, memberName, market); return t ? `<div class="rate-recent-note" style="font-size:11px;color:var(--text-tertiary);margin-bottom:4px;">${t}</div>` : ''; })()}
      ${rows || '<div style="font-size:11px;color:var(--text-tertiary);">根拠データを読み込めませんでした。</div>'}
      ${(() => { const ls = listingsFor(seriesId, memberName); return ls.length ? `
      <div style="font-size:11px;color:var(--text-tertiary);margin:10px 0 4px;">出品中（${ls.length}件）。順位は売れた値段で、出品中の値段は混ぜていません。</div>
      ${renderListingRows(ls)}` : ''; })()}
    </div>`;
}

function renderOfficialBanner(data: RatesFile): string {
  const oc = officialCheckCache;
  if (!oc) return '';
  const missing = oc.comparison?.missingInApp ?? [];
  const newestApp = data.series.map(s => s.saleDate || (s.saleYear ? `${s.saleYear}-06` : '')).sort().pop() || '';
  const newestOfficial = (oc.series || []).map(s => s.yearMonth || '').sort().pop() || '';
  const upToDate = missing.length === 0;
  const list = missing.slice(0, 6).map(m => `
    <li style="margin:2px 0;"><a href="${escapeHtml(m.url)}" target="_blank" rel="noopener" style="color:var(--text-secondary);">${escapeHtml(m.parentName && m.parentName !== '生写真' ? `${m.parentName} / ${m.name}` : m.name)}</a></li>`).join('');
  return `
    <div class="card" style="padding:10px 14px;margin-bottom:10px;font-size:12px;line-height:1.6;">
      <div style="display:flex;justify-content:space-between;gap:8px;">
        <strong style="color:${upToDate ? '#4ade80' : '#fbbf24'};">${upToDate ? '公式ショップと一致' : `公式ショップにあってアプリに無い生写真 ${missing.length}件`}</strong>
        <span style="color:var(--text-tertiary);font-size:11px;">公式確認 ${escapeHtml(fmtDate(oc.checkedAt))}</span>
      </div>
      <div style="color:var(--text-tertiary);font-size:11px;">アプリの最新 ${escapeHtml(newestApp.replace('-', '/'))}・公式の最新 ${escapeHtml(newestOfficial.replace('-', '/'))}</div>
      ${missing.length ? `<ul style="margin:6px 0 0 16px;padding:0;font-size:11px;">${list}</ul>${missing.length > 6 ? `<div style="font-size:11px;color:var(--text-tertiary);">ほか${missing.length - 6}件</div>` : ''}` : ''}
    </div>`;
}

// メルカリで、どの枠にも入らなかった売り切れの題名から見つけた「新しい衣装」の候補。相場には入れていない。
function renderCandidatesBanner(): string {
  const list = candidatesCache?.candidates ?? [];
  if (!list.length) return '';
  const rows = list.slice(0, 5).map(c => {
    const url = `https://jp.mercari.com/search?keyword=${encodeURIComponent(`乃木坂 生写真 ${c.label}`)}&status=sold_out&sort=created_time&order=desc`;
    const range = c.low === c.high ? `¥${c.low.toLocaleString()}` : `¥${c.low.toLocaleString()}〜¥${c.high.toLocaleString()}`;
    return `
      <li style="margin:4px 0;display:flex;justify-content:space-between;gap:8px;">
        <a href="${escapeHtml(url)}" target="_blank" rel="noopener" style="color:var(--text-secondary);">${escapeHtml(c.label)}${c.aliases.length ? `<span style="color:var(--text-tertiary);">（${escapeHtml(c.aliases.slice(0, 2).join('・'))}）</span>` : ''}</a>
        <span style="flex-shrink:0;color:var(--text-tertiary);font-variant-numeric:tabular-nums;">${c.memberCount}人・売れた${c.itemCount}件・${range}</span>
      </li>`;
  }).join('');
  return `
    <div class="card" style="padding:10px 14px;margin-bottom:10px;font-size:12px;line-height:1.6;">
      <div style="display:flex;justify-content:space-between;gap:8px;">
        <strong style="color:#fbbf24;">新しい衣装の候補 ${list.length}件</strong>
        <span style="color:var(--text-tertiary);font-size:11px;">確認 ${escapeHtml(fmtDate(candidatesCache!.updatedAt))}</span>
      </div>
      <ul style="margin:4px 0 0 0;padding:0;list-style:none;font-size:11px;">${rows}</ul>
      <div style="color:var(--text-tertiary);font-size:11px;margin-top:4px;">メルカリで売り切れたセットのうち、どの枠にも入らなかった題名から、4人以上で同じ衣装名が出たものです。相場には入れていません。枠に足すと、次の取得から相場に入ります。</div>
    </div>`;
}

function normalizeName(s: string): string {
  return String(s).replace(/\s+/g, '').normalize('NFKC');
}

function escapeHtml(s: string): string {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c] as string));
}
