// 公式ページの読み取りの確かめ（通信なし）: node scripts/test-member-calendar.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SAKU_OLD, trueCode } from './lib/saku-codes.mjs';
import { parseNogiSchedule, parseSakuSchedule, parseNogiBlog, parseSakuBlog, parseSakuMembers, plansFor, liveShows, genShows, mergeMonths, mergeBlog, isoOf, clean, kindOf, datesIn, parseAbsences, parseSakuNewest, placeUnnamed } from './lib/member-calendar.mjs';
let n = 0; const ok = (name, a, b) => { assert.deepEqual(a, b, name); n++; };

ok('日時', [isoOf('2026/9/27'), isoOf('2026.12.26 18:39:01'), isoOf('')], ['2026-09-27', '2026-12-26T18:39', null]);
ok('記号', clean('A &amp; B&nbsp;<b>c</b> &#39;d&#39;'), "A & B c 'd'");

const nogi = parseNogiSchedule('res(' + JSON.stringify({ count: '4', data: [
  { code: '1', title: 'TOKYO FM「SCHOOL OF LOCK!」賀喜遥香', date: '2026/09/03', start_time: '22:00', end_time: '23:55', cate: 'radio', arti_code: [['48008']] },
  { code: '2', title: '大感謝祭2026', date: '2026/12/19', start_time: '', end_time: '', cate: 'live', arti_code: [] },
  { code: '3', title: '6期生全国ツアー2026', date: '2026/12/01', start_time: '', end_time: '', cate: 'live', arti_code: [['63101'], ['63107']] },
  { code: '4', title: '誕生日', date: '2026/08/08', cate: 'birthday', arti_code: [['48008']] },
] }) + ');');
ok('乃木坂46 の1件', nogi[0], { id: '1', date: '2026-09-03', start: '22:00', end: '23:55', cate: 'radio', kind: 'radio', title: 'TOKYO FM「SCHOOL OF LOCK!」賀喜遥香', codes: ['48008'] });
ok('本人の予定だけ（誕生日と、出演者の書かれていない公演は入れない）', plansFor('48008', nogi).map(p => p.id), ['1']);
ok('公演と、名前の書かれた人', liveShows(nogi).map(p => [p.id, p.m]), [['2', []], ['3', ['63101', '63107']]]);

const bare = (id, kind, title, codes = []) => ({ id, date: '2026-12-31', start: null, end: null, cate: kind, kind, title, codes });
const placed = placeUnnamed([bare('1', 'tv', 'NHK総合「第77回NHK紅白歌合戦」'), bare('2', 'radio', '「らじらー！」川﨑桜、岩本蓮加'), bare('3', 'tv', 'テレビ東京系「乃木坂工事中」'), bare('4', 'live', '「大感謝祭2026」'), bare('5', 'radio', '「らじらー！」'), bare('6', 'tv', '「スター誕生」6期生'), bare('7', 'tv', '「御殿」五百城茉央', ['55396'])], [{ code: '55400', name: '川﨑 桜' }, { code: '48006', name: '遠藤 さくら' }]);
ok('番号の無い予定の行き先', placed.map(x => x.codes), [['group'], ['55400'], ['group'], [], [], [], ['55396']]);
ok('グループの出演は、全員の予定に all を付けて出す', plansFor('48008', placed).map(p => [p.id, p.all]), [['1', 1], ['3', 1]]);
ok('期別の番組（番号のある物だけ。公演と、1人の出演は入れない）', genShows([bare('1', 'tv', '「スター誕生！SIX」6期生', ['63101', '63102']), bare('2', 'tv', '「スター誕生」6期生'), bare('3', 'live', '6期生ツアー', ['63101']), bare('4', 'tv', '「御殿」五百城茉央', ['55396'])]).map(p => [p.id, p.m]), [['1', ['63101', '63102']]]);

const box = (id, day, when, type, title, members) => `<div class="module-modal js-schedule-detail count_${id}_${day}"> <div class="txt fx"> <p class="date wf-a">2027.01.${day}&nbsp;&nbsp;${when}</p> <p class="type">${type}</p> <h2 class="title">${title}</h2> <div class="memlist fxpc"> ${members ? `<p class="midashi">メンバー</p><ul class="members fx">${members.map(c => `<li><a href="/s/s46/artist/${c}?ima=0000">名前</a></li>`).join('')}</ul>` : ''} </div> <p class="lead">12:34 の説明</p> </div></div>`;
const saku = parseSakuSchedule('<html>' + box(10371, '07', '25:56～', 'テレビ', '「サクラミーツ」', ['55', '62']) + box(12408, '28', '', 'ライブ', '「卒業コンサート」', ['kanji']) + box(8110, '05', '', 'ファンクラブ', '「さくみみ」', null) + box(9, '03', '23:00～23:30', 'ラジオ', '「有楽町」', ['62']));
ok('櫻坂46 の1件', saku[0], { id: '10371', date: '2027-01-07', start: '25:56', end: null, cate: 'テレビ', kind: 'tv', title: '「サクラミーツ」', codes: ['55', '62'] });
ok('終わりの時刻', [saku[3].start, saku[3].end], ['23:00', '23:30']);
ok('時刻が無い時は、ほかの数字を時刻にしない', [saku[1].start, saku[2].start], [null, null]);
ok('グループ全体は all を付ける', plansFor('62', saku).map(p => [p.id, p.all]), [['10371', undefined], ['12408', 1], ['9', undefined]]);

