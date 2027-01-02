// オフライン検証: node scripts/mercari/test.mjs
import { buildTradeRates, formatTradeRates } from './trade.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  normalizeText, buildMemberMatchers, matchSingleMember, titleFitsSeries, parsePrice,
  classifyItems, mergeHistory, formatHistory, mergeObservations, findSeriesCandidates, candidateTokens, dropUnfitObservations, trimHighOutliers, buildSeries, priceToRank, applyToRatesFile, looksBlocked,
} from './lib.mjs';

const config = JSON.parse(await readFile(new URL('./config.json', import.meta.url), 'utf8'));
const ratesFile = JSON.parse(await readFile(new URL('../../public/photo-rates.json', import.meta.url), 'utf8'));
// 本番の取得で書き込まれたメルカリ由来シリーズは外し、手入力のシリーズだけを前提にする
const rates = { ...ratesFile, series: ratesFile.series.filter(s => s.source !== 'mercari-sold' && !String(s.id).startsWith('mercari-')) };
const members = buildMemberMatchers([
  { name: '井上 和', group: 'nogi' },
  { name: '遠藤 さくら', group: 'nogi' },
  { name: '川﨑 桜', group: 'nogi' },
  { name: '瀬戸口 心月', group: 'nogi' },
  { name: '梅澤 美波', group: 'nogi', graduated: true },
]);

// 表記ゆれ
assert.equal(normalizeText('川﨑 桜'), normalizeText('川崎桜'));
assert.equal(matchSingleMember('乃木坂46 川崎桜 ダリア コンプ', members), '川﨑 桜');
// 卒業生は対象外
assert.equal(matchSingleMember('梅澤美波 ダリア コンプ', members), null);
// 2人以上は混在として外す
assert.equal(matchSingleMember('井上和 遠藤さくら ダリア コンプ', members), null);

// 6種コンプ: 「コンプ」と書いていない出品も拾い、ばら売りは落とす（2026-12-20 川﨑桜が抜けていた件）
{
  const six = config.series.find(s => s.id === 'mercari-2026-dahlia-bigribbon-comp');
  const fits = t => titleFitsSeries(t, six, config.globalExclude);
  assert.ok(fits('乃木坂46 生写真 川﨑桜　ダリア　ビックリボン'));
  assert.ok(fits('乃木坂46 川端晃菜 生写真 大感謝祭 ビックリボン ダリア 6種コンプ'));
  assert.ok(fits('乃木坂46 ダリア ビッグリボン ヨリ チュウ ヒキ 6種 遠藤さくら'));
  assert.ok(!fits('乃木坂46 増田三莉音 生写真 ダリア ヨリ ヒキ ビッグリボン ヨリ'));
  assert.ok(!fits('乃木坂46 海邉朱莉 生写真 ダリア ヨリチュウ ビッグリボン チュウ'));
  assert.ok(!fits('乃木坂46 井上和 ダリア ビッグリボン 2枚'));
  assert.ok(!fits('乃木坂46 井上和 ダリア ビッグリボン セミコンプ'));
  assert.ok(!fits('乃木坂46 井上和 ダリア 3種コンプ'));   // リボンが無いものは 6種 ではない
  // 6種に入ったものは 3種のシリーズに二重に入らない
  const obs = classifyItems([
    { id: 'k1', title: '乃木坂46 生写真 川﨑桜　ダリア　ビックリボン', price: 8888, sold: true },
  ], config.series, members, { globalExclude: config.globalExclude, seenAt: 'x' });
  assert.deepEqual(obs.map(o => [o.seriesId, o.member]), [['mercari-2026-dahlia-bigribbon-comp', '川﨑 桜']]);
}

// 価格
assert.equal(parsePrice('12,222'), 12222);
assert.equal(parsePrice('乃木坂 井上和 の画像 売り切れ 12,222円'), 12222);
assert.equal(parsePrice('¥4,444'), 4444);
assert.equal(parsePrice(''), null);

// シリーズ振り分け
const [combo, dahlia, ribbon, blazer] = config.series;
const g = config.globalExclude;
assert.ok(titleFitsSeries('乃木坂46 井上和 ダリア ビックリボン 6種コンプ', combo, g));
assert.ok(!titleFitsSeries('乃木坂46 井上和 ダリア ビックリボン 6種コンプ', dahlia, g));
assert.ok(titleFitsSeries('乃木坂46 井上和 ダリア 3種コンプ 生写真', dahlia, g));
assert.ok(titleFitsSeries('乃木坂46 井上和 ビッグリボン コンプ', ribbon, g));
assert.ok(!titleFitsSeries('乃木坂46 井上和 ダリア まとめ コンプ', dahlia, g));
assert.ok(!titleFitsSeries('乃木坂46 井上和 ダリア セミコンプ', dahlia, g));
assert.ok(titleFitsSeries('乃木坂46 瀬戸口心月 6期 ブレザー コンプ', blazer, g));

