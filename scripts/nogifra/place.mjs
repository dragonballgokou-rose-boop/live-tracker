// 乃木フラの「置く場所」。12人編成で、最初に出るのはフロントの6人、残りの6人はサポート（遊んでいる人の話、2027年1月）。
// まず効果の文から、早いうちが強いか、あとから強いかを比べて、フロント向き・サポート枠向き・どちらでも、に分ける。
// フロントの中の順番は、遊ぶ人の書き込みにある並べ方から（公式の説明は見つかっていない。どれもお見立て会の話）:
//   2021-09・2021-11・2022-04 の知恵袋、2022-09 の個人ブログ
//   センターから順番に動く。止めるデバフ → バフ → アタック → 回復（最後かサポート）の順。
// サポート枠に「あとから強いアタック」を置く、は遊んでいる人の話（2027年1月）。最初の行動では必ずスキルを使う、は 2022-09 の個人ブログ。
// 「ライブ開始時」に付く状態が、サポート枠から出た時にも付くかは分かっていない。分け方には使わない。

/** 画面に出す場所の名前。型の「サポート」と混ざらないよう、場所は「サポート枠」と言う */
export const SLOTS = ['フロントの2〜3番目', 'フロントの3〜4番目', 'フロントの4〜5番目', 'フロントの5〜6番目', 'フロント（順番はどこでも）'];
export const BENCH = 'サポート枠', EITHER = 'どちらでも';

const sum = (l, k) => Math.max(0, ...(l.props || []).map(p => p[k] || 0));
const any = (l, f) => (l.props || []).some(f);
const size = l => l.n * Math.min(l.turns || 1, 4) * (l.chance ? l.chance / 100 : 1) * (l.cond ? 0.6 : 1) * (l.place === 1 ? 1.2 : 1);
const top = (lines, f) => lines.filter(f).sort((a, b) => size(b) - size(a))[0];
const sk = l => `スキル${l.place}`;
const name = l => l.states?.find(s => !/(?:アップ|ダウン)$/.test(s.name))?.name;

/** 伸び方。2倍で1、3倍で1.6くらい。1.5倍より小さい物は見ない */
function gain(n) {
  const x = +(n.match(/アピールが([\d.]+)倍/)?.[1] || 0);
  if (x >= 1.5) return [Math.log2(x), k => `スキル${k}のアピールが${x}倍`];
  if (/もう一度くり返す/.test(n)) return [1, k => `スキル${k}のアピールをもう一度くり返す`];
  if (/必ず会心になる/.test(n)) return [0.58, k => `スキル${k}が必ず会心になる`];
  if (/を上乗せ/.test(n)) return [0.58, k => `スキル${k}のアピールに上乗せが付く`];
  return /なら$/.test(n) ? [1, k => `スキル${k}でアピールがもう1つ出る`] : null;
}
/** 条件ごとの、早いうちが強い(-)・あとから強い(+)の重さ。[条件, 重さ, フロントなら何番目, 理由, 短い理由, サポート枠の下のほうか] */
const WHEN = [
  [/^相手の残りHPが(\d+)%(?:未満|以下)なら/, 1.5, 2, m => `相手のHPが${m[1]}%を切ってから当てると`, '相手のHPが減ってから'],
  [/^場の(相手|味方)が([1-3])人以下なら/, 1.5, 2, m => `フロントの${m[1]}が${m[2]}人以下に減ってから使うと`, m => `フロントの${m[1]}が減ってから`, 1],
  [/^相手(?:がデバフ付き|のデバフが)|^デバフの相手|^相手が(?:特殊状態付き|「[^」]+」)/, 1.2, 2, () => '相手にデバフが付いてから当てると', '相手にデバフが付いてから'],
  [/^相手がバフ無し/, 0, 2, () => '相手のバフを消すカードのあと。バフの無い相手に当てると', '相手のバフを消したあと'],
  [/^自分の残りHPが相手以上なら/, 0.4, 2, () => '出たばかりでHPが多いうちに、減った相手へ当てると', '出てすぐ、HPの減った相手へ'],
  [/^自分がバフも特殊状態も無いなら/, -1.2, 0, () => 'バフを付けるカードより前。自分にバフが無いうちに使うと', '自分にバフが付く前に'],
  [/^相手の残りHPが([5-9]\d)%以上なら/, -1.2, 1, m => `ほかのアタックより前。相手のHPが${m[1]}%以上あるうちに当てると`, '相手のHPが多いうちに'],
  [/^場の相手が([3-6])人以上なら/, -1.2, 1, m => `ほかのアタックより前。フロントの相手が${m[1]}人以上いるうちに使うと`, '相手の人数が多いうちに'],
  [/^自分が(?:バフ付き|バフか)|^自分のバフ|^場の味方のバフ/, -0.8, 2, () => 'バフのカードのあと。バフが付いてから使うと', '自分にバフが付いてから'],
  [/^自分(?:の「[^」]+」が残り|が「)/, -0.8, 2, () => '自分に付く状態が残っているうちに使うと', '自分の強化が続くうちに'],
  [/^場の味方の「/, -0.8, 2, () => '味方に同じ状態が残っているうちに使うと', '味方の強化が続くうちに'],
];
/** 早い・遅いのそれぞれで、いちばん大きく伸びる条件 */
function timing(said) {
  const self = new Set(), lines = said.map(x => x[0]);
  for (const l of lines) if (l.side === 'rival' && l.role === 'disrupt' && l.kind !== 'clear' && l.place <= 2) self.add(l.place);
  const all = [];
  for (const [l, shown] of said) if (l.kind === 'attack' && l.place <= 2) for (const n of shown[5]) {
    const g = gain(n); if (!g) continue;
    for (const [re, w, slot, say, brief, low] of WHEN) {
      const m = n.match(re); if (!m) continue;
      // 自分のスキルでデバフを付けられるカードは、ほかのカードを待たなくてもよい。決まった状態がいる時は、なおさら自分で付けるほうが早い
      const own = w === 1.2 && self.size ? (/「/.test(n) ? 0.4 : 0.7) : 1;
      all.push({ v: w * own * g[0], g: g[0], slot, low, brief: typeof brief === 'function' ? brief(m) : brief, n: +(m[2] || 0), rival: m[1] === '相手', text: `${say(m)}、${g[1](l.place)}` });
      break;
    }
  }
  const top = f => all.filter(f).sort((a, b) => Math.abs(b.v) - Math.abs(a.v) || b.g - a.g)[0];
  return { late: top(x => x.v > 0), early: top(x => x.v < 0), flat: top(x => !x.v) };
}

