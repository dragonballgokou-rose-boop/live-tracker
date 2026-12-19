// オフライン検証: node scripts/official-shop/test.mjs
import assert from 'node:assert/strict';
import { extractShopLinks, contentCategories, memberInProductName, guessYearMonth, compareWithApp } from './lib.mjs';

const html = `
<ul><li><a href="/category/1"><img>アイテムから探す</a></li></ul>
<li><a href="/category/900"><figure><img><p>14th YEAR BIRTHDAY LIVE</p></figure></a><a href="/category/900">商品一覧をみる</a></li>
<li><a href="/category/918"><figure><img><p>販売期間は終了しました。</p><p>【2次販売(ライブ後お届け)】14th YEAR BIRTHDAY LIVE グッズ</p></figure></a></li>
<li><a href="https://www.nogizaka46shop.com/category/945"><p>2026年9月個別生写真5枚セット/「命の色」MV</p></a></li>
<li><a href="/product/16208"><p>【予約商品】2026年9月個別生写真5枚セット/「命の色」MV 瀬戸口心月</p></a></li>
`;
const links = extractShopLinks(html);
const cats = contentCategories(links);
assert.deepEqual(cats.map(c => c.id), ['900', '918', '945']);
assert.equal(cats.find(c => c.id === '918').ended, true);
assert.equal(cats.find(c => c.id === '918').name, '【2次販売(ライブ後お届け)】14th YEAR BIRTHDAY LIVE グッズ');
assert.equal(cats.find(c => c.id === '945').url, 'https://www.nogizaka46shop.com/category/945');
const prod = links.find(l => l.kind === 'product');
assert.equal(memberInProductName(prod.name, ['瀬戸口 心月', '井上 和']), '瀬戸口 心月');
assert.equal(guessYearMonth('2026年9月個別生写真5枚セット'), '2026-09');

const official = [
  { categoryId: '783', name: '13th YEAR BIRTHDAY LIVE グッズ', parentName: '13th YEAR BIRTHDAY LIVE', url: 'u783' },
  { categoryId: '918', name: '【2次販売】14th YEAR BIRTHDAY LIVE グッズ', parentName: '14th YEAR BIRTHDAY LIVE', url: 'u918' },
];
const cmp = compareWithApp([{ id: 'a', label: '13th BDライブTシャツ', officialCategoryId: '783' }, { id: 'b', label: '謎シリーズ' }], official);
assert.equal(cmp.app[0].official.categoryId, '783');
assert.equal(cmp.app[1].official, null);
assert.deepEqual(cmp.missingInApp.map(o => o.categoryId), ['918']);
console.log('official-shop lib: all tests passed');