const now = '2026-12-19T12:00:00.000Z';
const items = [
  { id: 'm1', title: '乃木坂46 井上和 ダリア ビックリボン 6種コンプ', price: 12222, sold: true },
  { id: 'm2', title: '乃木坂46 遠藤さくら ダリア ビックリボン 6種コンプ', price: 11999, sold: true },
  { id: 'm3', title: '乃木坂46 遠藤さくら ダリア ビッグリボン 6種コンプ', price: 12222, sold: true },
  { id: 'm4', title: '乃木坂46 井上和 ダリア 3種コンプ', price: 6440, sold: true },
  { id: 'm4', title: '乃木坂46 井上和 ダリア 3種コンプ', price: 6440, sold: true }, // 重複
  { id: 'm5', title: '乃木坂46 井上和 ダリア 3種コンプ', price: 9999, sold: false }, // 出品中
  { id: 'm6', title: '乃木坂46 井上和 ダリア 3種コンプ', price: 99, sold: true },   // 範囲外
];
const obs = classifyItems(items, config.series, members, { globalExclude: g, seenAt: now });
assert.equal(obs.length, 4);

// 期間外は落ちる・初見日時は保つ
const old = [{ id: 'm0', seriesId: combo.id, member: '井上 和', price: 1, title: '', firstSeenAt: '2026-10-01T00:00:00.000Z' },
             { id: 'm1', seriesId: combo.id, member: '井上 和', price: 12222, title: '', firstSeenAt: '2026-12-18T00:00:00.000Z' }];
const merged = mergeObservations(old, obs, { now, windowDays: 30 });
assert.equal(merged.length, 4);
assert.equal(merged.find(o => o.id === 'm1').firstSeenAt, '2026-12-18T00:00:00.000Z');

// 長い期間の記録: 30日を過ぎても残り、90日で落ちる。また見えた商品は、最初の日時のまま
{
  const o = (id, day) => ({ id, seriesId: combo.id, member: '井上 和', price: 1000, title: '', firstSeenAt: `${day}T00:00:00.000Z` });
  const at = '2026-12-20T00:00:00.000Z', h = mergeHistory([o('a', '2026-11-01'), o('b', '2026-09-01')], [o('c', '2026-12-10')], [o('a', '2026-12-20'), o('d', '2026-12-20')], { now: at, historyDays: 90 });
  assert.deepEqual(h.map(x => x.id).sort(), ['a', 'c', 'd']);
  assert.equal(h.find(x => x.id === 'a').firstSeenAt, '2026-11-01T00:00:00.000Z');
  assert.deepEqual(mergeHistory(undefined, [o('c', '2026-12-10')], [], { now: at, historyDays: 90 }).map(x => x.id), ['c']);
  const back = JSON.parse(formatHistory(h, { now: at, historyDays: 90 }));
  assert.deepEqual([back.historyDays, back.items.length], [90, 3]); assert.deepEqual(JSON.parse(formatHistory([], { now: at, historyDays: 90 })).items, []);
}

// 集計とランク（1枚あたり = 中央値 ÷ 枚数）
const built = buildSeries(merged, config.series, rates.rankPriceYen, { asOf: now });
const comboSeries = built.find(s => s.id === combo.id);
const endo = comboSeries.rates.find(r => r.memberName === '遠藤 さくら');
assert.equal(endo.market.median, 12111);
assert.equal(endo.market.n, 2);
assert.equal(endo.market.perPhoto, 2019);
assert.equal(endo.rank, 'S');
assert.equal(priceToRank(4000, rates.rankPriceYen), 'S+');
assert.equal(priceToRank(10, rates.rankPriceYen), 'C');

// 差し込み: 既存シリーズは残る、0件シリーズは追加しない
const applied = applyToRatesFile(rates, built, { generatedAt: now, sourceUrl: 'https://jp.mercari.com/' });
assert.ok(applied.series.some(s => s.id === '13th-birthday-anniv'));
assert.ok(applied.series.some(s => s.id === combo.id));
assert.ok(!applied.series.some(s => s.id === blazer.id));
assert.equal(applied.generatedAt, now);