const RULES = {
  attack(lines, said) {
    const t = timing(said), p = [t.early, t.flat, t.late].filter(Boolean).sort((a, b) => b.g - a.g)[0]; if (p) return [p.slot, p.text, p.brief];
    return [2, 'バフとデバフのカードのあと。味方が強くなり、相手が弱ってから当てられる', 'バフとデバフのあと'];
  },
  disrupt(lines) {
    const r = lines.filter(l => l.place <= 2 && l.role === 'disrupt');
    const stop = top(r, l => any(l, p => p.stop)), down = top(r, l => sum(l, 'down')), leak = top(r, l => any(l, p => p.leak || p.dot)), open = top(r, l => sum(l, 'open') || sum(l, 'soft')), clear = top(r, l => l.kind === 'clear');
    const say = [
      [stop, 2, 0, l => `${sk(l)}の「${name(l) || '妨害'}」で、相手が動く前に止める`, '相手が動く前に止める'],
      [open, 1.1, 1, l => `アタックのカードより前。${sk(l)}で相手を倒れやすくしてから、味方が当てる`, '味方のアタックより先'],
      [down, 1, 0, l => `${sk(l)}で、相手がアピールする前に弱める`, '相手が動く前に弱める'],
      [leak, 1, 0, l => `${sk(l)}の「${name(l) || 'デバフ'}」は、早く付けるほど長く効く`, '早く付けるほど長く効く'],
      [clear, 1, 1, l => `アタックのカードより前。${sk(l)}で相手のバフを消してから、味方が当てる`, '味方のアタックより先'],
    ].filter(x => x[0]).sort((a, b) => size(b[0]) * b[1] - size(a[0]) * a[1])[0];
    return say ? [say[2], say[3](say[0]), say[4]] : r.length ? [0, '相手が動く前に、デバフを付ける', '相手が動く前に'] : null;
  },
  buff(lines) {
    const b = lines.filter(l => l.place <= 2 && l.role === 'buff' && l.kind === 'state'), hit = top(b, l => sum(l, 'up') || any(l, p => p.crit?.rate || p.crit?.bonus) || l.gain), keep = top(b, l => any(l, p => p.cut || p.def || p.dodge || p.guard || p.heal));
    if (hit && (!keep || size(hit) >= size(keep) * 0.6)) return [1, `アタックのカードより前。${sk(hit)}で味方を強くしてから、味方が当てる`, '味方のアタックより先'];
    if (keep) return [0, `${sk(keep)}で、相手が動く前に味方を倒れにくくする`, '相手が動く前に守る'];
    return b.length ? [1, '味方がアピールする前に、バフを付ける', '味方のアタックより先'] : null;
  },
  heal(lines) {
    const h = top(lines, l => l.place <= 2 && l.role === 'heal'); if (!h) return null;
    return h.kinds?.includes('clear') && !h.kinds.includes('heal') ? [3, `${sk(h)}で、味方が受けたデバフをあとから消す`, '味方がデバフを受けてから'] : [3, `${sk(h)}で、HPが減った味方をあとから回復する`, '味方のHPが減ってから'];
  },
  defense(lines) {
    const own = lines.filter(l => l.role === 'defense' && l.side === 'self');
    if (own.some(l => l.states?.some(s => /ねらいを自分に集める|ランダム対象のアピール|狙われやすく/.test(s.text)))) return [0, '相手のねらいを自分に集めて、あとに並ぶアタックのカードを守る', 'ねらいを集めて味方を守る'];
    if (own.some(l => l.states?.some(s => /アピールされると\d+%で相手/.test(s.text)))) return [4, 'アピールを受けるたびに相手を弱らせるので、フロントに長く立たせる', '長く立って相手を弱らせる'];
    return own.length ? [4, '倒れにくく、フロントに長く残れる', '倒れにくく、長く残れる'] : null;
  },
};

