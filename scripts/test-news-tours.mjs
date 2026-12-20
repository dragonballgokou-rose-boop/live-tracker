#!/usr/bin/env node
// ============================================
// scripts/lib/news-tours.mjs の単体テスト
// ============================================
// 公式サイトへ接続できない環境でもパース処理を検証できるようにするためのもの。
//   node scripts/test-news-tours.mjs
// 失敗時は exit code 1。

import {
  htmlToText,
  looksLikeTourAnnouncement,
  extractDatesFromLine,
  extractPerformances,
  extractLiveName,
  buildProvisionalLive,
  dropSupersededProvisionals,
  inferPrefecture,
  looksLikeVenue,
  parseNewsList,
  dedupeProvisionals,
  buildFailureDiagnostic,
} from './lib/news-tours.mjs';

let pass = 0;
let fail = 0;

function check(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) { pass++; console.log(`  ok   ${label}`); }
  else { fail++; console.error(`  FAIL ${label}\n       expected: ${e}\n       actual:   ${a}`); }
}

function truthy(label, actual) {
  if (actual) { pass++; console.log(`  ok   ${label}`); }
  else { fail++; console.error(`  FAIL ${label} — expected truthy, got ${JSON.stringify(actual)}`); }
}

function falsy(label, actual) {
  if (!actual) { pass++; console.log(`  ok   ${label}`); }
  else { fail++; console.error(`  FAIL ${label} — expected falsy, got ${JSON.stringify(actual)}`); }
}

// ---------- fixture: 6期生全国ツアー2026 の告知を模した HTML ----------
// 康熙部首（⽊ / ⽣）や全角数字が混ざるケースも含めている。
const NEWS_HTML = `
<div class="news-detail">
  <h1>「乃⽊坂46 6期⽣全国ツアー2026」開催決定！</h1>
  <p>この度、乃木坂46 6期生による全国ツアーの開催が決定いたしました。</p>
  <p>【神奈川公演】<br>
  2026年10月26日(月)・27日(火)<br>
  KT Zepp Yokohama</p>
  <p>【北海道公演】<br>
  2026年11月10日(火)・11日(水)<br>
  Zepp Sapporo</p>
  <p>【大阪公演】<br>
  2026年11月17日(火)・18日(水)<br>
  Zepp Osaka Bayside</p>
  <p>【愛知公演】<br>
  2026年11月24日(火)・25日(水)<br>
  Zepp Nagoya</p>
  <p>【福岡公演】<br>
  2026年12月1日(火)・2日(水)<br>
  Zepp Fukuoka</p>
  <p>チケット先行受付は2026年8月30日(日)より開始予定です。</p>
</div>
`;

console.log('htmlToText / 正規化');
{
  const text = htmlToText(NEWS_HTML);
  truthy('康熙部首が正規化される (⽊ → 木)', text.includes('乃木坂46 6期生全国ツアー2026'));
  truthy('<br> が改行になり、ラベル→日付→会場が別行になる',
    /【神奈川公演】\n+2026年10月26日[^\n]*\n+KT Zepp Yokohama/.test(text));
}

console.log('looksLikeTourAnnouncement');
{
  truthy('ツアー開催決定', looksLikeTourAnnouncement('「乃木坂46 6期生全国ツアー2026」開催決定！'));
  truthy('単独ライブ開催決定', looksLikeTourAnnouncement('42ndSGアンダーライブ開催決定'));
  falsy('グッズ情報は除外', looksLikeTourAnnouncement('全国ツアーグッズ販売のお知らせ'));
  falsy('中止告知は除外', looksLikeTourAnnouncement('全国ツアー公演中止のお知らせ'));
  falsy('無関係なニュース', looksLikeTourAnnouncement('新シングル発売決定'));

  // --- 実際の CI 実行で誤検出したタイトルの回帰テスト ---
  falsy('Mobileの会場チャレンジ（「開催記念」「開催中」に反応していた）',
    looksLikeTourAnnouncement(
      '【乃木坂46 Mobile】真夏の全国ツアー2026 宮城公演開催記念! 会場チャレンジ 開催中'));
  falsy('裸の「開催」だけでは通さない',
    looksLikeTourAnnouncement('ライブ開催にあたってのお願い'));
  falsy('キャンペーン告知', looksLikeTourAnnouncement('ライブ記念キャンペーン開催中'));
  falsy('チケット受付中のみ', looksLikeTourAnnouncement('全国ツアー チケット受付中'));
  truthy('追加公演は拾う', looksLikeTourAnnouncement('全国ツアー2026 追加公演のお知らせ'));
}