// アクセス制限の判定: HTML 内の "captcha" 等では反応しない。商品が出ていれば制限ではない
assert.equal(looksBlocked({ status: 200, visibleText: '検索結果 120件', cellCount: 30 }), false);
assert.equal(looksBlocked({ status: 200, visibleText: 'captcha', cellCount: 30 }), false);
assert.equal(looksBlocked({ status: 200, visibleText: 'アクセスが集中しています', cellCount: 0 }), true);
assert.equal(looksBlocked({ status: 200, visibleText: '該当する商品が見つかりません', cellCount: 0 }), false);
assert.equal(looksBlocked({ status: 403, visibleText: '', cellCount: 0 }), true);
assert.equal(looksBlocked({ status: 429, visibleText: '', cellCount: 30 }), true);

// --- 6期生全国ツアー: ブレザー 3種 と FINAL の振り分け ---
{
  const by = id => config.series.find(s => s.id === id);
  const fits = (id, t) => titleFitsSeries(t, by(id), config.globalExclude);
  assert.ok(fits('mercari-2026-6th-blazer-comp', '乃木坂46 矢田萌華 ６期生全国ツアー ブレザー 生写真 ３種コンプ'));
  assert.ok(!fits('mercari-2026-6th-blazer-comp', '乃木坂46 生写真 6期生全国ツアー Tシャツ ブレザー 6種コンプ 鈴木佑捺'));
  assert.ok(fits('mercari-2026-6th-final-6set-comp', '乃木坂46 生写真 フォーマルコーデ&ライブTシャツ 小津玲奈 6種コンプ'));
  assert.ok(fits('mercari-2026-6th-final-livet-comp', '乃木坂46 生写真 6期生全国ツアーFINAL ライブT 3種コンプ 増田三莉音'));
  assert.ok(!fits('mercari-2026-6th-final-livet-comp', '乃木坂46 鈴木佑捺 6期生全国ツアー2026 Final 生写真 3種コンプ'));
  // ツアー本体のブレザー＋ライブT（FINAL ではない）は FINAL のライブT 3種に入れない
  assert.ok(!fits('mercari-2026-6th-final-livet-comp', '矢田萌華 コンプ ブレザー ライブT 6期生全国ツアー 生写真 乃木坂46'));
  assert.ok(!fits('mercari-2026-6th-final-livet-comp', '矢田萌華 6期生全国ツアー 2026Tシャツ 乃木坂46 生写真 3種コンプ'));
  assert.ok(fits('mercari-2026-6th-final-formal-comp', '乃木坂46 生写真 鈴木佑捺 フォーマルコーデ コンプ 3枚'));
  assert.ok(fits('mercari-2026-6th-special3-comp', '乃木坂46 生写真 小津玲奈 6期生スペシャル3 3種コンプ'));
  assert.ok(!fits('mercari-2026-6th-special3-comp', '乃木坂46 瀬戸口心月 フォーマルコーデ 6期生スペシャル3 Tシャツ まとめ'));

  // 条件を直した後、貯まった古い観測も今の条件で選び直す
  const kept = dropUnfitObservations([
    { id: 'a', seriesId: 'mercari-2026-6th-blazer-comp', title: '6期生全国ツアー ブレザー 3種コンプ 矢田萌華' },
    { id: 'b', seriesId: 'mercari-2026-6th-blazer-comp', title: '6期生全国ツアー Tシャツ ブレザー 6種コンプ 海邉朱莉' },
    { id: 'c', seriesId: 'removed-series', title: 'なんでも' },
  ], config.series, config.globalExclude);
  assert.deepEqual(kept.map(o => o.id), ['a']);

  // スペシャル3: 2テーマ分の 6枚コンプは 3枚コンプに入れず、6枚の枠へ移す
  assert.ok(!fits('mercari-2026-6th-special3-comp', '乃木坂46 生写真 鈴木佑捺 6期生スペシャル3 コンプ 6枚'));
  assert.ok(fits('mercari-2026-6th-special3-6set-comp', '乃木坂46 生写真 鈴木佑捺 6期生スペシャル3 コンプ 6枚'));
  assert.ok(fits('mercari-2026-6th-special3-6set-comp', '乃木坂　生写真　海邉朱莉　6期生スペシャル3 フルコンプ'));
  assert.ok(!fits('mercari-2026-6th-special3-6set-comp', '乃木坂46 小津玲奈 6期生スペシャル3 市営ダンスホール コンプ'));
  const moved = dropUnfitObservations([
    { id: 's1', seriesId: 'mercari-2026-6th-special3-comp', price: 3999, title: '乃木坂46 生写真 鈴木佑捺 6期生スペシャル3 6枚コンプ' },
    { id: 's2', seriesId: 'mercari-2026-6th-special3-comp', price: 3333, title: '乃木坂46 鈴木佑捺 6期生スペシャル3 コンプ' },
  ], config.series, config.globalExclude);
  assert.deepEqual(moved.map(o => [o.id, o.seriesId]), [
    ['s1', 'mercari-2026-6th-special3-6set-comp'],
    ['s2', 'mercari-2026-6th-special3-comp'],
  ]);

  // 商品ページを見て枠を決めた出品（itemSeries）は、題名の条件より優先し、取得し直しても戻らない
  const forcedId = 'm75681464836';
  assert.equal(config.itemSeries[forcedId].seriesId, 'mercari-2026-6th-special3-6set-comp');
  const forcedTitle = '乃木坂46 瀬戸口心月 生写真 コンプ 6期生スペシャル3';
  const stays = dropUnfitObservations([
    { id: forcedId, seriesId: 'mercari-2026-6th-special3-comp', price: 19999, title: forcedTitle },
  ], config.series, config.globalExclude, config.itemSeries);
  assert.deepEqual(stays.map(o => o.seriesId), ['mercari-2026-6th-special3-6set-comp']);
  const again = classifyItems([{ id: forcedId, title: forcedTitle, price: 19999, sold: true }],
    config.series, members, { globalExclude: g, seenAt: now, itemSeries: config.itemSeries });
  assert.deepEqual(again.map(o => [o.seriesId, o.member]), [['mercari-2026-6th-special3-6set-comp', '瀬戸口 心月']]);
  // 設定にないシリーズを指したものは無視して、ふだんの振り分けにする
  const ignored = dropUnfitObservations([
    { id: 'x9', seriesId: 'mercari-2026-6th-special3-comp', price: 3333, title: '乃木坂46 鈴木佑捺 6期生スペシャル3 コンプ' },
  ], config.series, config.globalExclude, { x9: 'no-such-series' });
  assert.deepEqual(ignored.map(o => o.seriesId), ['mercari-2026-6th-special3-comp']);
}