/** 型だけで見た時の、早いうち(-)・あとから(+)。デバフとバフは早く付けるほど、ディフェンスは長く立つほど得。回復はHPが減ってからだが、フロントにいる間しか使えない */
const BASE = { attack: 0, disrupt: -1.5, buff: -1.5, defense: -1, heal: 0.3 };
const EDGE = 0.5;
const lowHeal = said => said.some(([l, shown]) => l.place <= 2 && l.role === 'heal' && shown[5].some(n => /その味方の残りHPが\d+%未満なら、回復が/.test(n)));

/** 置く場所。[場所, 理由, チャレンジでの場所と理由, サポート枠に置く時の順番と理由, 短い理由, チャレンジでの短い理由] か、言えなければ null */
export function placeOf(said, types) {
  const lines = said.map(x => x[0]), t = timing(said);
  const order = types[0] === 'defense' && types[1] ? [types[1], 'defense'] : types;
  let at = null;
  for (const k of order) if ((at = RULES[k]?.(lines, said))) break;
  if (!at) return null;
  const share = types[0] === 'attack' ? 1 : types.includes('attack') ? 0.6 : 0.4, low = types[0] === 'heal' && lowHeal(said);
  // 始まりから数ターン守りが固いカードは、最初からフロントにいてこそ
  const wall = (types[0] === 'defense' && at[0] === 0) || types.includes('defense') && lines.some((l, i) => l.place === 3 && l.side === 'self' && any(l, p => p.cut) && /始まり/.test(said[i][1][5].join()));
  const lean = (wall ? -1 : 0) + BASE[types[0]] + (types[1] ? BASE[types[1]] * 0.3 : 0) + share * ((t.late?.v || 0) + (t.early?.v || 0)) + (low ? 0.5 : 0);
  // サポート枠は、フロントがだれか倒れると、上から順にその場所へ入る（遊んでいる人の話、2027年1月）
  const wait = types[0] === 'heal' ? '早く出て、回復を始められる' : t.late?.low ? '人数が減ったころに出られる' : '相手が弱り始めたころに出て、すぐ当てられる';
  const benchAt = types[0] !== 'heal' && t.late?.low ? '下のほう' : '上のほう';
  // 残りHPの割合で削る状態は、相手のHPが多いほど、早いほど大きく削れる
  const leak = top(lines, l => l.side === 'rival' && l.place <= 2 && any(l, p => p.leak));
  const few = lean > -EDGE && t.late?.rival && t.late.n === 3;
  const hard = leak ? `${SLOTS[0]}。${sk(leak)}の「${name(leak) || '混乱'}」は残りHPの割合で削るので、相手のHPが多い早いうちほど大きい` : few ? `${SLOTS[2]}。相手が2〜3人のことが多く、最初から「3人以下」に合う` : '';
  const quick = leak ? '相手のHPが多いうちに削る' : few ? '最初から相手が少ない' : '';
  if (lean >= EDGE) return [`${BENCH}の${benchAt}`, types[0] === 'heal' ? `${at[1]}。${wait}` : `${t.late.text}。${wait}`, hard, '', types[0] === 'heal' ? at[2] : t.late.brief, quick];
  if (lean <= -EDGE) return [SLOTS[at[0]], at[1], hard, '', at[2], quick];
  const why = types[0] === 'heal' || !t.late ? at[1] : t.late.v * share > 0.3 && at[1] !== t.late.text ? `${at[1]}。${t.late.text}${/倍$/.test(t.late.text) ? 'な' : ''}ので、あとから出ても強い` : at[1];
  return [EITHER, `${SLOTS[at[0]].replace(/（.*/, '')}か、${BENCH}。${why}`, hard, `${benchAt}。${wait}`, types[0] !== 'heal' && t.late && t.late.v * share > 0.3 ? t.late.brief : at[2], quick];
}
