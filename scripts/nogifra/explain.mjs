// カードを開いた時に見せる「何が、だれに、どれだけ、何ターン、どんな時に」を、効果の文から作る。
//   図鑑の文は写さず、決まった短い言い方に置きかえる。言いかえられなかった所がある時は more を立て、画面で図鑑へ案内する。
// 1行 = [どこで, 役割, だれに, 何を, 条件など]
//   どこで: 1=スキル1、2=スキル2、3=自動（パッシブ）、4=アドバンススキル、5=アンコールスキル
//   役割: attack, defense, heal, buff, disrupt, self（自分の命中率など、細かい物）
import { readStates, numbered, split2, typesOf } from './score.mjs';

const C = '①-⑮';
const cut = (s, pairs) => pairs.reduce((t, [a, b]) => t.replace(a, b), s);

/** どこの文でも同じ言いかえ */
const WORDS = [
  [/バフ・アゲ効果・特殊状態の?(?:合計)?種類数が(\d+)種類以上/g, 'バフと特殊状態が$1種類以上'], [/バフ・アゲ効果・特殊状態の合計数が(\d+)以上/g, 'バフと特殊状態が合計$1個以上'],
  [/(デバフ・サゲ|バフ・アゲ)効果(?:状態)?の種類数が(\d+)種類(以上|以下)/g, (_, a, n, u) => `${a[0] === 'デ' ? 'デバフ' : 'バフ'}が${n}種類${u}`],
  [/(デバフ・サゲ|バフ・アゲ)効果状態が(\d+)種類/g, (_, a, n) => `${a[0] === 'デ' ? 'デバフ' : 'バフ'}が${n}種類`],
  [/バフ・アゲ効果・特殊状態ではない/g, 'バフも特殊状態も無い'], [/バフ・アゲ効果・特殊状態の(?=場合)/g, 'バフか特殊状態付きの'],
  [/特殊状態の種類数が(\d+)種類/g, '特殊状態が$1種類'], [/居る/g, 'いる'],
  [/デバフ・サゲ効果状態ではない/g, 'デバフ無し'], [/バフ・アゲ効果状態ではない/g, 'バフ無し'],
  [/デバフ・サゲ効果状態の(?=場合|かつ|または)/g, 'デバフ付きの'], [/バフ・アゲ効果状態の(?=場合|かつ|または)/g, 'バフ付きの'],
  [/デバフ・サゲ効果(?:状態)?/g, 'デバフ'], [/バフ・アゲ効果(?:状態)?/g, 'バフ'],
  [/残りHP割合/g, '残りHP'], [/味方チームのフロント人数|味方フロントの人数/g, '場の味方の人数'], [/ライバルチームのフロント人数|ライバルのフロント人数/g, '場の相手の人数'],
  [/味方チームのフロント|味方フロント/g, '場の味方'], [/ライバルチームのフロント(?:メンバー)?/g, '場の相手'], [/ライバル/g, '相手'], [/自身/g, '自分'], [/(\d+)名/g, '$1人'], [/メンバー/g, '人'],
  [/会心アピール(?=[がに回]|耐性)/g, m => (/耐性/.test(m) ? m : '会心')], [/行動毎に/g, '動くたびに'],
];
const words = s => cut(s, WORDS);

/** 条件の文を短くする。refs は、番号が指している相手の言い方 */
export function condText(raw, side = () => 'rival') {
  let s = raw;
  const each = /の各(?:アピール|効果|回復)後、/.test(s) && !/場合、$/.test(s);
  s = cut(s, [
    [/[（(][^）)]*(?:再実行|発動した場合|発生した場合|条件を満たさない)[^）)]*[）)]/g, ''],
    [new RegExp(`^(?:[${C}](?:と|、|または)?)+(?:による(?:再発動|再実行)[^、]*?)?の?(?:再実行による[${C}]の)?(?:各)?(?:アピール|効果|回復)?(?:効果)?(?:が全て)?(?:終了した|終了|開始)?(?:後|前)、?`), ''],
    [/^このスキル(?:開始時|が発動する前)、/, 'スキルを使う前、'],
    [new RegExp(`^[${C}]の(?:アピール|効果)が全て終了(?:した)?後、`), ''],
    [new RegExp(`[${C}]の発動条件を満たした状態で`, 'g'), ''],
    [new RegExp(`(?:[${C}]と?)+の(?:各)?(アピール|効果|回復)?対象`, 'g'), (m, k) => { const ref = m.match(new RegExp(`[${C}]`))[0]; return side(ref) === 'ally' ? 'その味方' : '相手'; }],
    [/アピール対象/g, '相手'],
    [new RegExp(`(?:[${C}](?:と|または)?)+の(?:各)?アピール(?:で(?:行った)?|によって)|このスキル(?:中に|で(?:行ったアピールで)?|によって)`, 'g'), ''],
    [/アピールの失敗またはアピールが0(?:だった|である事が(?:発生した)?|で)/g, '外れるか0だった'], [/外れるか0だった一度でも発生した/, '一度でも外れるか0だった'], [/外れるか0だった(\d+)回以上発生した/, '$1回以上外れるか0だった'],
    [/ライブ中に自身のスキル(\d)「[^」]*」が(\d+)回以上発動(?:した|していた)/g, 'ライブ中にスキル$1を$2回以上使った'],
    [/ライブ中に自身のスキル(\d)「[^」]*」が1回も発動していない/g, 'ライブ中にスキル$1をまだ使っていない'],
    [/自身の(エフォート|サンクス|スマイル|バイタリティ|最大アピール|残りHP割合|リフレクト|HP上限)が(?:相手|その味方)の(?:\1)(以上|未満)/g, '自分の$1が相手$2'],
    [/自身の「([^」]+)」(?:状態)?の(?:合計)?ターン数が(\d+)ターン以上/g, '自分の「$1」が残り$2ターン以上'], [/味方フロントの「([^」]+)」(?:状態)?の(?:合計)?ターン数が(\d+)ターン以上/g, '場の味方の「$1」が合計$2ターン以上'],
    [/ライバルがリタイアしなかった|相手がリタイアしなかった|リタイアしなかった/g, '倒せなかった'],
    [/ライバルが(\d+)名以上リタイアした|ライバルを(\d+)名以上リタイアさせた/g, (_, a, b) => `${a || b}人以上倒した`], [/リタイアした(?:ライバル|人数)が(\d+)名以下/g, '倒した相手が$1人以下'],
    [/ライバルがリタイア(?:した|していた)|相手がリタイアした|ライバルをリタイアさせた/g, '倒した'], [/ライバルをリタイアさせる/g, '倒す'],
    [/会心アピールが(\d+)回以上発生(?:した|している)/g, '会心が$1回以上出た'], [/会心アピールが発生した|アピールが会心アピールの|会心アピールだった/g, '会心が出た'], [/発生した会心アピール(\d+)回ごとに/g, '会心$1回ごとに'],
    [/バフ・アゲ効果の解除に成功した/g, 'バフを消せた'],
    [/が受けている/g, 'の'], [/このスキルが発動する前の/g, '使う前の'], [/フロントに(\d+)[名人]以上[居い]る/g, '場に$1人以上いる'],
  ]);
  s = words(s).replace(/自分に?が?受けている/g, '自分の').replace(/(人数|ターン数)が/g, '$1が');
  s = s.replace(/場の(味方|相手)の人数が(\d+)人/g, '場の$1が$2人').replace(new RegExp(`[${C}]と?`, 'g'), '');
  s = s.replace(/(\d+(?:つ|ターン|種類))毎に/g, '$1ごとに').replace(/」状態/g, '」').replace(/の?場合、/g, m => (m[0] === 'の' ? 'なら' : 'なら')).replace(/(.)たなら/g, '$1たら').replace(/、$/, '').replace(/度に$/, 'たびに').replace(/いなら/g, 'いなら').trim();
  s = s.replace(/自分のアドバンススキルが(\d+)回以上発動しているなら/, '$1回出た後なら');
  return { text: s, each };
}