// --- 外れた高値を相場から外す ---
{
  // 既定では外さない（売れた高値も相場に入れる）
  const none = trimHighOutliers([3222, 3500, 3999, 4500, 4925, 5222, 8500, 19999]);
  assert.equal(none.excluded, 0);
  assert.ok(none.kept.includes(19999));
  const all = buildSeries(
    [5000, 5200, 5400, 30000].map((price, i) => ({ id: 'y' + i, seriesId: 's', member: 'A', price })),
    [{ id: 's', label: 'S', cutsPerSet: 3 }],
    { 'S+': 99999, S: 5000, 'S-': 4000, 'A+': 3000, A: 2000, 'A-': 1500, 'B+': 1000, B: 600, 'B-': 300, C: 0 },
    { asOf: 'now' },
  )[0].rates[0].market;
  assert.equal(all.n, 4); assert.equal(all.high, 30000); assert.equal(all.median, 5300); assert.equal(all.excluded, undefined);

  // 倍率を渡した時だけ外す
  const t = trimHighOutliers([3222, 3500, 3999, 4500, 4925, 5222, 8500, 19999], 2.5);
  assert.equal(t.excluded, 1);                 // 19,999 だけ外れる（中央値 4,712 の 2.5 倍 = 11,781 以上）
  assert.ok(!t.kept.includes(19999));
  assert.deepEqual(trimHighOutliers([3000, 33333], 2.5).excluded, 0); // 2 件では外さない（中央値の 2 倍未満）
  assert.equal(trimHighOutliers([1000], 2.5).excluded, 0);
  const built = buildSeries(
    [5000, 5200, 5400, 30000].map((price, i) => ({ id: 'x' + i, seriesId: 's', member: 'A', price })),
    [{ id: 's', label: 'S', cutsPerSet: 3 }],
    { 'S+': 99999, S: 5000, 'S-': 4000, 'A+': 3000, A: 2000, 'A-': 1500, 'B+': 1000, B: 600, 'B-': 300, C: 0 },
    { asOf: 'now', outlierRatio: 2.5 },
  );
  const m = built[0].rates[0].market;
  assert.equal(m.n, 3); assert.equal(m.high, 5400); assert.equal(m.excluded, 1); assert.equal(m.median, 5200);
}