const li = (id, name, date, title) => `<li class="box"><a href="/s/s46/diary/detail/${id}?ima=0000&cd=blog"><p class="name">${name}</p><p class="date wf-a">${date}</p><h3 class="title">${title}</h3><p class="lead">本文…</p></a></li>`;
const blog = parseSakuBlog(`<h2 class="inner"> 藤吉 夏鈴 公式ブログ 一覧</h2><ul class="com-blog-part box3 fxpc">${li(71468, '藤吉 夏鈴', '2026/10/21', ' ')}${li(71142, '藤吉 夏鈴', '2026/9/27', '題名')}</ul><ul class="com-blog-part">${li(72312, '山﨑 天', '2026/12/25', '新着')}</ul>`);
ok('本人の記事だけ（全員の新着を混ぜない）', blog.items.map(b => [b.id, b.date, b.title]), [['71468', '2026-10-21', ''], ['71142', '2026-09-27', '題名']]);
const person = (code, name, kana, img) => `<li class="box" data-member="${code}">\n  <a href="/s/s46/artist/${code}?ima=0000">\n <img src="${img}" alt="${name}">\n <p class="name">${name}</p>\n <p class="kana">${kana}</p></a>\n</li>`;
ok('番号と名前（ページの指定で隠れている人は hidden）', parseSakuMembers(`<style>li[data-member="01"],\nli[data-member="06"]{\n  display: none !important;\n}</style><ul>${person('70', '浅井 恋乃未', 'あさい このみ', '/a.jpg')}${person('06', '小池 美波', 'こいけ みなみ', '')}${person('47', '藤吉 夏鈴', 'ふじよし かりん', '/f.jpg')}</ul>`), [
  { code: '70', name: '浅井 恋乃未', kana: 'あさい このみ', img: '/a.jpg', hidden: false }, { code: '06', name: '小池 美波', kana: 'こいけ みなみ', img: null, hidden: true }, { code: '47', name: '藤吉 夏鈴', kana: 'ふじよし かりん', img: '/f.jpg', hidden: false }]);
ok('乃木坂46 のブログ', parseNogiBlog('{"count":"112","data":[{"code":"105016","title":"光彩","date":"2026/11/17 14:09:00","arti_code":"48008","text":"本文"}]}'), { count: 112, items: [{ id: '105016', date: '2026-11-17T14:09', title: '光彩', code: '48008', img: null }] });

const P = (d, id, s) => ({ d, id, s: s || null, k: 'tv', c: '', t: '', e: null });
ok('読み直した月だけ入れ替える', mergeMonths([P('2026-11-01', 'a'), P('2026-12-01', 'b')], [P('2026-12-02', 'd', '22:00'), P('2026-12-02', 'c', '5:20')], ['2026-12']).map(p => p.id), ['a', 'c', 'd']);
ok('ブログは消さずに足す', mergeBlog([['1', '2020-01-01', 'x'], ['2', '2021-01-01', '古い題']], [{ id: '2', date: '2021-01-01', title: '新しい題' }, { id: '3', date: '2022-01-01', title: 'z' }]), [['3', '2022-01-01', 'z'], ['2', '2021-01-01', '新しい題'], ['1', '2020-01-01', 'x']]);
ok('分類', ['ミート＆グリート', 'ミート&グリート', '生配信', 'musical', '知らない物'].map(kindOf), ['event', 'event', 'web', 'stage', 'other']);

ok('日付の並び', datesIn('つきましては、11月17日(火)・18日(水)に開催する', '2026-11-17T14:00'), ['2026-11-17', '2026-11-18']);
ok('日付の範囲', datesIn('・2027年2月17日(水)~22日(月)、「15th YEAR」', '2026-12-26T12:00').length, 6);
ok('年をまたぐ', datesIn('1月9日(土)', '2026-12-26T12:00'), ['2027-01-09']);
const news = JSON.stringify({ data: [
  { code: '102422', date: '2026/11/17 14:00:00', title: '森平麗心の〇〇に伴う休演のお知らせ', text: '<p>森平麗心ですが、療養させていただくことになりました。<br>つきましては、11月17日(火)・18日(水)に開催する「6期生全国ツアー2026大阪公演」を休演させていただきます。</p>' },
  { code: '102541', date: '2026/12/26 12:00:02', title: '「SIX LIVE」2027年1月16日(土)公演の中西アルノ出演に関するお知らせ', text: '奥田いろはの休演に伴い' },
  { code: '102477', date: '2026/12/09 12:00:00', title: '卒業メンバーの欠席個別握手会オンライン振替イベント', text: '2027年2月13日(土)' },
] });
ok('休演の案内だけ。代わりに出る人や振替は入れない', parseAbsences(news, ['森平 麗心', '中西 アルノ', '奥田 いろは']), [{ name: '森平 麗心', dates: ['2026-11-17', '2026-11-18'], id: '102422' }]);
ok('櫻坂46 の新着', parseSakuNewest(li(72328, '山﨑 天', '2026/12/27', '冬なのに夏') + li(1, '知らない人', '2026/12/27', 'x'), [{ code: '58', name: '山﨑 天' }]), [{ id: '72328', code: '58', date: '2026-12-27', title: '冬なのに夏' }]);
ok('櫻坂46 の番号の読み替え', [['65', 'saku'], ['v2:65', 'saku'], ['48008', 'nogi'], [null, 'saku']].map(([c, g]) => trueCode(c, g)), ['47', '65', '48008', null]);
const table = s => [...s.matchAll(/^  '(\d+)': '(\d+)'/gm)].map(m => [m[1], m[2]]);
ok('読み替えの表は画面側と同じ', table(await readFile(new URL('../js/sakuCodes.ts', import.meta.url), 'utf8')), Object.entries(SAKU_OLD).sort().map(x => x));
console.log(`ok ${n}件`);