console.log('dedupeProvisionals');
{
  const mk = (name, children, dateStart, dateEnd) => ({
    artist: '乃木坂46', name, children, dateStart, dateEnd,
  });

  // 実データで起きた重複: 同じ Spicy Sessions が別ニュース2件から生成された
  const dup = [
    mk('乃木坂46 Spicy Sessions -THE LIVE- 2026', undefined, '2026-10-20', '2026-10-20'),
    mk('乃木坂46 Spicy Sessions -THE LIVE- 2026', [{}, {}], '2026-10-20', '2026-10-22'),
  ];
  const merged = dedupeProvisionals(dup);
  check('重複が1件に畳まれる', merged.length, 1);
  check('公演情報が多い方が残る', merged[0].children.length, 2);

  check('別アーティストは畳まない',
    dedupeProvisionals([
      mk('同名ツアー', undefined, '2026-01-01', '2026-01-01'),
      { ...mk('同名ツアー', undefined, '2026-01-01', '2026-01-01'), artist: '櫻坂46' },
    ]).length, 2);

  check('表記ゆれも同一視して畳む',
    dedupeProvisionals([
      mk('乃木坂46 全国ツアー 2026', undefined, '2026-01-01', '2026-01-01'),
      mk('乃木坂46　全国ツアー2026', undefined, '2026-01-01', '2026-01-01'),
    ]).length, 1);

  check('別のツアーは残す',
    dedupeProvisionals([
      mk('真夏の全国ツアー2026', undefined, '2026-01-01', '2026-01-01'),
      mk('6期生全国ツアー2026', undefined, '2026-01-01', '2026-01-01'),
    ]).length, 2);
}

console.log('buildFailureDiagnostic');
{
  const d = buildFailureDiagnostic(
    'お知らせ本文です。\n2026年10月26日(月)\nKT Zepp Yokohama\n以上です。');
  check('日付の検出数', d.dateHits, 1);
  check('会場らしい行の検出数', d.venueHits, 1);
  truthy('抜粋に日付周辺が含まれる', d.excerpt.includes('2026年10月26日'));
  truthy('抜粋は改行を潰して1行になる', !d.excerpt.includes('\n'));

  const empty = buildFailureDiagnostic('日付も会場も無いお知らせです。');
  check('日付ゼロ', empty.dateHits, 0);
  check('会場ゼロ', empty.venueHits, 0);
  truthy('本文が無くても抜粋は文字列', typeof empty.excerpt === 'string');

  const long = buildFailureDiagnostic('あ'.repeat(2000), 120);
  truthy('maxLen で切り詰められる', long.excerpt.length <= 120);
}

console.log('extractDatesFromLine');
{
  check('年月日 + 日 の continuation',
    extractDatesFromLine('2026年10月26日(月)・27日(火)').dates,
    ['2026-10-26', '2026-10-27']);
  check('全角数字',
    extractDatesFromLine('２０２６年１２月１日').dates,
    ['2026-12-01']);
  check('「3日間」は公演日として拾わない',
    extractDatesFromLine('全国3日間で開催').dates,
    []);
  check('年月が未確定の断片は捨てる',
    extractDatesFromLine('26日・27日').dates,
    []);
  check('carry で年月を引き継ぐ',
    extractDatesFromLine('26日・27日', { year: 2026, month: 10 }).dates,
    ['2026-10-26', '2026-10-27']);
}

console.log('inferPrefecture / looksLikeVenue');
{
  check('【神奈川公演】', inferPrefecture('【神奈川公演】'), '神奈川県');
  check('【大阪公演】は府', inferPrefecture('【大阪公演】'), '大阪府');
  check('【東京公演】は都', inferPrefecture('【東京公演】'), '東京都');
  check('【北海道公演】', inferPrefecture('【北海道公演】'), '北海道');
  check('公演ラベルでなければ拾わない', inferPrefecture('大阪のスタッフより'), null);
  truthy('Zepp を会場と判定', looksLikeVenue('KT Zepp Yokohama'));
  truthy('アリーナを会場と判定', looksLikeVenue('有明アリーナ'));
  falsy('開場時刻の行は会場ではない', looksLikeVenue('開場 17:00 / 開演 18:30'));
}