// --- アウター×スカート（2026.December-IV）---
{
  const os = config.series.find(s => s.id === 'mercari-2026-december4-outer-skirt-comp');
  const ok = t => titleFitsSeries(t, os, config.globalExclude);
  // 表記ゆれ
  assert.ok(ok('乃木坂46 生写真 賀喜遥香 アウター×スカート 3種コンプ'));
  assert.ok(ok('乃木坂46 筒井あやめ アウタースカート 生写真 コンプ'));
  assert.ok(ok('乃木坂46 林瑠奈 生写真 アウター スカート コンプ'));
  assert.ok(ok('乃木坂46 金川紗耶 生写真 アウターxスカート コンプ 京都リアルミーグリ'));
  assert.ok(ok('乃木坂46 岩本蓮加 アウター×スカート生写真コンプ'));
  // 衣装名なしで帯の文字だけ
  assert.ok(ok('乃木坂46 金川紗耶 2026.December-IV 生写真 3種コンプ'));
  assert.ok(ok('乃木坂46 瀬戸口心月 生写真 2026.December-Ⅳ 3種'));
  // ばら・別の年・ほかの服は入れない
  assert.ok(!ok('乃木坂46 矢田萌華 アウタースカート 生写真 チュウ'));
  assert.ok(!ok('乃木坂46 菅原咲月 生写真 2026.December-IV アウタースカート'));
  assert.ok(!ok('乃木坂46 遠藤さくら 2020.December-IV 生写真 3種コンプ'));
  assert.ok(!ok('乃木坂46 冨里奈央 生写真 ジャガード 2022.December-Ⅳ コンプ'));
  assert.ok(!ok('乃木坂46 生写真 まとめ売り アウター×スカート'));
  assert.ok(!ok('乃木坂46 井上和 ダリア 3種コンプ 生写真'));
  // ほかの枠にもまぎれ込まない
  for (const other of config.series.filter(s => s.id !== os.id)) {
    assert.ok(!titleFitsSeries('乃木坂46 生写真 賀喜遥香 アウター×スカート 3種コンプ', other, config.globalExclude), other.id);
  }
}

// --- 新しい衣装の候補 ---
{
  // 2026-12-27 に見えた題名（アウター×スカートの枠を足す前の設定で試す）
  const before = config.series.filter(s => s.id !== 'mercari-2026-december4-outer-skirt-comp');
  const titles = [
    ['賀喜 遥香', '乃木坂46 生写真 賀喜遥香 アウター×スカート 3種コンプ', 3900],
    ['筒井 あやめ', '乃木坂46 筒井あやめ アウタースカート 生写真 コンプ', 1222],
    ['鈴木 佑捺', '乃木坂46 鈴木佑捺 生写真 アウター×スカート コンプ', 999],
    ['金川 紗耶', '金川紗耶 アウター×スカート 生写真 コンプ', 666],
    ['冨里 奈央', '乃木坂46 冨里奈央 生写真 アウター×スカート コンプ 京都リアミ', 1222],
    ['小川 彩', '乃木坂46 小川彩 アウタースカート 生写真 3種コンプ', 2111],
    ['田村 真佑', '乃木坂46 田村真佑 アウタースカート 生写真 コンプ', 888],
    ['川﨑 桜', '乃木坂 生写真 アウター×スカート 3種コンプ 川﨑桜', 2888],
    ['池田 瑛紗', '池田瑛紗 生写真 アウター×スカート コンプ', 2777],
    ['矢田 萌華', '乃木坂46 矢田萌華 2026.December-IV 生写真 3種コンプ', 1777],
    ['黒見 明香', '乃木坂46 黒見明香 2026.December-IV 生写真 3種コンプ', 399],
    // 1人だけの言い回しは候補にしない
    ['井上 和', '乃木坂46 井上和 ふわもこニット 生写真 コンプ', 4000],
    ['井上 和', '乃木坂46 井上和 ふわもこニット 生写真 3種', 4100],
  ];
  const unmatched = titles.map(([member, title, price], i) => ({ id: 'c' + i, member, title, price, firstSeenAt: now }));
  const cands = findSeriesCandidates(unmatched, before, { minMembers: 4, minItems: 6 });
  assert.equal(cands.length, 1, JSON.stringify(cands));
  assert.equal(cands[0].label, 'アウター×スカート');
  assert.ok(cands[0].memberCount >= 9);
  // 登録済みの衣装名（ダリアなど）は候補にならない
  const known = findSeriesCandidates(['井上 和', '遠藤 さくら', '賀喜 遥香', '池田 瑛紗', '中西 アルノ', '川﨑 桜'].map((m, i) => ({
    id: 'd' + i, member: m, title: `乃木坂46 ${m.replace(' ', '')} ダリア コンプ`, price: 3000, firstSeenAt: now,
  })), before, { minMembers: 4, minItems: 6 });
  assert.equal(known.length, 0);
  // 足した後の設定なら、アウター×スカートはもう候補にならない
  assert.equal(findSeriesCandidates(unmatched, config.series, { minMembers: 4, minItems: 6 }).length, 0);
  assert.deepEqual(candidateTokens('乃木坂46 金川紗耶 2026.December-Ⅳ 生写真 3種コンプ', '金川 紗耶').map(t => t.key), ['2026.december-iv']);
}

