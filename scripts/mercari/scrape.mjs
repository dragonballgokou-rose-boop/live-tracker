#!/usr/bin/env node
// ============================================
// メルカリ「売り切れ」価格の取得（Mac で定期実行する前提）
// ============================================
// - サインインしない。購入・いいね・コメントなど、閲覧以外の操作はしない。
// - 1 回の実行でページを開くのは「検索語の数 × 最大ページ数」まで。
//   ページの間は 8〜15 秒あける（config.json で変更可）。
// - アクセス制限らしき画面が出たら、その回はすぐ止めて既存データを残す。
// - 結果:
//     public/mercari-sold-90d.json   … 同じ物を90日分。今の相場（直近30日）には使わない。メンバー別の3か月の相場を出すための記録
//     public/mercari-sold.json       … 根拠（どの商品がいくらで売れたか）
//     public/photo-rates.json        … メルカリ由来シリーズを差し込み
//     mobile/src/data/photo-rates.json（同じ内容のコピー）
//     public/mercari-diag.json       … 実行ログ
//
// 使い方（Mac）:
//   cd scripts/mercari && npm install && npx playwright install chromium
//   node scrape.mjs            # 取得して JSON を更新
//   node scrape.mjs --dry-run  # 取得だけして書き込まない

import { buildTradeRates, formatTradeRates } from './trade.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildMemberMatchers, classifyItems, findSeriesCandidates, mergeUnmatched, matchSingleMember, normalizeText, mergeHistory, formatHistory, mergeObservations, dropUnfitObservations, buildSeries, applyToRatesFile, parsePrice,
  looksBlocked,
  mergeListings, planListingSearches, titleFitsSeries, listingExcludeReason, dropBundleListings, planMemberListingSearches, listingNeedByMember, classifyCuts, buildCutStats, mergeCuts, cutGlobalExclude,
} from './lib.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const P = {
  config:   resolve(__dirname, 'config.json'),
  members:  resolve(ROOT, 'public', 'official-members.json'),
  rates:    resolve(ROOT, 'public', 'photo-rates.json'),
  mobile:   resolve(ROOT, 'mobile', 'src', 'data', 'photo-rates.json'),
  evidence: resolve(ROOT, 'public', 'mercari-sold.json'),
  history: resolve(ROOT, 'public', 'mercari-sold-90d.json'),
  trade: resolve(ROOT, 'public', 'trade-rates.json'),
  listings: resolve(ROOT, 'public', 'mercari-listings.json'),
  cuts:     resolve(ROOT, 'public', 'mercari-cuts.json'),
  candidates: resolve(ROOT, 'public/mercari-candidates.json'),
  diag:     resolve(ROOT, 'public', 'mercari-diag.json'),
};

const DRY = process.argv.includes('--dry-run');
const SEARCH_BASE = 'https://jp.mercari.com/search';

function searchUrl(keyword, page, status = 'sold_out') {
  const u = new URL(SEARCH_BASE);
  u.searchParams.set('keyword', keyword);
  u.searchParams.set('status', status);
  u.searchParams.set('sort', 'created_time');
  u.searchParams.set('order', 'desc');
  if (page > 0) u.searchParams.set('page_token', `v1:${page}`);
  return u.toString();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const jitter = (minS, maxS) => (minS + Math.random() * (maxS - minS)) * 1000;

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
}

/** 検索結果ページから商品カードを読む（ブラウザ内で実行） */
function extractInPage() {
  const cells = [...document.querySelectorAll('li[data-testid="item-cell"]')];
  return cells.map(li => {
    const a = li.querySelector('a[href*="/item/"], a[href*="/shops/product/"]');
    const href = a ? a.getAttribute('href') : '';
    const idMatch = /\/(?:item|shops\/product)\/([A-Za-z0-9]+)/.exec(href || '');
    const img = li.querySelector('[role="img"][aria-label], [aria-label]');
    const label = img ? img.getAttribute('aria-label') || '' : '';
    const nameEl = li.querySelector('[data-testid="thumbnail-item-name"]');
    const title = (nameEl && nameEl.textContent) || label.replace(/の画像.*$/, '') || '';
    // 価格は <span data-testid="item-tile-price"><span>¥</span><span>4,999</span></span>（2026-12 時点）
    const priceEl = li.querySelector('[data-testid="item-tile-price"]') || li.querySelector('[class*="number"]');
    const priceText = (priceEl && priceEl.textContent) || '';
    const text = li.textContent || '';
    const sold = /売り切れ|SOLD/i.test(label) || /SOLD/.test(text) ||
      !!li.querySelector('[data-testid="thumbnail-sticker"]');
    return { id: idMatch ? idMatch[1] : null, title: title.trim(), label, priceText, sold };
  });
}