/** 状態の説明を短くする */
export function stateText(d) {
  let s = d.split('※')[0].trim();
  const guard = s.match(/、?ライバルからリタイアが確定するアピールを[\s\S]*?無効化し、自身のHPを(?:自身の)?HP上限の(\d+)%分?回復する(?:[（(]最大(\d+)回)?/);
  if (guard) s = s.slice(0, guard.index) + `、倒れるアピールを無効にしてHPを${guard[1]}%回復${guard[2] ? `（最大${guard[2]}回）` : ''}`;
  s = cut(s, [
    [/[（(](?!最大)[^）)]*[）)]/g, ''],
    [/、?[^、「」]{1,12}状態(?:で|の自身が)ライバルに?(?:から)?アピール(?:を?された|を受けた)場合、/g, '、アピールされると'],
    [/すべての/g, ''], [/(?:デバフ・)?サゲ効果耐性貫通/g, 'デバフを通す力'], [/(?:デバフ・)?サゲ効果耐性/g, 'デバフ耐性'],
    [/([^、をがで\d]+?)[がを]?[+＋]?(\d+(?:[~〜]\d+)?)%(?:分)?(?:上昇|増加|アップ)(?:し|する|させる)?/g, '$1+$2%'], [/([^、をが\d]+?)[がを]?-?(\d+(?:[~〜]\d+)?)%(?:分)?(?:低下|減少|ダウン|され)(?:し|する|る)?/g, '$1-$2%'],
    [/([^、をが\d]+?)を[+＋](\d+(?:[~〜]\d+)?)%(?:する|し)?/g, '$1+$2%'], [/(%)(?:する|し)(?=、|$)/g, '$1'],
    [/(\d+)%の確率でライバルを(\d+)ターン(?:の間)?(?:「([^」]+)」|([^「」]+?)状態)(?:状態)?にする/g, (_, p, n, a, b) => `${p}%で相手に「${a || b}」${n}ターン`],
    [/(\d+)%の確率で自身のデバフ・サゲ効果を(\d+)つ解除する/g, '$1%で自分のデバフを$2つ消す'], [/(\d+)%の確率で/g, '$1%で'],
    [/アピール力が「(\d+)%×重ねがけ回数分」上昇(?:し)?、スキルの消費SPが「(\d+)%×重ねがけ回数分」上昇(?:する)?/g, '重ねるごとに、アピール力+$1%、消費SP+$2%'], [/行動ができなくなる/g, '動けない'], [/(?:アクティブ)?スキルが使用できなくなる/g, 'スキルを使えない'], [/HPが回復しなくなる/g, '回復できない'],
    [/行動毎に(?:自身の)?残りHPの?(\d+(?:\.\d+)?)%分?を失う/g, '動くたびに残りHPの$1%を失う'],
    [/(?:「?心労」?付与時に)?[^、]*行ったアピールの?(\d+)%を行動毎に受ける/g, '付いた時のアピールの$1%を、動くたびに受ける'],
    [/ライバルから受けるランダム対象のアピールが集中する/g, '狙われやすくなる'], [/(?:効果発生時の|付与時の)?残りSP×(\d+(?:[~〜]\d+)?)分のアピールを無効化する/g, '残りSPの$1倍まで、受けるアピールを無効にする'],
    [/、+/g, '、'], [/^、|、$/g, ''], [/し(?=、)/g, ''],
  ]);
  return words(s).replace(/\n/g, '');
}

const RANK = { 最大アピール: 'アピール', 残りHP割合: '残りHP', HP上限: 'HP上限', ディフェンス: 'ディフェンス' };
const PERSON = new RegExp(`(自身と)?(自身以外の?|自身を除く)?(?:([^、「」${C}]{2,10}?)[がの]最も(高い|低い))?((?:「[^」]+」(?:状態)?(?:または)?)+(?:ではない|の)?|(?:デバフ・サゲ|バフ・アゲ)効果状態(?:ではない)?の?|特殊状態の|(?:ライバルチームの)?残りHP割合が\\d+%以上の)?(味方|ライバル)(?:(\\d+)名)?(?!チーム|フロント|がリタイア|をリタイア)|[${C}](?:と[${C}])*の(?:各)?(?:アピール|効果|回復)?対象|[${C}]と同じ対象|アピール対象|効果対象|(?<![ァ-ヶ一-龠])対象|自身(?=[をに]|の(?:HPを|デバフ・サゲ|バフ・アゲ|「))`, 'g');

/** 文の中の「だれに」を全部さがす */
function people(main, known, full = main) {
  const out = [];
  for (const m of main.matchAll(PERSON)) {
    const at = m.index, end = at + m[0].length;
    if (m[6]) {
      const less = /^を除いた/.test(m[3] || ''), lost = /^(?:ではない|状態の|分以外の)/.test(m[3] || ''); if (m[3]) m[3] = m[3].replace(/^(?:と|を除いた|ではない|状態の|分以外の)/, '').replace(/^HP割合/, '残りHP割合').replace(/^残りHPの割合/, '残りHP割合').replace('最大アピール力', '最大アピール'); if (less) m[2] ||= '自身を除く'; if (lost) out.lost = true;
      const ally = m[6] === '味方', n = m[7] ? +m[7] : 1;
      // 人数が、会心の回数などで決まる時
      const many = !m[7] && full.match(/([^、]*?(?:回数|種類数|人数))」?を?(?:対象|効果)?人数とし|(リタイアさせた)数だけ/), all = !m[7] && /%以上の/.test(m[5] || ''), most = full.match(/最大(?:で|人数は)?(\d+)[名人]/)?.[1] || full.match(/最大(\d+)名/)?.[1];
      if (many || all) { out.push({ at, end, side: ally ? 'ally' : 'rival', n: most ? +most : 3, who: ally ? '味方' : '相手', how: [all ? `${words(m[5]).replace(/場の相手の|相手チームの/, '').replace(/の$/, '')}の人すべて` : `人数は${many[2] ? '倒した数' : countText(many[1])}`, most ? `最大${most}人` : '', m[3] ? `${RANK[m[3]] || words(m[3])}が${m[4]}順` : ''].filter(Boolean).join('、'), rank: m[3] || '', high: m[4] === '高い' }); continue; }
      const how = [m[2] ? (m[1] ? '' : '自分以外') : '', m[3] ? `${RANK[m[3]] || words(m[3])}が${m[4]}${n > 1 ? '順' : '人'}` : '', m[5] ? words(m[5]).replace(/の$/, '').replace(/」状態/g, '」').replace(/バフ無し$/, 'バフが無い') + (/ではない/.test(m[5]) ? '人' : 'の人') : ''].filter(Boolean).join('、');
      out.push({ at, end, side: ally ? 'ally' : 'rival', n: n + (m[1] ? 1 : 0), self: !!m[1], who: `${m[1] ? '自分と' : ''}${ally ? '味方' : '相手'}${m[7] ? `${n}人` : ''}`, how, rank: m[3] || '', high: m[4] === '高い' });
    } else if (m[0] === '自身') out.push({ at, end, side: 'self', n: 1, who: '自分', how: '' });
    else {
      const ref = m[0].match(new RegExp(`[${C}]`))?.[0] || Object.keys(known).pop(), p = known[ref];
      if (p) out.push({ ...p, at, end, who: p.hit ? '当てた相手' : p.who, how: p.hit ? '' : p.how, ref });
      else out.push({ at, end, side: 'rival', n: 1, who: '相手', how: '', ref });
    }
  }
  return out;
}

/** 「×」の前の、数える物の言い方 */
const countText = s => condText(s.replace(/^.*?(?:アピールに|アピール倍率に|命中率を|会心率を|会心率と命中率を|会心アピールを\+?)/, '').replace(/^[①-⑮]の?(?:各)?アピール前(?:の|に)/, '')).text.replace(/^自分が?の/, '自分の').replace(/[「」](?=$)/g, '').replace(/状態の?(?:合計)?ターン数$/, '」の残りターン数').replace(/」」/g, '」').replace(/アピールで/, '');
const STAT = '(?:エフォート|サンクス|スマイル|バイタリティ|ディフェンス)';
/** アピールの大きさ */
function powerText(s) {
  const t = s.replace(/[（(][^）)]*[）)]/g, '');
  const rel = t.match(/(?:行った)?(合計|直前の)?アピールの?(\d+(?:\.\d+)?)%分?$/);
  if (rel && /行った|合計/.test(t)) return `ここまでの${rel[1] === '直前の' ? '直前の' : '合計'}アピールの${rel[2]}%`;
  const base = t.match(/(\d+(?:\.\d+)?(?:[~〜]\d+(?:\.\d+)?)?)%$/);
  const plus = t.slice(0, base?.index ?? undefined).replace(/(?:を|の)?(?:固定値(?:として|を)?)?(?:に)?上乗せした$|を倍率とした$|の$/g, '').replace(/^、/, '');
  const add = plus ? fixed(plus) : '';
  return [base ? `${base[1]}%` : '', add].filter(Boolean).join('＋');
}
/** 上乗せの言い方 */
function fixed(s) {
  return words(cut(s, [
    [/最大アピールが最も高い味方(\d+)名の最大アピールの合計(\d+)%分?/g, '味方$1人の最大アピール合計の$2%'], [/アピール対象の|[①-⑮]の(?:アピール)?対象の|対象の/g, '相手の'], [new RegExp(`自身の(${STAT})の?(\\d+(?:\\.\\d+)?)倍`, 'g'), '$1$2倍'], [new RegExp(`自身の(${STAT})(?:を固定値)?$`), '$1の値'],
    [/自身の最大アピールの?(\d+(?:\.\d+)?)%分?/g, '最大アピールの$1%'], [/自身の(残り?HP|HP上限)の?(\d+(?:\.\d+)?)%分?/g, '自分の$1の$2%'], [/自身の(残りSP|SP上限)の?(\d+)倍/g, '$1の$2倍'],
    [/(HP上限|残りHP|HP減少分)の?(\d+(?:\.\d+)?)%分?/g, '$1の$2%'], [/の?固定値を?$/, ''], [/分$/, ''],
  ]));
}
/** 回復の大きさ */
function healText(s) {
  const t = s.replace(/^[、をで]+/, '');
  return words(cut(t, [
    [/(?:[①-⑮]と?)+の?(?:アピール)?で行った合計アピール|このスキルで行った合計アピール|[①-⑮]の合計アピール/g, '与えたアピール合計'], [/(?:[①-⑮]で行った)?直前のアピール/g, '当てたアピール'],
    [/自身のHP上限|自身のアピール力/g, m => (/HP/.test(m) ? '自分のHP上限' : '自分のアピール力')], [/アピール対象の最大アピールの合計/g, '当てた相手の最大アピール合計'], [/アピール対象の/g, '相手の'], [/(?:効果)?対象の/g, 'その味方の'], [/の?(\d+(?:\.\d+)?(?:[~〜]\d+)?)%分?$/, 'の$1%'],
  ])).replace(/^の/, '');
}
const capNote = (t, re, f) => { const m = t.match(re); return m ? f(m[1]) : ''; };