console.log('mercari lib: all tests passed');

// 是非に及ばず: 3種・3枚と書いた物だけ。5種・MV・枚数の無いコンプは入れない
{
  const { titleFitsSeries } = await import('./lib.mjs');
  const cfg = JSON.parse((await import('node:fs')).readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
  const z = cfg.series.find(s => s.id === 'mercari-2026-zehini-3comp');
  const ok = ['乃木坂46 遠藤さくら 是非に及ばず 3種コンプ', '是非に及ばず 生写真 3枚コンプ 井上和', '乃木坂46 個別 是非に及ばず 3種 コンプ 賀喜遥香'];
  const ng = ['是非に及ばず 5種コンプ 遠藤さくら', '是非に及ばず MV 生写真 コンプ', '是非に及ばず 生写真 コンプ 井上和', '是非に及ばず ヨリ 1枚'];
  for (const t of ok) if (!titleFitsSeries(t, z, cfg.globalExclude || [])) throw new Error('入るはず: ' + t);
  for (const t of ng) if (titleFitsSeries(t, z, cfg.globalExclude || [])) throw new Error('入らないはず: ' + t);
  console.log('zehini 3comp: ok');
}

// 個別: 3種・3枚と書いてあれば入れる。5種・MV・枚数の無い個別は入れない
{
  const { titleFitsSeries } = await import('./lib.mjs');
  const cfg = JSON.parse((await import('node:fs')).readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
  const d = cfg.series.find(s => s.id === 'mercari-2026-11-denim-setup-comp');
  const ok = ['乃木坂46 個別 デニムセットアップ 3種コンプ 賀喜遥香', 'デニムセットアップ 生写真 コンプ 井上和'];
  const ng = ['乃木坂46 個別 デニムセットアップ コンプ 賀喜遥香', 'デニムセットアップ 個別 5種コンプ 井上和', 'デニムセットアップ MV 3種コンプ'];
  for (const t of ok) if (!titleFitsSeries(t, d, cfg.globalExclude || [])) throw new Error('入るはず: ' + t);
  for (const t of ng) if (titleFitsSeries(t, d, cfg.globalExclude || [])) throw new Error('入らないはず: ' + t);
  console.log('kobetsu 3comp: ok');
}

// 出品中から外すまとめ売り・おまけ付き
{
  const L = await import('./lib.mjs');
  const s3 = { id: 'x3', cutsPerSet: 3, requireAny: ['バブーシュカ'] };
  const s6 = { id: 'x6', cutsPerSet: 6, requireAll: ['ダリア', 'リボン'] };
  const sB = { id: 'xb', cutsPerSet: 3, requireAny: ['リボン'] };
  const all = [s3, s6, sB];
  const r = (t, s) => L.listingExcludeReason(t, s, all);
  if (r('乃木坂46 筒井あやめ バブーシュカ生写真コンプ&缶バッチセット', s3) !== 'goods') throw new Error('缶バッチ');
  if (r('乃木坂46 奥田いろは 生写真 2コンプ 全国ツアー2026衣装 バブーシュカ', s3) !== 'multi-set') throw new Error('2コンプ');
  if (r('乃木坂46 小津玲奈 生写真 ダリア ビックリボン 2コンプ', s6) !== null) throw new Error('6種の2コンプは残す');
  if (r('乃木坂46 川端晃菜 生写真 ビックリボン バブーシュカ 3種コンプ', sB) !== 'multi-costume') throw new Error('2衣装');
  if (r('乃木坂46 生写真 井上和 バブーシュカ 3種 コンプ', s3) !== null) throw new Error('普通の3種は残す');
  if (r('岩本蓮加　コンプ　② デニムセットアップ　生写真', s3) !== null) throw new Error('②は残す');
  console.log('listing bundles: ok');
}

// メンバーごとの出品中の検索
{
  const L = await import('./lib.mjs');
  const fs = await import('node:fs');
  const c = JSON.parse(fs.readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
  const ms = Array.from({ length: 33 }, (_, i) => ({ name: `メンバー${String(i).padStart(2, '0')}` }));
  const need = { 'メンバー05': 3, 'メンバー20': 2 };
  const seen = new Set();
  for (const h of [-0.5, 5.5, 12.5]) {
    const p = L.planMemberListingSearches(ms, { perRun: 11, now: new Date(Date.UTC(2026, 11, 28) + h * 3600000).toISOString(), needByMember: need });
    if (p.length !== 11) throw new Error('1回11人');
    if (p[0].member !== 'メンバー05' || p[1].member !== 'メンバー20') throw new Error('足りない人が先');
    if (!p.every(s => s.status === 'on_sale' && s.pages === 1)) throw new Error('出品中1ページ');
    p.forEach(s => seen.add(s.member));
  }
  if (seen.size < 25) throw new Error('3回で広く回る: ' + seen.size);
  const only = L.planMemberListingSearches(ms, { onlyMembers: ['メンバー01'], query: '乃木坂46 生写真 {name} コンプ' });
  if (only.length !== 1 || only[0].queries[0] !== '乃木坂46 生写真 メンバー01 コンプ') throw new Error('試験用');
  // 賀喜遥香のデニムは、メンバーの検索で拾えば題名からデニムの枠に入る
  const denim = c.series.find(s => s.id === 'mercari-2026-11-denim-setup-comp');
  const t = '乃木坂46 生写真 デニムセットアップ 賀喜遥香 コンプ';
  if (!L.titleFitsSeries(t, denim, c.globalExclude || [])) throw new Error('デニムに入らない');
  if (L.listingExcludeReason(t, denim, c.series, c.globalExclude || [])) throw new Error('外れてしまう');
  if (c.series.filter(s => L.titleFitsSeries(t, s, c.globalExclude || [])).length !== 1) throw new Error('枠が1つでない');
  console.log('member listing search: ok');
}

// 毎回探す人（alwaysMembers）
{
  const L = await import('./lib.mjs');
  const ms = Array.from({ length: 33 }, (_, i) => ({ name: `メンバー${String(i).padStart(2, '0')}` }));
  for (const h of [-0.5, 5.5, 12.5]) {
    const p = L.planMemberListingSearches(ms, { perRun: 11, now: new Date(Date.UTC(2026, 11, 28) + h * 3600000).toISOString(), needByMember: { 'メンバー05': 3 }, alwaysMembers: ['メンバー30'] });
    if (p.length !== 11 || p[0].member !== 'メンバー30' || p[1].member !== 'メンバー05') throw new Error('毎回の人が先頭');
  }
  console.log('always members: ok');
}

// ばら売り（ヨリ・チュウ・ヒキ）と、賀喜さんの「コンプ」なしの検索
{
  const L = await import('./lib.mjs');
  const fs = await import('node:fs');
  const c = JSON.parse(fs.readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
  const p = L.planMemberListingSearches([{ name: '賀喜 遥香' }, { name: 'X' }], { perRun: 11, extraQueries: c.listings.memberSearch.extraQueries, alwaysMembers: ['賀喜 遥香'] });
  const extra = p.filter(s => s.extra);
  if (extra.length !== 1 || extra[0].queries[0] !== '乃木坂46 生写真 賀喜遥香' || extra[0].status !== 'sold_out') throw new Error('追加の検索');
  const items = [
    { id: 'a', member: '賀喜 遥香', price: 1500, title: '乃木坂46 賀喜遥香 デニムセットアップ ヨリ 生写真' },
    { id: 'b', member: '賀喜 遥香', price: 900, title: '乃木坂46 賀喜遥香 デニムセットアップ チュウ' },
    { id: 'c', member: '賀喜 遥香', price: 3100, title: '賀喜遥香 セミコンプ ヨリ チュウ デニムセットアップ 生写真' },
    { id: 'd', member: '賀喜 遥香', price: 3900, title: '乃木坂46 賀喜遥香 デニムセットアップ 3種コンプ' },
    { id: 'e', member: '賀喜 遥香', price: 700, title: '乃木坂46 賀喜遥香 探偵 ヒキ' },
  ];
  const cuts = L.classifyCuts(items, c.series, L.cutGlobalExclude(c.globalExclude || []));
  const k = cuts.map(x => x.id + ':' + x.kind + ':' + x.cuts.join('+')).sort().join(' ');
  if (k !== 'a:single:yori b:single:chu c:pair:chu+yori e:single:hiki') throw new Error('カットの振り分け: ' + k);
  const now = '2026-12-28T00:00:00Z';
  const merged = L.mergeCuts([{ id: 'b', status: 'on_sale', firstSeenAt: '2026-12-27T00:00:00Z', lastSeenAt: '2026-12-27T00:00:00Z' }, { id: 'old', status: 'on_sale', firstSeenAt: '2026-12-20T00:00:00Z', lastSeenAt: '2026-12-20T00:00:00Z' }],
    [{ id: 'b', status: 'sold', price: 900 }], { now });
  if (merged.length !== 1 || merged[0].status !== 'sold' || merged[0].firstSeenAt !== '2026-12-27T00:00:00Z') throw new Error('売れたら sold に');
  const st = L.buildCutStats(cuts.map(x => ({ ...x })));
  const denim = st.find(s => s.seriesId === 'mercari-2026-11-denim-setup-comp');
  if (!denim || denim.topCut !== 'yori' || !denim.single.yori.few || denim.pair['chu+yori'].n !== 1) throw new Error('まとめ');
  console.log('cuts: ok');
}

// ── S+ の決め方（2,500円以上 or 枠の真ん中の5倍以上・3件以上） ──
{
  const L = await import('./lib.mjs');
  const mk = (memberName, median, n, perPhoto, source) => ({ memberName, rank: 'A', market: { median, n, perPhoto, ...(source ? { source } : {}) } });
  const rates = [...['a','b','c','h','i','j','k'].map(x => mk(x, 1000, 5, 333)), mk('d', 6000, 4, 2000), mk('e', 6000, 2, 2000), mk('f', 8000, 2, 2700), mk('g', 9000, 3, 3000, 'listing')];
  L.applySplus(rates, { perPhoto: 2500, ratio: 5, minCount: 3 });
  const by = Object.fromEntries(rates.map(r => [r.memberName, r]));
  if (by.d.rank !== 'S+' || !by.d.market.splus.ratio) throw new Error('splus ratio');
  if (by.e.rank === 'S+' || !by.e.market.splusSkipped) throw new Error('splus few skipped');
  if (by.f.rank !== 'S+' || !by.f.market.splus.fewSales) throw new Error('splus price few');
  if (by.a.rank !== 'A') throw new Error('splus none');
  if (by.g.rank !== 'S+' || by.g.market.splus.ratio) throw new Error('splus listing price only');
  console.log('splus: ok');
}

// トレード計算: メンバーと衣装の差を分け、外れ値・6期生だけの衣装・少ないばら売りを扱う
{
  const series = [{ id: 'a', label: '衣装A 3種コンプ', cutsPerSet: 3 }, { id: 'b', label: '衣装B 3種コンプ', cutsPerSet: 3 }, { id: 'six', label: '6期生X 3枚コンプ', cutsPerSet: 3 }, { id: 'mix', label: '衣装A＋B 6種コンプ', cutsPerSet: 6 }];
  const many = (seriesId, member, price, n) => Array.from({ length: n }, () => ({ seriesId, member, price, firstSeenAt: '2026-12-20T00:00:00.000Z' }));
  const items = [...many('a', '人 一', 6000, 12), ...many('b', '人 一', 3000, 12), ...many('a', '人 二', 3000, 12), ...many('b', '人 三', 1500, 12), ...many('a', '人 三', 3000, 13), ...many('a', '人 四', 6000, 13), ...many('b', '人 四', 3000, 12), ...many('six', '人 三', 1500, 20),
    ...many('mix', '人 一', 9000, 25), { seriesId: 'a', member: '人 一', price: 90000, firstSeenAt: '2026-12-21T00:00:00.000Z' }, { seriesId: 'a', member: '人 二', price: 100, firstSeenAt: '2026-12-01T00:00:00.000Z' }];
  const r = buildTradeRates(items, series, [], { now: '2026-12-30T00:00:00.000Z' }), who = n => r.members.find(m => m.name === n), at = id => r.costumes.findIndex(c => c.id === id);
  assert.equal(r.n, 131);                                        // 高すぎる1件と300円未満の1件を外す
  assert.equal(r.from, '2026-12-20T00:00:00.000Z');
  assert.deepEqual(r.costumes.map(c => c.id).sort(), ['a', 'b', 'six']); // 2つの衣装が混ざる6種コンプは選べない
  assert.equal(r.costumes[at('a')].label, '衣装A');
  assert.deepEqual(who('人一').costumes[at('a')], [2000, 12]);
  assert.deepEqual(who('人二').costumes[at('b')], [500, 0]);     // 売れた例が無い組み合わせは、人と衣装の差から見積もる
  assert.equal(who('人一').costumes[at('six')], null);           // 6期生だけの衣装
  assert.ok(who('人三').costumes[at('six')]);
  assert.equal(r.cuts.yori.ratio, 1.2);                          // ばら売りが少ない間は決めた目安
  assert.deepEqual(JSON.parse(formatTradeRates(r)), r);
  assert.equal(buildTradeRates([], series, [], { now: '2026-12-30T00:00:00.000Z' }), null);
  console.log('trade: ok');
}