console.log('extractPerformances (6期生ツアー fixture)');
{
  const perfs = extractPerformances(htmlToText(NEWS_HTML));
  // 先行受付日 (8/30) は会場が無いので公演としては拾われるが venue=null になる。
  const withVenue = perfs.filter(p => p.venue);
  check('会場付きの公演が5件', withVenue.length, 5);
  check('神奈川公演の日程', withVenue[0].dates, ['2026-10-26', '2026-10-27']);
  check('神奈川公演の会場', withVenue[0].venue, 'KT Zepp Yokohama');
  check('神奈川公演の都道府県', withVenue[0].prefecture, '神奈川県');
  check('福岡公演の日程', withVenue[4].dates, ['2026-12-01', '2026-12-02']);
  check('福岡公演の会場', withVenue[4].venue, 'Zepp Fukuoka');
}

console.log('実データ由来のフォーマット (CI診断で判明した本文)');
{
  // --- 42ndSGアンダーライブ: 会場が日付より「前」に来る形式 ---
  const under = [
    '▼乃木坂46 42ndSGアンダーライブ',
    '会場:東京体育館',
    '日程:2026年9月29日(火)、9月30日(水)',
    'チケット:8月9日(日)より先行受付予定',
  ].join('\n');
  const p1 = extractPerformances(under).filter(p => p.venue);
  check('会場が先に来ても拾える', p1.length, 1);
  check('会場（接頭辞「会場:」は除去される）', p1[0].venue, '東京体育館');
  check('2日程とも取れる', p1[0].dates, ['2026-09-29', '2026-09-30']);

  // --- 6期生ツアー: 年月だけの前置き → 以降は「10月26日」形式 ---
  const gen6 = [
    '乃木坂46の6期生11名によるライブツアー「6期生全国ツアー2026」の開催が決定いたしました!',
    '2026年10月から12月にかけて、神奈川・北海道・大阪・愛知・福岡の全国5か所を巡ります!',
    '■6期生全国ツアー2026',
    '【神奈川公演】',
    '10月26日(月)・27日(火)',
    'KT Zepp Yokohama',
    '【北海道公演】',
    '11月10日(火)・11日(水)',
    'Zepp Sapporo',
    '【福岡公演】',
    '12月1日(火)・2日(水)',
    'Zepp Fukuoka',
  ].join('\n');
  const p2 = extractPerformances(gen6).filter(p => p.venue);
  check('年月だけの前置きから年を引き継いで拾える', p2.length, 3);
  check('神奈川の日程', p2[0].dates, ['2026-10-26', '2026-10-27']);
  check('神奈川の会場', p2[0].venue, 'KT Zepp Yokohama');
  check('北海道は11月に繰り上がる', p2[1].dates, ['2026-11-10', '2026-11-11']);
  check('福岡は12月', p2[2].dates, ['2026-12-01', '2026-12-02']);
  check('都道府県も取れる', p2[2].prefecture, '福岡県');
}

console.log('extractLiveName');
{
  check('「」内を取り出し告知語尾を除去',
    extractLiveName('「乃木坂46 6期生全国ツアー2026」開催決定！'),
    '乃木坂46 6期生全国ツアー2026');
  check('括弧が無い場合',
    extractLiveName('42ndSGアンダーライブ開催決定'),
    '42ndSGアンダーライブ');
}

console.log('buildProvisionalLive');
{
  const perfs = extractPerformances(htmlToText(NEWS_HTML)).filter(p => p.venue);
  const live = buildProvisionalLive({
    artist: '乃木坂46',
    idPrefix: 'nogi',
    newsId: '102198',
    title: '「乃⽊坂46 6期⽣全国ツアー2026」開催決定！',
    url: 'https://www.nogizaka46.com/s/n46/news/detail/102198',
    performances: perfs,
    scrapedAt: '2026-08-26T00:00:00.000Z',
  });
  truthy('エントリが生成される', live);
  check('provisional フラグ', live.provisional, true);
  check('sourceType', live.sourceType, 'news');
  check('eventType は tour', live.eventType, 'tour');
  check('名前', live.name, '乃木坂46 6期生全国ツアー2026');
  check('dateStart', live.dateStart, '2026-10-26');
  check('dateEnd', live.dateEnd, '2026-12-02');
  check('children 5件', live.children.length, 5);
  check('children[2] 大阪', live.children[2].venue, 'Zepp Osaka Bayside');
  truthy('officialId に news が入る', live.officialId.includes('news102198'));
}

