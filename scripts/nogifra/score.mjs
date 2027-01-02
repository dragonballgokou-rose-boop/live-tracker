// 乃木フラのカードの「目安の点」を、効果の文面から機械で数える。実戦の強さではない。
//   アタック: アピール倍率×回数×人数。条件なしの値と、条件が全部そろった値の真ん中（掛け算の平均）。スキル2つの平均に、毎ターン出るアドバンススキルを足す
//   ディフェンス: HPの上がり幅、受けるアピールの減り方、復活と無効化の回数、自動回復、自分のHPの回復（「HP上限の30%」は、自動回復と同じものさしで数える。能力値の「ディフェンス」とは別の、守る力の点）
//   ヒーラー: 味方の回復と、不調の解除（人数）
//   バフ: 味方に付ける強化（人数とターン数）
//   デバフ: 相手への不調、行動の停止、強化の解除（人数とターン数と確率）
//   割合削り: 相手のHPの何%を削るか。「HP上限の1%」は1、「残りHPの1%」と「行動毎に残りHPを失う」状態は、減っていくので半分で数える。
//             「HP減少分の8%（自身の最大アピールの500%まで）」は、HPが多い相手では上限で止まるので、割合ではなくアピールの上乗せとして数える
//   会心: カードに書いてある「会心率の上がり幅」と「会心アピールの上がり幅」を掛けた分だけ、アタックに足す（元の会心率と倍率は分からないので、いちばん少ない見積もり）
// 数えない物: 命中と、能力値の回避・会心（元の確率が分からない）、リフレクト（返る量は相手のアピールしだい）、
//             各種の耐性と貫通（相手がその効果を使うかしだい。サゲ効果耐性貫通だけは、チャレンジで数える）、消費SP（図鑑に無い）、能力値（ディフェンスなど）を無視する効果
const num = s => parseFloat(s);
/** "40~60" は真ん中をとる */
const range = s => { const a = s.split(/[~〜]/).map(num); return a.reduce((x, y) => x + y, 0) / a.length; };
const N = '(\\d+(?:\\.\\d+)?(?:[~〜]\\d+(?:\\.\\d+)?)?)';
const grab = (re, s) => { const m = s.match(re); return m ? range(m[1]) : 0; };
const MARKS = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮';

/** 固定値の上乗せを「アピール倍率の何%ぶん」とみなすか。公開の計算式が無いので仮に置いた値 */
export const UNITS = { stat: 100, hp: 10, rivalHp: 200, sp: 1 };

const STAT = '(?:エフォート|サンクス|スマイル|バイタリティ|ディフェンス)';
/** 文の中の上乗せを数える。fixedOf は「1つぶん」、fixedTop は種類数や回数がいちばん多い時 */
function fixedOf(s, u, note = s) {
  let f = 0;
  const top = grab(new RegExp(`自身の最大アピールの?${N}%まで`), note) || Infinity;
  s = s.replace(/[（(][^）)]*[）)]/g, ''); // かっこの中は上限などの注記
  for (const m of s.matchAll(new RegExp(`自身の${STAT}の?${N}倍`, 'g'))) f += range(m[1]) * u.stat;
  f += grab(new RegExp(`自身の${STAT}の?${N}%`), s) / 100 * u.stat;
  if (!f && new RegExp(`自身の${STAT}(?:の?固定値|を固定値|」?を[①-⑮]の)|自身の${STAT}」を`).test(s)) f += u.stat;
  f += grab(new RegExp(`(?:自身|味方\\d*名)の最大アピールの?(?:合計)?${N}%`), s);
  if (/自身の最大アピールを固定値/.test(s)) f += 100;
  if (!f && new RegExp(`「自身の${STAT}×[^」]*」を倍率とした`).test(s)) f += u.stat;
  f += grab(new RegExp(`自身の(?:残りHP|HP上限)の?${N}%`), s) * u.hp;
  f += grab(new RegExp(`自身の低下したHPの?${N}%`), s) * u.hp / 2; // 減っているHPは、平均で半分とみなす
  f += grab(new RegExp(`対象のHP上限の?${N}%`), s) * u.rivalHp;
  f += grab(new RegExp(`SP上限の?${N}倍`), s) * u.sp;
  f += grab(new RegExp(`残りSPの?${N}倍`), s) * u.sp / 2;
  f += grab(new RegExp(`対象の残りHPの?${N}%`), s) * u.rivalHp / 2;
  f += Math.min(top, grab(new RegExp(`対象のHP減少分の?${N}%`), s) * u.rivalHp / 2);
  return f;
}
/** 「種類数×」「ターン数×」「回数×」のように、数に応じて増えるか */
const COUNTED = /(?:種類数(?:\+1)?|ターン数|回数|効果の数|状態の数|人数)」?×|×[①-⑮]のアピールで発生した会心アピールの回数|×自身の「[^」]+」状態の(?:合計)?ターン数/;
/** 上限が書いていない回数や種類数は、3回ぶんで数える */
const MANY = 3;
/** かっこの中に書いてある、上乗せの上限 */
function capOf(note, u) {
  let c = 0;
  for (const m of note.matchAll(/[（(]([^（）()]*(?:まで|倍率は最大)[^（）()]*)[）)]/g)) {
    const t = m[1];
    if (/対象のHP上限/.test(t)) c ||= grab(new RegExp(`対象のHP上限の?${N}%`), t) * u.rivalHp;
    else if (/SP上限/.test(t)) c ||= grab(new RegExp(`SP上限の?${N}倍`), t) * u.sp;
    else if (/残りHPの|自身のHP上限の/.test(t)) c ||= grab(new RegExp(`(?:残りHP|HP上限)の?${N}%`), t) * u.hp;
    else if (/倍率の最大は|アピール倍率/.test(t)) continue;
    else c ||= grab(new RegExp(`(?:上限|最大|${STAT}の)は?${N}倍`), t) * u.stat || grab(new RegExp(`${N}%まで`), t);
  }
  return c;
}
/** 数に応じて増える上乗せの、いちばん多い時の値。turnCap は「ターン数の上限」 */
function fixedTop(s, u, note, turnCap) {
  const one = fixedOf(s, u, note);
  if (!one || !COUNTED.test(s.replace(/[（(][^）)]*[）)]/g, ''))) return one;
  const cap = capOf(note, u);
  return Math.max(one, cap || one * (/ターン数/.test(s) ? turnCap || MANY : MANY));
}

/** 割合で削る力がいちばん効くチャレンジは、相手が2〜3人で、節目だけ5人くらい（遊んでいる人の話、2027年1月）。大人数への効果も3人分までで数える */
const FEW = 3;
/** キミプロライブの相手の人数と、スキル1と2の重さ。早いターンで決めるライブなので、先に出るスキル1を重く見る（2が先に出るカードは分からない） */
const FIVE = 5, FOUR = 4, FIRST = [0.65, 0.35];
/** 味方がパッシブスキルで初めから持っているアピール力の上乗せ（真ん中くらいのカードで約+60%）。「アピール力+50%」はこれに足し算されるので、実際の伸びは 1.5倍ではなく 2.1/1.6倍。
 *  もとの値を上げる状態（熱中）は、その上に掛かるので、書いてある分だけ伸びる */
const OWN = 1.6;
/** キミプロライブは2ターンで決まるので、その2ターンのうち何ターン効くかで数える（スキル1は1ターン目、スキル2は2ターン目。3ターン目から先は数えない）。
 *  相手のバフを1つ消すと、その相手へのアピールが1割ほど増えるとみなす（相手のバフの中身は回ごとに変わるので、控えめに置いた数）。1つのスキルで5人分まで */
const inTwo = turns => [Math.min(turns, 2) / 2, Math.min(turns, 1) / 2], STRIP = 0.1, STRIP_MAX = 5;
/** プロデュースで、味方1人の火力を何人分ふやすか（0.5 = 半人分）と、相手1人の受けるアピールを何割ふやすか。
 *  アピールはその行動だけだが、付けた状態は続いている間ずっと効く。最初の3ターンのうち何ターン効くかで数える（スキル1は1ターン目、スキル2は2ターン目に使うとみなす） */
const backOf = s => clamp(s.up / (s.root ? 1 : OWN) + (s.hit || 0) + (s.crit?.rate || 0) / 2 + (s.crit?.bonus || 0) / 4, 0, 150) / 100, tornOf = s => clamp(s.open + (s.slip || 0) + s.soft / 2, 0, 150) / 100;
/** 相手のフロントの人数。ふつうは6人。チャレンジの点を数える時だけ3人にする */
let FRONT = 6;
/** そのカードが自分のスキルで相手に付けるデバフの名前（7割以上の確率の物） */
let OWN_BAD = new Set();
/** チャレンジ（長く戦う）では、ほぼいつもそろう条件か。相手の残りHPが7割以上の所から始まる条件と、自分で付けたデバフが付いている条件 */
const likely = c => FRONT === FEW && (/対象の残りHP割合が(?:7\d|[89]\d)%(?:未満|以下)の場合/.test(c)
  || (OWN_BAD.size > 0 && /対象が(?:いずれかの)?デバフ・サゲ効果状態の場合/.test(c)) || [...c.matchAll(/対象が「([^」]+)」状態の場合/g)].some(m => OWN_BAD.has(m[1])));
