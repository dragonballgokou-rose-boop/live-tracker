// ============================================
// LIVE TRACKER - Main Entry
// ============================================
import './index.css';
import { Router } from './js/router.js';
import BottomTabBar from './js/components/BottomTabBar.js';
import { initLiquidGlass } from './js/liquidGlass.js';
import { initScreenBottom } from './js/screenBottom.js';
import { initGlassControls } from './js/components/GlassControls.js';
import { closeGlassMenu } from './js/components/GlassMenu.js';
import { renderDashboard } from './js/views/dashboard.js';
import { renderTally } from './js/views/tally.js';
import { renderLives } from './js/views/lives.js';
import { renderMembers } from './js/views/members.js';
import { renderPhotos, openPhotoSeries } from './js/views/photos.js';
import { showPhotoAsk } from './js/views/photoAsk.js';
import { mountAskButton } from './js/components/AskButton.js';
import { exportData, importData, fetchFromSupabase } from './js/store.js';
import { showToast, showModal, closeModal } from './js/utils.js';
import { supabase } from './js/supabase.js';
import { syncSeats } from './js/seats.js';
import { syncTickets } from './js/tickets.js';
import { openTicketFromHash, refreshOfficialTickets } from './js/views/ticket.js';
import { loadSetlists } from './js/setlists.js';
import { setPassphrase, isInvalidPassphraseError, PASSPHRASE_REQUIRED_EVENT } from './js/passphrase.js';
import { loadShows, SHOWS_CHANGED } from './js/calendarShows.js';
import { showLiveDetailsModal, showMemberDetailsModal } from './js/views/details.js';
import { askSeatBackup } from './js/views/seatBackup.js';
import { showOfficialSyncModal, refreshOfficialSyncBadge, autoFillFromOfficial } from './js/views/officialSync.js';

// 既存のインラインHTML (onclick="...Modal(...)") 互換のため window にぶら下げる
declare global {
    interface Window {
        showLiveDetailsModal:   typeof showLiveDetailsModal;
        showMemberDetailsModal: typeof showMemberDetailsModal;
    }
}
window.showLiveDetailsModal   = showLiveDetailsModal;
window.showMemberDetailsModal = showMemberDetailsModal;

// ---------- Page Titles ----------
const pageTitles: Record<string, string> = {
    '/':         'ダッシュボード',
    '/tally':    '集計表',
    '/lives':    'ライブ管理',
    '/members':  'メンバー管理',
    '/photos':   'ランキング',
    '/history':  'ライブ管理',
};

// ---------- BottomTabBar instance ----------
let bottomTabBar: BottomTabBar | null = null;

// ---------- Navigation ----------
function updateNav(path: string): void {
    closeGlassMenu();
    bottomTabBar?.setActiveByPath(path);

    const titleEl = document.getElementById('page-title');
    if (titleEl) titleEl.textContent = pageTitles[path] || 'LIVE TRACKER';

    closeSidebar();
}

// ---------- Sidebar (kept for compatibility, sidebar removed from HTML) ----------
function openSidebar() {
    document.getElementById('sidebar')?.classList.add('open');
    document.getElementById('sidebar-overlay')?.classList.add('visible');
}

function closeSidebar() {
    document.getElementById('sidebar')?.classList.remove('open');
    document.getElementById('sidebar-overlay')?.classList.remove('visible');
}

// ---------- Top Progress Bar ----------
function showTopProgress(): void {
    const bar = document.getElementById('top-progress-bar');
    if (!bar) return;
    const fill = bar.querySelector<HTMLElement>('#top-progress-fill');
    if (fill) fill.style.width = '0%';
    bar.classList.remove('indeterminate');
    bar.classList.add('active', 'indeterminate');
}

function setTopProgressValue(v: number): void { // 0–1
    const bar  = document.getElementById('top-progress-bar');
    const fill = document.getElementById('top-progress-fill');
    if (!bar || !fill) return;
    bar.classList.remove('indeterminate');
    bar.classList.add('active');
    fill.style.width = `${Math.min(v, 1) * 100}%`;
}