// 1ページの読み込みが何回続けて失敗したら、その回を打ち切るか
const MAX_CONSECUTIVE_PAGE_ERRORS = 3;
// 1回の取得の時間の上限（分）。超えたらそこで止めて、取れた分を保存する（いつもは15分ほど）
const DEFAULT_MAX_RUN_MINUTES = 40;
// ページの中で文字を読む処理（evaluate）にも上限を付ける。Playwright の evaluate には上限が無いため
function withTimeout(promise, ms, label) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${label}: ${ms / 1000}秒で終わらなかった`)), ms); }),
  ]).finally(() => clearTimeout(t));
}

// 診断用: MERCARI_DEBUG_DIR を指定すると、最初のページの HTML と見えている文字を保存する
const DEBUG_DIR = process.env.MERCARI_DEBUG_DIR || '';

async function main() {
  const startedAt = new Date().toISOString();
  const config = await readJson(P.config, null);
  if (!config) throw new Error('config.json を読めませんでした');
  const membersFile = await readJson(P.members, { members: [] });
  const matchers = buildMemberMatchers(membersFile.members);
  const diag = { startedAt, dryRun: DRY, pages: [], pageErrors: [], blocked: false, error: null };
  let consecutiveErrors = 0;

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    viewport: { width: 1280, height: 1800 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const deadline = Date.parse(startedAt) + (config.maxRunMinutes ?? DEFAULT_MAX_RUN_MINUTES) * 60000;

  const disc = config.discovery || {};
  const rawItems = [];
  try {
    // 登録済みの枠の検索に加えて、新しい衣装を見つけるための広い検索を少しだけ（config.discovery）
    const plan = [
      ...config.series.map(sr => ({ queries: sr.queries, pages: sr.pages ?? config.maxPagesPerQuery ?? 1 })),
      ...(disc.queries?.length ? [{ queries: disc.queries, pages: disc.maxPages ?? 1 }] : []),
    ];
    // 出品中の値段（売れた例が無いメンバー用）。新しい枠と売れた例の少ない枠だけ、1ページずつ（config.listings）
    if (config.listings && config.listings.maxPages > 0) {
      const prevEv = await readJson(P.evidence, { items: [] });
      const soldMembersBySeries = {};
      for (const s of config.series) soldMembersBySeries[s.id] = new Set(prevEv.items.filter(o => o.seriesId === s.id).map(o => o.member)).size;
      plan.push(...planListingSearches(config.series, soldMembersBySeries, config.listings));
      // メンバーごとの出品中の検索（config.listings.memberSearch）。1人1回で、全部の枠の出品をまとめて拾う
      const ms = config.listings.memberSearch;
      if (ms && ms.perRun > 0) {
        plan.push(...planMemberListingSearches(matchers, {
          perRun: ms.perRun, query: ms.query, now: startedAt, alwaysMembers: ms.alwaysMembers || [], extraQueries: ms.extraQueries || [],
          needByMember: listingNeedByMember(config.series, prevEv.items, matchers, ms.prioritySeries ?? 4),
        }));
      }
    }
    // 試験用: MERCARI_ONLY_MEMBERS="賀喜 遥香,黒見 明香" と --dry-run で、その人たちの出品中の検索だけをする（公開ファイルは触らない）
    if (DRY && process.env.MERCARI_ONLY_MEMBERS) {
      const only = process.env.MERCARI_ONLY_MEMBERS.split(',').map(s => s.trim()).filter(Boolean);
      plan.length = 0;
      plan.push(...planMemberListingSearches(matchers, { onlyMembers: only, query: config.listings?.memberSearch?.query, extraQueries: config.listings?.memberSearch?.extraQueries || [] }));
    }
    outer:
    for (const step of plan) {
      for (const q of step.queries) {
        for (let p = 0; p < step.pages; p++) {
          if (Date.now() > deadline) {
            diag.error = `時間の上限（${config.maxRunMinutes ?? DEFAULT_MAX_RUN_MINUTES}分）を超えたので、取れた分で打ち切り`;
            diag.timedOut = true;
            break outer;
          }
          const url = searchUrl(q, p, step.status || 'sold_out');
          let res;
          try {
            res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
          } catch (e) {
            // 1ページの読み込みが時間切れでも、それまでに取れた分は捨てない。
            // この検索語の残りのページは飛ばして次へ。続けて失敗する時だけ打ち切る。
            const msg = String(e && e.message || e).split('\n')[0];
            diag.pageErrors.push({ q, page: p, error: msg });
            diag.pages.push({ q, page: p, error: msg });
            consecutiveErrors++;
            if (consecutiveErrors >= MAX_CONSECUTIVE_PAGE_ERRORS) {
              diag.error = `ページの読み込みが${consecutiveErrors}回続けて失敗したので打ち切り: ${msg}`;
              break outer;
            }
            await sleep(jitter(config.delaySecondsMin ?? 8, config.delaySecondsMax ?? 15));
            break; // 次の検索語へ
          }
          consecutiveErrors = 0;
          const status = res ? res.status() : 0;
          await page.waitForSelector('li[data-testid="item-cell"]', { timeout: 20000 }).catch(() => {});
          // 遅延読み込み分を出すために少しずつスクロール
          for (let i = 0; i < 6; i++) {
            await page.mouse.wheel(0, 1500);
            await sleep(600);
          }
          const visibleText = await withTimeout(page.evaluate(() => document.body ? document.body.innerText : ''), 30000, '画面の文字の読み取り');
          const cellCount = await page.locator('li[data-testid="item-cell"]').count();
          if (DEBUG_DIR && diag.pages.length === 0) {
            await writeFile(resolve(DEBUG_DIR, 'mercari-page0.html'), await page.content());
            await writeFile(resolve(DEBUG_DIR, 'mercari-page0.txt'), visibleText);
          }
          if (looksBlocked({ status, visibleText, cellCount })) {
            diag.blocked = true;
            diag.pages.push({ q, page: p, status, cells: cellCount, blocked: true });
            break outer;
          }
          const items = (await withTimeout(page.evaluate(extractInPage), 30000, '商品の読み取り')).map(it => ({
            id: it.id,
            title: it.title,
            sold: it.sold,
            price: parsePrice(it.priceText) ?? parsePrice(it.label),
          }));
          const soldCount = items.filter(i => i.sold).length;
          diag.pages.push({ q, page: p, status, items: items.length, sold: soldCount, ...(step.status ? { search: step.status } : {}) });
          rawItems.push(...items);
          await sleep(jitter(config.delaySecondsMin ?? 8, config.delaySecondsMax ?? 15));
          if (items.length < 30) break; // 最終ページ
        }
      }
    }
  } catch (e) {
    diag.error = String(e && e.message || e);
  } finally {
    await browser.close();
  }

  const now = new Date().toISOString();
  const fresh = classifyItems(rawItems, config.series, matchers, {
    globalExclude: config.globalExclude || [],
    seenAt: now,
    itemSeries: config.itemSeries || {},
  });
  diag.rawItems = rawItems.length;
  diag.matched = fresh.length;

  const evidence = await readJson(P.evidence, { items: [] });
  const merged = dropUnfitObservations(
    mergeObservations(evidence.items, fresh, { now, windowDays: config.windowDays ?? 30 }),
    config.series, config.globalExclude || [], config.itemSeries || {},
  );

  // 相場に使うのは windowDays（30日）だけ。長い期間の記録は別に残す。初めてなら、今ある30日分から始める
  const historyDays = config.historyDays ?? 90, prevHistory = await readJson(P.history, null);
  const history = dropUnfitObservations(
    mergeHistory(prevHistory?.items, merged, fresh, { now, historyDays }),
    config.series, config.globalExclude || [], config.itemSeries || {},
  );
  diag.historyKept = history.length;

  // どの枠にも入らなかった売り切れのセット出品（コンプ・N種・N枚）を記録し、新しい衣装の候補を作る。
  // 候補は相場に入れない。画面の「新しい衣装の候補」欄に出すだけ。
  const freshIds = new Set(fresh.map(o => o.id));
  const seenRaw = new Set();
  const unmatchedFresh = [];
  for (const it of rawItems) {
    if (!it || !it.id || !it.sold || !it.price || freshIds.has(it.id) || seenRaw.has(it.id)) continue;
    seenRaw.add(it.id);
    if (!/コンプ|\d\s*種|\d\s*枚/.test(String(it.title || '').normalize('NFKC'))) continue;
    if ((config.globalExclude || []).some(w => normalizeText(it.title).includes(normalizeText(w)))) continue;
    const member = matchSingleMember(it.title, matchers);
    if (!member) continue;
    unmatchedFresh.push({ id: it.id, member, price: it.price, title: String(it.title).slice(0, 120), firstSeenAt: now });
  }
  const prevCand = await readJson(P.candidates, { unmatched: [] });
  const unmatched = mergeUnmatched(prevCand.unmatched || [], unmatchedFresh, { now, windowDays: config.windowDays ?? 30 })
    // 今の設定で枠に入るようになった商品は外す（枠を足した後に候補へ残らないように）
    .filter(o => !classifyItems([{ ...o, sold: true }], config.series, matchers, {
      globalExclude: config.globalExclude || [], seenAt: now, itemSeries: config.itemSeries || {},
    }).length);
  const candidates = findSeriesCandidates(unmatched, config.series, {
    minMembers: disc.minMembers ?? 4, minItems: disc.minItems ?? 6, ignoreAny: disc.ignoreAny || [],
  });
  diag.unmatchedFresh = unmatchedFresh.length;
  diag.candidates = candidates.map(c => ({ label: c.label, members: c.memberCount, items: c.itemCount }));

  // 出品中: 売り切れでない出品を、売れた物と同じ題名の決まりで枠に振り分ける
  const soldIdsAll = new Set([...merged.map(o => o.id), ...rawItems.filter(i => i && i.sold).map(i => i.id)]);
  const listingFresh = [];
  const seenL = new Set();
  for (const it of rawItems) {
    if (!it || !it.id || it.sold || !it.price || seenL.has(it.id) || soldIdsAll.has(it.id)) continue;
    seenL.add(it.id);
    const member = matchSingleMember(it.title, matchers);
    if (!member) continue;
    const s = config.series.find(sr => titleFitsSeries(it.title, sr, config.globalExclude || []) && it.price >= (sr.priceRange || [1])[0] && it.price <= (sr.priceRange || [0, Infinity])[1]);
    if (!s) continue;
    if (listingExcludeReason(it.title, s, config.series, config.globalExclude || [])) continue;
    listingFresh.push({ id: it.id, seriesId: s.id, member, price: it.price, title: String(it.title).slice(0, 120) });
  }
  const prevListings = await readJson(P.listings, { items: [] });
  const prevKept = dropBundleListings(prevListings.items, config.series, config.globalExclude || []).kept;
  const listings = config.listings ? mergeListings(prevKept, listingFresh, { now, soldIds: soldIdsAll, keepHours: config.listings.keepHours ?? 72 }) : [];
  diag.listingsFresh = listingFresh.length;

  // ばら売り（ヨリ・チュウ・ヒキの1枚売り・2枚組）。取れたページの題名から分ける。分からない物・1枚と言い切れない物は入れない
  const seenC = new Set();
  const cutRaw = [];
  for (const it of rawItems) {
    if (!it || !it.id || !it.price || seenC.has(it.id)) continue;
    seenC.add(it.id);
    const member = matchSingleMember(it.title, matchers);
    if (!member) continue;
    cutRaw.push({ id: it.id, title: it.title, price: it.price, member, firstSeenAt: now, status: it.sold ? 'sold' : 'on_sale' });
  }
  const cutFresh = classifyCuts(cutRaw, config.series, cutGlobalExclude(config.globalExclude || []))
    .map(c => ({ ...c, status: cutRaw.find(r => r.id === c.id).status }));
  const prevCuts = await readJson(P.cuts, { items: [] });
  const cutItems = mergeCuts(prevCuts.items, cutFresh, { now, windowDays: config.windowDays ?? 30, keepHours: config.listings?.keepHours ?? 72 });
  diag.cutsFresh = cutFresh.length;
  diag.cutsKept = cutItems.length;
  diag.listingsKept = listings.length;

  const ratesFile = await readJson(P.rates, null);
  if (!ratesFile) throw new Error('photo-rates.json を読めませんでした');
  const built = buildSeries(merged, config.series.map(s => ({
    ...s, searchUrls: s.queries.map(q => searchUrl(q, 0)),
  })), ratesFile.rankPriceYen, { asOf: now, minCount: config.minCountToShow ?? 1, listings, splus: config.splus });
  const updated = applyToRatesFile(ratesFile, built, {
    generatedAt: now,
    sourceUrl: 'https://jp.mercari.com/',
  });

  diag.finishedAt = now;
  diag.observationsInWindow = merged.length;
  diag.series = built.map(s => ({ id: s.id, members: s.rates.length }));
  console.log(JSON.stringify(diag, null, 2));

  if (DRY) {
    // 診断用: MERCARI_DRY_OUT を指定すると、今回振り分けた商品とシリーズ別の結果を書き出す（公開ファイルは触らない）
    if (process.env.MERCARI_DRY_OUT) {
      await writeFile(process.env.MERCARI_DRY_OUT, JSON.stringify({ fresh, built, listingFresh, cutFresh }, null, 2) + '\n');
    }
    return;
  }
  // アクセス制限の画面が出た回と、1件も取れなかった回は、根拠もレートも書き換えない。
  // 途中でページの読み込みが失敗・打ち切りになった回でも、取れた分（fresh）は残す。
  // 取れなかった検索語の古い観測は mergeObservations でそのまま残る。
  if (diag.blocked || fresh.length === 0) {
    await writeFile(P.diag, JSON.stringify(diag, null, 2) + '\n');
    process.exitCode = diag.blocked ? 3 : 0;
    return;
  }
  await writeFile(P.evidence, JSON.stringify({
    updatedAt: now,
    windowDays: config.windowDays ?? 30,
    note: 'メルカリで「売り切れ」と表示された商品。firstSeenAt はこの仕組みが初めて見た日時で、実際に売れた日時ではない。',
    items: merged,
  }, null, 2) + '\n');
  await writeFile(P.history, formatHistory(history, { now, historyDays }));
  const trade = buildTradeRates(history, config.series, cutItems, { now });
  if (trade) await writeFile(P.trade, formatTradeRates(trade));
  await writeFile(P.candidates, JSON.stringify({
    updatedAt: now,
    windowDays: config.windowDays ?? 30,
    note: 'どの枠にも入らなかった売り切れのセット出品と、そこから見つけた新しい衣装の候補。候補は相場に入れていない。',
    candidates,
    unmatched,
  }, null, 2) + '\n');
  if (config.listings) {
    await writeFile(P.listings, JSON.stringify({
      updatedAt: now,
      keepHours: config.listings.keepHours ?? 72,
      note: 'メルカリで出品中の商品。売れた例が無いメンバーだけ、この平均を「出品中」として並べる。売れたら売れた値段に変わり、72時間見えなくなった出品は外す。',
      items: listings,
    }, null, 2) + '\n');
  }
  await writeFile(P.cuts, JSON.stringify({
    updatedAt: now,
    windowDays: config.windowDays ?? 30,
    note: 'ヨリ・チュウ・ヒキのばら売り。kind は single（1枚）か pair（2枚組）。stats は売れた物、listingStats は出品中。件数が3件より少ない物は few。2枚組は1枚の値段に混ぜない。',
    items: cutItems,
    stats: buildCutStats(cutItems.filter(c => c.status === 'sold')),
    listingStats: buildCutStats(cutItems.filter(c => c.status === 'on_sale')),
  }, null, 2) + '\n');
  const serialized = JSON.stringify(updated, null, 2) + '\n';
  await writeFile(P.rates, serialized);
  await writeFile(P.mobile, serialized);
  await writeFile(P.diag, JSON.stringify(diag, null, 2) + '\n');
}

main().catch(e => { console.error(e); process.exit(1); });