console.log('dropSupersededProvisionals');
{
  const prov = [{ artist: '乃木坂46', name: '乃木坂46 6期生全国ツアー2026' }];
  check('正式データが無ければ残る',
    dropSupersededProvisionals([], prov).length, 1);
  check('同名の正式データがあれば捨てる',
    dropSupersededProvisionals(
      [{ artist: '乃木坂46', name: '乃木坂46 6期生全国ツアー2026' }], prov).length, 0);
  check('表記ゆれ（空白・記号）も同一視',
    dropSupersededProvisionals(
      [{ artist: '乃木坂46', name: '乃木坂46　6期生 全国ツアー 2026' }], prov).length, 0);
  check('別アーティストなら残る',
    dropSupersededProvisionals(
      [{ artist: '櫻坂46', name: '乃木坂46 6期生全国ツアー2026' }], prov).length, 1);
  check('無関係な正式データなら残る',
    dropSupersededProvisionals(
      [{ artist: '乃木坂46', name: '乃木坂46 真夏の全国ツアー2026' }], prov).length, 1);
}

console.log('parseNewsList');
{
  const RE = /\/s\/n46\/news\/detail\/(\d+)/g;

  check('素の JSON 配列',
    parseNewsList('[{"code":"102198","title":"ツアー開催決定"}]', 'application/json', RE),
    [{ id: '102198', title: 'ツアー開催決定' }]);

  check('list キー配下',
    parseNewsList('{"list":[{"id":"999","title":"お知らせ"}]}', 'application/json', RE),
    [{ id: '999', title: 'お知らせ' }]);

  check('JSONP ラッパーを剥がす',
    parseNewsList('res({"list":[{"code":"555","subject":"ライブ開催決定"}]});', 'text/javascript', RE),
    [{ id: '555', title: 'ライブ開催決定' }]);

  check('id/title が欠けた要素は捨てる',
    parseNewsList('{"list":[{"code":"1"},{"code":"2","title":"あり"}]}', 'application/json', RE),
    [{ id: '2', title: 'あり' }]);

  {
    const html = '<a href="/s/n46/news/detail/102198?ima=0000">' +
                 '<p class="t">「6期生全国ツアー2026」開催決定！</p></a>';
    const got = parseNewsList(html, 'text/html', RE);
    check('HTML フォールバックで id を拾う', got.length, 1);
    check('HTML フォールバックの id', got[0].id, '102198');
    truthy('HTML フォールバックでタイトルらしき文字列が取れる',
      got[0].title.includes('6期生全国ツアー2026'));
  }

  check('detailPathRe 無し・JSON でもない場合は空',
    parseNewsList('<html>no links</html>', 'text/html', null), []);
}

console.log('extractPerformances (日付行が続き、会場が後にまとめて書かれる)');
{
  // 乃木坂スター誕生!SIX LIVE (news 102396) の日程欄。1/16 が会場なしで落ちていた。
  const text = htmlToText(
    '<p>［日程］</p>' +
    '<p>2027年1月16日(土)開場16:30／開演18:00（予定）</p>' +
    '<p>2027年1月17日(日)開場16:30／開演18:00（予定）</p>' +
    '<p>［会場］</p><p>東京・有明アリーナ</p>' +
    '<p>［料金］</p><p>全席指定：9,900円（税込）</p>');
  const perfs = extractPerformances(text).filter(p => p.venue);
  check('両日とも会場付きで残る', perfs.map(p => [p.dateStart, p.venue]),
    [['2027-01-16', '東京・有明アリーナ'], ['2027-01-17', '東京・有明アリーナ']]);
  const live = buildProvisionalLive({
    artist: '乃木坂46', idPrefix: 'nogi', newsId: '102396',
    title: '「乃木坂スター誕生！SIX LIVE」第2弾が2027年1月16日(土)・17日(日)に開催決定！',
    url: 'https://example.invalid/news/102396', performances: perfs, scrapedAt: 'x',
  });
  check('期間が 1/16〜1/17 になる', [live.dateStart, live.dateEnd], ['2027-01-16', '2027-01-17']);
  check('同じ会場なのでツアー扱いしない', live.eventType, 'live');
}
{
  // 販売受付の日付行が続いても、その会場を公演日に付けない
  const text = htmlToText(
    '<p>2027年3月1日(月)開演18:00</p>' +
    '<p>チケット先行受付：2027年1月10日(日)より</p>' +
    '<p>東京ドーム</p>');
  const perfs = extractPerformances(text);
  check('先行受付の行は公演として拾わない', perfs.map(p => p.dateStart), ['2027-03-01']);
}