/** 相手を弱らせる状態か（味方に付ける強化は入れない） */
const isBad = s => !!s && !!(s.down || s.open || s.soft || s.stop || s.noHeal || s.leak || s.dot || s.slip) && !(s.up || s.cut || s.guard);
function ownBad(texts, pstates) {
  const out = new Set();
  for (const t of texts) {
    const states = { ...pstates, ...readStates(t) }, body = t.split('※')[t.startsWith('※') ? 1 : 0];
    for (const m of body.matchAll(/(?:ライバル|対象)[^「」[]*?(?:(\d+)%の確率で)?\d+ターンの間((?:「[^」]+」(?:状態)?と?)+)/g))
      if (!m[1] || num(m[1]) >= 70) for (const x of m[2].matchAll(/「([^」]+)」/g)) if (isBad(states[x[1]])) out.add(x[1]);
  }
  return out;
}
/** 相手のHPの割合で乗る分（%）。続けて書いてある上限（HP上限の4%分まで）があれば、いちばん多い場合はその値 */
function cutOf(s) {
  const body = s.replace(/[（(][^）)]*[）)]/g, ''); // 「人数が少ないほど 3〜7%」は、3人なら真ん中くらい
  const one = grab(new RegExp(`対象のHP上限の?${N}%`), body) + grab(new RegExp(`対象の残りHPの?${N}%`), body) / 2;
  const cap = one && /×(?:[①-⑮]の)?(?:アピール)?対象のHP上限/.test(body) ? grab(new RegExp(`対象のHP上限の?${N}%分?まで`), s) : 0;
  return { one, top: Math.max(one, cap) };
}

/** 会心率と会心アピールの上がり幅。耐性は別の物 */
function critOf(s) {
  const t = s.replace(/会心(?:アピール)?耐性/g, '').replace(/増加倍率[^、]*/g, '');
  const n = `[をが]?\\+?${N}%`, other = '(?:と[^、をが「]{2,12})?';
  const many = /会心率を「[^」]*×/.test(t) || /会心率と命中率を「[^」]*×/.test(t) ? grab(/会心率(?:と命中率)?の増加上限は\+?(\d+)%/, t) / 2 : 0;
  return {
    rate: /会心アピールにな/.test(t) ? 100 : many || grab(new RegExp(`会心率${other}${n}`), t),
    bonus: grab(new RegExp(`会心アピール${other}${n}`), t),
  };
}
/** ※状態:説明 を読む */
export function readStates(text) {
  const out = {};
  for (const part of text.split('※').slice(1)) {
    const m = part.match(/^([^:：\n]{1,24})[:：]([\s\S]*)$/);
    if (!m || /スキル$|発動条件/.test(m[1])) continue;
    const d = m[2];
    out[m[1].trim()] = {
      up: grab(new RegExp(`アピール力[がを]\\+?${N}%(?:上昇|増加|アップ)`), d) || grab(new RegExp(`アピール力\\+${N}%`), d)
        || grab(new RegExp(`アピール力が「${N}%×重ねがけ回数分」上昇`), d) * (1 + (grab(/最大(\d+)回/, d) || 1)) / 2, // 重ねがけは、1回と最大の真ん中
      cut: grab(new RegExp(`受ける(?:アピール|ダメージ)[がを]${N}%(?:低下|減少)`), d),
      def: grab(new RegExp(`ディフェンス[がを]${N}%上昇`), d),
      resist: grab(new RegExp(`サゲ効果(?:の)?耐性[をが]?\\+?${N}%`), d),
      mirror: /リフレクト耐性/.test(d) ? 0 : grab(new RegExp(`リフレクト[をが]?\\+?${N}%`), d),
      hit: grab(new RegExp(`命中率[をが]?(?:、会心率)?[をが]?\\+?${N}%`), d) * (/命中率[をが]?-|命中率[がを][^、※]*(?:され|低下|減少)/.test(d) ? 0 : 1),
      slip: grab(new RegExp(`回避率[がを]-?${N}%(?:され|低下|減少)`), d),
      dodge: grab(new RegExp(`回避率[がを]${N}%上昇`), d),
      heal: grab(new RegExp(`自動HP回復を\\+${N}%`), d),
      down: grab(new RegExp(`アピール力[がを]${N}%(?:低下|減少)`), d),
      open: grab(new RegExp(`受けるアピール[がを]${N}%(?:増加|上昇)`), d),
      soft: grab(new RegExp(`(?:ディフェンス|フィジカル|メンタル)[がを]${N}%(?:低下|減少|ダウン)`), d) + grab(new RegExp(`命中率[がを]-?${N}%(?:され|低下|減少)`), d),
      dot: grab(new RegExp(`行ったアピールの?${N}%を行動毎に受ける`), d) / 200, // 心労: 与えた時のアピールの50%を、行動毎に受ける。途中で倒れたり消されたりするので、混乱や衰弱と同じく半分で数える
      stop: /行動ができなくなる|アクティブスキルが使用できなく/.test(d),
      noHeal: /HPが回復しなくなる/.test(d),
      guard: /無効化/.test(d) ? grab(/最大(\d+)回/, d) || 1 : 0,
      leak: grab(new RegExp(`残りHPの?${N}%分?を失う`), d),
      crit: critOf(d),
      counter: grab(/アピールされた場合、(\d+)%の確率でライバル/, d) || grab(/受けた際に(\d+)%の確率でライバル/, d),
      // 遮音: アピールされると、相手に「嫉妬」（HPが回復しなくなる）を返す。確率 × ターン数
      jam: grab(/(\d+)%の確率でライバルに?を?(?=\d+ターン(?:の間)?「?嫉妬)/, d) / 100 * grab(/確率でライバルに?を?(\d+)ターン(?:の間)?「?嫉妬/, d),
    };
  }
  return out;
}
const ONE = { up: 0, cut: 0, def: 0, dodge: 0, heal: 0, down: 0, open: 0, stop: false, noHeal: false, guard: 0, leak: 0, counter: 0, jam: 0, soft: 0, dot: 0, crit: { rate: 0, bonus: 0 } };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const buffValue = s => clamp((s.up + s.cut + s.def / 2 + s.dodge + s.heal * 3) / 50 + s.guard * 0.5, 0.5, 3);
const debuffValue = s => clamp((s.down + s.open + s.soft / 2) / 50 + (s.stop ? 2 : 0) + (s.noHeal ? 0.7 : 0), 0.5, 3);

/** 番号にかっこが無い文（①…する②…行う③…）にも、[①] の形で番号を付ける */
export function numbered(body) {
  if (/\[[①-⑮]\]/.test(body)) return body;
  let next = 0;
  return body.replace(/(^|[るう）)])([①-⑮])/g, (m, before, mark) => (mark === MARKS[next] ? (next++, `${before}[${mark}]`) : m));
}
/** 「アピールを行い、対象が…の場合、…」は、先のアピールに条件が付かないので、2つに分ける */
export const split2 = ({ mark, t }) => {
  const m = t.match(/^(.*?アピールを行い、)(.*?場合、.*)$/s);
  return m && !/場合、/.test(m[1]) ? [{ mark, t: m[1].replace(/行い、$/, '行う') }, { mark: mark + '+', t: `${mark}の各アピール後、${m[2]}` }] : [{ mark, t }];
};
const CUT = /(?:場合、|度に、|(?<!再)度、|ごとに)/g;

