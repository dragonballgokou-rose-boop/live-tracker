// 乃木フラの点の数え方の確認。文面は、確かめ用に作った物
import assert from 'node:assert/strict';
import { scoreCard, rankAll } from './nogifra/score.mjs';
import { problem, build, refused } from './nogifra/build.mjs';
const card = (texts, effects = [], more = {}) => ({ name: '見本 花子', costume: '見本', attribute: '努力', tier: 'LR', addedDate: '2026-12-01',
  skills: texts.map((text, i) => ({ text, file: `data/mihon/ishou${more.n ?? ''}_skill${i + 1}.mmd` })), passive: [{ effect: effects }], ...more });
const s = (t, e) => scoreCard(card([t], e));

assert.deepEqual(s('[①]ライバル6名に400%のアピールを行う').skills[0], { plain: 2400, full: 2400, targets: 6, hits: 1 });
assert.deepEqual(s('[①]ライバルに5回、自身のサンクスの3倍を固定値として上乗せした500%のアピールを行う[②]①の各アピール前、自身の残りHP割合が50%以上の場合、①のアピール倍率と固定値倍率が2倍になる').skills[0], { plain: 4000, full: 8000, targets: 1, hits: 5 });
assert.equal(s('[①]ライバルに4回、500%のアピールを行う[②]①の各アピール後、①のアピールで会心アピールが発生した場合、①のアピール回数が1回増加する(アピールの追加回数は最大で3回まで)').skills[0].full, 3500);
assert.equal(s('[①]ライバルに2回、500%のアピールを行う[②]①のアピールが全て終了後、①のアピールでライバルがリタイアしなかった場合、再度①を実行する(再実行は最大2回まで)').skills[0].full, 3000);
assert.equal(s('[①]ライバルに4回、500%のアピールを行う(固定値の上乗せはアピール対象のHP上限の30%まで)').skills[0].plain, 2000); // 注記の数字は足さない
const heal = s('[①]残りHP割合が最も低い味方3名のHPを自身のアピール力の50%分回復する');
assert.ok(heal.raw.support === 9 && heal.raw.attack === 0 && heal.tags.includes('味方を回復'));
const stop = s('[①]ライバル4名を100%の確率で1ターンの間「転倒」状態にする\n※転倒:行動ができなくなる');
assert.ok(stop.raw.disrupt === 8 && stop.tags.includes('行動を止める') && stop.raw.support === 0);
assert.ok(s('[①]ライバルに500%のアピールを行う', ['HP上限を50%アップ', 'ライブ中に2度だけ自身がリタイアした時に自身のHP上限40%分回復する']).raw.defense > s('[①]ライバルに500%のアピールを行う', ['HP上限を50%アップ']).raw.defense);
assert.equal(s('[①]見たことのない効果を起こす').unknown, 1);

const many = Array.from({ length: 120 }, (_, n) => card([`[①]ライバルに${1 + n % 6}回、${300 + n}%のアピールを行う`], [], { n }));
assert.equal(problem(many), ''); assert.ok(problem(many.slice(0, 50))); assert.ok(problem(many, 200)); assert.ok(problem([...many.slice(1), { name: 'x' }]));
const out = build(many, [{ name: '見本 花子', graduated: true }], '2027-01-01T00:00:00Z').cards;
assert.ok(out[0].left && out[0].id === 'mihon/ishou0' && !JSON.stringify(out).includes('アピールを行う')); // 文面は出さない
assert.ok(rankAll(many).every(r => r.score.total >= 0 && r.score.total <= 100));
const at = '/nogifra-characters/data/characters.json';
assert.equal(refused('', at), false);
assert.equal(refused('User-agent: *\nDisallow: /', at), true);
assert.equal(refused('User-agent: *\nDisallow:', at), false);
assert.equal(refused('User-agent: Foo\nDisallow: /\n\nUser-agent: *\nDisallow: /other/', at), false);
assert.equal(refused('User-agent: Foo\nUser-agent: *\nDisallow: /nogifra-characters/', at), true);
console.log('ok');
{
  const { MODES } = await import('./nogifra/score.mjs');
  for (const [k, w] of Object.entries(MODES)) assert.equal(Object.values(w).reduce((a, b) => a + b), 100, k);
  assert.ok(out.every(c => Object.keys(MODES).every(k => c.score[k] >= 0 && c.score[k] <= 100)));
  const w = s('[①]ライバル6名に400%のアピールを行う').raw, f = s('[①]ライバルに6回、400%のアピールを行う').raw;
  assert.ok(w.wide > 0 && w.focus === 0 && f.focus > 0 && f.wide === 0);
  console.log('modes ok');
}
{
  // 相手のHPを割合で削る力
  const cut = (t, e) => s(t, e).raw.cut, near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ${b}`);
  near(cut('[①]ライバルに4回、アピール対象のHP上限1%分の固定値を上乗せした600%のアピールを行う[②]①の各アピール前、①の各アピール対象がデバフ・サゲ効果状態の場合、①のアピール倍率と固定値倍率が2倍になる'), Math.sqrt(4 * 8));
  near(cut('[①]ライバルに2回、アピール対象の残りHPの3%分を固定値として上乗せした500%のアピールを行う'), 3);
  near(cut('[①]ライバル5名に800%のアピールを行い、100%の確率で3ターンの間「混乱」状態にする\n※混乱:行動毎に残りHP3%分を失う'), 9); // 2人分まで
  near(cut('[①]ライバル6名にアピール対象のHP上限3〜7%分の固定値を上乗せした500〜1400%のアピールを行う(①のアピールを行う前のアピール対象人数が少ないほどアピール倍率と固定値倍率が高くなる)'), 14);
  // 自分のHPが元の上乗せ、自分のアピールで止まる上乗せ、自分が失うHPは、割合で削る力ではない
  for (const t of ['[①]ライバルに4回、自身の残りHPの12%を固定値として上乗せした620%のアピールを行う', '[①]ライバルに5回、アピール対象のHP減少分の8%を固定値として上乗せした300%のアピールを行う(固定値の上乗せは自身の最大アピールの400%まで)', '[①]自身を2ターンの間「情熱」状態にする\n※情熱:アピール力が60%上昇し、行動毎に残りHP15%分を失う', '[①]①の各アピール前、①のアピール対象の残りHP割合が50%以上の場合、①のアピール倍率が2倍になる']) assert.equal(cut(t), 0, t);
  assert.equal(s('[①]ライバルに5回、アピール対象のHP減少分の8%を固定値として上乗せした300%のアピールを行う(固定値の上乗せは自身の最大アピールの400%まで)').skills[0].plain, 3500);
  console.log('cut ok');
}
{
  const t = ['LR', 'UR', 'SSR', '', undefined, '??'].map((tier, n) => card(['[①]ライバルに500%のアピールを行う'], [], { n, tier }));
  assert.deepEqual(build(t, [], '2027-01-01T00:00:00Z').cards.map(c => c.tier), ['LR', 'UR', 'SSR', '', '', '']);
  console.log('tier ok');
}