const ATTACK_STATE = s => s.up > 0 || s.crit.rate > 0 || s.crit.bonus > 0;

/** 効果の文1つ（スキル1つ分）を、行に分ける */
function readLines(place, text, defs, props, out) {
  text = text.replace(/～/g, '〜');
  const body = numbered(text.split('※')[0].trim());
  let steps = body.split(new RegExp(`\\[([${C}])\\]`));
  steps = steps.length > 1 ? steps.slice(1).reduce((a, s, i, all) => (i % 2 ? a : [...a, { mark: s, t: all[i + 1].trim() }]), []) : [{ mark: '①', t: body }];
  steps = steps.flatMap(split2);
  const known = {}, lines = {}, mine = [];
  const add = (mark, line) => { const l = { place, notes: [], ...line }; mine.push(l); (lines[mark] ||= []).push(l); return l; };
  const note = (mark, kinds, s) => { const l = (lines[mark] || []).find(x => !kinds || kinds.includes(x.kind)) || (kinds ? null : (lines[mark] || [])[0]); if (l) l.notes.push(s); return !!l; };
  const say = names => names.map(n => ({ name: n, text: defs[n] ? stateText(defs[n]) : GLOSS[n] || '' }));

  for (const { mark, t } of steps) {
    if (/どちらかを適[用応]|か[①-⑮]の効果を適用/.test(t)) continue;
    const bare = t.replace(/[（(](?![^）)]*状態の?[）)])[^）)]*[）)]/g, m => (/^.(?:努力|感謝|笑顔).$/.test(m) ? m : ''));
    const ends = [...bare.matchAll(/(?:場合、|度に、|(?<!再)度、|ごとに|毎に、?|(?:後|前)、)/g)].map(m => m.index + m[0].length);
    const k = ends.length ? ends[ends.length - 1] : 0;
    const cond = condText(bare.slice(0, k), r => known[r]?.side), when = cond.text;
    let main = bare.slice(k), rest = main;
    const ps = people(main, known, t), refs = [...new Set(main.match(new RegExp(`[${C}]`, 'g')) || [])];
    const ref = refs[0] || t.match(new RegExp(`[${C}]`))?.[0];
    const who = at => ps.filter(p => p.at < at).pop() || (ref && known[ref] ? { ...known[ref], who: known[ref].hit ? '当てた相手' : known[ref].who, how: known[ref].hit ? '' : known[ref].how } : { side: 'self', n: 1, who: '自分', how: '' });
    const eat = m => { rest = rest.replace(m, '＃'); };
    const pre = [cond.each && !/に$/.test(when) && known[ref]?.hit ? '当てるたびに' : '', when].filter(Boolean);
    const put = (p, line) => add(mark, { side: p.side, n: p.n, who: p.who, how: p.how, rank: p.rank, high: p.high, self: p.self, cond: when, ...line, notes: [...pre, ...(line.notes || [])] });
    const modify = (kinds, s, marks = refs) => { const full = `${when}${when ? '、' : ''}${s}`; let ok = false; for (const r of marks.length ? marks : [ref]) ok = note(r, kinds, full) || ok; return ok; };
    let did = false; if (ps.lost) out.more++;

    // アピール
    const ai = main.search(/のアピールを行[うい]/);
    if (ai >= 0) {
      let seg = main.slice(0, ai), from = Math.max(seg.lastIndexOf('にし、'), seg.lastIndexOf('解除し、'), seg.lastIndexOf('回復し、'));
      from = from < 0 ? 0 : seg.indexOf('、', from) + 1;
      const p = ps.filter(x => x.at < ai && (x.side !== 'self') && !/^の(?:HP|残りHP|受けて|エフォ|サン|スマ|最大)/.test(main.slice(x.end))).filter(x => !x.ref || x.end <= ai)[0] || who(ai);
      let pow = seg.slice(Math.max(from, p.end > ai ? 0 : p.end)).replace(/^[にをの]/, '');
      const times = +(pow.match(/^(\d+)回、?/)?.[1] || main.match(/に(\d+)回/)?.[1] || 1); pow = pow.replace(/^に?\d+回、?/, '');
      const ignore = t.match(/[（(][^）)]*?((?:ディフェンス|フィジカル|メンタル)(?:[、と](?:ディフェンス|フィジカル|メンタル))*)を?無視/)?.[1];
      const l = put(p, { kind: 'attack', role: 'attack', times, what: `${powerText(pow)}${times > 1 ? `を${times}回` : ''}`, notes: [ignore ? `${ignore.replace(/、/g, 'と')}を無視` : ''].filter(Boolean) });
      if (p.ref) l.who = '同じ相手';
      known[mark] = { ...p, who: p.who === '当てた相手' ? '当てた相手' : p.who, hit: true };
      rest = rest.replace(/[^＃]*のアピールを行[うい]/, m => (/にし、|解除し、|回復し、/.test(m) ? m.slice(0, m.lastIndexOf('し、') + 2) : '') + '＃'); did = true;
    }
    // 状態を付ける
    for (const m of main.matchAll(/(?:(\d+)%の確率で)?(\d+)ターンの?間?、?([^「、]*(?:、[^「、]*)?上昇量を持つ)?((?:「[^」]+」(?:状態)?と?、?)+)(?:(?:状態)?に(?:する|し)|(?<=と)(?=\d+ターン))/g)) {
      const names = [...m[4].matchAll(/「([^」]+)」/g)].map(x => x[1]), p = ps.filter(x => x.at < m.index).pop() || who(m.index), st = say(names);
      if (m[3]) st.forEach(x => { x.text = ''; });
      const gain = m[3] ? `アピール力を${healText(m[3].replace(/の上昇量を持つ|分の?上昇量を持つ/, ''))}分上げる` : '';
      const all = { props: names.map(n => props[n]).filter(Boolean), names };
      const role = p.side === 'ally' ? 'buff' : p.side === 'rival' ? 'disrupt' : all.props.some(ATTACK_STATE) && !all.props.some(s => s.cut || s.def || s.guard || s.heal) ? 'attack' : 'defense';
      put(p, { kind: 'state', role, states: st, turns: +m[2], chance: m[1] ? +m[1] : 0, gain, ...all });
      if (p.side !== 'ally' && p.side !== 'rival') known[mark] ||= { ...p }; else known[mark] ||= { ...p, hit: p.hit };
      eat(m[0]); did = true;
    }
    if (/自身を「[^」]+」状態にする$/.test(main) && !did) { const n = main.match(/自身を「([^」]+)」/)[1]; put({ side: 'self', n: 1, who: '自分', how: '' }, { kind: 'state', role: 'defense', states: say([n]), turns: 0, names: [n], props: [props[n]].filter(Boolean) }); eat(main); did = true; }
    // 回数で変わる状態
    if (/回数に応じた/.test(t) && /1回目[:：]/.test(t)) {
      const rival = /対象を[^（(]*状態にする/.test(main);
      const list = [...t.matchAll(/(\d)回目[:：]([^、）)※]+)/g)].map(m => { const own = m[2].match(/(\d+)ターンの間「([^」]+)」/); return { i: m[1], name: own ? own[2] : m[2].trim(), turns: own ? own[1] : '' }; });
      put(rival ? { side: 'rival', n: 1, who: '当てた相手', how: '' } : { side: 'self', n: 1, who: '自分', how: '' }, { kind: 'state', role: rival ? 'disrupt' : 'defense', names: list.map(x => x.name), props: list.map(x => props[x.name]).filter(Boolean), states: list.map(x => ({ ...say([x.name])[0], name: `${x.i}回目 ${x.name}${x.turns ? ` ${x.turns}ターン` : ''}` })), turns: +(main.match(/(\d+)ターン/)?.[1] || 0) });
      rest = '＃'; did = true;
    }
    // 回復
    for (const m of main.matchAll(/HPを(?:(\d+)回、)?((?:(?!HPを)[^、])*?(?:\d%分?|\d分))回復/g)) {
      const p = ps.filter(x => x.at < m.index + 1 && !/^の(?:アピール力|HP上限)/.test(main.slice(x.end))).pop() || who(m.index);
      put(p, { kind: 'heal', role: p.side === 'ally' ? 'heal' : 'defense', what: `HPを${healText(m[2])}回復${m[1] ? `、${m[1]}回` : ''}`, byHit: /アピールの?\d|直前|合計アピール/.test(m[2]) });
      known[mark] ||= { ...p }; eat(m[0]); did = true;
    }
    for (const m of main.matchAll(/(?<=[、を]|^)(?<!HPを|HPを\d回、)((?:自身の(?:HP上限|アピール力)|[①-⑮]の合計アピール|[①-⑮]で行った合計アピール|このスキルで行った合計アピール)の?[\d.]+%分?)回復/g)) { const p = who(m.index); put(p, { kind: 'heal', role: p.side === 'ally' ? 'heal' : 'defense', what: `HPを${healText(m[1])}回復` }); eat(m[0]); did = true; }
    // 消す
    for (const m of main.matchAll(/(全ての)?(デバフ・サゲ効果|バフ・アゲ効果)(?:状態)?(?:と特殊状態)?を(?:(\d+)つ|(全て|すべて))?(?:全て)?解除/g)) {
      const down = m[2][0] === 'デ', p = ps.filter(x => x.at < m.index).pop() || who(m.index), n = m[3] ? `${m[3]}つ` : 'すべて';
      if (down === (p.side === 'rival')) { /* 相手のデバフを消すことは無い */ }
      put(p, { kind: 'clear', role: p.side === 'ally' ? 'heal' : p.side === 'rival' ? 'disrupt' : 'defense', what: `${down ? 'デバフ' : 'バフ'}を${n}消す` });
      known[mark] ||= { ...p }; eat(m[0]); did = true;
    }
    for (const m of main.matchAll(/(?:(\d+)%の確率で)?[^、]*特殊状態(\d)つを(\d)ターン減少/g)) { put(who(m.index + 1), { kind: 'clear', role: 'disrupt', who: '当てた相手', what: `特殊状態1つの残りを${m[3]}ターン減らす`, chance: m[1] ? +m[1] : 0 }); eat(m[0]); did = true; }
    for (const m of main.matchAll(/(?:自身の)?「([^」]+)」(?:状態)?を解除(?:する|し)/g)) { put({ side: 'self', n: 1, who: '自分', how: '' }, { kind: 'mine', role: 'self', what: `「${m[1]}」が消える` }); eat(m[0]); did = true; }

    // 前の効果を強める。「、」で区切った1つずつを読む
    const mods = [];
    for (const c of ai >= 0 ? [] : /×/.test(rest) && !did ? [rest] : rest.split(/、(?![^「]*」)/)) {
      let m;
      const into = c.match(/(\d+(?:\.\d+)?)倍に(?:なる|する|なり|し)?|(\d+)%に(?:なる|なり|する)?/), to = into ? (into[1] ? `${into[1]}倍` : `${into[2]}%になる`) : '';
      const named = [...c.matchAll(/「([^」]+)」/g)].map(x => `「${x[1]}」`).filter((x, i, all) => all.indexOf(x) === i).join('と');
      if (/再度|再実行する|再実行$/.test(c)) {
        const n = t.match(/再実行は(?:最大で?)?(\d+)回|による再実行は最大(\d+)回/), many = n && (n[1] || n[2]) !== '1' ? `（最大${n[1] || n[2]}回）` : '';
        mods.push([/からスキル/.test(c) ? null : ['attack', 'state', 'heal', 'clear'], `${to ? `アピールを${to}にして` : ''}もう一度くり返す${many}`]);
      } else if ((m = c.match(/「([^」]+)」(?:状態)?を「([^」]+)」(?:状態)?に(?:変更)?/))) { const z = say([m[2]])[0]; mods.push([['state'], `「${m[1]}」が「${m[2]}」に変わる${z.text ? `（${z.text}）` : ''}`]); }
      else if (/解除(?:の)?数/.test(c)) { const n = c.match(/(\d+)つ/); mods.push([['clear'], n ? `消す数が${n[1]}つ増える` : 'すべて消す']); }
      else if (named && /ターン数/.test(c) && (m = c.match(/\+(\d+)|(\d+)ターン(?:に|が|増)|(\d+)増/))) mods.push([['state'], m[1] || m[3] ? `${named}が${m[1] || m[3]}ターン延びる` : `${named}が${m[2]}ターンになる`]);
      else if (/確率/.test(c) && (m = c.match(/([+]?)(\d+)%/))) mods.push([['state'], m[1] ? `付く確率が${m[2]}%上がる` : `付く確率が${m[2]}%になる`]);
      else if (to && named) { const what = c.replace(/^.*」(?:状態)?の?/, '').replace(/(?:増加|低下|効果|上昇)?(?:倍率|割合)?[がを]?[\d.]+(?:倍|%)に.*$/, ''); mods.push([['state'], `${named}の${what ? words(what).replace(/の$/, '').replace(/受けるアピール$/, '受けるアピールの減り方') : '効果'}が${to}`]); }
      else if (to && /(会心率|命中率|会心アピール|耐性|貫通)/.test(c)) { const what = c.replace(/^.*?(?:中|時)のみ、?/, '').replace(/^.*?(?:による|[①-⑮]の)/, '').replace(/[＃①-⑮]/g, '').replace(/の?(?:増加|上昇)?(?:倍率|割合)?[がを]?[\d.]+(?:倍|%)に.*$/, ''); mods.push([['mine'], `${words(what.replace(/(?:デバフ・)?サゲ効果耐性貫通|デバフ(?:効果)?耐性貫通/g, 'デバフを通す力')).replace(/の$/, '')}の上がり幅が${to}`]); }
      else if (to && /回復/.test(c)) mods.push([['heal'], `回復が${to}`]);
      else if (to && /倍率|固定値|効果/.test(c)) {
        const fix = /固定値/.test(c) && !/アピール倍率/.test(c), top = capNote(t, /(?:最大は?|まで|倍率)(\d{3,5})%/, x => `（最大${(+x).toLocaleString('ja-JP')}%）`);
        mods.push([fix || /アピール/.test(c) ? ['attack'] : null, `${fix ? '上乗せ' : /アピール/.test(c) ? 'アピール' : '効果'}が${to}${top}`]);
      } else if (/アピール倍率が半分になる/.test(c)) mods.push([['attack'], '当てるごとにアピールが半分になる']);
      else if (/アピール回数/.test(c) && (m = c.match(/(\d+)回(?:増加|追加)|増加/))) mods.push([['attack'], `アピールが${m[1] || ''}回増える${capNote(t, /最大で?(\d+)回/, x => (x === m[1] ? '' : `（最大${x}回）`))}`.replace('が回', 'が')]);
      else if (/対象|人数/.test(c) && (m = c.match(/(\d+)名(?:増加|追加)/))) mods.push([null, `対象が${m[1]}人増える${capNote(t, /最大で?(\d+)名/, x => (x === m[1] ? '' : `（最大${x}人）`))}`]);
      else if (named && (m = c.match(/倍率は(.*?)×(\d+)%/))) mods.push([['state'], `${named}の効果が、${/リタイア/.test(m[1]) ? '倒した数' : countText(m[1])}×${m[2]}%上がる`]);
      else if (/×/.test(c) && (m = c.match(new RegExp(`^([\\s\\S]*?)×((?:自身|アピール対象|[①-⑮]の(?:アピール)?対象|対象)の[^×」を]*?[\\d.]+(?:%|倍)|自身の${STAT}|[\\d.]+[%倍]?)`))) && !/×.*×/.test(c)) {
        const of = countText(m[1].replace(/^.*?(?:アピールに|アピール倍率に|命中率を|会心率を|会心率と命中率を|会心アピールを)\+?(?=「)/, '').replace(/^\+?「(?!.*」$)|^「(?=自身の「)/, '').replace(/^「([^「」]*(?:「[^」]*」[^「」]*)*)$/, '$1').replace(/自身の最大アピールの\d+%$/, '')) || '回数', size = fixed(m[2].replace(/^「/, '')), par = [...t.matchAll(/[（(]([^（）()]*(?:上限|最大|まで)[^（）()]*)[）)]/g)].pop()?.[1] || '', top = [...par.matchAll(/\d[\d.]*(?:%|倍)/g)].pop()?.[0];
        const rate = c.match(/(命中率|会心率と命中率|会心率|会心アピール)を/);
        if (rate) { const z = `${rate[1]}が、${of}×${/%/.test(size) ? size : `${size}%`}上がる${top ? `（最大${top}）` : ''}`; if (lines[refs[0]] && /各/.test(t)) mods.push([['attack'], z]); else { put({ side: 'self', n: 1, who: '自分', how: '' }, { kind: 'mine', role: 'self', what: z }); did = true; } }
        else mods.push([['attack'], `${of}×${size}を上乗せ${top ? `（最大${top}）` : ''}`]);
      }
      else if (/参照割合/.test(c)) mods.push([['attack'], to ? `合計アピールの割合が${to}` : '合計アピールの割合が上がる']);
      else if (named && (m = c.match(/倍率が(\d+)%増加/))) mods.push([['state'], `${named}の効果が${m[1]}%増える`]);
      else if (/上乗せ|加算/.test(c) && !/回数|種類|ターン数|人数/.test(c)) { const f = fixed(c.replace(/^.*?[①-⑮]の(?:各)?アピールに/, '').replace(/を?(?:固定値(?:として|を)|の固定値を)?(?:上乗せ|加算).*$/, '').replace(/分?の?固定値$|分?を$/, '')); mods.push([['attack'], `${f}を上乗せ${capNote(t, /自身の最大アピールの?(\d+)%まで/, x => `（最大アピールの${x}%まで）`)}`]); }
      else if (/回数分だけ/.test(c) || (/会心アピールになる/.test(c) && /回数分だけ/.test(t))) out.more++;
      else if (/必ず会心|会心アピールになる/.test(c)) mods.push([['attack'], '必ず会心になる']);
      else if (/必ず命中/.test(c)) mods.push([['attack'], '必ず命中する']);
      else if ((m = c.match(/((?:ディフェンス|フィジカル|メンタル)(?:と(?:ディフェンス|フィジカル|メンタル))*)を-(\d+)%/))) mods.push([['attack'], `相手の${m[1]}を${m[2]}%下げて当てる`]);
      else if (/[+＋]\d+%/.test(c) && /(命中|会心|耐性|貫通|リフレクト|アピール力|HP吸収)/.test(c) && !/「|×/.test(c)) {
        const z = words(c.replace(/^.*?(?:中|時)のみ、?/, '').replace(/^このスキル中/, '').replace(/デバフ・サゲ効果耐性貫通|サゲ効果耐性貫通|デバフ(?:効果)?耐性貫通/g, 'デバフを通す力').replace(/自身の|^の|＃/g, '').replace(/を?[+＋](\d+%)/g, '+$1').replace(/(?:増加)?(?:する|し)$/, ''));
        if (mine.length && when && /中のみ|時のみ/.test(main) && refs.length && (lines[refs[0]] || []).some(x => x.kind === 'attack')) mods.push([['attack'], z]);
        else { put({ side: 'self', n: 1, who: '自分', how: '' }, { kind: 'mine', role: 'self', what: `${z}（このスキルの間）` }); did = true; }
      } else continue;
      eat(c);
    }
    for (const [kinds, x] of mods) {
      did = true;
      if (modify(kinds, x) || modify(null, x)) continue;
      const l = mine.find(y => !kinds || kinds.includes(y.kind)) || mine[mine.length - 1]; if (l) l.notes.push(`${when}${when ? '、' : ''}${x}`);
    }
    const left = rest.replace(/＃|[、。]|する|し(?=$|＃)|に$|[①-⑮]の?(?:と)?(?:各)?(?:アピール|効果)?(?:対象)?[のをにが]?/g, '').replace(PERSON, '').replace(/^[のをにが]+$/, '').trim();
    if (!did) { out.more++; (out.lost ||= []).push(t); } else if (left.length > 7) { out.more++; (out.part ||= []).push(`${left}  ＜${t}`); }
  }
  const joined = [];
  for (const l of mine) {
    const same = l.what && joined.find(x => x.what && x.role === l.role && x.role !== 'attack' && x.who === l.who && x.how === l.how && x.notes.join() === l.notes.join() && x.kind !== 'mine');
    if (same) { same.what = l.kind === 'heal' ? `${same.what}、${l.what}` : `${l.what}、${same.what}`; same.kinds.push(l.kind); same.byHit ||= l.byHit; } else joined.push({ ...l, kinds: [l.kind] });
  }
  out.lines.push(...joined);
}