function hideTopProgress(): void {
    const bar  = document.getElementById('top-progress-bar');
    const fill = document.getElementById('top-progress-fill');
    if (!bar) return;
    bar.classList.remove('active', 'indeterminate');
    setTimeout(() => { if (fill) fill.style.width = '0%'; }, 200);
}

// ---------- 同期の状態（ヘッダーの雲の中に出す） ----------
// 文字の札を並べると見出しが押されて「…」になるので、幅の変わらないアイコンだけで示す。
let syncStateTimer: ReturnType<typeof setTimeout> | undefined;
function setSyncState(state: 'busy' | 'done' | 'error' | null, spoken = ''): void {
    clearTimeout(syncStateTimer);
    const btn = document.getElementById('official-sync-btn');
    if (state) btn?.setAttribute('data-sync', state);
    else btn?.removeAttribute('data-sync');
    const status = document.getElementById('sync-indicator');
    if (status) status.textContent = spoken;
}

window.addEventListener('livetracker:sync-start', () => {
    setSyncState('busy', '同期中');
    showTopProgress();
});
window.addEventListener('livetracker:sync-success', () => {
    setSyncState('done', '同期完了');
    hideTopProgress();
    void syncSeats().then(seatsReady);
    void syncTickets();
    syncStateTimer = setTimeout(() => setSyncState(null), 2000);
});
window.addEventListener('livetracker:sync-error', () => {
    // 失敗の印は、次に同期するまで残す
    setSyncState('error', '同期エラー');
    hideTopProgress();
});

// 席は、圏外で入れた物も、つながった時にすぐ送る
window.addEventListener('online', () => { void syncSeats(); void syncTickets(); });
/** 起動して最初に同期できた時だけ、席を残すかどうかを聞く */
let seatsAsked = false;
function seatsReady(): void {
    if (seatsAsked) return;
    seatsAsked = true;
    askSeatBackup();
}

// ---------- 合言葉の入力（クラウド同期用） ----------
let passphraseDialogOpen = false;

function openPassphraseDialog(reason: 'missing' | 'invalid'): void {
    // 払って閉じた時は印が残るので、入力の画面が本当に出ているかも見る
    const shown = !!document.getElementById('passphrase-form') && !document.getElementById('modal-container')?.classList.contains('hidden');
    if ((passphraseDialogOpen && shown) || !supabase) return;
    passphraseDialogOpen = true;
    showModal('クラウド同期の合言葉', `
        <p style="font-size:13px;line-height:1.6;margin:0 0 10px;">
            ${reason === 'invalid' ? '合言葉が違うようです。もう一度入力してください。' : 'みんなのデータと同期するには、合言葉を一度だけ入力してください（この端末に保存されます）。'}
        </p>
        <form id="passphrase-form" autocomplete="off">
            <input id="passphrase-input" type="password" class="form-input" autocomplete="current-password" required style="width:100%;margin-bottom:10px;" />
            <div id="passphrase-msg" style="font-size:12px;color:var(--text-tertiary);min-height:1.4em;margin-bottom:8px;"></div>
            <button type="submit" class="btn btn-primary" style="width:100%;">保存して同期</button>
        </form>
    `);
    const form  = document.getElementById('passphrase-form') as HTMLFormElement | null;
    const input = document.getElementById('passphrase-input') as HTMLInputElement | null;
    const msg   = document.getElementById('passphrase-msg');
    document.getElementById('modal-close')?.addEventListener('click', () => { passphraseDialogOpen = false; }, { once: true });
    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const value = input?.value ?? '';
        if (!value || !supabase) return;
        if (msg) msg.textContent = '確認中...';
        const { error } = await supabase.rpc('lt_check', { p_pass: value });
        if (error) {
            if (msg) msg.textContent = isInvalidPassphraseError(error) ? '合言葉が違います。' : '確認できませんでした。通信状態を確かめてください。';
            return;
        }
        setPassphrase(value);
        passphraseDialogOpen = false;
        closeModal();
        await fetchFromSupabase();
        router.currentRoute = null;
        router.resolve();
    });
}

