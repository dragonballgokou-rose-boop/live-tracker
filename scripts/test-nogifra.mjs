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
assert.ok(heal.raw.heal === 9 && heal.raw.buff === 0 && heal.raw.attack === 0 && heal.tags.includes('味方を回復'));
const stop = s('[①]ライバル4名を100%の確率で1ターンの間「転倒」状態にする\n※転倒:行動ができなくなる');
assert.ok(stop.raw.disrupt === 8 && stop.tags.includes('行動を止める') && stop.raw.ally === 0);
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
  const { MODES, JOBS } = await import('./nogifra/score.mjs');
  for (const [k, w] of Object.entries(MODES)) assert.equal(Object.values(w).reduce((a, b) => a + b), 100, k);
  for (const [k, j] of Object.entries(JOBS)) for (const w of [j.share, ...j.of.map(x => Object.values(x))]) assert.equal(w.reduce((a, b) => a + b), 100, k);
  assert.ok(out.every(c => [...Object.keys(MODES), ...Object.keys(JOBS)].every(k => c.score[k] >= 0 && c.score[k] <= 100)));
  const w = s('[①]ライバル6名に400%のアピールを行う').raw, f = s('[①]ライバルに6回、400%のアピールを行う').raw;
  assert.ok(w.wide > 0 && w.focus === 0 && f.focus > 0 && f.wide === 0);
  console.log('modes ok');
}
{
  // 相手のHPを割合で削る力
  const cut = (t, e) => s(t, e).raw.cut, near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ${b}`);
  near(cut('[①]ライバルに4回、アピール対象のHP上限1%分の固定値を上乗せした600%のアピールを行う[②]①の各アピール前、①の各アピール対象がデバフ・サゲ効果状態の場合、①のアピール倍率と固定値倍率が2倍になる'), Math.sqrt(4 * 8));
  near(cut('[①]ライバルに2回、アピール対象の残りHPの3%分を固定値として上乗せした500%のアピールを行う'), 3);
  near(cut('[①]ライバル5名に800%のアピールを行い、100%の確率で3ターンの間「混乱」状態にする\n※混乱:行動毎に残りHP3%分を失う'), 13.5); // 3人分まで
  near(cut('[①]ライバル6名にアピール対象のHP上限3〜7%分の固定値を上乗せした500〜1400%のアピールを行う(①のアピールを行う前のアピール対象人数が少ないほどアピール倍率と固定値倍率が高くなる)'), 15); // 3人なら真ん中の5%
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
{
  // 原文を読み直して見つけた、数え落とし
  const k = (t, e, i = 0) => s(t, e).skills[i], near = (a, b) => assert.ok(Math.abs(a - b) < 1, `${a} ${b}`);
  // 番号にかっこが無い文
  assert.deepEqual(k('①ライバル3名に900%のアピールを行う②①の各アピール前、自身の残りHP割合が50%以上の場合、①のアピール倍率が2倍になる'), { plain: 2700, full: 5400, targets: 3, hits: 1 });
  // 「アピールを行い、…の場合」は、先のアピールに条件が付かない
  near(k('[①]ライバルに4回、700%のアピールを行い、アピール対象が「衰弱」状態の場合、100%の確率で3ターンの間「嫉妬」状態にする\n※嫉妬:HPが回復しなくなる').plain, 2800);
  // 各アピールの後に続くアピールは、回数ぶん
  near(k('[①]ライバル4名に500%のアピールを行う[②]①の各アピール後、①のアピール対象の残りHP割合が70%以下の場合、①の各アピール対象に1000%のアピールを行う').full, 6000);
  // 合計アピールの60%を3回
  near(k('[①]ライバルに1回、1000%のアピールを行う[②]①のアピールが全て終了後、ライバルに3回、①で行った合計アピールの60%分のアピールを行う').plain, 2800);
  // そのたびに2倍（上限つき）: 200、400、800、800の平均
  near(k('[①]ライバルに4回、100%のアピールを行う[②]①の各アピール前、自身のスマイルが①のアピール対象のスマイル以上の度に、①のアピール倍率が2倍になる(最大800%のアピール)').full, 200 + 400 + 800 + 800);
  // 種類数や回数で増える分は、上限まで
  near(k('[①]ライバルに1回、自身の「平穏」状態のターン数×自身のエフォートを固定値として上乗せした700%のアピールを行う(固定値倍率は上限10倍まで)').full, 1700);
  near(k('[①]ライバルに4回、アピール対象が受けているデバフ・サゲ効果状態の種類数×600%の倍率を上乗せした600%のアピールを行う').full, 9600);
  // 前の条件の上乗せだけを強める条件
  near(k('[①]ライバルに4回、400%のアピールを行う[②]①の各アピール前、自身が「軽業」状態の場合、①のアピールに自身のエフォートの4倍を固定値として上乗せする[③]①の各アピール前、①のアピール対象のサンクスが最も高い場合、②の固定値倍率が2.5倍になる').full, 5600);
  // 増える対象を取り違えない
  near(k('[①]ライバルに5回、700%のアピールを行う[②]①のアピールが全て終了後、残りHP割合が最も低い味方2名を3ターンの間「堅忍」状態にする[③]②の効果前、①のアピールで発生した会心アピール1回ごとに②の効果対象が1名増加する(増加人数は最大で2名まで)\n※堅忍:受けるアピールが30%低下する').full, 3500);
  // HPを、と書いていない回復と、回数ぶんの回復
  assert.ok(s('[①]残りHP割合が最も低い味方1名を自身のHP上限の20%分回復する').raw.heal > 0);
  assert.ok(s('[①]残りHP割合が最も低い味方のHPを4回、自身のアピール力の25%分回復する').raw.heal === 6);
  // ランダムに何回も当てるアピールの不調は、1人より多くに付く。「最大アピールが最も高い」相手なら1人
  const st = '100%の確率で3ターンの間「嫉妬」状態にする\n※嫉妬:HPが回復しなくなる';
  assert.ok(s(`[①]ライバルに5回、400%のアピールを行い、${st}`).raw.disrupt > 3 * s(`[①]最大アピールが最も高いライバルに5回、400%のアピールを行い、${st}`).raw.disrupt);
  // 心労は、与えた時のアピールの50%が行動毎に入る（半分で数える）
  near(k('[①]ライバル6名に400%のアピールを行い、100%の確率で4ターンの間「心労」状態にする\n※心労:心労を与える時に行ったアピールの50%を行動毎に受ける').plain, 4800);
  // 毎ターン出るアドバンススキルで付く状態は、切れずに続く
  const adv = n => ['自身が行動開始時、発動条件を満たした場合、アドバンススキルが発動する', `※発動条件:自身がライブに参加して${n}ターン目まで発動`, '※アドバンススキル:[①]自身を1ターンの間「堅忍」状態にする', '※堅忍:受けるアピールが50%低下する'];
  const d0 = s('[①]ライバルに500%のアピールを行う').raw.defense;
  assert.ok(s('[①]ライバルに500%のアピールを行う', adv(10)).raw.defense === d0 * 2 && s('[①]ライバルに500%のアピールを行う', adv(3)).raw.defense < d0 * 1.5);
  // 会心は、書いてある上がり幅だけ。耐性は会心ではない
  const c0 = s('[①]ライバルに1000%のアピールを行う').raw.attack, c1 = s('[①]このスキル中、自身の会心率を+50%する[②]①の効果後、ライバルに1000%のアピールを行う', ['会心アピールを+60%']).raw.attack;
  near(c1, c0 * 1.3); near(s('[①]ライバルに1000%のアピールを行う', ['会心アピール耐性を+60%']).raw.attack, c0);
  console.log('reading ok');
}
{
  const { typesOf } = await import('./nogifra/score.mjs');
  const z = { attack: 0, defense: 0, heal: 0, buff: 0, disrupt: 0 };
  assert.deepEqual(typesOf({ ...z, attack: 95, disrupt: 86 }), ['attack', 'disrupt']);
  assert.deepEqual(typesOf({ ...z, attack: 95, disrupt: 84 }), ['attack']);
  assert.deepEqual(typesOf({ ...z, heal: 78, buff: 75 }), ['heal']);
  assert.ok(out.every(c => c.kind.length >= 1 && c.kind.length <= 2));
  console.log('kind ok');
}
{
  // カードを開いた時の説明。図鑑の文ではなく、短い言葉に直して出す
  const { detail } = await import('./nogifra/explain.mjs');
  const one = (texts, types, effects) => detail(card([].concat(texts), effects), types);
  const a = one('[①]自身以外の最大アピールが最も高い味方2名を3ターンの間「元気」状態にする[②]①の各効果前、①の効果対象の残りHP割合が40%未満の場合、①の効果対象のHPを自身のHP上限の10%分回復する[③]①の効果が全て終了後、ライバルに5回、300%のアピールを行う\n※元気:アピール力が25%上昇する', ['buff']);
  const buff = a.lines.find(l => l[1] === 3), heal = a.lines.find(l => l[1] === 2), hit = a.lines.find(l => l[1] === 0);
  assert.ok(a.lines.indexOf(buff) === 0 && a.lines.at(-1) === hit, 'バフ型は、バフの行が先でアピールは後');
  assert.equal(buff[2], '味方2人'); assert.match(buff[3], /アピールが高い順/); assert.match(buff[4], /^「元気」3ターン：アピール力\+25%/);
  assert.match(heal[5].join(), /残りHPが40%未満なら/); assert.match(hit[4], /^300%を5回/);
  assert.match(a.tip, /スキル1で.*味方2人.*3ターン/); assert.ok(!a.more);
  // アタック型は、アピールが先
  const b = one('[①]ライバル3名を2ターンの間「しょんぼり」状態にする[②]①の効果後、ライバル3名に900%のアピールを行う[③]②の各アピール前、②のアピール対象の残りHP割合が60%以上の場合、②のアピール倍率が2倍になる\n※しょんぼり:アピール力が30%低下する', ['attack']);
  assert.equal(b.lines[0][1], 0); assert.match(b.lines[0][5].join(), /相手の残りHPが60%以上なら、アピールが2倍/); assert.match(b.tip, /60%以上あるうち/);
  // 文から言えない時は、使い方を出さない。読めない所は「ほかにある」と知らせる
  assert.equal(one('[①]ライバルに500%のアピールを行う', ['attack']).tip, '');
  assert.ok(one('[①]ライバルに500%のアピールを行う[②]①の後、まだ知らない不思議な事が起きる', ['attack']).more);
  // 自動で始まる効果は、いつ始まるかが付く
  assert.match(JSON.stringify(one('[①]ライバルに500%のアピールを行う', ['defense'], ['ライブ開始時、自身を4ターンの間「ほっこり」状態にする', '※ほっこり:受けるアピールが50%低下する']).lines), /「ほっこり」4ターン：受けるアピール-50%.*ライブの始まり/);
  // 作ったデータに、番号や図鑑の言い回しが残っていない
  const { readFileSync } = await import('node:fs');
  const fx = JSON.parse(readFileSync(new URL('../public/nogifra.json', import.meta.url))).fx;
  const words = Object.values(fx).flatMap(([tip, lines]) => [tip, ...lines.flatMap(l => [l[2], l[3], l[4], ...l[5]])]);
  assert.ok(words.length > 1000 && !words.some(w => /[①-⑮＃]|undefined|NaN|ライバル|自身の|アピールを行う|固定値|場合/.test(w)), '短い言葉だけ');
  console.log('explain ok');
}
{
  // パッシブスキル: 点に入れる物と、画面に出す行
  const p0 = s('[①]ライバルに500%のアピールを行う').raw, p = e => s('[①]ライバルに500%のアピールを行う', [e]).raw;
  assert.ok(p('ディフェンスを50%アップ').defense > p0.defense && p('ディフェンスをC.Rank×100アップ').defense === p0.defense);
  assert.equal(p('HP吸収+10%').defense, p('HP吸収を+10%').defense); assert.ok(p('HP吸収+10%').defense > p0.defense);
  assert.ok(p('アンコールスキル:自身を除く最大アピールが最も高い味方3名のHPを対象のHP上限の30%分回復する').heal > 0);
  const { detail } = await import('./nogifra/explain.mjs');
  const d = detail(card(['[①]ライバルに500%のアピールを行う'], ['アピール力を40%アップ', 'サンクスをC.Rank×100アップ', '演技力を+800']), ['attack']);
  const pas = d.lines.find(l => l[0] === 3); assert.match(pas[4], /アピール力\+40%/); assert.match(pas[5].join(), /演技力\+800.*サンクスも上がる（C\.Rankが高いほど大きい）/); assert.ok(!d.more);
  console.log('passive ok');
}
{
  // 相性: 片方の効果が、もう片方の条件を満たす時だけ組にする
  const { detail } = await import('./nogifra/explain.mjs'), { pairUp } = await import('./nogifra/mates.mjs');
  const who = (name, text, types, effects = []) => { const d = detail(card([text], effects), types); return { said: d.said, lines: d.said.map(x => x[0]), names: [name], score: { total: 80, attack: types.includes('attack') ? 90 : 10 }, types, left: false }; };
  const giver = who('先の人', '[①]ライバル4名を100%の確率で3ターンの間「ぐるぐる」状態にする\n※ぐるぐる:行動毎に残りHP3%分を失う', ['disrupt']);
  const taker = who('後の人', '[①]ライバルに3回、400%のアピールを行う[②]①の各アピール前、①のアピール対象が「ぐるぐる」状態の場合、①のアピール倍率が2倍になる', ['defense']);
  const plain = who('ふつうの人', '[①]ライバルに500%のアピールを行う', ['defense']);
  const [g, t2, o] = pairUp([giver, taker, plain]);
  assert.deepEqual(g.mates, [[1, 1, '相手4人に「ぐるぐる」を3ターン付ける', 'スキル1のアピールが2倍']]);
  assert.deepEqual(t2.mates.map(m => m.slice(0, 2)), [[0, 0]]); assert.deepEqual(o.mates, []);
  assert.deepEqual(pairUp([giver, { ...taker, names: ['先の人'] }])[0].mates, [], '本人どうしは組にしない');
  assert.deepEqual(pairUp([{ ...giver, left: true }, taker])[1].mates, [], '卒業した人はすすめない');
  const up = who('強くする人', '[①]最大アピールが最も高い味方3名を3ターンの間「ぐんぐん」状態にする\n※ぐんぐん:アピール力が60%上昇する', ['buff']);
  const bare = who('はだかの人', '[①]ライバルに3回、400%のアピールを行う[②]①の各アピール前、自身がバフ・アゲ効果・特殊状態ではない場合、①のアピール倍率が4倍になる', ['attack']);
  const hit = who('当てる人', '[①]ライバルに3回、900%のアピールを行う', ['attack']);
  const r = pairUp([up, bare, hit]); assert.ok(r[2].mates.some(m => m[0] === 0) && r[0].mates.every(m => m[0] !== 1), 'バフが付くと弱くなるカードには、バフをすすめない');
  const fx = JSON.parse((await import('node:fs')).readFileSync(new URL('../public/nogifra.json', import.meta.url))).fx, keys = new Set(Object.keys(fx));
  for (const [k, v] of Object.entries(fx)) for (const m of v[3]) assert.ok(keys.has(String(m[0])) && String(m[0]) !== k && m[2] && m[3] && !/[①-⑮]|undefined|ライバル|自身の|場合/.test(m[2] + m[3]), `${k} ${m}`);
  console.log('mates ok');
  const { placeOf, SLOTS, BENCH, EITHER } = await import('./nogifra/place.mjs'), at = (c, t) => placeOf(c.said, t)?.[0];
  assert.equal(at(up, ['buff']), SLOTS[1]); assert.equal(at(bare, ['attack']), SLOTS[0]); assert.equal(at(hit, ['attack']), EITHER);
  const late = who('あとの人', '[①]ライバルに3回、900%のアピールを行う[②]①の各アピール前、対象の残りHP割合が50%未満の場合、①のアピール倍率が3倍になる', ['attack']), fast = who('先の人', '[①]ライバルに3回、900%のアピールを行う[②]①の各アピール前、対象の残りHP割合が70%以上の場合、①のアピール倍率が3倍になる', ['attack']);
  assert.equal(at(late, ['attack']), `${BENCH}の上のほう`, 'あとから強いアタックはサポート枠'); assert.equal(at(fast, ['attack']), SLOTS[1], '相手のHPが多いうちが強いアタックはフロント');
  const leak = who('混乱の人', '[①]ライバル5名を3ターンの間「混乱」状態にする\n※混乱:行動後に残りHPの3%分のダメージを受ける', ['disrupt']);
  if (leak.said[0]?.[0].props?.some(p => p.leak)) assert.match(placeOf(leak.said, ['disrupt'])[2], /残りHPの割合/);
  for (const [k, v] of Object.entries(fx)) { assert.ok(v[5] === 0 || ([...SLOTS, `${BENCH}の上のほう`, `${BENCH}の下のほう`, EITHER].includes(v[5][0]) && !/倍ので/.test(v[5][1]) && v[5][1] && !/undefined|ライバル|自身の/.test(v[5].join())), `${k} ${v[5]}`); assert.ok(!/場の(?:味方|相手)|(?:味方|相手)が場に/.test(JSON.stringify(v)), `${k} 場のまま`); }
  assert.ok(Object.values(fx).filter(v => v[5]).length > Object.keys(fx).length * 0.9);
  assert.match(placeOf(who('治す人', '[①]残りHP割合が最も低い味方3名のHPを自身のアピール力の50%分回復する', ['heal']).said, ['heal'])[3], /^上のほう。/);
  assert.match(placeOf(hit.said, ['attack'])[3], /^上のほう。/);
  console.log('place ok');
}
{
  // チャレンジは相手を3人として数える。数えたあと、ほかの点は6人のまま
  const c = card(['[①]ライバル6名に400%のアピールを行う']);
  assert.equal(scoreCard(c, undefined, 3).skills[0].full, 1200); assert.equal(scoreCard(c).skills[0].full, 2400);
  // アピールのたびにのびる状態: 6人に当てるカードは上限まで続き、1人に1回のカードは真ん中まで
  const grow = ['ライブ開始時、自身を3ターンの間「平穏」状態にする', '※平穏:受けるアピールが50%低下する', 'スキルを含む自身の各アピール時、自身のスマイルがアピール対象のスマイル以上の場合、自身の平穏状態のターン数を+1する(ターン数の上限は10ターンまで)'];
  const d = n => s(`[①]ライバル${n}名に400%のアピールを行う`, grow).raw.defense, plain = s('[①]ライバル6名に400%のアピールを行う').raw.defense;
  assert.ok(Math.abs(d(6) - plain * 2) < 0.01 && d(1) < d(6) && d(1) > plain);
  console.log('rules ok');
}
{
  // 味方4人に50%の強化を付けるカードは、プロデュースで、弱いアタックより上。両方のスキルで回復するカードにはヒーラーが付く
  const { rankAll, typesOf } = await import('./nogifra/score.mjs');
  const hits = Array.from({ length: 12 }, (_, i) => card([`[①]ライバル4名に${300 + i * 100}%のアピールを行う`, `[①]ライバル4名に${300 + i * 100}%のアピールを行う`]));
  const buffer = card(['[①]最大アピールが最も高い味方4名を2ターンの間「全力」状態にする', '[①]ライバル4名に200%のアピールを行う'], ['※全力:アピール力が50%上昇する']);
  const all = rankAll([...hits, buffer]), b = all.at(-1);
  assert.ok(b.score.produce > all[8].score.produce, 'バフは弱いアタックより上');
  const two = '[①]残りHP割合が最も低い味方3名のHPを自身のHP上限の20%分回復する';
  assert.equal(rankAll([card([two, two])])[0].mends, true); assert.equal(rankAll([card([two, '[①]自身のHPを自身のHP上限の20%分回復する'])])[0].mends, false);
  const sc = { attack: 9, defense: 86, heal: 67, buff: 60, disrupt: 21 };
  assert.deepEqual(typesOf(sc, true), ['defense', 'heal']); assert.deepEqual(typesOf(sc), ['defense']);
  // プロデュース: 強い人4人を長く強くするカードは、大きく当てるカードとも並ぶ。バフが大きいほど、長いほど上
  const mk = (pct, turns) => card([`[①]最大アピールが最も高い味方4名を${turns}ターンの間「全力」状態にする`, '[①]ライバル4名に200%のアピールを行う'], [`※全力:アピール力が${pct}%上昇する`]);
  const ps = rankAll([...hits, mk(50, 2), mk(50, 3), mk(100, 3)]), team = ps.slice(-3).map(r => r.raw.team);
  assert.ok(team[0] < team[1] && team[1] < team[2]); assert.ok(ps.at(-1).score.produce > ps[10].score.produce, '頭打ちにならない');
  // キミプロライブ: 2ターンで決まるので、3ターン目の分は数えない。強いバフは、大きく当てるカードとも並ぶ
  const ds = ps.slice(-3).map(r => r.raw.dash);
  assert.equal(ds[0], ds[1]); assert.ok(ds[1] < ds[2]); assert.ok(ps.at(-1).score.kimipro > ps[10].score.kimipro);
  const first2 = card(['[①]ライバル4名に200%のアピールを行う', '[①]最大アピールが最も高い味方4名を2ターンの間「全力」状態にする'], ['※全力:アピール力が50%上昇する']);
  assert.ok(Math.abs(rankAll([...hits, first2]).at(-1).raw.quick * 2 - ps.at(-3).raw.quick) < 1e-9, 'スキル2は2ターン目からなので半分');
  // もとの値を上げる「熱中」は、ふつうの「アピール力+50%」より大きい
  const root = card(['[①]最大アピールが最も高い味方4名を2ターンの間、自身の最大アピール50%分の上昇量を持つ「熱中」状態にする', '[①]ライバル4名に200%のアピールを行う']);
  assert.ok(rankAll([...hits, root]).at(-1).raw.back > ps.at(-3).raw.back);
  console.log('jobs ok');
}
{
  // 相手の回復を止める力は、チャレンジだけに入る
  const { rankAll, AXES } = await import('./nogifra/score.mjs');
  const base = Array.from({ length: 8 }, (_, i) => card([`[①]ライバル3名に${300 + i * 100}%のアピールを行う`, `[①]ライバル1名に${300 + i * 100}%のアピールを行う`]));
  const hit = (name, def) => card([`[①]ライバル3名を100%の確率で3ターンの間「${name}」状態にし、500%のアピールを行う ※${name}:${def}`, '[①]ライバル1名に500%のアピールを行う']);
  const r = rankAll([...base, hit('嫉妬', 'HPが回復しなくなる')]).at(-1); assert.equal(r.raw.hush, 4.5); assert.ok(r.score.hush > 0);
  const jam = card(['[①]ライバル1名に500%のアピールを行う', '[①]ライバル1名に500%のアピールを行う'], ['ライブ開始時、自身を6ターンの間「遮音」状態にする', '※遮音:受けるアピールを40%低下、遮音状態でライバルにアピールされた場合、80%の確率でライバルを2ターン嫉妬状態にする']);
  assert.ok(Math.abs(rankAll([...base, jam]).at(-1).raw.hush - 1.6) < 1e-9);
  const j2 = card(['[①]ライバル1名に500%のアピールを行う', '[①]ライバル1名に500%のアピールを行う'], ['ライブ開始時、自身を6ターンの間「遮音」状態にする', '※遮音:受けるアピールが30%低下し、アピールを受けた際に50%の確率でライバルに2ターン「嫉妬」を付与する']);
  assert.ok(Math.abs(rankAll([...base, j2]).at(-1).raw.hush - 1) < 1e-9);
  const { MODES, JOBS } = await import('./nogifra/score.mjs');
  assert.deepEqual(Object.entries(MODES).filter(([, w]) => 'hush' in w).map(x => x[0]), ['challenge']); assert.ok(!JSON.stringify(JOBS).includes('hush')); assert.equal(Object.values(MODES.challenge).reduce((a, b) => a + b), 100);
  const { hushOf } = await import('./nogifra/explain.mjs'); assert.equal(hushOf([{ side: 'self', props: [{ jam: 1 }] }]).who, ''); assert.equal(hushOf([{ side: 'rival', props: [{ noHeal: false }] }]), null);
  console.log('hush ok');
}

// 初出の日と、次の予想
{
  const { debutOf, dayOf, isGroup, lookBack } = await import('./nogifra/next.mjs');
  const { readFileSync } = await import('node:fs');
  const known = JSON.parse(readFileSync(new URL('./nogifra/debut.json', import.meta.url)));
  for (const [id, d] of Object.entries(known)) assert.match(d, /^(?:|\d{4}-\d\d-\d\d|<?\d{4}-\d\d|\d{4}-\d\d\/\d{4}-\d\d)$/, id);
  assert.equal(debutOf('mihon/mada', '2027-01-04'), '~2027-01-04'); assert.equal(dayOf('~2027-01-04'), '2027-01-04'); assert.equal(dayOf('2026-08'), ''); assert.ok(isGroup('13thバスラ (Red)衣装'));
  // 6人が1週おきに順番どおり出るなら、次の人はいつも上の5人にいて、1番目の人は1週で出る
  const day = n => new Date(Date.UTC(2026, 0, 1) + n * 7 * 864e5).toISOString().slice(0, 10);
  const even = Array.from({ length: 60 }, (_, n) => ({ name: `見本${n % 6}`, costume: '見本', debut: day(n) })), b = lookBack(even);
  assert.deepEqual(b.hit, [50, 50]); assert.ok(b.wait[0][0] >= 7 && b.wait[0][1] <= 21 && b.wait[4][1] <= 42);
  assert.equal(lookBack([]), null);
  console.log('next ok');
}

// 「MV」は題名から離す
{
  const { titleOf } = await import('./nogifra/build.mjs');
  assert.deepEqual(['Same numbersMV', '人は夢を二度見るMV', '人は夢を二度見る MV', 'Monopoly'].map(titleOf), ['Same numbers MV', '人は夢を二度見る MV', '人は夢を二度見る MV', 'Monopoly']);
  console.log('title ok');
}

// 二重に半分にしない、自分のHPの回復は自動回復と同じものさし、倒れなければ再度（チャレンジだけ毎回）
{
  const hit = '[①]ライバル1名に500%のアピールを行う', def = (...e) => s(hit, e).raw.defense;
  const adv = t => [`※アドバンススキル:${t}`];
  const auto = def('自動HP回復を+15%'), either = def(...adv('[①]自身の状態に応じて②か③の効果どちらかを適用する[②]自身が「見本」状態ではない場合、ライバル1名に1%のアピールを行う[③]自身が「見本」状態の場合、自身のHPを自身のHP上限の30%分回復する'));
  assert.ok(Math.abs(auto - either) < 1e-9, '30%を半分の時だけなら、毎ターン15%と同じ');
  const again = card(['[①]ライバル1名に500%のアピールを行う[②]①のアピールが全て終了後、①のアピールでライバルがリタイアしなかった場合、再度①を実行する(再実行は最大1回まで)']);
  assert.equal(scoreCard(again).skills[0].plain, 500); assert.equal(scoreCard(again, undefined, 3).skills[0].plain, 1000);
  console.log('sure ok');
}

// お見立て会: ヒーラー型と集中型は、別枠の点と比べて高いほう。当てはまらないカードには、別枠を使わない
{
  const { rankAll, JOBS, isFocused } = await import('./nogifra/score.mjs');
  const wide = Array.from({ length: 12 }, (_, i) => card([`[①]ライバル4名に${300 + i * 40}%のアピールを行う`, `[①]ライバル4名に${300 + i * 40}%のアピールを行う`]));
  const one = card(['[①]ライバル1名に4回、900%のアピールを行う', '[①]ライバル1名に4回、900%のアピールを行う']);
  const healer = card(['[①]残りHP割合が最も低い味方3名のHPを自身のアピール力の50%分回復する', '[①]残りHP割合が最も低い味方3名のHPを自身のアピール力の50%分回復する']);
  const weak = card(['[①]残りHP割合が最も低い味方1名のHPを自身のアピール力の50%分回復する', '[①]ライバル4名に300%のアピールを行う']); // 回復の点は、回復を持つカードどうしで比べる
  const rows = rankAll([...wide, weak, one, healer]), [f, h] = rows.slice(-2), sum = (r, w) => Object.entries(w).reduce((a, [k, n]) => a + r.score[k] * n, 0) / 100;
  for (const l of JOBS.match.lanes) assert.equal(Object.values(l.of).reduce((a, b) => a + b), 100);
  assert.ok(isFocused(f) && !isFocused(h) && h.types.includes('heal') && !rows.slice(0, 12).some(isFocused));
  const [heal, focus] = JOBS.match.lanes, main = JOBS.match.of[0];
  assert.ok(Math.abs(f.mix.match - Math.max(sum(f, main), focus.times * sum(f, focus.of))) < 1e-9 && f.mix.match > sum(f, main));
  assert.ok(Math.abs(h.mix.match - Math.max(sum(h, main), heal.times * sum(h, heal.of))) < 1e-9 && h.mix.match > sum(h, main));
  for (const r of rows.slice(0, 12)) assert.ok(Math.abs(r.mix.match - sum(r, main)) < 1e-9);
  console.log('match ok');
}

// チャレンジでは、自分で付けたデバフの条件はいつもそろうとみなす。味方への強化は、デバフに数えない
{
  const dbl = '[①]ライバルに4回、アピール対象のHP上限1%分の固定値を上乗せした600%のアピールを行う[②]①の各アピール前、①の各アピール対象がデバフ・サゲ効果状態の場合、①のアピール倍率と固定値倍率が2倍になる';
  const own = card([dbl, '[①]ライバル3名を100%の確率で3ターンの間「混乱」状態にする※混乱:行動毎に残りHP3%分を失う'], ['サゲ効果耐性貫通を+20%']);
  const not = card([dbl, '[①]最大アピールが最も高い味方3名のデバフ・サゲ効果を1つ解除し、①の効果対象を3ターンの間「興奮」状態にする※興奮:アピール力が40%上昇する'], ['サゲ効果耐性貫通を+20%']);
  assert.equal(scoreCard(own, undefined, 3).skills[0].plain, 6400); assert.equal(scoreCard(own).skills[0].plain, 3200); assert.equal(scoreCard(not, undefined, 3).skills[0].plain, 3200);
  assert.equal(scoreCard(own, undefined, 3).skills[0].full, scoreCard(own).skills[0].full, 'いちばん多い時の値は変わらない');
  assert.equal(scoreCard(own).raw.pierce, 20); assert.equal(scoreCard(not).raw.pierce, 0);
  const jeal = p => scoreCard(card([`[①]ライバル3名に500%のアピールを行う[②]①の各アピール後、①のアピール対象の残りHP割合が${p}%未満の場合、①の各アピール対象を100%の確率で3ターンの間「嫉妬」状態にする※嫉妬:HPが回復しなくなる`]), undefined, 3).raw.hush;
  assert.equal(jeal(75), jeal(30) * 2);
  console.log('likely ok');
}

// 遊び方の点は、全カードの中での位置。順番は、足しただけの点と同じ。対抗ツアーのリフレクトと、集中型の別枠も見る
{
  const { rankAll, MODES, JOBS } = await import('./nogifra/score.mjs');
  const rows = rankAll([...Array.from({ length: 20 }, (_, i) => card([`[①]ライバル4名に${300 + i * 40}%のアピールを行う`, `[①]ライバル4名に${300 + i * 40}%のアピールを行う`])),
    card(['[①]ライバル4名に300%のアピールを行う', '[①]ライバル4名に300%のアピールを行う'], ['リフレクトを+25%']), card(['[①]ライバル1名に4回、900%のアピールを行う', '[①]ライバル1名に4回、900%のアピールを行う'])]);
  for (const m of [...Object.keys(MODES), ...Object.keys(JOBS)]) {
    const a = [...rows].sort((x, y) => y.mix[m] - x.mix[m]);
    for (let i = 1; i < a.length; i++) assert.ok(a[i - 1].mix[m] === a[i].mix[m] ? a[i - 1].score[m] === a[i].score[m] : a[i - 1].score[m] > a[i].score[m], m);
    assert.ok(rows.every(r => r.score[m] >= 0 && r.score[m] <= 100));
  }
  assert.ok(rows[20].raw.mirror === 25 && rows[20].mix.tour > rows[0].mix.tour);
  const l = JOBS.tour.lanes[0], one = rows[21]; assert.ok(l.only(one)); assert.ok(one.mix.tour >= l.times * Object.entries(l.of).reduce((x, [k, n]) => x + one.score[k] * n, 0) / 100 - 1e-9);
  console.log('place ok 2');
}

// プロデュース: 命中ともう一度攻撃を足す。バフ役は、命中が無くても火力だけの点の8割より下がらない
{
  const { rankAll, JOBS, isBooster } = await import('./nogifra/score.mjs');
  const hit = '[①]ライバル4名に500%のアピールを行う', low = Array.from({ length: 12 }, (_, i) => card([`[①]ライバル4名に${200 + i * 40}%のアピールを行う`, `[①]ライバル4名に${200 + i * 40}%のアピールを行う`]));
  const aim = card(['[①]このスキル中、自身の命中率を+20%する[②]①の効果後、ライバル4名に500%のアピールを行う', `${hit}[②]①のアピールが全て終了後、①のアピールでライバルがリタイアしなかった場合、再度①を実行する(再実行は最大1回まで)`], ['命中値をC.Rank×250アップ']);
  const buff = card(['[①]最大アピールが最も高い味方6名を3ターンの間「全力」状態にする', '[①]最大アピールが最も高い味方6名を3ターンの間「全力」状態にする'], ['※全力:アピール力が50%上昇する']);
  const rows = rankAll([...low, card([hit, hit]), aim, buff]), [p, a, b] = rows.slice(-3);
  assert.deepEqual([a.raw.aim, a.raw.hitStat, a.raw.again], [20, 250, 1]); assert.deepEqual([p.raw.aim, p.raw.hitStat, p.raw.again], [0, 0, 0]);
  assert.ok(a.mix.produce > p.mix.produce); assert.ok(isBooster(b) && !isBooster(a) && !isBooster(p));
  assert.ok(Math.abs(b.mix.produce - 0.8 * b.score.team) < 1e-9); assert.equal(Object.values(JOBS.produce.lanes[0].of)[0], 100);
  const { isRusher } = await import('./nogifra/score.mjs'); // キミプロライブも同じ形
  assert.ok(a.mix.kimipro > p.mix.kimipro); assert.ok(isRusher(b) && !isRusher(a) && !isRusher(p)); assert.ok(b.mix.kimipro >= 0.75 * b.score.dash - 1e-9);
  console.log('produce ok');
}

// お見立て会の上乗せ: 反撃と、味方を守る強化。だれに付くかを読み分ける
{
  const { rankAll } = await import('./nogifra/score.mjs'), hit = '[①]ライバル4名に500%のアピールを行う', raw = (t, e) => scoreCard(card([t, hit], e)).raw;
  const stun = '※聖域:受けるアピールが60%減少、聖域状態でライバルにアピールされた場合、50%の確率でライバルを1ターン転倒状態にする', wall = '※反響:リフレクトを+70%し、受けるアピールが30%減少する';
  assert.ok(Math.abs(raw(`[①]ライバル4名に500%のアピールを行う[②]①のアピールが全て終了後、自身を6ターンの間「聖域」状態にする${stun}`).strike - 0.5) < 1e-9);
  assert.equal(raw(hit, ['ライブ開始時、自身を6ターンの間「遮音」状態にする', '※遮音:遮音状態でライバルにアピールされた場合、75%の確率でライバルを2ターン嫉妬状態にする']).strike, 0.75);
  const own = raw(`[①]自身を6ターンの間「反響」状態にする${wall}`), ally = raw(`[①]自身のHPを自身のHP上限の30%分回復し、残りHP割合が最も低い味方3名を6ターンの間「反響」状態にする${wall}`), far = raw(`[①]味方3名のHPを自身のHP上限の30%分回復する[②]①の効果後、①の効果対象を6ターンの間「反響」状態にする${wall}`), rival = raw('[①]ライバル3名を100%の確率で6ターンの間「空腹」状態にする※空腹:受けるアピールが50%増加する');
  assert.equal(own.cover, 0); assert.ok(Math.abs(ally.cover - 2.4) < 1e-9); assert.equal(far.cover, ally.cover); assert.deepEqual([rival.cover, rival.strike], [0, 0]);
  const rows = rankAll([card([hit, hit]), card([`${hit}[②]①のアピールが全て終了後、自身を6ターンの間「見本」状態にする※見本:ライバルから受けるランダム対象のアピールを集中させる`, hit])]);
  assert.ok(rows[1].mix.match > rows[0].mix.match);
  console.log('guard ok');
}

// チャレンジには、味方の回復も入る
{
  const { rankAll, MODES } = await import('./nogifra/score.mjs'), hit = '[①]ライバル3名に500%のアピールを行う';
  assert.equal(MODES.challenge.heal, 10); assert.equal(Object.values(MODES.challenge).reduce((a, b) => a + b), 100);
  const rows = rankAll([card([hit, hit]), card([hit, `${hit}[②]①のアピールが全て終了後、味方6名のHPを自身のHP上限の50%分回復する`])]);
  assert.ok(rows[1].mix.challenge > rows[0].mix.challenge);
  console.log('mend ok');
}

// プロデュースでは「相手がリタイアした場合」がそろいやすい。アドバンススキルで自分に付ける強化は、火力に入る
{
  const { readyAt } = await import('./nogifra/score.mjs'), hit = '[①]ライバル4名に500%のアピールを行う', again = `${hit}[②]①のアピールが全て終了後、①のアピールでライバルがリタイアした場合、再度①を実行する(再実行は最大1回まで)`;
  assert.equal(readyAt(again), 0.1); assert.equal(readyAt(again, true), 0.8);
  assert.equal(readyAt(again.replace('リタイアした', 'リタイアしなかった'), true), readyAt(again.replace('リタイアした', 'リタイアしなかった')));
  const a = scoreCard(card([hit, hit])).raw, b = scoreCard(card([hit, hit], ['※アドバンススキル:[①]自身を1ターンの間「全力」状態にする', '※全力:アピール力が50%上昇する'])).raw;
  assert.ok(Math.abs(b.sweep / a.sweep - 1.5) < 1e-9 && Math.abs(b.rush / a.rush - 1.5) < 1e-9);
  console.log('weak ok');
}

// 当てるたびに2倍になる時、「上乗せ倍率は変化しない」なら、回数で増える上乗せは2倍にしない
{
  const text = note => `[①]ライバルに3回、ライブ中に発動した自身のスキル2「あ」の回数×450%の倍率を上乗せした250%のアピールを行う[②]①の各アピール後、①のアピールが成功する度に、次に行う①のアピール倍率が2倍になる(最大4000%のアピール${note})`;
  const fixed = s(text('、②によって①の上乗せ倍率は変化しない')).skills[0], grown = s(text('')).skills[0];
  assert.equal(fixed.full, 250 * (1 + 2 + 4) + 3 * 1350);
  assert.ok(grown.full > fixed.full);
  const card = (...t) => ({ name: 'あ', costume: 'い', skills: t.map(text => ({ text })), passive: [] }), shift = t => scoreCard(card(t)).skills[0];
  assert.ok(!shift('[①]ライバルに4回、500%のアピールを行う').shift);
  assert.ok(shift('[①]ライバル4名に500%のアピールを行う[②]①のアピールが全て終了後、ライバルに3回、400%のアピールを行う').shift);
  assert.ok(shift('[①]ライバルに4回、500%のアピールを行う[②]①のアピールが全て終了後、ライバル3名に①で行った合計アピールの40%分のアピールを行う').shift);
  console.log('skills ok');
}