/** 効果の文を読む。返すのは、アタック（条件なし・あり）、ヒーラー、バフ、デバフ、自分に付ける状態 */
function readSkill(text, states, u, turnCap = 0) {
  const body = numbered(text.split('※')[0]);
  let steps = body.split(/\[([①-⑮])\]/);
  steps = steps.length > 1 ? steps.slice(1).reduce((a, s, i, all) => (i % 2 ? a : [...a, { mark: s, t: all[i + 1].trim() }]), []) : [{ mark: '①', t: body.trim() }];
  steps = steps.flatMap(split2);
  const hit = {};            // mark → 攻撃
  const r = { plain: 0, full: 0, heal: 0, buff: 0, disrupt: 0, self: [], targets: 1, hits: 0, unknown: 0, steps: steps.length, tags: new Set(), multi: false, shots: 0, leak: 0, rate: 0, bonus: 0, aim: 0, hush: 0, back: [0, 0], torn: [0, 0], quick: [0, 0], crack: [0, 0], strip: 0 };
  const targetsOf = {}, branch = new Set(), alias = {}, given = {};
  let again = 1;

  for (const { mark, t } of steps) {
    let known = false;
    const bare = /に応じて順番に/.test(t) ? t : t.replace(/[（(](?![^）)]*状態の?[）)])[^）)]*[）)]/g, m => (/努力|感謝|笑顔/.test(m) && m.length < 6 ? m : '')); // かっこの注記を外す
    const ends = [...bare.matchAll(CUT)].map(m => m.index + m[0].length);
    const cut = ends.length ? ends[ends.length - 1] : 0;
    const cond = bare.slice(0, cut), main = bare.slice(cut);
    const conditional = !!cond;
    const ref = (main.match(/[①-⑮]/) || t.match(/[①-⑮]/) || [])[0];
    const refs = [...new Set((main.match(/[①-⑮]/g) || []))];

    // 「③か④のどちらかを適用」は、両方を半分ずつ数える
    if (/どちらかを適[用応]|か[①-⑮]の効果を適用/.test(t)) { for (const k of t.match(/[①-⑮]/g).slice(-2)) branch.add(k); continue; }
    const half = branch.has(mark) ? 0.5 : 1;
    const each = (cond + main).match(/^(?:[①-⑮]と)*([①-⑮])の各アピール後、/)?.[1]; // 「①の各アピール後」は、①のアピールの数だけ起こる

    // 攻撃
    const pct = main.match(new RegExp(`${N}%のアピール`));
    const rel = main.match(new RegExp(`(?:行った(?:合計|直前の)?アピール|合計アピール)の?${N}%分のアピール`));
    const only = /アピールを行[うい]/.test(main) && !pct && !rel;
    const relFix = main.match(new RegExp(`合計アピールの?${N}%分?を固定値`));
    if (/アピールを行[うい]/.test(main)) {
      const people = grab(/ライバル(\d+)名に?/, main) || (/状態(?:では?ない)?の(?:ライバル|メンバー)に/.test(main) ? 3 : 1);
      const from = each && hit[each]; // ①の各アピール後に行うアピール
      const vary = /をアピール回数として/.test(main); // 回数が、会心や解除の回数で決まる。0回のこともあるので、条件つきと同じに数える
      const src = vary && hit[(main.match(/[①-⑮]/) || t.match(/[①-⑮]/) || [])[0]];
      const times = vary ? grab(/最大で?(\d+)回/, t) || Math.min(8, Math.max(0, grab(/「(\d)-/, t) - 1) || (src ? src.people * src.times : 1)) : (grab(/に(\d+)回/, main) || 1) * (from ? from.people * from.times : 1);
      const few = x => (/人数が少ないほど/.test(t) && Math.min(people, FRONT) > 3 ? x.replace(/[~〜]\d+(?:\.\d+)?%/g, '%') : x);
      const own = few(main.replace(pct ? pct[0] : '', ''));
      const f = only || pct ? fixedOf(own, u, t) : 0;
      const a = { m: pct ? range(few(pct[1] + '%').replace('%', '')) : 0, f: f + (relFix ? grab(new RegExp(`自身の最大アピールの?${N}%まで`), t) : 0), people: Math.min(FRONT, people), times, mul: 1, fmul: 1, add: 0, extra: only || pct ? fixedTop(own, u, t, turnCap) - f : 0, extraMul: 1, more: 0, redo: 1, redoMul: 1, step: 0, relMul: 1, relTop: 0, low: 0, dots: [], follow: from, cond: conditional || vary, half, rel: rel ? range(rel[1]) / 100 : 0, cut: cutOf(t.slice(cond ? t.indexOf('場合、') + 3 : 0)).one, cutMore: 0 };
      { const c = cutOf(t.slice(cond ? t.indexOf('場合、') + 3 : 0)); a.cutMore = c.top - c.one; }
      // 「回数×600%の倍率を上乗せした」
      const plus = main.match(new RegExp(`×${N}%の倍率を上乗せ`));
      if (plus) a.add = grab(/上乗せは最大(\d+)%/, t) || range(plus[1]) * MANY;
      // ランダムな相手に何回も当てる時、当たる人数の見込み
      const same = /最大アピールが最も|割合が最も低い|ディフェンスが最も|対象を変更せず/.test(t) && !/選び直す/.test(t);
      a.distinct = same ? a.people : FRONT * (1 - (1 - a.people / FRONT) ** Math.min(times, 12));
      hit[mark] = a; targetsOf[mark] = a.people; known = true;
    }
    if (/自身の[^「]*会心|必ず会心|会心アピールになる/.test(main) && !/倍率が[^、]*になる$/.test(main)) { const c = critOf(main + (t.match(/[（(][^）)]*会心[^）)]*[）)]/) || [''])[0]); const k = conditional ? 0.5 : 1; r.rate += k * c.rate; r.bonus += k * c.bonus; known = true; }
    // 攻撃を強める条件
    if (ref && (hit[ref] || refs.some(k => hit[k] || alias[k])) && !hit[mark]) {
      for (const k of refs.length ? refs : [ref]) {
        const a = hit[k] || alias[k]; if (!a) continue;
        const viaAlias = !hit[k];
        let m;
        if ((m = main.match(new RegExp(`参照割合[がを](?:${N}倍|\\+${N}%)`)))) { if (m[1]) a.relMul *= range(m[1]); else a.relTop = grab(/最大で?(\d+)%/, t) / 100; known = true; }
        else if (/倍率が自身が受けている.*×1倍/.test(main)) { a.step = Math.max(a.step, grab(/最大(\d+)倍/, t)); known = true; }
        else if (/アピール対象の最大アピールの\d+%分、自身のアピール力を上昇/.test(main)) { a.mul *= 1 + grab(new RegExp(`最大アピールの${N}%分`), main) / 100; known = true; } // 相手の最大アピールは自分と同じとみなす
        else if (/アピール倍率が半分になる/.test(main)) { a.low = grab(new RegExp(`最低倍率は${N}%`), t) || 1; known = true; }
        else if (/(?:度に?、)$/.test(cond) && (m = main.match(new RegExp(`倍率(と固定値倍率)?が${N}倍`)))) { // そのたびに2倍: 回を追うごとに増える
          a.grow = { by: range(m[2]), fixed: !!m[1], first: /各アピール後/.test(t) ? 0 : 1, cap: num((t.match(/(?:最大は?|上限値は)(\d{3,5})%/) || [])[1] || 'NaN') || Infinity, only: /上乗せ倍率は変化しない/.test(t) }; known = true;
        } else if (/再度/.test(main) && (m = main.match(new RegExp(`倍率(?:と固定値倍率)?[がを]${N}倍`)))) { a.redoMul *= range(m[1]); known = true; }
        else if ((m = main.match(new RegExp(`(?:アピール|[①-⑮]の)倍率(と(?:固定値倍率|固定値|上乗せ倍率))?(?:と固定値の上限値?)?[がを]${N}倍`)))) {
          if (!a.rel && likely(cond)) { const x = range(m[2]); a.m *= x; if (m[1] || !a.m) { a.f *= x; a.extra *= x; a.cut *= x; a.cutMore *= x; } } // いつもそろう条件は、条件なしの値にも入れる
          else if (a.rel) a.relMul *= range(m[2]); else { a.mul *= range(m[2]); if (m[1] || !a.m) a.fmul *= range(m[2]); } known = true;
          const caps = [...t.matchAll(/(?:最大は?|まで|倍率)(\d{3,5})%/g)].map(x => num(x[1])); if (caps.length && a.m) a.cap = Math.max(a.cap || 0, ...caps);
        } else if ((m = main.match(new RegExp(`固定値倍率[がを]${N}倍`)))) { if (viaAlias) a.extraMul *= range(m[1]); else a.fmul *= range(m[1]); known = true; }
        if (/倍率に.*上乗せ/.test(main)) { a.add += MANY * grab(new RegExp(`${N}%(?:の倍率を|をアピール倍率に)上乗せ`), main); known = true; }
        else if (/アピール倍率が上昇/.test(main) && /×/.test(main)) { a.add += grab(/最大で?(\d+)%/, t) || MANY * grab(new RegExp(`×${N}%`), main); known = true; }
        else if (/固定値(?:に|として)加算/.test(main)) { a.extra += Math.max(0, (capOf(t, u) || MANY * u.stat + a.f) - a.f); known = true; }
        else if (/合計アピールの?\d+%分?を固定値/.test(main)) { const k = a.times * grab(new RegExp(`合計アピールの?${N}%`), main) / 100; if (/再度/.test(main)) a.redoMul *= 1 + k; else again += k; known = true; } // くり返しの時だけ、合計の10%などが毎回乗る
        else if (/上乗せ(?:する|し)/.test(main)) { a.extra += fixedTop(main, u, t, turnCap); a.cutMore += cutOf(t).top; known = true; }
        if (/アピール回数/.test(main)) { a.more += grab(/最大で?(\d+)回/, t) || grab(/(\d+)回増加/, main) || 1; known = true; }
        if (new RegExp(`${k}(?:と[①-⑮])?の(?:各)?(?:アピール)?対象(?:人数)?[がを].*名増加`).test(main) && hit[k]) { a.people0 ??= a.people; a.people = Math.min(FRONT, a.people + (grab(/最大で?(\d+)名/, t) || grab(/(\d+)名増加/, main) || 1)); known = true; }
      }
    }
    if (ref && !hit[mark] && !alias[mark]) { const a = hit[ref] || alias[ref]; if (a) alias[mark] = a; }
    if (/再度|を再実行する/.test(main)) {
      const n = grab(/再実行は最大で?(\d+)回/, t) || 1;
      if (/からスキルを実行/.test(main)) again += n;
      else for (const k of refs) { if (hit[k]) { hit[k].redo += n; /* チャレンジの相手はHPが多く、1回では倒れにくいので、毎回起きるとみなす */ if (FRONT === FEW && /リタイアしなかった場合/.test(cond)) hit[k].sure = (hit[k].sure || 0) + n; } }
      known = true;
    }

    // だれに効くか（直前に出てくる相手）
    const who = at => {
      let last = null;
      for (const m of main.matchAll(/味方(\d+)名|ライバル(\d+)名|味方(?=の|を|に)|ライバル(?=を|の|に)|(?:アピール|効果)対象|自身(?=を|の残り?HP|のHP|のアピール力の|に|と)/g)) {
        if (m.index >= at) break;
        last = m;
      }
      if (!last) return ref && hit[ref] ? { side: 'rival', n: targetsOf[ref] } : { side: 'self', n: 1 };
      if (last[1]) return { side: 'ally', n: num(last[1]) };
      if (last[2]) return { side: 'rival', n: Math.min(FRONT, num(last[2])) };
      if (last[0] === '味方') return { side: 'ally', n: /人数とし[てた]|人数」を効果人数|させた数だけ/.test(t) ? (grab(/最大(?:人数は)?(\d+)[名人]/, t) || MANY * 2) / 2 : 1 }; // 人数が回数で決まる時は、最大の半分
      if (last[0] === 'ライバル') return { side: 'rival', n: 1 };
      if (/対象/.test(last[0])) { const p = sides[ref] || { side: 'rival', n: targetsOf[ref] || 1 }; return p.side === 'rival' ? spread(p, hit[ref] || hit[mark]) : p; }
      return { side: 'self', n: 1 };
    };
    // ランダムに何回も当てるアピールに付く効果は、当たる見込みの人数に付く
    const spread = (p, a) => (a && p.n === a.people && !a.rel ? { ...p, n: Math.max(p.n, a.distinct) } : p);
    // 「③か④のどちらか」で半分にした効果は、その条件の文でもう一度半分にしない
    const w = half < 1 ? half : conditional && !likely(cond) ? 0.5 : 1;
    const repeat = each && hit[each] ? hit[each].people * hit[each].times : sides[ref]?.repeat || 1;
    // 状態を付ける
    for (const m of main.matchAll(/(\d+)ターンの?間?、?([^「、]*(?:、[^「、]*)?上昇量を持つ)?((?:「[^」]+」(?:状態)?と?、?)+)(?:(?:状態)?に(?:する|し)|(?<=と)(?=\d+ターン))/g)) {
      const names = [...m[3].matchAll(/「([^」]+)」/g)].map(x => x[1]);
      let p = who(m.index);
      if (p.side === 'rival' && hit[mark]) p = spread(p, hit[mark]);
      if (p.side === 'ally' && repeat > 1) p = { ...p, n: Math.min(6, p.n * repeat) };
      // 「最大アピールの合計30%分の上昇量を持つ熱中」は、その分だけアピール力が上がるのと同じ
      const gain = m[2] ? grab(new RegExp(`${N}%`), m[2]) * (/合計/.test(m[2]) && ref && hit[ref] ? hit[ref].people : 1) : 0;
      const prob = (grab(/(\d+)%の確率で$/, main.slice(0, m.index)) || 100) / 100;
      for (const name of names) {
        const s = gain ? { ...ONE, up: gain, root: true } : states[name] || ONE;
        if (p.side === 'ally') { const v = w * num(m[1]) * buffValue(s); r.buff += v * p.n; r.back[0] += w * Math.min(num(m[1]), 3) / 3 * backOf(s) * p.n; r.back[1] += w * Math.min(num(m[1]), 2) / 3 * backOf(s) * p.n; inTwo(num(m[1])).forEach((x, i) => { r.quick[i] += w * x * backOf(s) * p.n; }); (given[mark] ||= []).push(['buff', v, p.n, num(m[1])]); r.tags.add('味方を強化'); }
        else if (p.side === 'rival') { const v = w * num(m[1]) * prob * debuffValue(s), a = hit[mark] || hit[ref]; r.disrupt += v * p.n; r.torn[0] += w * Math.min(num(m[1]), 3) / 3 * prob * tornOf(s) * p.n; r.torn[1] += w * Math.min(num(m[1]), 2) / 3 * prob * tornOf(s) * p.n; inTwo(num(m[1])).forEach((x, i) => { r.crack[i] += w * x * prob * tornOf(s) * p.n; }); (given[mark] ||= []).push(['disrupt', v, p.n, num(m[1])]); if (s.dot && a && !a.rel) a.dots.push({ n: p.n, rate: s.dot * num(m[1]) * prob, cond: conditional }); r.leak += w * Math.min(p.n, FEW) * num(m[1]) * prob * s.leak / 2; if (s.noHeal) r.hush += w * Math.min(p.n, FEW) * num(m[1]) * prob; r.tags.add(s.stop ? '行動を止める' : s.noHeal ? '回復を止める' : '相手を弱める'); }
        if (p.side === 'self' || /自身と/.test(main.slice(0, m.index))) r.self.push({ name, turns: num(m[1]), w: w * 0.5, s });
      }
      sides[mark] = p; known = true;
    }
    // 「1回目:空腹、2回目:嫉妬…」のように、回数で変わる状態
    if (/回数に応じた/.test(t) && /1回目[:：]/.test(t)) {
      const rival = /対象を[^（(]*状態にする/.test(main), base = grab(/(\d+)ターン/, main);
      for (const m of t.matchAll(/(\d)回目[:：]([^、）)※]+)/g)) {
        const own = m[2].match(/(\d+)ターンの間「([^」]+)」/), s = states[own ? own[2] : m[2].trim()] || ONE, turns = own ? num(own[1]) : base;
        if (rival) { r.disrupt += turns * debuffValue(s); r.leak += turns * s.leak / 2; if (s.noHeal) r.hush += turns / num(m[1]); r.tags.add(s.stop ? '行動を止める' : s.noHeal ? '回復を止める' : '相手を弱める'); }
        else r.self.push({ name: own ? own[2] : m[2].trim(), turns, w: 0.5 / num(m[1]), s });
      }
      known = true;
    }
    if (/自身を「[^」]+」状態にする$/.test(main)) { const name = main.match(/自身を「([^」]+)」/)[1]; r.self.push({ name, turns: 6, w, s: states[name] || ONE }); known = true; } // ターン数が書いていない状態は、続くとみなす
    // 効果の対象が増える
    if (given[ref] && !hit[ref] && !hit[mark]) { const m = main.match(/対象(?:人数)?[がを](\d+)名増加/); if (m) { for (const [k, v] of given[ref]) r[k] += 0.5 * (grab(/最大で?(\d+)名/, t) || num(m[1])) * v; known = true; } }
    // 条件で強くなる分（回復倍率、ターン数、解除の数、くり返し）。条件つきなので半分
    if (given[ref] && !hit[mark]) {
      const more = grab(new RegExp(`回復倍率[がを]${N}倍`), main) - 1, turns = grab(/ターン数を\+(\d+)/, main);
      const redo = /再度/.test(main) && !hit[ref] ? grab(/再実行は最大で?(\d+)回/, t) || 1 : 0;
      for (const [k, v, n, long] of given[ref]) {
        if (more > 0 && k === 'heal') r[k] += 0.5 * more * v * n;
        if (turns && long && k !== 'heal') r[k] += 0.5 * turns / long * v * n;
        r[k] += 0.5 * redo * v * n;
      }
    }
    if (hit[ref] && !hit[mark]) { const m = main.match(/(?<!デ)バフ・アゲ効果の?解除数[がを](\d+)つ(?:増加|追加)/); if (m) { const a = hit[ref]; r.disrupt += 0.5 * num(m[1]) * a.people * Math.min(a.times, 5); known = true; } }
    // 回復
    for (const m of main.matchAll(new RegExp(`(?:HPを|(?=(?:自身の(?:HP上限|アピール力)|[①-⑮]の合計アピール)の?[\\d.]+%分?回復))(?:(\\d+)回、)?([^、]*?)(?:${N}%分?|残りSP×\\d+分)回復`, 'g'))) {
      const p = who(m.index || 1);
      // 各アピール後の回復は回数ぶん。「直前のアピールの30%」は、合計の30%と同じなので1回ぶん
      const size = m[3] ? range(m[3]) * (num(m[1]) || grab(/味方に(\d+)回/, main) || 1) * (/直前|合計/.test(m[2]) ? 1 : repeat) : 30;
      if (p.side === 'ally') { const v = w * 3 * clamp(size / 50, 0.5, 2); r.heal += v * p.n; r.mend = true; (given[mark] ||= []).push(['heal', v, p.n]); r.tags.add('味方を回復'); }
      else r.tags.add('自分を回復');
      if (p.side !== 'ally') { if (m[3] && /自身のHP上限の?$/.test(m[2])) r.healPct = (r.healPct || 0) + w * size; else r.selfHeal = (r.selfHeal || 0) + w * clamp(size / 50, 0.5, 2); }
      sides[mark] ||= { ...p, repeat }; known = true;
    }
    // 解除
    for (const m of main.matchAll(/デバフ・サゲ効果(?:状態)?を(?:(\d+)つ|全て|すべて)?(?:全て)?解除/g)) {
      const p = who(m.index);
      if (p.side === 'ally') { r.heal += w * Math.min(6, p.n * repeat) * (m[1] ? num(m[1]) : 2); r.tags.add('不調を解除'); }
      sides[mark] ||= p; known = true;
    }
    for (const m of main.matchAll(/バフ・アゲ効果(?:状態)?を(?:(\d+)つ|全て|すべて|リタイアした人数分)?(?:全て)?解除/g)) {
      if (/デバフ・サゲ効果と?$/.test(main.slice(0, m.index))) continue;
      const a = hit[mark] || hit[ref];
      const n = a ? a.people * (/各アピール/.test(t) || a === hit[mark] ? Math.min(a.times, 5) : 1) : who(m.index).n;
      const many = /を回数として/.test(main) ? (grab(/最大で?(\d+)回/, t) || MANY * 2) / 2 : 1; // 回数が決まっていない時は、最大の半分
      const off = w * n * many * (m[1] ? num(m[1]) : /人数分/.test(m[0]) ? 1 : 3); r.disrupt += off; r.strip += off; r.tags.add('強化を消す'); sides[mark] ||= { side: 'rival', n: a ? a.people : n }; known = true;
    }
    if (/特殊状態1つを1ターン減少/.test(main)) { r.disrupt += w * (who(main.indexOf('特殊状態1つ')).n || 1) / 3; r.tags.add('強化を消す'); known = true; } // 1つ消すのを、3ターンぶんとみなす
    if (!sides[mark]) { const m = main.match(/味方(\d+)名/); sides[mark] = m ? { side: 'ally', n: num(m[1]) } : hit[mark] ? { side: 'rival', n: hit[mark].people } : ref ? sides[ref] : undefined; }
    // スキルの間の自分の命中（プロデュースだけで使う）。条件つきは半分
    { const m = main.match(/自身の命中率を\+?(\d+)%|命中率の増加上限は\+?(\d+)%/) || t.match(/命中率の増加上限は\+?(\d+)%/); if (m && /自身の命中率/.test(main)) r.aim += num(m[1] || m[2] || 0) * (m[1] && !/場合/.test(main) ? 1 : 0.5); }
    // 数えないと決めている物（会心、命中、耐性、反射、状態の強まり、自分の状態を消す）
    if (!known && /(?:会心|命中|回避|耐性|貫通|リフレクト|HP吸収)|効果倍率|増加倍率|回復倍率|低下倍率|状態に変更|解除数|ターン数|確率|対象[がを].*増加|対象を.*に変更する|固定値の上限|リセットされる|種類数-2|残りのアピールは.*倍率になる|無視|SP|自身の「[^」]+」状態を解除|状態を「[^」]+」状態にする|-\d+%する/.test(main)) known = true;
    if (!known) { r.unknown++; (r.unknownText ||= []).push(t); }
  }

  const list = Object.values(hit);
  let plainSum = 0, fullSum = 0;
  const wide = { plain: 0, full: 0 }, focus = { plain: 0, full: 0 }, cut = { plain: 0, full: 0 };
  const dot = { plain: 0, full: 0 };
  for (const a of list) {
    const base = a.people0 ?? a.people;
    const count = a.times + a.more, redo = Math.min(1 + (a.redo - 1) * a.redoMul, 6) * (a.follow ? Math.min(a.follow.redo, 6) : 1);
    // そのたびに2倍になる時の、平均の倍率
    const grown = cap => { let t = 0; for (let k = 0; k < count; k++) t += Math.min(a.grow.by ** (k + a.grow.first), cap); return t / count; };
    const g = a.grow && a.m ? grown(Math.max(1, a.grow.cap / a.m)) : 1;
    const mul = Math.min(a.mul * Math.max(a.step, 1), 20), fmul = Math.min(a.fmul * Math.max(a.step, 1), 20) * (a.grow?.fixed ? g : 1);
    // 当てるたびに半分になる時は、条件なしの値だけ下げる
    let m0 = a.m; if (a.low) { m0 = 0; for (let k = 0; k < a.times; k++) m0 += Math.max(a.m / 2 ** k, a.low); m0 /= a.times; }
    // 「上乗せ倍率は変化しない」なら、回数で増える上乗せは2倍にしない
    const one0 = m0 + a.f, one1 = (a.grow?.only ? Math.min(a.m * mul, a.cap || Infinity) * g + a.add * mul : Math.min((a.m + a.add) * mul, a.cap || Infinity) * g) + (a.f + a.extra * a.extraMul) * fmul;
    const rel1 = Math.max(a.rel * a.relMul, a.relTop);
    const plain = a.rel ? a.rel * plainSum * base * a.times : one0 * base * a.times * (1 + Math.min(a.sure || 0, 5));
    const full = a.rel ? rel1 * fullSum * a.people * count * redo : one1 * a.people * count * redo;
    if (!a.cond) plainSum += plain * a.half;
    fullSum += full * a.half;
    const to = Math.max(a.people, a.follow?.people || 0) >= 3 ? wide : focus;
    if (!a.cond) to.plain += plain * a.half;
    to.full += full * a.half;
    for (const d of a.dots) {
      const d0 = d.cond || a.cond ? 0 : one0 * d.n * d.rate, d1 = one1 * d.n * d.rate;
      dot.plain += d0; dot.full += d1; to.plain += d0; to.full += d1;
    }
    const few = Math.min(a.people, FEW);
    const c0 = a.rel ? a.rel * cut.plain * a.times : a.cut * Math.min(base, FEW) * a.times;
    const c1 = a.rel ? rel1 * cut.full * count : (a.cut + a.cutMore * a.extraMul) * Math.min(a.fmul, 20) * few * count * Math.min(a.redo, 6);
    if (!a.cond) cut.plain += c0 * a.half;
    cut.full += c1 * a.half;
    r.hits += a.times;
    if (!a.cond) r.shots += base * a.times;
    r.targets = Math.max(r.targets, a.people);
  }
  plainSum += dot.plain; fullSum += dot.full;
  { const k = Math.min(again, 3); wide.full *= k; focus.full *= k; cut.full *= k; }
  cut.plain += r.leak; cut.full += r.leak;
  r.wide = wide; r.focus = focus; r.cut = cut;
  r.reach = Math.max(0, ...list.map(a => a.people0 ?? a.people)); // 条件で増える前の、当たる人数
  r.shift = list.some(a => a.rel || (a.people0 && a.people0 !== a.people)) || new Set(list.map(a => a.people)).size > 1; // 当たる相手や人数が、途中で変わる
  if (cut.full) r.tags.add('相手のHPを割合で削る');
  r.plain = plainSum; r.full = Math.max(fullSum * Math.min(again, 3), plainSum);
  if (r.hits) r.tags.add(r.targets >= 4 ? '大人数へ' : r.targets === 1 ? '1人に集中' : '数人へ');
  return r;
}
let sides = {};