window.addEventListener(PASSPHRASE_REQUIRED_EVENT, (e) => {
    const reason = ((e as CustomEvent).detail?.reason === 'invalid') ? 'invalid' : 'missing';
    openPassphraseDialog(reason);
});

// ---------- Pull to Refresh ----------
function initPullToRefresh(router: Router): void {
    const THRESHOLD = 70;
    let startY = 0;
    let pulling = false;

    document.addEventListener('touchstart', (e) => {
        startY = e.touches[0]?.clientY ?? 0;
        pulling = window.scrollY === 0;
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
        if (!pulling) return;
        // カレンダーを横に払っている指（MonthSwipe）では更新しない
        if (e.defaultPrevented) { pulling = false; hideTopProgress(); return; }
        const t = e.touches[0];
        if (!t) return;
        const dy = t.clientY - startY;
        if (dy <= 0) { pulling = false; return; }
        setTopProgressValue(Math.min(dy / THRESHOLD, 1));
    }, { passive: true });

    document.addEventListener('touchend', async (e) => {
        if (!pulling) return;
        pulling = false;
        const t = e.changedTouches[0];
        if (!t) return;
        const dy = t.clientY - startY;

        if (dy >= THRESHOLD) {
            showTopProgress(); // indeterminate while loading
            await fetchFromSupabase();
            router.currentRoute = null;
            router.resolve();
            hideTopProgress();
        } else {
            hideTopProgress();
        }
    });
}

// ---------- Router ----------
const router = new Router([
    {
        path: '/',
        handler: () => {
            updateNav('/');
            renderDashboard();
            void refreshOfficialTickets(); // 足したばかりの公演の分も入れる
        }
    },
    {
        path: '/tally',
        handler: () => {
            updateNav('/tally');
            renderTally();
        }
    },
    {
        path: '/lives',
        handler: () => {
            updateNav('/lives');
            renderLives();
        }
    },
    {
        path: '/members',
        handler: () => {
            updateNav('/members');
            renderMembers();
        }
    },
    {
        path: '/photos',
        handler: () => {
            updateNav('/photos');
            renderPhotos();
        }
    },
    {
        path: '/history',
        handler: () => {
            updateNav('/lives');
            renderLives();
        }
    }
]);

