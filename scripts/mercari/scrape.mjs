#!/usr/bin/env node
// ============================================
// メルカリ「売り切れ」価格の取得（Mac で定期実行する前提）
// ============================================
// - サインインしない。購入・いいね・コメントなど、閲覧以外の操作はしない。
// - 1 回の実行でページを開くのは「検索語の数 × 最大ページ数」まで。
//   ページの間は 8〜15 秒あける（config.json で変更可）。
// - アクセス制限らしき画面が出たら、その回はすぐ止めて既存データを残す。
// - 結果:
//     public/mercari-sold.json       … 根拠（どの商品がいくらで売れたか）
//     public/photo-rates.json        … メルカリ由来シリーズを差し込み
//     mobile/src/data/photo-rates.json（同じ内容のコピー）
//     public/mercari-diag.json       … 実行ログ
//
// 使い方（Mac）:
//   cd scripts/mercari && npm install && npx playwright install chromium
//   node scrape.mjs            # 取得して JSON を更新
//   node scrape.mjs --dry-run  # 取得だけして書き込まない

import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildMemberMatchers, classifyItems, mergeObservations, dropUnfitObservations, buildSeries, applyToRatesFile, parsePrice,
  looksBlocked,
} from './lib.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const P = {
  config:   resolve(__dirname, 'config.json'),
  members:  resolve(ROOT, 'public', 'official-members.json'),
  rates:    resolve(ROOT, 'public', 'photo-rates.json'),
  mobile:   resolve(ROOT, 'mobile', 'src', 'data', 'photo-rates.json'),
  evidence: resolve(ROOT, 'public', 'mercari-sold.json'),
  diag:     resolve(ROOT, 'public', 'mercari-diag.json'),
};

const DRY = process.argv.includes('--dry-run');
const SEARCH_BASE = 'https://jp.mercari.com/search';

function searchUrl(keyword, page) {
  const u = new URL(SEARCH_BASE);
  u.searchParams.set('keyword', keyword);
  u.searchParams.set('status', 'sold_out');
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

  const rawItems = [];
  try {
    outer:
    for (const series of config.series) {
      for (const q of series.queries) {
        for (let p = 0; p < (config.maxPagesPerQuery || 1); p++) {
          const url = searchUrl(q, p);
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
          const visibleText = await page.evaluate(() => document.body ? document.body.innerText : '');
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
          const items = (await page.evaluate(extractInPage)).map(it => ({
            id: it.id,
            title: it.title,
            sold: it.sold,
            price: parsePrice(it.priceText) ?? parsePrice(it.label),
          }));
          const soldCount = items.filter(i => i.sold).length;
          diag.pages.push({ q, page: p, status, items: items.length, sold: soldCount });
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

  const ratesFile = await readJson(P.rates, null);
  if (!ratesFile) throw new Error('photo-rates.json を読めませんでした');
  const built = buildSeries(merged, config.series.map(s => ({
    ...s, searchUrls: s.queries.map(q => searchUrl(q, 0)),
  })), ratesFile.rankPriceYen, { asOf: now, minCount: config.minCountToShow ?? 1 });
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
      await writeFile(process.env.MERCARI_DRY_OUT, JSON.stringify({ fresh, built }, null, 2) + '\n');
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
  const serialized = JSON.stringify(updated, null, 2) + '\n';
  await writeFile(P.rates, serialized);
  await writeFile(P.mobile, serialized);
  await writeFile(P.diag, JSON.stringify(diag, null, 2) + '\n');
}

main().catch(e => { console.error(e); process.exit(1); });