/** 始まりの1〜2ターンで、条件がどれくらいそろうか（0〜1）。アピールが伸びる条件の文から、そろいやすい物は高く、あとからの物は低くする */
/** プロデュースは相手が弱く、倒せるのがふつうなので、「相手がリタイアした場合」は8割そろうとみなす（weak）。ほかの条件は同じ */
const FELL = 0.8;
export function readyAt(text, weak = false) {
  const all = [...text.split('※')[0].matchAll(/([^、。[\]\n]*?)の?場合、[^[\n]{0,40}?(?:倍|再度|上乗せ)/g)].map(m => m[1]).map(t =>
    weak && /リタイアした/.test(t) ? FELL
      : /残りHP割合が\d+%(?:未満|以下)|人数が\d+名以下|メンバーが居ない|回以上発動した|リタイア/.test(t) ? 0.1
      : /残りHP割合が(?:\d+%以上|.*残りHP割合以上)|人数が\d+名以上|バフ・アゲ効果状態ではない/.test(t) ? 0.9 : 0.5);
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0.5;
}

/** お見立て会で足す2つの力。
 *  strike: 攻撃してきた相手を止める（転倒）、回復を止める（嫉妬）、相手のアピールを自分に集める（魅了など）。自分に付いている間の長さ（6ターンまで）で数える
 *  cover: 味方に付ける、受けるアピールを減らす・返す・無効にする強化。人数と長さで数える。スキルの中の物は、スキルが2つあるので半分 */
function guardOf(card) {
  const passive = card.passive.flatMap(p => p.effect), texts = [...card.skills.map(s => s.text), ...passive], about = {}, given = [];
  for (const t of texts) for (const p of t.split('※').slice(1)) { const m = p.match(/^([^:：\n]{1,24})[:：]([\s\S]*)$/); if (m) about[m[1].trim()] = m[2]; }
  const scan = (t, w) => {
    const count = {}; // 番号 → その効果の味方の人数
    for (const step of t.split('※')[t.startsWith('※') ? 1 : 0].split(/(?=\[[①-⑮]\])/)) {
      const mark = step.match(/^\[([①-⑮])\]/)?.[1];
      for (const m of step.matchAll(/(\d+)ターンの間((?:「[^」]+」(?:状態)?と?)+)/g)) {
        const before = step.slice(0, m.index), to = [...before.matchAll(/味方(\d)名|ライバル|([①-⑮])の(?:各)?(?:効果|アピール)?対象|自身(?=を|と)/g)].pop();
        if (!to) continue;
        const ally = to[1] ? num(to[1]) : to[2] ? count[to[2]] || 0 : 0;
        if (to[0] === 'ライバル' || (to[2] && !ally)) continue;
        const self = to[0] === '自身' || /自身と(?:自身以外の)?[^、]*味方\d名[^、]*$/.test(before);
        for (const x of m[2].matchAll(/「([^」]+)」/g)) given.push({ self, ally, share: Math.min(num(m[1]), 6) / 6 * w, d: about[x[1]] || '' });
      }
      const n = step.match(/味方(\d)名/), same = step.match(/([①-⑮])の効果対象/);
      if (mark && n) count[mark] = num(n[1]); else if (mark && same && count[same[1]]) count[mark] = count[same[1]];
    }
  };
  for (const s of card.skills) scan(s.text, 0.5);
  for (const e of passive) if (!/^※(?!アドバンス)/.test(e)) scan(e, /ライブ開始時/.test(e) ? 1 : 0.5);
  const pct = (re, d) => { const m = d.match(re); return m ? num(m[1]) : 0; };
  let strike = 0, cover = 0;
  for (const { self, ally, share, d } of given) {
    if (self) {
      if (/アピールされた場合/.test(d) && /転倒|行動ができなく/.test(d)) strike += 2 * pct(/(\d+)%の確率/, d) / 100 * share;
      if (/(?:された場合|受けた際)/.test(d) && /嫉妬/.test(d)) strike += (pct(/(\d+)%の確率/, d) || 100) / 100 * share;
      if (/集中させる/.test(d)) strike += share;
    }
    if (ally) cover += ally * share * (pct(/受けるアピール[がを](\d+)%(?:低下|減少)/, d) / 50 + pct(/リフレクト[をが]?\+?(\d+)%/, d.replace(/リフレクト耐性[^、]*/g, '')) / 70 + (/無効化/.test(d) ? 1 : 0) + pct(/ディフェンスが(\d+)%上昇/, d) / 200);
  }
  return { strike, cover };
}

export function scoreCard(card, u = UNITS, front = 6) {
  FRONT = front;
  try { return countCard(card, u); } finally { FRONT = 6; }
}
function countCard(card, u) {
  const passive = card.passive.flatMap(p => p.effect);
  const ptext = passive.join('\n');
  const pstates = readStates(ptext);
  OWN_BAD = ownBad([...card.skills.map(s => s.text), ...passive.filter(e => /^※アドバンススキル/.test(e))], pstates);
  // デバフを付けるカードの、サゲ効果耐性貫通（耐性のある相手にも通る力）。パッシブと、スキル中の上がり幅のいちばん大きい物
  const pierce = !OWN_BAD.size ? 0 : passive.reduce((a, e) => a + grab(new RegExp(`^(?:デバフ・)?(?:サゲ効果|デバフ)耐性貫通を?\\+${N}%`), e), 0)
    + Math.max(0, ...card.skills.map(s => grab(new RegExp(`自身の(?:デバフ・)?サゲ効果耐性貫通を?\\+${N}%`), s.text)));
  const turnCap = grab(/ターン数の上限は(\d+)ターン/, ptext);
  const skills = card.skills.map(s => { sides = {}; return Object.assign(readSkill(s.text, { ...pstates, ...readStates(s.text) }, u, turnCap), { text: s.text }); });
  const inner = (re, e) => { sides = {}; return readSkill(e.replace(re, ''), pstates, u, turnCap); };
  // アンコールスキルは、アンコールの時だけなので4分の1で数える
  const encore = passive.filter(e => /^※?アンコールスキル[:：]/.test(e)).map(e => ({ ...inner(/^※?[^:：]+[:：]/, e), part: 0.25 }));
  // アドバンススキルは、条件のターンの間、行動のたびに出る。最初の10ターンのうち何ターン出るかを掛ける
  const window = passive.reduce((v, e) => {
    if (!/^※発動条件/.test(e)) return v;
    const from = grab(/(\d+)ターン目から/, e) || 1, to = grab(/(\d+)ターン目まで/, e) || 10;
    return clamp((Math.min(to, 10) - from + 1) / 10, 0.1, 1);
  }, 1);
  const advance = passive.filter(e => /^※アドバンススキル/.test(e)).map(e => ({ ...inner(/^※[^:：]+[:：]/, e), part: window }));
  const extra = [...advance, ...encore];

  const appeal = passive.reduce((a, e) => a + grab(new RegExp(`^アピール力を${N}%アップ`), e), 0);
  const hp = passive.reduce((a, e) => a + grab(new RegExp(`^HP上限を${N}%アップ`), e), 0);
  const auto = passive.reduce((a, e) => a + grab(new RegExp(`^自動HP回復を?\\+${N}%`), e), 0);
  const drain = passive.reduce((a, e) => a + grab(new RegExp(`^HP吸収を?\\+${N}%`), e), 0);
  const firm = passive.reduce((a, e) => a + grab(new RegExp(`^ディフェンスを${N}%アップ`), e), 0);
  const revive = passive.reduce((a, e) => { const m = e.match(/(\d+)度だけ.*リタイアした時.*?(\d+)%分回復/); return a + (m ? num(m[1]) * num(m[2]) : 0); }, 0);

  const self = [];
  for (const e of passive) for (const m of e.matchAll(/(?:^|、)自身を(\d+)ターンの間((?:「[^」]+」(?:状態)?と?)+)/g)) {
    if (/^※/.test(e)) continue;
    for (const x of m[2].matchAll(/「([^」]+)」/g)) self.push({ name: x[1], turns: num(m[1]), w: /ライブ開始時/.test(e) || /^自身を/.test(e) ? 1 : 0.5, s: pstates[x[1]] || ONE });
  }
  // 「自身のアピールのたびにターン数を+1」する状態は、始めのターン数と上限（6ターンまでで見る）の真ん中だけ続くとみなす
  // ただし、1回の行動で何人にも（何回も）当てるカードは、1ターンで減る分より多くのびるので、上限まで続くとみなす。
  // のびる見込み: 当てる数 × 条件に合う見込み（能力値が相手以上は半分、会心は4分の1） × のびるターン数
  const shots = skills.reduce((a, s) => a + s.shots, 0) / skills.length;
  for (const x of self) {
    const e = passive.find(e => !/^※/.test(e) && new RegExp(`自身の「?${x.name}」?(?:状態)?のターン数を\\+`).test(e)); if (!e) continue;
    const most = Math.min(6, grab(/上限は(\d+)ターン/, e) || 6), own = /自身の各アピール/.test(e);
    const grows = own ? shots * (/会心アピールの場合/.test(e) ? 0.25 : 0.5) * (grab(/ターン数を\+(\d+)/, e) || 1) : 0;
    x.turns = Math.max(x.turns, grows >= 1 ? most : (Math.min(x.turns, 6) + most) / 2);
  }
  // スキルの中で自分に付ける状態は、スキルが2つあるので半分（readSkill で半分にしてある）。アドバンスは行動のたびに付け直すので、切れずに続く
  const extraSelf = [...advance.flatMap(x => x.self.map(s => ({ ...s, turns: 6, w: Math.min(1, s.w * 2) * window }))), ...encore.flatMap(x => x.self.map(s => ({ ...s, w: s.w * 0.5 })))];
  const all = [...self, ...skills.flatMap(s => s.self), ...extraSelf];
  // 同じ名前の状態は重ならないので、合わせて「ずっと付いている」までで止める
  const left = {};
  for (const x of all) { const s = Math.min(x.w * Math.min(x.turns, 6) / 6, left[x.name] ?? 1); left[x.name] = (left[x.name] ?? 1) - s; x.share = s; }
  const share = x => x.share;
  const sum = f => all.reduce((a, x) => a + f(x.s) * share(x), 0);

  const up = appeal + sum(s => s.up);
  const mid = s => (s.plain ? Math.sqrt(s.plain * s.full) : s.full / 2);
  // 会心でふえる分
  const rate0 = sum(s => s.crit.rate), bonus0 = passive.reduce((a, e) => a + (/^会心アピールを?\+/.test(e) ? critOf(e).bonus : 0), 0) + sum(s => s.crit.bonus);
  const crit = s => 1 + Math.min(100, s.rate + rate0) / 100 * (s.bonus + bonus0) / 100;
  const attack = (skills.reduce((a, s) => a + mid(s) * crit(s), 0) / skills.length + extra.reduce((a, s) => a + mid(s) * s.part, 0)) * (1 + up / 100);

  const part = k => (skills.reduce((a, s) => a + mid(s[k]) * crit(s), 0) / skills.length + extra.reduce((a, s) => a + mid(s[k]) * s.part, 0)) * (1 + up / 100);
  // 割合で削る分は、自分のアピール力が上がっても増えないので、そのまま数える
  const cut = skills.reduce((a, s) => a + mid(s.cut), 0) / skills.length + extra.reduce((a, s) => a + mid(s.cut) * s.part, 0);
  const keep = all.reduce((a, x) => a * (1 - Math.min(0.9, x.s.cut / 100 + (x.s.def / (100 + x.s.def)) / 2 + x.s.dodge / 200) * share(x)), 1 - firm / (100 + firm) / 2);
  const guard = all.reduce((a, x) => a + x.s.guard * 30 * x.w, 0);
  const heal = (auto + sum(s => s.heal)) * 4 + drain * 2 + skills.reduce((a, s) => a + (s.selfHeal || 0) * 15, 0) / 2 + extra.reduce((a, s) => a + (s.selfHeal || 0) * 15 * s.part, 0) + 4 * (skills.reduce((a, s) => a + (s.healPct || 0), 0) / skills.length + extra.reduce((a, s) => a + (s.healPct || 0) * s.part, 0));
  const defense = (100 + hp) * (1 + (revive + guard + heal) / 100) / Math.max(keep, 0.15);

  // 始まりの1〜2ターンの大きさ（キミプロライブ用）。条件のそろいやすさで、条件なしの値と全部そろった値の間をとる。1〜2人へのアピールは、ほかの相手に吸われることがあるので半分
  const at = (s, x, weak) => { const k = readyAt(s.text, weak); return x.plain ? x.plain ** (1 - k) * x.full ** k : x.full * k; };
  const early = s => at(s, s.wide) + at(s, s.focus) / 2, earlyAll = s => at(s, s.wide, true) + at(s, s.focus, true);
  const first = (f) => skills.reduce((a, s, i) => a + f(s) * (FIRST[i] ?? 0), 0), own = s => s.self.reduce((a, x) => ({ up: a.up + Math.min(1, x.w * 2) * x.s.up, rate: a.rate + Math.min(1, x.w * 2) * (x.s.crit?.rate || 0), bonus: a.bonus + Math.min(1, x.w * 2) * (x.s.crit?.bonus || 0) }), { up: 0, rate: 0, bonus: 0 });
  // アドバンススキルは行動のたびに出るので、そこで自分に付ける強化は、スキル1と2のどちらの時にも付いている（loud がもう1つのスキルの分を半分足すので、合わせて1回分になるように割る）
  const each = { up: 0, rate: 0, bonus: 0 };
  for (const a of advance) for (const x of a.self) { const k = Math.min(1, x.w * 2) * window / 1.5; each.up += k * x.s.up; each.rate += k * (x.s.crit?.rate || 0); each.bonus += k * (x.s.crit?.bonus || 0); }
  const mine = skills.map(own).map(m => ({ up: m.up + each.up, rate: m.rate + each.rate, bonus: m.bonus + each.bonus })), base = self.reduce((a, x) => a + x.s.up * share(x), 0), cr0 = self.reduce((a, x) => a + (x.s.crit?.rate || 0) * share(x), 0);
  const bonusP = passive.reduce((a, e) => a + (/^会心アピールを?\+/.test(e) ? critOf(e).bonus : 0), 0) + self.reduce((a, x) => a + (x.s.crit?.bonus || 0) * share(x), 0);
  /** そのスキルの前に自分へ付けた強化を入れた倍率。もう1つのスキルで付けた分は、半分だけ続いているとみなす */
  const loud = s => { const i = skills.indexOf(s), o = mine[1 - i] || { up: 0, rate: 0, bonus: 0 }, m = mine[i]; return (1 + (appeal + base + m.up + o.up / 2) / 100) * (1 + Math.min(100, s.rate + cr0 + m.rate + o.rate / 2) / 100 * (50 + s.bonus + bonusP + m.bonus + o.bonus / 2) / 100); };
  const rush = first(s => early(s) * loud(s)), sweep = first(s => earlyAll(s) * loud(s) * (1 + Math.min(s.aim, 40) / 100));

  const resist = passive.reduce((a, e) => a + grab(new RegExp(`^(?:デバフ・)?サゲ効果耐性を?\\+${N}%`), e), 0) + sum(s => s.resist || 0);
  const mirror = passive.reduce((a, e) => a + grab(new RegExp(`^リフレクトを?\\+${N}%`), e), 0) + sum(s => s.mirror || 0);
  const solid = defense * (1 + Math.min(resist, 100) / 200);
  const avg = k => skills.reduce((a, s) => a + s[k], 0) / skills.length + extra.reduce((a, s) => a + s[k] * s.part, 0);
  const counter = all.reduce((a, x) => a + x.s.counter / 100 * Math.min(x.turns, 6) / 2 * x.w, 0);
  // 受けるとその相手の回復を止める状態は、付いている間に、1ターンに1人から受けるとみなす
  const jam = all.reduce((a, x) => a + (x.s.jam || 0) * share(x), 0);
  const tags = new Set([...skills, ...extra].flatMap(s => [...s.tags]));
  if (revive) tags.add('復活');
  if (self.some(x => x.s.guard)) tags.add('とどめを無効');
  const steps = [...skills, ...extra].reduce((a, s) => a + s.steps, 0);
  const unknown = [...skills, ...extra].reduce((a, s) => a + s.unknown, 0);
  return {
    raw: { pierce, mirror, ...guardOf(card),
      aim: card.skills.reduce((a, s) => a + grab(/自身の命中率を\+?(\d+)%/, s.text.split('※')[0]), 0), hitStat: grab(/命中値をC\.Rank×(\d+)/, ptext), again: card.skills.filter(s => /再度|を再実行/.test(s.text.split('※')[0])).length,
      attack, defense, heal: avg('heal'), buff: avg('buff'), ally: avg('heal') + avg('buff'), disrupt: avg('disrupt') + counter, wide: part('wide'), focus: part('focus'), last: revive + guard + heal, cut, rush, sweep, solid, hush: avg('hush') + jam, back: skills.reduce((a, s, i) => a + (s.back[i] ?? 0), 0), torn: skills.reduce((a, s, i) => a + (s.torn[i] ?? 0), 0),
      quick: skills.reduce((a, s, i) => a + (s.quick[i] ?? 0), 0), crack: skills.reduce((a, s, i) => a + (s.crack[i] ?? 0) + Math.min(s.strip, STRIP_MAX) * STRIP * ([1, 0.5][i] ?? 0), 0) },
    mends: skills.length > 1 && skills.every(s => s.mend),
    skills: skills.map(s => ({ plain: Math.round(s.plain), full: Math.round(s.full), targets: s.targets, hits: s.hits, ...(s.shift ? { shift: true } : {}), ...(s.reach !== s.targets ? { reach: s.reach } : {}) })),
    up: Math.round(appeal), hp: Math.round(hp), tags: [...tags], steps, unknown,
    unknownText: [...skills, ...extra].flatMap(s => s.unknownText || []),
  };
}

export const AXES = ['attack', 'defense', 'heal', 'buff', 'disrupt']; // アタック、ディフェンス、ヒーラー、バフ、デバフ
/** 遊び方ごとの重さ（合わせて100）。wide=3人以上へのアピール、last=復活・無効化・回復で長くもつ力、cut=相手のHPを割合で削る力、ally=ヒーラーとバフを合わせた力。
 *  few と hold は、相手を3人として数え直したアタックとデバフ（チャレンジ用）。cut と hush も同じ数え直しの値。pierce=デバフを付けるカードのサゲ効果耐性貫通。
 *  ルールから考えた見立てで、ゲームが決めている数ではない。画面の説明（js/views/nogifra.ts の MODES）とそろえる
 *   チャレンジ: 相手は2〜3人で、20ターンを超えると強くなる。それまでに多いHPを削り切る必要があるので、割合で削る力をいちばん重く見る（2027年1月の遊んでいる人の話）。
 *     ほかの重さは、攻略サイトの評価（LR 140枚。ほとんどが2025年4月までのカード）と並び方が近くなるように決めた（評価そのものは、アプリにもここにも入れない）。倒れにくさと回復を止める力は、評価だけに合わせると0と5になるが、遊んでいる人の話から残した。
 *     味方の回復は、ほかの人10人の編成（2027年1月）で、チャレンジに選ばれるカードに多かったので入れた。だれのチームかは、どこにも残していない */
export const MODES = {
  challenge: { cut: 40, heal: 10, buff: 10, few: 10, hold: 10, hush: 10, defense: 5, pierce: 5 },
};
/** プロデュースのバフ役: 味方に増やす火力が、自分の火力より大きく、半人分以上あるカード。自分ではあまり攻撃しないので、命中が無くても下げすぎない */
export const isBooster = r => r.raw.back > r.raw.solo && r.raw.back >= 0.5;
/** キミプロライブのバフ役。決め方は isBooster と同じで、2ターンの間の火力で比べる */
export const isRusher = r => r.raw.quick > r.raw.soloRush && r.raw.quick >= 0.5;
/** 集中型: ヒーラーではなく、3人以上へのアピールが無くて、1〜2人へのアピールが上から3割に入るカード */
export const isFocused = r => !r.types.includes('heal') && r.raw.wide === 0 && r.score.focus >= 70;
/** 得意な働きで貢献する遊び方。12人で分担するので、働きごとの点を高い順に並べ、share の重さで足す（1つの働きだけで強いカードも上に来る）
 *   プロデュース: 相手は1〜5人（4人が多い）で、スキルを使わず火力も低い。早く倒すほど良いので、自分の火力、味方の火力を上げるバフ、相手を倒れやすくするデバフだけを見る。回復と長くもつ力は入れない。
 *     命中（スキル中の上がり幅 aim と、パッシブの命中値 hitStat）と、もう一度攻撃する効果（again）も足す。攻略サイトの評価（LR 140枚。ほとんどが2025年4月までのカード）とのずれから見つけた物で、自動で進むライブで外さずに倒し切る力と見ている（推測）
 *   お見立て会: 大人数へのアピール、長くもつ力、倒れにくさ、回復、バフを足す。重さは、攻略サイトの評価（LR 140枚。ほとんどが2025年4月までのカード）と並び方が近くなるように決めた（評価そのものは、アプリにもここにも入れない）。
 *     lanes は別枠。ヒーラー型と、1〜2人だけを強く攻撃する集中型は、別の足し方でも数えて、高いほうの点を使う（どちらも強い、という2027年1月の遊んでいる人の話）。
 *     plus は上乗せ。反撃と、味方を守る強化。ヒーラーは別枠で見ているので、守る強化は足さない
 *     times は、上位がヒーラーや集中型ばかりにならないように、手で合わせた数
 *   対抗ツアー: HPを引き継いで連戦するので、長くもつ力をいちばん重く見る（2027年1月の遊んでいる人の話）。相手は最大4人で、大人数へのアピールとリフレクトが強い（攻略サイトの、古いカードの説明）。集中型はお見立て会と同じく別枠にする（対抗ツアーでも強いかは確かめていない）
 *   キミプロライブ: 相手は5人で、1〜2ターンで全員を倒すほど点が高い。プロデュースと同じ足し方で、2ターンの間に効く火力だけを数える。
 *     命中ともう一度攻撃は、プロデュースの半分くらいの重さで足す（同じ早く倒すライブなので。キミプロライブでどれくらい効くかは、確かめていない）
 *  もとにした物: 攻略サイトの説明（2025年4月まで）と、遊んでいる人の話（2027年1月） */
export const JOBS = {
  produce: { of: [{ team: 60, aim: 20, hitStat: 10, again: 10 }], share: [100], lanes: [{ only: r => isBooster(r), of: { team: 100 }, times: 0.8 }] },
  match: { of: [{ wide: 30, last: 25, solid: 25, heal: 15, buff: 5 }], share: [100], lanes: [
    { only: r => r.types.includes('heal'), of: { heal: 65, solid: 35 }, times: 0.86 },
    { only: r => isFocused(r), of: { focus: 55, solid: 45 }, times: 0.8 },
  ], plus: [{ strike: 7 }, { only: r => !r.types.includes('heal'), cover: 5 }] },
  tour: { of: [{ last: 40, defense: 20, wide: 15, mirror: 10, attack: 5, heal: 5, disrupt: 5 }], share: [100], lanes: [
    { only: r => isFocused(r), of: { focus: 40, last: 35, defense: 25 }, times: 0.8 },
  ] },
  kimipro: { of: [{ dash: 80, aim: 10, hitStat: 5, again: 5 }], share: [100], lanes: [{ only: r => isRusher(r), of: { dash: 100 }, times: 0.75 }] },
};
/** 相手に付けたデバフは、その相手が倒れると無くなる。味方のバフは次の相手にも残るので、デバフは半分で数える。相手が4人の時の、1人分の割合も掛ける（アタックの味方は4人くらい） */
const TORN = 0.5, CRACK = 0.5;
const PARTS = [...AXES, 'ally', 'wide', 'last', 'cut', 'few', 'hold', 'rush', 'sweep', 'solid', 'focus', 'hush', 'team', 'dash', 'pierce', 'mirror', 'aim', 'hitStat', 'again', 'strike', 'cover'];
/** 持っていないカードが多い力は、持っているカードどうしで比べる（持っていなければ0点） */
const SOME = new Set(['heal', 'buff', 'ally', 'disrupt', 'cut', 'hold', 'hush', 'pierce', 'mirror', 'strike', 'cover']);

/** カードの型。5つの役割でいちばん高い点の物。2つ目は、80点以上で、1つ目との差が10点以内の時だけ。
 *  スキル1と2の両方で味方のHPを回復するカード（mends）は、回復の点が60点以上なら、いちばん高い物が別でもヒーラーを付ける */
export const TYPE_RULE = { second: 80, gap: 10, heal: 60 };
export function typesOf(score, mends = false) {
  const t = topTypes(score);
  return mends && Math.round(score.heal) >= TYPE_RULE.heal && !t.includes('heal') ? [...t, 'heal'] : t;
}
/** 点だけで決めた型。置く場所は、こちらで決める */
export function topTypes(score) {
  const s = AXES.map(k => [k, Math.round(score[k])]).sort((a, b) => b[1] - a[1]);
  return s[1][1] >= TYPE_RULE.second && s[0][1] - s[1][1] <= TYPE_RULE.gap ? [s[0][0], s[1][0]] : [s[0][0]];
}

/** 生の値を、全カードの中での位置（0〜100点）に直す。総合は得意な役割ほど重く数える（60:25:10:5） */
export function rankAll(cards, u = UNITS) {
  const rows = cards.map(c => ({ card: c, ...scoreCard(c, u), score: {} }));
  for (const r of rows) { const x = scoreCard(r.card, u, FEW).raw; r.raw.few = x.attack; r.raw.hold = x.disrupt; r.raw.cut = x.cut; r.raw.hush = x.hush; const y = scoreCard(r.card, u, FIVE).raw; r.raw.rush = y.rush; r.raw.quick = y.quick; r.raw.crack = y.crack; const z = scoreCard(r.card, u, FOUR).raw; r.raw.sweep = z.sweep; r.raw.back = z.back; r.raw.torn = z.torn; }
  // プロデュース: 編成全体の火力に、アタック何人分を足すか。ものさしの1人分は、上から1割くらいのアタックの大きさ
  const one = rows.map(r => r.raw.sweep).sort((a, b) => a - b)[Math.floor(rows.length * 0.9)];
  for (const r of rows) r.raw.solo = r.raw.sweep / one;
  for (const r of rows) r.raw.team = r.raw.sweep / one + r.raw.back + r.raw.torn * TORN;
  // キミプロライブ: 同じ足し方で、2ターンの間だけ。相手はずっと同じ5人だが、1ターン目に倒れる相手や耐性のある相手には効かず、能力を下げた分がそのまま火力になるかも分からないので、デバフは同じく半分で数える
  const five = rows.map(r => r.raw.rush).sort((a, b) => a - b)[Math.floor(rows.length * 0.9)];
  for (const r of rows) r.raw.soloRush = r.raw.rush / five;
  for (const r of rows) r.raw.dash = r.raw.rush / five + r.raw.quick + r.raw.crack * CRACK;
  for (const k of PARTS) {
    const v = rows.map(r => r.raw[k]).filter(x => !SOME.has(k) || x > 0).sort((a, b) => a - b);
    for (const r of rows) {
      const below = v.filter(x => x < r.raw[k]).length, same = v.filter(x => x === r.raw[k]).length;
      r.score[k] = r.raw[k] <= 0 ? 0 : (below + same / 2) / v.length * 100;
    }
  }
  for (const r of rows) {
    const s = AXES.map(k => r.score[k]).sort((a, b) => b - a);
    r.score.total = s[0] * 0.6 + s[1] * 0.25 + s[2] * 0.1 + s[3] * 0.05; // 5つ目は数えない
    r.types = typesOf(r.score, r.mends);
    const sum = w => Object.entries(w).reduce((a, [k, n]) => a + r.score[k] * n, 0) / 100;
    for (const [mode, w] of Object.entries(MODES)) r.score[mode] = sum(w);
    for (const [mode, j] of Object.entries(JOBS)) r.score[mode] = j.of.map(sum).sort((a, b) => b - a).reduce((a, v, i) => a + v * (j.share[i] ?? 0), 0) / 100;
    for (const [mode, j] of Object.entries(JOBS)) for (const lane of j.lanes || []) if (lane.only(r)) r.score[mode] = Math.max(r.score[mode], lane.times * sum(lane.of));
    for (const [mode, j] of Object.entries(JOBS)) for (const { only, ...w } of j.plus || []) if (!only || only(r)) r.score[mode] += sum(w);
  }
  // 遊び方の点も、全カードの中での位置にそろえる（足しただけの点は、遊び方ごとに高さが違って比べられない）。順番は変わらない。足しただけの点は mix に残す
  for (const mode of [...Object.keys(MODES), ...Object.keys(JOBS)]) {
    const v = rows.map(r => r.score[mode]);
    rows.forEach((r, i) => { (r.mix ||= {})[mode] = v[i]; });
    for (const r of rows) r.score[mode] = r.mix[mode] <= 0 ? 0 : (v.filter(x => x < r.mix[mode]).length + v.filter(x => x === r.mix[mode]).length / 2) / v.length * 100;
  }
  return rows;
}
