// 日ごとの公演の読み取りの確認: node scripts/test-shows.mjs（文は公式の案内の書き方のまま）
import { readShows, mergeShows } from './lib/shows.mjs';
import { ticketText } from './lib/tickets.mjs';
let pass = 0, fail = 0;
const check = (n, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log(`FAIL ${n}\n  got  ${a}\n  want ${b}`); } };
const read = (s, day = '2026-12-19') => readShows(ticketText(s.replace(/\n/g, '<br>')), day);
const flat = r => Object.entries(r.days).flatMap(([d, l]) => l.map(s => [d.slice(5), s.slot, s.team, s.open, s.start, s.area, s.venue].filter(Boolean).join(' ')));

const first = read(`有明アリーナ公演のチケット先行は、12月27日(日)12:00開始予定です。
■「15th YEAR BIRTHDAY LIVE at ARIAKE ARENA」
チケット先行：12月27日(日)12:00開始予定
日程：
2027年2月17日(水) Team SMILE
2027年2月20日(土) 昼公演：Team SMILE／夜公演：Team EFFORT
2027年2月21日(日) 昼公演：Team EFFORT／夜公演：Team SMILE
＜Team EFFORT＞
遠藤さくら、井上和、川﨑桜
＜Team SMILE＞
賀喜遥香、愛宕心響、筒井あやめ
日程：2027年5月1日(土)、5月2日(日)`);
check('チームと昼夜', flat(first), ['02-17 Team SMILE', '02-20 昼 Team SMILE', '02-20 夜 Team EFFORT', '02-21 昼 Team EFFORT', '02-21 夜 Team SMILE']);
check('顔ぶれ', first.teams, { 'Team EFFORT': ['遠藤さくら', '井上和', '川﨑桜'], 'Team SMILE': ['賀喜遥香', '愛宕心響', '筒井あやめ'] });
const second = read(`2027年2月17日(水)　Team SMILE　開場17:00 ／ 開演18:30
2027年2月20日(土)
[昼公演] Team SMILE　開場12:00 ／ 開演13:30
[夜公演] Team EFFORT　開場17:30 ／ 開演19:00
［会場］
2026年12月27日(日)12:00〜2027年1月3日(日)23:59
■抽選結果の発表は、1月8日(金)を予定しております。`, '2026-12-27');
check('時刻つき', flat(second), ['02-17 Team SMILE 17:00 18:30', '02-20 昼 Team SMILE 12:00 13:30', '02-20 夜 Team EFFORT 17:30 19:00']);
check('チームの無い公演', flat(read(`［日程］
「2027年1月16日(土)開場16:30／開演18:00（予定）」
［出演］
先輩ゲスト：1月16日(土)奥田いろは／1月17日(日)菅原咲月
2027年1月30日(土)午後10時から放送`)), ['01-16 16:30 18:00']);
check('曜日が違えば読まない', flat(read('2027年2月17日(木) Team SMILE')), []);
check('知らない言葉はチームにしない', flat(read('2027年2月17日(水) スペシャルゲスト 開演18:30')), ['02-17 18:30']);
check('期生', flat(read('2023年2月23日(木・祝) 5期生ライブ 開演17:00', '2022-12-20')), ['02-23 5期生 17:00']);
check('会場ごと', flat(read(`愛知
日本ガイシホール
3月10日(水)開場 17:30 / 開演 19:00
3月11日(木)開場 17:30 / 開演 19:00
大阪
大阪城ホール
3月20日(土)開場 16:00 / 開演 17:30`, '2026-12-27')), ['03-10 17:30 19:00 愛知 日本ガイシホール', '03-11 17:30 19:00 愛知 日本ガイシホール', '03-20 16:00 17:30 大阪 大阪城ホール']);

check('地名と会場が同じ行', flat(read(`【埼玉】 GMOアリーナさいたま ※スタジアムモード
4月21日(水)開場 16:30 / 開演 19:00`, '2026-12-27')), ['04-21 16:30 19:00 埼玉 GMOアリーナさいたま']);

const live = { officialId: 'A', artist: '乃木坂46', name: '15th', dateStart: '2027-02-17', dateEnd: '2027-05-02' };
const D = (r, day) => ({ live, url: day, day, ...r });
const m = mergeShows([], [D(second, '2026-12-27'), D(first, '2026-12-19')]);
check('後の案内の時刻が足され、顔ぶれは残る', [flat(m[0]), Object.keys(m[0].teams).length, m[0].url], [['02-17 Team SMILE 17:00 18:30', '02-20 昼 Team SMILE 12:00 13:30', '02-20 夜 Team EFFORT 17:30 19:00', '02-21 昼 Team EFFORT', '02-21 夜 Team SMILE'], 2, '2026-12-27']);
check('時刻の無い案内を後で読んでも消えない', flat(mergeShows(m, [D(first, '2026-12-28')])[0]).length, 5);
check('昼夜の片方だけの案内では減らない', mergeShows(m, [D({ days: { '2027-02-20': [{ start: '19:00' }] }, teams: {} }, '2027-01-05')])[0].days['2027-02-20'].length, 2);
check('2回読んでも同じ', mergeShows(m, []), m);
console.log(`\n${pass} ok, ${fail} failed`);
process.exit(fail ? 1 : 0);