// ---------- Event Listeners ----------
document.addEventListener('DOMContentLoaded', async () => {
    const container = document.getElementById('bottom-nav-container');
    if (!container) {
        console.error('bottom-nav-container not found');
        return;
    }
    bottomTabBar = new BottomTabBar({
        container,
        activeTab: 'top',
    });
    // 生写真の画面では今開いている枠を、ほかの画面では最新の枠を引き継ぐ
    mountAskButton(() => showPhotoAsk(router.currentRoute === '/photos' ? openPhotoSeries() : undefined, router.currentRoute ?? '/'));

    // Initialise physics-based liquid glass filters (Snell's Law refraction + specular)
    initLiquidGlass();
    initGlassControls();
    initScreenBottom();

    // Show App Loader initially
    const appLoader = document.getElementById('app-loader');
    if (appLoader) {
        appLoader.classList.remove('hidden');
    }

    // Supabase から最新データを取得
    let cloudLoaded = false;
    try {
        cloudLoaded = await fetchFromSupabase();
    } catch (e) {
        console.warn('Initial sync failed', e);
    }

    // Hide loader
    if (appLoader) {
        appLoader.classList.add('hidden');
    }

    openTicketFromHash();
    // カレンダーに、日ごとのチームと昼夜を重ねる。中身が変わった時だけ、開いているカレンダーを描き直す
    window.addEventListener(SHOWS_CHANGED, () => {
        if (document.querySelector('.cal-grid, .tally-cards-container') && document.getElementById('modal-container')?.classList.contains('hidden') !== false) { router.currentRoute = null; router.resolve(); }
    });
    void loadShows();
    // 公式の案内にある受付の日時を入れる。開いたままのアプリでは、前に出てきた時に読み直す
    void refreshOfficialTickets();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { void refreshOfficialTickets(); void loadShows(); } });
    window.addEventListener('hashchange', openTicketFromHash);

    // 空いている会場や時刻を公式データで埋めてから、確認が要る件数をバッジに出す（失敗しても無視）
    // クラウドを読めなかった時は書かない（古い内容で上書きしないように）
    (cloudLoaded ? autoFillFromOfficial() : Promise.resolve()).then(refreshOfficialSyncBadge);
    // 公演の詳細を開く前に、セトリを読んでおく
    void loadSetlists();

    // Sidebar toggle
    document.getElementById('menu-toggle')?.addEventListener('click', openSidebar);
    document.getElementById('sidebar-close')?.addEventListener('click', closeSidebar);
    document.getElementById('sidebar-overlay')?.addEventListener('click', closeSidebar);

    // Share
    document.getElementById('share-btn')?.addEventListener('click', async () => {
        const url = location.href;
        const title = document.getElementById('page-title')?.textContent || 'LIVE TRACKER';
        if (navigator.share) {
            try {
                await navigator.share({ title, url });
            } catch (e: unknown) {
                if ((e as Error)?.name !== 'AbortError') showToast('共有に失敗しました', 'error');
            }
        } else {
            try {
                await navigator.clipboard.writeText(url);
                showToast('リンクをコピーしました', 'success');
            } catch {
                showToast('コピーに失敗しました', 'error');
            }
        }
    });

    // Export
    document.getElementById('export-btn')?.addEventListener('click', () => {
        const data = exportData();
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        a.download = `live-tracker-backup-${y}-${m}-${d}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('データをエクスポートしました', 'success');
        closeSidebar();
    });

    // Import
    document.getElementById('import-btn')?.addEventListener('click', () => {
        document.getElementById('import-file')?.click();
        closeSidebar();
    });

    // Official Live Sync (乃木坂46 / 櫻坂46)
    document.getElementById('official-sync-btn')?.addEventListener('click', () => {
        showOfficialSyncModal().catch(err => {
            console.error('official sync failed:', err);
            showToast('公式データの読み込みに失敗しました', 'error');
        });
    });

    document.getElementById('import-file')?.addEventListener('change', (e) => {
        const input = e.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                importData(ev.target?.result as string);
                showToast('データをインポートしました', 'success');
                // Re-render current page
                router.currentRoute = null;
                router.resolve();
            } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err);
                showToast('インポートに失敗しました: ' + msg, 'error');
            }
        };
        reader.readAsText(file);
        input.value = '';
    });

    // Initialize router
    router.resolve();

    // Pull to refresh
    initPullToRefresh(router);
});

// Register Service Worker
// GitHub Pages ではアプリの base が /live-tracker/ なので絶対 /sw.js は 404。
// import.meta.env.BASE_URL ("/live-tracker/") を使って正しいパスを生成する。
if ('serviceWorker' in navigator) {
    const swUrl = (import.meta.env.BASE_URL || '/') + 'sw.js';
    const scope = import.meta.env.BASE_URL || '/';
    const doRegister = () => {
        navigator.serviceWorker.register(swUrl, { scope })
            .then(reg => console.log('[sw] registered:', reg.scope))
            .catch(err => console.warn('[sw] registration failed:', err));
    };
    // モジュール読み込みが遅延して load イベントが既に発火している場合もあるので
    // readyState を見て即登録するか load を待つかを選ぶ。
    if (document.readyState === 'complete') {
        doRegister();
    } else {
        window.addEventListener('load', doRegister);
    }
}
