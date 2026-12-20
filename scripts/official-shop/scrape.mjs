#!/usr/bin/env node
// ============================================
// 公式ウェブショップの生写真シリーズを読み、アプリのレート一覧が最新か突き合わせる
// ============================================
// - サインインしない。カート・購入には触れない。公開カテゴリページを読むだけ。
// - リクエストの間は 1.5 秒あけ、1 回の実行で最大 80 ページまで。
// - 結果: public/official-photo-series.json
//     checkedAt    … 確認した日時
//     series[]     … 公式で見つかった生写真シリーズ（名前・URL・メンバー・販売終了か）
//     comparison   … アプリの各シリーズが公式のどれに当たるか / アプリに無い公式シリーズ
// GitHub Actions (update-official-shop-photos.yml) から毎日実行。手元では:
//   node scripts/official-shop/scrape.mjs

import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SHOP_ORIGIN, extractShopLinks, contentCategories, memberInProductName, guessYearMonth, compareWithApp,
  selectPhotoCategories, recentPhotoCategories, nextPagePath,
} from './lib.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const OUT = resolve(ROOT, 'public', 'official-photo-series.json');
const RATES = resolve(ROOT, 'public', 'photo-rates.json');
const MEMBERS = resolve(ROOT, 'public', 'official-members.json');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const MAX_REQUESTS = 120;             // 個別生写真の下の階層とページ送りの分を足した上限
const MAX_PAGES_PER_CATEGORY = 4;     // 1 カテゴリの商品一覧で読むページ数の上限
const LIVE_CATEGORIES_TO_CHECK = 8;   // LIVE グッズの新しい方から何件見るか
let requests = 0;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getHtml(path) {
  if (requests >= MAX_REQUESTS) throw new Error('request budget exceeded');
  requests++;
  await sleep(1500);
  const res = await fetch(`${SHOP_ORIGIN}${path}`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'ja-JP,ja;q=0.9' },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
  return res.text();
}

async function main() {
  const checkedAt = new Date().toISOString();
  const thisYear = new Date().getFullYear();
  const members = JSON.parse(await readFile(MEMBERS, 'utf8')).members
    .filter(m => (m.group ?? 'nogi') === 'nogi').map(m => m.name);
  const rates = JSON.parse(await readFile(RATES, 'utf8'));

  const series = [];
  const errors = [];

  // 1) 生写真から探す: トップの「2026年 生写真」等の年まとめページ（今年・去年）を開き、
  //    その下の「◯月 … 生写真 …」カテゴリを集める。トップに直接あるものも拾う。
  const photoTop = extractShopLinks(await getHtml('/category/2'));
  const { yearPages, direct } = selectPhotoCategories(photoTop, thisYear);
  const photoCats = [...direct];
  for (const yp of yearPages) {
    try {
      const children = recentPhotoCategories(extractShopLinks(await getHtml(`/category/${yp.id}`)), thisYear, [yp.id]);
      photoCats.push(...children);
    } catch (e) { errors.push(String(e.message || e)); }
  }

  // 2) LIVE から探す: 新しい方から数件 → その下の「グッズ」カテゴリ
  const liveTop = contentCategories(extractShopLinks(await getHtml('/category/4'))).slice(0, LIVE_CATEGORIES_TO_CHECK);
  const liveCats = [];
  for (const live of liveTop) {
    try {
      const subs = contentCategories(extractShopLinks(await getHtml(`/category/${live.id}`)))
        .filter(c => c.id !== live.id && !['976', '977', '978', '979'].includes(c.id));
      for (const c of subs) liveCats.push({ ...c, parentName: live.name });
      if (subs.length === 0) liveCats.push({ ...live, parentName: live.name });
    } catch (e) { errors.push(String(e.message || e)); }
  }

  // 3) 各カテゴリの商品から、生写真とメンバーを拾う
  //    - 商品一覧は ?p=2 … とページに分かれるので、続きも読む
  //    - 個別生写真は「カテゴリ → その下のカテゴリ（例 963 …/クリスマス2026）→ 商品」の作りなので、
  //      生写真カテゴリに商品が無ければ、1 段下の生写真カテゴリの商品を集める
  async function readProducts(catId) {
    const products = [];
    let children = [];
    let path = `/category/${catId}`;
    for (let pageNo = 1; path && pageNo <= MAX_PAGES_PER_CATEGORY; pageNo++) {
      const html = await getHtml(path);
      const links = extractShopLinks(html);
      products.push(...links.filter(l => l.kind === 'product'));
      if (pageNo === 1) children = contentCategories(links);
      path = nextPagePath(html, catId, pageNo);
    }
    return { products, children };
  }

  const seen = new Set();
  for (const cat of [...photoCats.map(c => ({ ...c, parentName: '生写真' })), ...liveCats]) {
    if (seen.has(cat.id)) continue;
    seen.add(cat.id);
    try {
      const first = await readProducts(cat.id);
      let products = first.products;
      if (products.length === 0 && cat.parentName === '生写真') {
        const subs = first.children.filter(c => !seen.has(c.id) && /生写真/.test(c.name) && !/^\d{4}年\s*生写真$/.test(c.name));
        for (const sub of subs) {
          seen.add(sub.id);
          products.push(...(await readProducts(sub.id)).products);
        }
      }
      products = [...new Map(products.map(p => [p.id, p])).values()];
      const photoProducts = cat.parentName === '生写真' ? products : products.filter(p => /生写真/.test(p.name));
      if (photoProducts.length === 0) continue;
      const memberSet = new Set(photoProducts.map(p => memberInProductName(p.name, members)).filter(Boolean));
      series.push({
        categoryId: cat.id,
        name: cat.name,
        parentName: cat.parentName,
        url: cat.url,
        yearMonth: guessYearMonth(cat.name),
        ended: cat.ended || photoProducts.every(p => p.ended),
        productCount: photoProducts.length,
        members: [...memberSet],
        sampleProducts: photoProducts.slice(0, 3).map(p => ({ name: p.name, url: p.url })),
      });
    } catch (e) { errors.push(String(e.message || e)); }
  }

  const comparison = compareWithApp(rates.series, series);
  const out = {
    checkedAt,
    note: '乃木坂46 OFFICIAL WEB SHOP の公開ページ（サインインなし）で確認した生写真シリーズ。',
    sources: [`${SHOP_ORIGIN}/category/2`, `${SHOP_ORIGIN}/category/4`],
    requests,
    errors,
    series,
    comparison,
  };

  // 1 件も取れなかった回は上書きしない（サイト変更・遮断の保護）
  if (series.length === 0) {
    console.error('no series found; keeping previous file', errors);
    process.exitCode = 1;
    return;
  }
  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log(`official shop: ${series.length} photo series, ${comparison.missingInApp.length} not in app, ${requests} requests`);
}

main().catch(e => { console.error(e); process.exit(1); });