/** 図鑑の文に説明が無い状態だけ、ここの説明を使う（ゲームのヘルプの意味を短くした物） */
const GLOSS = { アピール力アップ: 'アピール力が上がる', アピール力ダウン: 'アピール力が下がる', 命中率アップ: '命中率が上がる', 命中率ダウン: '命中率が下がる', 会心率アップ: '会心率が上がる', 転倒: '動けない', 落胆: '動けない', 雑音: 'スキルを使えない', 嫉妬: '回復できない', ディフェンスアップ: 'ディフェンスが上がる', ディフェンスダウン: 'ディフェンスが下がる', 魅了: '狙われやすくなる' };

const PLUS = '(HP吸収|自動HP回復|リフレクト|リフレクト耐性|会心アピール|会心アピール耐性|デバフ・サゲ効果耐性|サゲ効果耐性|サゲ効果耐性貫通|デバフ耐性貫通|デバフ・サゲ効果耐性貫通|(?:転倒|落胆|嫉妬|雑音)(?:&(?:転倒|落胆|嫉妬|雑音))*耐性)';
/** はじめから効いている物と、条件がそろうと自動で出る物 */
function passives(card, out) {
  const all = card.passive.flatMap(p => p.effect), text = all.join('\n');
  const defs = Object.fromEntries(defsOf(text)), props = readStates(text);
  const me = { side: 'self', n: 1, who: '自分', how: '' }, always = [], stats = [], fixedUp = [], put = l => out.lines.push({ place: 3, notes: [], ...me, ...l });
  const states = names => names.map(n => ({ name: n, text: defs[n] ? stateText(defs[n]) : GLOSS[n] || '' }));
  const window = all.map(e => e.match(/^※発動条件[:：](.*)$/)?.[1]).find(Boolean) || '';
  const from = window.match(/(\d+)ターン目から/)?.[1], to = window.match(/(\d+)ターン目まで/)?.[1];
  for (const e of all) {
    let m;
    if ((m = e.match(/^(アピール力|HP上限|ディフェンス)を(\d+(?:\.\d+)?)%アップ/))) { const i = always.findIndex(x => x.startsWith(`${m[1]}+`)); if (i >= 0) always[i] = `${m[1]}+${+always[i].match(/[\d.]+/)[0] + +m[2]}%`; else always.push(`${m[1]}+${m[2]}%`); }
    else if ((m = e.match(new RegExp(`^${PLUS}を?\\+(\\d+)%`)))) always.push(`${words(m[1].replace(/デバフ・サゲ効果耐性貫通|サゲ効果耐性貫通|デバフ耐性貫通/, 'デバフを通す力').replace(/デバフ・サゲ効果耐性|サゲ効果耐性/, 'デバフ耐性').replace(/&/g, '・'))}+${m[2]}%`);
    else if ((m = e.match(/^センターと自身の(.+?)を(.+)$/))) put({ side: 'ally', n: 2, who: '自分とセンター', kind: 'mine', role: 'buff', what: /C\.Rank/.test(m[2]) ? `${m[1]}が上がる` : `${m[1]}${m[2]}` });
    else if (/^※アドバンススキル/.test(e)) readLines(4, e.replace(/^※[^:：]+[:：]/, ''), defs, props, out);
    else if (/^(?:※)?アンコールスキル[:：]/.test(e)) readLines(5, e.replace(/^※?[^:：]+[:：]/, ''), defs, props, out);
    else if (/^※/.test(e)) continue;
    else if ((m = e.match(/(\d+)度だけ.*リタイアした時.*?(\d+)%分回復/))) put({ kind: 'revive', role: 'defense', what: `倒れても${m[1]}回だけ、HP${m[2]}%で復活` });
    else if (/^(?:ライブ開始時、|リタイア回復時、)?自身を(\d+)ターンの間/.test(e)) {
      for (const x of e.matchAll(/(\d+)ターンの間((?:「[^」]+」(?:状態)?と?、?)+)/g)) { const names = [...x[2].matchAll(/「([^」]+)」/g)].map(y => y[1]); put({ kind: 'state', role: 'defense', states: states(names), names, props: names.map(n => props[n]).filter(Boolean), turns: +x[1], notes: [/^リタイア/.test(e) ? '復活した時に' : 'ライブの始まりに'] }); }
    } else if ((m = e.match(/自身の「?([^「」、]+?)」?(?:状態)?のターン数を\+(\d+)する(?:[（(]ターン数の上限は(\d+)ターン)?/))) {
      const c = e.slice(0, m.index), hit = /ライバルの?アピールが自身を対象/.test(c), same = c.match(/自身の(エフォート|サンクス|スマイル|バイタリティ)が/)?.[1];
      const when = `${hit ? 'アピールされる' : 'アピールする'}たびに${same ? `（${same}が相手以上なら）` : /会心アピールではない/.test(c) ? '（会心でなければ）' : /会心/.test(c) ? '（会心なら）' : ''}`;
      const l = out.lines.find(x => x.place === 3 && x.names?.includes(m[1])), say = `${when}${m[2]}ターン延びる${m[3] ? `（最大${m[3]}ターン）` : ''}`;
      if (l) l.notes.push(say); else put({ kind: 'mine', role: 'defense', what: `「${m[1]}」が${say}` });
    } else if ((m = e.match(/^([^をC×]{2,6})を?C\.Rank/))) { if (!stats.includes(m[1])) stats.push(m[1]); } else if ((m = e.match(/^(表現力|演技力|歌唱力)を?\+?([\d,]+)/))) fixedUp.push(`${m[1]}+${m[2]}`);
    else if (!/C\.Rank|^(?:表現力|演技力|歌唱力)|発動条件を満たした|^(?:命中|回避|会心)値|バイタリティ|エフォート|サンクス|スマイル|SP上限/.test(e)) { out.more++; (out.lost ||= []).push(e); }
  }
  for (const l of out.lines) if (l.place === 4) { const w = from && to ? `${from}〜${to}ターン目` : from ? `${from}ターン目から` : to ? `${to}ターン目まで` : ''; l.window = w; }
  if (always.length) put({ kind: 'always', role: 'self', what: always.join('、'), notes: [[...fixedUp, stats.length ? `${stats.join('・')}も上がる（C.Rankが高いほど大きい）` : ''].filter(Boolean).join('、')].filter(Boolean) });
}
const defsOf = text => text.split('※').slice(1).map(p => p.replace(/\n(?=(?:アピール力|ディフェンス|HP|会心|命中|回避|ライブ開始|バイタリティ|サンクス|スマイル|エフォート|SP|リフレクト|表現力|演技力|歌唱力|自身|スキルを|自動|サゲ|デバフ|リタイア|ライブ中|アンコール|転倒|センター))[\s\S]*$/, '')).map(p => p.match(/^([^:：\n]{1,24})[:：]([\s\S]*)$/)).filter(m => m && !/スキル$|発動条件/.test(m[1])).map(m => [m[1].trim(), m[2]]);

export function explain(card) {
  const ptext = card.passive.flatMap(p => p.effect).join('\n');
  const out = { lines: [], more: 0 }, pd = Object.fromEntries(defsOf(ptext)), pp = readStates(ptext);
  card.skills.forEach((s, i) => readLines(i + 1, s.text, { ...pd, ...Object.fromEntries(defsOf(s.text)) }, { ...pp, ...readStates(s.text) }, out));
  passives(card, out);
  return out;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const list = a => a.filter(Boolean).join('、');
const sumOf = (l, k) => Math.max(0, ...l.props.map(p => p[k] || 0));
const has = (l, f) => (l.props || []).some(f);
const hp = s => s.replace(/残りHP/g, 'HP');

/** その行が、どれくらい効くか。使い方の1行に、どの効果を書くかを選ぶためだけに使う */
function weight(l) {
  const sure = (l.place === 5 ? 0.25 : 1) * (l.cond ? 0.5 : 1) * (l.chance ? l.chance / 100 : 1);
  if (l.kind === 'state') return sure * l.n * l.turns * l.props.reduce((a, p) => a + (l.side === 'rival' ? clamp((p.down + p.open + p.soft / 2) / 50 + (p.stop ? 2 : 0) + (p.noHeal ? 0.7 : 0) + p.leak / 3 + p.dot, 0.5, 3) : clamp((p.up + p.cut + p.def / 2 + p.dodge + p.heal * 3) / 50 + (p.guard ? 1 : 0), 0.5, 3)), l.gain ? 1.2 : 0);
  return sure * l.n * (l.kinds?.includes('heal') ? 3 : 2);
}
const best = (lines, f) => lines.filter(f).sort((a, b) => weight(b) - weight(a))[0];
const skillName = l => (l.place <= 2 ? `スキル${l.place}` : l.place === 4 ? '自動のアドバンススキル' : 'アンコールスキル');
/** だれに届くか */
function reach(l) {
  if (l.n >= 6) return '場の味方みんな';
  const n = l.self ? `自分と味方${l.n - 1}人` : `味方${l.n}人`;
  return l.rank === '最大アピール' ? `アピールの高い${n}` : l.rank === '残りHP割合' ? `HPの${l.high ? '多い' : '減った'}${n}` : n;
}
/** アピールが伸びる条件を、使い方の言葉にする。書いてあることから言える物だけ */
const WHEN = [
  [/^相手の残りHPが(\d+)%(?:以上|)なら/, m => `相手のHPが${m[1]}%以上あるうち`], [/^相手の残りHPが(\d+)%(?:未満|以下)なら/, m => `相手のHPが${m[1]}%を切ってから`],
  [/^自分の残りHPが相手以上なら/, () => '自分のHPの割合が相手より多いうち'], [/^自分の残りHPが(\d+)%以上なら/, m => `自分のHPが${m[1]}%以上あるうち`], [/^自分の残りHPが(\d+)%(?:未満|以下)なら/, m => `自分のHPが${m[1]}%を切ってから`],
  [/^相手(?:が(?:デバフ付き)|のデバフが(\d+)種類以上)なら/, m => `相手に${m[1] ? `${m[1]}種類以上の` : ''}デバフが付いてから`, 'disrupt'], [/^相手が「([^」]+)」(?:または「[^」]+」)?なら/, m => `相手が「${m[1]}」になってから`],
  [/^相手がバフ無し/, () => '相手にバフが無い時'], [/^自分がバフも特殊状態も無いなら/, () => '自分にバフも特殊状態も付いていない時'],
  [/^自分が(?:バフ付き|バフか特殊状態付き)なら/, () => '自分にバフが付いてから', 'buff'], [/^自分のバフ(?:と特殊状態)?が(\d+)種類以上なら/, m => `自分に${m[1]}種類以上のバフが付いてから`, 'buff'],
  [/^場の味方のバフと特殊状態が合計(\d+)個以上なら/, m => `場の味方のバフや特殊状態が合計${m[1]}個以上たまってから`, 'buff'],
  [/^(自分|場の味方)の「([^」]+)」が(残り|合計)(\d+)ターン以上なら/, m => `${m[1] === '自分' ? '自分' : '味方'}の「${m[2]}」が${m[3]}${m[4]}ターン以上ある時`],
  [/^自分の(エフォート|サンクス|スマイル|バイタリティ)が相手以上なら/, m => `自分の${m[1]}が相手以上の時`], [/^場の相手が(\d+)人以上なら/, m => `相手が${m[1]}人以上いるうち`], [/^場の相手が(\d+)人以下なら/, m => `相手が${m[1]}人以下になってから`],
];
function peaks(lines) {
  const out = new Map();
  for (const l of lines) if (l.kind === 'attack' && l.place <= 2) for (const n of l.notes) {
    const x = +(n.match(/アピールが(\d+(?:\.\d+)?)倍/)?.[1] || 0); if (x < 1.5) continue;
    for (const [re, say, mate] of WHEN) { const m = n.match(re); if (m) { const k = say(m), o = out.get(k); if (!o || o.x < x) out.set(k, { k, x, mate, place: l.place, n: n.split('なら')[0] }); break; } }
  }
  return [...out.values()].sort((a, b) => b.x - a.x);
}

/** 相手の回復を止める効果（「嫉妬」を付ける、受けると返す）。チャレンジは相手の回復が多いので、使い方に出す（遊んでいる人の話、2027年1月） */
export function hushOf(lines) {
  const direct = lines.filter(l => l.side === 'rival' && l.props?.some(p => p.noHeal)).sort((a, b) => (b.n || 1) * (b.turns || 1) - (a.n || 1) * (a.turns || 1))[0];
  if (direct) return { who: direct.n > 1 ? `相手${direct.n}人` : '相手', turns: direct.turns || 0 };
  return lines.some(l => l.side === 'self' && l.props?.some(p => p.jam)) ? { who: '', turns: 0 } : null;
}

/** 使い方の1〜2文。効果から決まった形で作り、言えることが無ければ空 */
export function tipOf(lines, types) {
  const out = [], [t] = types, sk = lines.filter(l => l.place !== 3);
  const say = {
    buff() {
      const l = best(sk, x => x.role === 'buff' && x.kind === 'state'); if (!l) return;
      const hits = l.gain || has(l, ATTACK_STATE), keeps = has(l, p => p.cut || p.def || p.dodge || p.guard || p.heal) || l.states.some(s => /無効にする|受けるアピール-/.test(s.text)), crit = has(l, p => p.crit.rate || p.crit.bonus);
      const does = hits && keeps ? 'アピールと守りの両方を強くします' : hits ? `${crit && !has(l, p => p.up) ? '会心を出やすく' : 'アピールを強く'}します` : keeps ? '倒れにくくします' : '助けます';
      out.push(`${skillName(l)}で、${reach(l)}を${l.turns}ターン、${does}。`);
      if (l.place <= 2) out.push(hits ? `${l.rank === '最大アピール' ? 'アタック型と組ませて、' : ''}味方がアピールする前に使うのが向いています。` : keeps ? '相手が動く前に使うのが向いています。' : '');
    },
    heal() {
      const l = best(sk, x => x.role === 'heal'); if (!l) return;
      const h = l.kinds.includes('heal') || sk.some(x => x.place === l.place && x.role === 'heal' && x.who === l.who && x.kinds.includes('heal')), c = l.kinds.includes('clear') || sk.some(x => x.place === l.place && x.role === 'heal' && x.who === l.who && x.kinds.includes('clear'));
      out.push(`${skillName(l)}で、${reach(l)}${h ? `のHPを回復${c ? 'し、デバフも消します' : 'します'}` : 'のデバフを消します'}。`);
      const up = sk.filter(x => x.place === l.place && x.role === 'heal').flatMap(x => x.notes).map(n => n.match(/その味方の残りHPが(\d+)%未満なら、回復が([\d.]+)倍/)).find(Boolean);
      if (up) out.push(`HPが${up[1]}%を切った味方には、回復が${up[2]}倍になります。`);
      else if (l.byHit) out.push('自分が与えたアピールが大きいほど、たくさん回復します。');
      else if (h && l.rank === '残りHP割合' && !l.high && l.place <= 2) out.push('味方のHPが減ってから使うと、むだがありません。');
    },
    disrupt() {
      const l = best(sk, x => x.role === 'disrupt'); if (!l) return;
      const p = k => (l.props ? sumOf(l, k) : 0), what = [];
      if (l.kind === 'clear') what.push('のバフを消します');
      else if (has(l, x => x.stop)) what.push(/スキルを使えない/.test(l.states.map(s => s.text).join()) ? 'のスキルを止めます' : 'の動きを止めます');
      else if (p('open') || p('soft')) what.push(p('down') ? 'を、アピールが弱く、倒れやすい状態にします' : 'を倒れやすくします');
      else if (p('down')) what.push('のアピールを弱めます');
      else if (p('leak')) what.push('のHPを、動くたびに割合で削ります');
      else if (p('dot')) what.push('に、動くたびにダメージを与えます');
      else if (has(l, x => x.noHeal)) what.push('を回復できなくします');
      if (!what.length) return;
      const n = l.n > 1 ? `相手${l.n}人` : l.rank === '最大アピール' ? 'いちばんアピールの高い相手' : '相手';
      out.push(`${skillName(l)}で、${n}${l.turns ? `${what[0][0] === 'を' ? 'を' : what[0][0] === 'に' ? 'に' : 'の'}${what[0].slice(1).replace(/^、/, '')}（${l.turns}ターン）` : what[0]}。`);
      if (l.place <= 2) out.push(l.kind === 'clear' ? 'バフを重ねてくる相手に向いています。' : p('open') || p('soft') ? '味方のアタック型より先に使うと、そのアピールも大きくなります。' : has(l, x => x.stop) || p('down') ? '相手が動く前に使うのが向いています。' : p('leak') ? 'HPの多い相手ほど、大きく削れます。' : '');
    },
    defense() {
      const own = lines.filter(x => x.role === 'defense' && x.side === 'self'), start = own.filter(x => x.place === 3 && x.kind === 'state' && /始まり/.test(x.notes[0])), rev = own.find(x => x.kind === 'revive');
      const cut = Math.max(0, ...start.map(x => sumOf(x, 'cut'))), s0 = start.find(x => sumOf(x, 'cut') === cut), guard = own.find(x => x.states?.some(s => /倒れるアピール/.test(s.text))), times = guard && guard.states.map(s => s.text.match(/最大(\d+)回/)?.[1]).find(Boolean), pull = own.find(x => x.states?.some(s => /狙われやすく/.test(s.text)) || x.names?.some(n => n === '魅了' || n === '決心'));
      const a = [cut ? `ライブの始まりから${s0.turns}ターン、受けるアピールを${cut}%減らします` : '', guard ? `倒れるアピールを${times ? `最大${times}回まで` : ''}無効にします` : '', rev ? `${rev.what.replace('、HP', '、HP')}します` : ''].filter(Boolean);
      if (a.length) out.push(`${a.slice(0, 2).join('。')}。`);
      if (pull) out.push('相手のアピールを引き受けるので、守りたい味方と組ませるのが向いています。');
      else { const c = own.concat(lines.filter(x => x.role === 'buff' && x.self)).find(x => x.states?.some(s => /アピールされると\d+%で相手に/.test(s.text))); if (c) out.push('アピールされるたびに、相手を弱らせることがあります。'); }
    },
    attack() {
      const [a, b] = peaks(lines); if (!a) return;
      out.push(`${a.k}${/から$/.test(a.k) ? '' : 'に'}使うと、スキル${a.place}のアピールが${a.x}倍です。`);
      if (b && b.k !== a.k) out.push(`${b.k}も、スキル${b.place}が${b.x}倍になります。`);
      const mate = a.mate || b?.mate; if (mate) out.push(mate === 'buff' ? 'バフ型と組ませるのが向いています。' : 'デバフ型と組ませるのが向いています。');
    },
  };
  say[t]?.();
  const first = out.filter(Boolean);
  if (types[1]) { const n = out.length; say[types[1]]?.(); first.push(...out.slice(n, n + 1).filter(Boolean)); }
  else if (t !== 'attack') { const a = peaks(lines).find(x => x.mate === 'buff'); if (t === 'buff' && a) first.push(`${a.k}使うと、スキル${a.place}のアピールも${a.x}倍です。`.replace('から使う', 'から使う')); }
  const h = hushOf(lines);
  return hp(first.slice(0, 3).join('') + (!h ? '' : h.who ? `チャレンジでは、${h.who}の回復を止められるのも強みです。` : 'チャレンジでは、アピールしてきた相手の回復を止められるのも強みです。'));
}

/**
 * 使い方を、1行に1つの [絵, 言葉, 数字, 添える言葉] にした物。選ぶ効果は tipOf と同じで、画面では絵と一緒に出す。
 * 絵が when の行の言葉は条件（「相手の残りHPが80%以上」）で、画面が短くして、合う絵を付ける（js/nogifraShort.ts）
 */
export function usesOf(lines, types) {
  const [t] = types, sk = lines.filter(l => l.place !== 3), all = [];
  const at = l => (l.place <= 2 ? `スキル${l.place}` : l.place === 4 ? 'アドバンス' : 'アンコール'), whom = l => reach(l).replace('場の味方みんな', '味方みんな'), say = {
    attack: () => peaks(lines).slice(0, 2).map(p => ['when', p.n, `${p.x}倍`, `スキル${p.place}`]),
    buff() {
      const l = best(sk, x => x.role === 'buff' && x.kind === 'state'); if (!l) return [];
      const v = k => sumOf(l, k), crit = Math.max(0, ...l.props.map(p => p.crit.rate || 0)), bonus = Math.max(0, ...l.props.map(p => p.crit.bonus || 0)), hits = l.gain || has(l, ATTACK_STATE), keeps = has(l, p => p.cut || p.def || p.dodge || p.guard || p.heal) || l.states.some(s => /無効にする|受けるアピール-/.test(s.text));
      const [what, n] = v('up') ? ['アピール力', `+${v('up')}%`] : crit ? ['会心率', `+${crit}%`] : bonus ? ['会心アピール', `+${bonus}%`] : hits ? ['アピールを強く', ''] : v('cut') ? ['受けるアピール', `-${v('cut')}%`] : v('def') ? ['ディフェンス', `+${v('def')}%`] : [keeps ? '倒れにくく' : '助ける', ''];
      return [['buff', `${whom(l)}${n ? 'の' : 'を'}${what}`, n, `${l.turns}ターン`], ...(l.place <= 2 && (hits || keeps) ? [['first', hits ? '味方のアタックより先に使う' : '相手が動く前に使う', '', at(l)]] : [])];
    },
    heal() {
      const l = best(sk, x => x.role === 'heal'); if (!l) return [];
      const near = sk.filter(x => x.place === l.place && x.role === 'heal' && x.who === l.who), h = near.some(x => x.kinds.includes('heal')), c = near.some(x => x.kinds.includes('clear'));
      const up = sk.filter(x => x.place === l.place && x.role === 'heal').flatMap(x => x.notes).map(n => n.match(/(その味方の残りHPが\d+%未満)なら、回復が([\d.]+)倍/)).find(Boolean);
      return [[h ? 'heal' : 'clear', `${whom(l)}${h ? `のHPを回復${c ? '、デバフも消す' : ''}` : 'のデバフを消す'}`, '', at(l)], ...(up ? [['when', up[1], `${up[2]}倍`, '回復']] : [])];
    },
    disrupt() {
      const l = best(sk, x => x.role === 'disrupt'); if (!l) return [];
      const v = k => (l.props ? sumOf(l, k) : 0), who = l.n > 1 ? `相手${l.n}人` : l.rank === '最大アピール' ? 'アピール最高の相手' : '相手', w = l.turns ? `${l.turns}ターン` : at(l);
      const row = l.kind === 'clear' ? ['clear', `${who}のバフを消す`, ''] : has(l, x => x.stop) ? ['stop', /スキルを使えない/.test(l.states.map(s => s.text).join()) ? `${who}のスキルを止める` : `${who}の動きを止める`, '']
        : v('open') ? ['disrupt', `${who}の受けるアピール`, `+${v('open')}%`] : v('soft') ? ['disrupt', `${who}の守りの能力`, `-${v('soft')}%`] : v('down') ? ['disrupt', `${who}のアピール力`, `-${v('down')}%`]
        : v('leak') ? ['hp', `${who}のHPを、動くたびに削る`, ''] : v('dot') ? ['hp', `${who}に、動くたびにダメージ`, ''] : has(l, x => x.noHeal) ? ['stop', `${who}を回復できなくする`, ''] : null;
      if (!row) return [];
      const first = l.place > 2 || l.kind === 'clear' ? '' : v('open') || v('soft') ? '味方のアタックより先に使う' : has(l, x => x.stop) || v('down') ? '相手が動く前に使う' : '';
      return [[...row, w], ...(first ? [['first', first, '', at(l)]] : [])];
    },
    defense() {
      const own = lines.filter(x => x.role === 'defense' && x.side === 'self'), start = own.filter(x => x.place === 3 && x.kind === 'state' && /始まり/.test(x.notes[0])), cut = Math.max(0, ...start.map(x => sumOf(x, 'cut'))), s0 = start.find(x => sumOf(x, 'cut') === cut);
      const guard = own.find(x => x.states?.some(s => /倒れるアピール/.test(s.text))), times = guard && guard.states.map(s => s.text.match(/最大(\d+)回/)?.[1]).find(Boolean), rev = own.find(x => x.kind === 'revive')?.what.match(/(\d+)回だけ、HP([\d.]+%)/);
      const pull = own.find(x => x.states?.some(s => /狙われやすく/.test(s.text)) || x.names?.some(n => n === '魅了' || n === '決心')), back = own.concat(lines.filter(x => x.role === 'buff' && x.self)).some(x => x.states?.some(s => /アピールされると\d+%で相手に/.test(s.text)));
      return [cut && ['cut', '受けるアピール', `-${cut}%`, `始まりから${s0.turns}ターン`], guard && ['cut', '倒れるアピールを無効', times ? `${times}回` : '', ''], rev && ['revive', '倒れても復活', `${rev[1]}回`, `HP${rev[2]}`], pull ? ['pull', '相手のねらいを引き受ける', '', ''] : back && ['disrupt', 'アピールされると相手を弱らせる', '', '']].filter(Boolean);
    },
  };
  all.push(...say[t]().slice(0, 3), ...(types[1] ? say[types[1]]().slice(0, 2) : []));
  const rows = all.map(([i, a, n, b]) => [i, tidy(a), n, b]);
  const h = hushOf(lines), last = h && ['stop', h.who ? `${h.who}の回復を止める` : 'アピールされると相手の回復を止める', '', 'チャレンジで効く'], out = rows.filter(r => !h?.who || !/を回復できなくする$/.test(r[1]));
  return rows.some(r => NEVER.test(r.join())) ? [] : last ? [...out.slice(0, 3), last] : rows.slice(0, 4);
}

const PLAIN = { 落胆: '動けない', 転倒: '動けない', 雑音: 'スキルを使えない', 嫉妬: '回復できない', 空腹: '受けるアピールが増え、アピール力が下がる', 不調: 'アピール力と会心率が下がる', 緊張: 'アピール力とディフェンスが下がる' };
const ORDER = ['buff', 'heal', 'disrupt', 'defense', 'attack', 'self'];
export const ROLE_KEYS = ['attack', 'defense', 'heal', 'buff', 'disrupt', 'self'];

/** 仕上げ。残った番号や図鑑の言い回しを直し、それでも直らない物は出さない（more で知らせる） */
const tidy = s => s.replace(/(相手を\d+ターン「[^」]+」(?:（[^）]*）)?に)(?=$|[、／（])/g, '$1する').replace(/相手に「([^」]+)」(\d+)ターン/g, '相手に「$1」を$2ターン付ける').replace(/アピールを受けた際に(\d+)%で相手に(\d+)ターン「([^」]+)」を付与/g, 'アピールされると$1%で相手に「$3」を$2ターン付ける').replace(/HPを(?!回復)([^、／（）「」]*?[\d〜.]+%)回復(?!（)/g, 'HPを回復（$1）').replace(/(\d)[~～](?=\d)/g, '$1〜').replace(/(?:デバフ・)?サゲ効果状態の/g, 'デバフの').replace(/(自分|相手)が([一-龠]{2})状態(ではない)?なら/g, (_, w, n, x) => `${w}が「${n}」${x || ''}なら`).replace(/特殊状態または/g, '特殊状態付きか、').replace(/または特殊状態なら/g, 'か特殊状態付きなら').replace(/使う前の「/g, '「').replace(/たまたは/g, 'たか、').replace(/、?アピールが終了後、/g, '').replace(/アピールを行ったら/g, 'アピールしたら').replace(/人が居たら/g, '人がいたら').replace(/対象にする度/g, 'ねらうたびに').replace(/同じ対象/g, '同じ相手').replace(/対象の(?=残りHP|デバフ)/g, '相手の').replace(/スキル発動前の自分の/g, '使う前の自分の').replace(/、の上がり幅が/g, '、効果が').replace(/相手から受けるランダム対象のアピール(?:が集中|を集中させる)/g, '相手のねらいを自分に集める').replace(/無しまたは特殊状態なら/g, '無しか特殊状態付きなら').replace(/(相手|自分)が特殊状態なら/g, '$1が特殊状態付きなら').replace(/バフ(?:か|または)特殊状態なら/g, 'バフか特殊状態付きなら').replace(/アップ状態/g, 'アップ').replace(/このスキルによる残りの/g, '残りの').replace(/、?[①-⑮](?:[とか〜][①-⑮])*(?:の?各?(?:アピール|効果)(?:で|によって)|の開始前に|で(?:行った)?|の|による)?/g, '').replace(/アピール対象が受けている|対象が受けている/g, '相手の').replace(/アピール対象/g, '相手')
  .replace(/発生した会心(?:アピール)?の回数|会心が発生した回数/g, '会心の回数').replace(/の倍率(?:を上乗せした)?、?(?=$|を\d+回)/, '').replace(/(自分の)?スキル([12])「[^」]*」/g, 'スキル$2').replace(/ライブ中に発動した(?:自分の)?スキル([12])(?:「[^」]*」)?の回数/g, 'ライブ中にスキル$1を使った回数').replace(/^ライブ中にスキル([12])の回数/, 'スキル$1を使った回数').replace(/ライブ中にスキル([12])の回数/, 'スキル$1を使った回数')
  .replace(/デバフ状態の種類数/g, 'デバフの種類数').replace(/このスキルが発動する前に自分が受けている/g, '使う前の自分の').replace(/デバフ状態(?=なら|が\d)/g, 'デバフ').replace(/相手がデバフなら/g, '相手がデバフ付きなら').replace(/自分の?(.{1,3})状態のターン数/g, '自分の「$1」の残りターン数').replace(/このスキルが発動する前の/g, '使う前の').replace(/」状態の(?:合計)?ターン数/g, '」の残りターン数').replace(/最大アピールが最も高い味方(\d)人/g, 'アピールの高い味方$1人').replace(/最大アピールが最も高い味方/g, 'アピールがいちばん高い味方').replace(/このスキルで行った合計アピール|ここまでの直前のアピール/g, 'ここまでのアピール')
  .replace(/^(?:の(?:効果(?:による|によって))?|で|によって|による)(?:各アピール前に)?/, '').replace(/リタイアさせた(?:相手の人数|回数)/g, '倒した数').replace(/相手がリタイアしない(?:事が(\d)回発生する)?たびに/, (_, n) => `倒せないアピール${n || 1}回ごとに`).replace(/、$/, '').replace(/^.*$/, x => { let d = 0, out = ''; for (const c of x) { if (c === '「') d++; if (c === '」' && !d--) { d = 0; continue; } out += c; } while (d-- > 0) out = out.replace('「', ''); return out; });
/** どの行にも、使い方にも出してはいけない言葉 */
const NEVER = /ライバル|自身の|アピールを行う|固定値|場合|[＃①-⑮]|undefined|NaN/;
const ODD = /をアピール回数として|\d回目|状態に応じて|解除し」|にを|×(?:自分|相手)?(?:を|$|」)|[①-⑮]|「「|」」|固定値|対象が受け|参照|ならの|倍率|につき|上乗せした|フロント|ています|^、|＋$|人の人/;

/** 画面に渡す形にする。行は型に合う物から並べる */
export function detail(card, types) {
  const { lines, more } = explain(card), rank = l => (types.includes(l.role) ? types.indexOf(l.role) - 10 : ORDER.indexOf(l.role));
  const plain = t => t.replace(/相手に「([^」]+)」(\d+)ターン/g, (m, n, k) => (PLAIN[n] ? `相手を${k}ターン「${n}」（${PLAIN[n]}）に` : m));
  const show = l => {
    const notes = [];
    for (const n of l.notes) { // 同じ条件の注記は1つにまとめる
      const i = n.indexOf('なら、') + 3, k = i > 2 ? n.slice(0, i) : '', o = k ? notes.findIndex(x => x.startsWith(k)) : -1;
      if (o >= 0) notes[o] += `、${n.slice(i)}`; else if (!notes.includes(n)) notes.push(n);
    }
    let what = l.what || '';
    if (l.kind === 'state') {
      const st = l.states.map(x => ({ ...x, text: plain(x.text) })), named = st.filter(x => !/(?:アップ|ダウン)$|^アピールガード|^アピールブースト/.test(x.name) || !x.text);
      // 名前のある状態は、名前と続くターン数を先に、中身を後に
      const turns = l.turns ? `${l.turns}ターン` : '', one = st.length === 1 && named.length === 1 && !l.gain;
      what = one ? `「${st[0].name}」${turns}${st[0].text ? `：${st[0].text}` : ''}` : `${[l.gain, ...st.map(x => (named.includes(x) ? `「${x.name}」${x.text}` : x.text))].filter(Boolean).filter((x, i, all) => all.indexOf(x) === i).join(named.length ? '／' : '、')}${turns ? `（${turns}）` : ''}`;
    }
    return [l.place, ROLE_KEYS.indexOf(l.role), l.who, l.how || '', what, [l.window || '', l.chance && l.chance < 100 ? `${l.chance}%の確率で` : '', ...notes].filter(Boolean)];
  };
  let bad = 0;
  const said = []; // 元の行と、言いかえた行の組。相性（mates.mjs）で使う
  const clean = ([place, role, who, how, what, notes]) => {
    what = tidy(what); how = tidy(how);
    if (ODD.test(what) || NEVER.test(what)) { bad++; const base = what.match(/^\d[\d,.〜]*%/)?.[0]; if (role !== 0 || !base) return null; what = `${base}＋条件しだいの上乗せ${what.match(/を\d+回$/)?.[0] || ''}`; }
    if (ODD.test(how) || NEVER.test(how)) { bad++; how = ''; }
    return [place, role, who, how, what, notes.map(tidy).filter(n => { const ok = n && !ODD.test(n) && !NEVER.test(n); if (!ok) bad++; return ok; })];
  };
  const tip = tipOf(lines, types);
  return { tip: NEVER.test(tip) ? '' : tip, uses: usesOf(lines, types), lines: lines.map((l, i) => [l, i]).sort(([a, i], [b, j]) => a.place - b.place || rank(a) - rank(b) || i - j).map(([l]) => { const x = clean(show(l)); if (x) said.push([l, x]); return x; }).filter(Boolean), more: more + bad, said };
}