{
  // 15th YEAR BIRTHDAY LIVE (news 102519)。会場が日程より先に書かれ日付行が続く形式で、
  // 2/18〜2/22 が会場なしで落ち、有明が 2/17 だけになっていた。
  const text = htmlToText(
    '<p>■「15th YEAR BIRTHDAY LIVE at ARIAKE ARENA」</p>' +
    '<p>チケット先行:12月27日(日)12:00開始予定</p>' +
    '<p>会場:有明アリーナ</p><p>日程:</p>' +
    '<p>2027年2月17日(水) Team SMILE</p>' +
    '<p>2027年2月18日(木) Team EFFORT</p>' +
    '<p>2027年2月19日(金) Team SMILE</p>' +
    '<p>2027年2月20日(土) 昼公演:Team SMILE/夜公演:Team EFFORT</p>' +
    '<p>2027年2月21日(日) 昼公演:Team EFFORT/夜公演:Team SMILE</p>' +
    '<p>2027年2月22日(月) Team EFFORT</p>' +
    '<p>&lt;Team EFFORT&gt;</p><p>遠藤さくら、井上和</p>' +
    '<p>■「15th YEAR BIRTHDAY LIVE at TOKYO DOME」</p>' +
    '<p>会場:東京ドーム</p>' +
    '<p>日程:2027年5月1日(土)、5月2日(日)</p>');
  const perfs = extractPerformances(text).filter(p => p.venue);
  check('有明の 6 日すべてに会場が付く',
    perfs.filter(p => p.venue === '有明アリーナ').map(p => p.dateStart),
    ['2027-02-17', '2027-02-18', '2027-02-19', '2027-02-20', '2027-02-21', '2027-02-22']);
  const live = buildProvisionalLive({
    artist: '乃木坂46', idPrefix: 'nogi', newsId: '102519',
    title: '乃木坂46「15th YEAR BIRTHDAY LIVE」開催決定!',
    url: 'https://example.invalid/news/102519', performances: perfs, scrapedAt: 'x',
  });
  check('期間が 2/17〜5/2', [live.dateStart, live.dateEnd], ['2027-02-17', '2027-05-02']);
  check('公演地は 有明 2/17〜2/22 と 東京ドーム 5/1〜5/2 の 2 件',
    live.children.map(c => [c.venue, c.dateStart, c.dateEnd]),
    [['有明アリーナ', '2027-02-17', '2027-02-22'], ['東京ドーム', '2027-05-01', '2027-05-02']]);
}
{
  // 会場付きの公演の直後でも、間に別の行があれば会場を引き継がない
  const text = htmlToText(
    '<p>2027年3月1日(月)</p><p>東京ドーム</p>' +
    '<p>■別イベント</p>' +
    '<p>2027年3月5日(金)</p>');
  const perfs = extractPerformances(text);
  check('離れた日付行には会場を付けない', perfs.map(p => [p.dateStart, p.venue]),
    [['2027-03-01', '東京ドーム'], ['2027-03-05', null]]);
}

{
  // 真夏の全国ツアー2027 (news 102520)。「明治神宮野球場」が会場と認識されず東京公演が落ちていた。
  const text = htmlToText(
    '<p>■「真夏の全国ツアー2027」</p>' +
    '<p>【福岡公演】</p><p>2027年8月14日(土)・15日(日)</p><p>会場:マリンメッセ福岡A館</p>' +
    '<p>【東京公演】</p><p>2027年9月2日(木)・3日(金)・4日(土)・5日(日)</p><p>会場:明治神宮野球場</p>' +
    '<p>■乃木坂46デビュー15周年特設サイト</p>');
  const perfs = extractPerformances(text).filter(p => p.venue);
  check('東京公演（明治神宮野球場 9/2〜9/5）が残る',
    perfs.map(p => [p.venue, p.dateStart, p.dateEnd]),
    [['マリンメッセ福岡A館', '2027-08-14', '2027-08-15'], ['明治神宮野球場', '2027-09-02', '2027-09-05']]);
  check('「会場:」と明記された行は語に関係なく会場', looksLikeVenue('会場:よみうりランド オープンシアターEAST'), true);
  check('「会場:」でも開場時刻の行は会場ではない', looksLikeVenue('開場:16:30'), false);
}

console.log();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
