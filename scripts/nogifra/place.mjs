// 乃木フラの「置く場所」。効果の文と、遊ぶ人の書き込みにある並べ方から、フロントのどのあたりに置くかの目安を出す。
//
// 公式の説明は見つかっていない。もとにしたのは次の書き込み（どれもお見立て会の並べ方）:
//   2021-09・2021-11・2022-04 の知恵袋、2022-09 の個人ブログ
//   センターから順番に動く。止めるデバフ → バフ → アタック → 回復（最後かサポート）の順。
// フロントの人数（センターを入れて6人）は、カードの文の「フロント人数が6名以下」「ライバル6名」と、2026-12 更新の攻略サイトの「フロント5名、サポート6名」から。

export const SLOTS = ['フロントの2〜3番目', 'フロントの3〜4番目', 'フロントの4〜5番目', 'フロントの5〜6番目か、サポート', 'フロント（順番はどこでも）', 'サポート'];

const sum = (l, k) => Math.max(0, ...(l.props || []).map(p => p[k] || 0));
const any = (l, f) => (l.props || []).some(f);
const size = l => l.n * Math.min(l.turns || 1, 4) * (l.chance ? l.chance / 100 : 1) * (l.cond ? 0.6 : 1) * (l.place === 1 ? 1.2 : 1);
const top = (lines, f) => lines.filter(f).sort((a, b) => size(b) - size(a))[0];
const sk = l => `スキル${l.place}`;
const name = l => l.states?.find(s => !/(?:アップ|ダウン)$/.test(s.name))?.name;

/** アピールが伸びる条件と、そこから言える場所。[条件, 場所, 理由] */
const PEAK = [
  [/^自分がバフも特殊状態も無いなら/, 0, () => 'バフを付けるカードより前。自分にバフが無いうちに使うと'],
  [/^相手(?:がデバフ付き|のデバフが|が「)|^デバフの相手|^相手が特殊状態付き/, 2, () => 'デバフのカードのあと。相手に付いてから当てると'],
  [/^相手がバフ無し/, 2, () => '相手のバフを消すカードのあと。バフの無い相手に当てると'],
  [/^自分が(?:バフ付き|バフか)|^自分のバフ|^場の味方のバフ/, 2, () => 'バフのカードのあと。バフが付いてから使うと'],
  [/^相手の残りHPが([5-9]\d)%以上なら/, 1, m => `ほかのアタックより前。相手のHPが${m[1]}%以上あるうちに当てると`],
  [/^相手の残りHPが(\d+)%(?:未満|以下)なら/, 2, m => `ほかのアタックのあと。相手のHPが${m[1]}%を切ってから当てると`],
  [/^場の相手が([3-6])人以上なら/, 1, m => `ほかのアタックより前。フロントの相手が${m[1]}人以上いるうちに使うと`],
  [/^場の(相手|味方)が([1-3])人以下なら/, 5, m => `フロントの${m[1]}が${m[2]}人以下に減ってから使うと`],
];
/** 伸び方がいちばん大きい条件から、場所を1つ言う */
function peak(said) {
  const all = [];
  for (const [l, shown] of said) if (l.kind === 'attack' && l.place <= 2) for (const n of shown[5]) {
    const x = +(n.match(/アピールが([\d.]+)倍/)?.[1] || 0); if (x < 1.5) continue;
    for (const [re, slot, say] of PEAK) { const m = n.match(re); if (m) { all.push({ x, slot, text: `${say(m)}、スキル${l.place}のアピールが${x}倍` }); break; } }
  }
  return all.sort((a, b) => b.x - a.x)[0];
}

const RULES = {
  attack(lines, said) {
    const p = peak(said); if (p) return [p.slot, p.text];
    return [2, 'バフとデバフのカードのあと。味方が強くなり、相手が弱ってから当てられる'];
  },
  disrupt(lines) {
    const r = lines.filter(l => l.place <= 2 && l.role === 'disrupt');
    const stop = top(r, l => any(l, p => p.stop)), down = top(r, l => sum(l, 'down')), leak = top(r, l => any(l, p => p.leak || p.dot)), open = top(r, l => sum(l, 'open') || sum(l, 'soft')), clear = top(r, l => l.kind === 'clear');
    const say = [
      [stop, 2, 0, l => `${sk(l)}の「${name(l) || '妨害'}」で、相手が動く前に止める`],
      [open, 1.1, 1, l => `アタックのカードより前。${sk(l)}で相手を倒れやすくしてから、味方が当てる`],
      [down, 1, 0, l => `${sk(l)}で、相手がアピールする前に弱める`],
      [leak, 1, 0, l => `${sk(l)}の「${name(l) || 'デバフ'}」は、早く付けるほど長く効く`],
      [clear, 1, 1, l => `アタックのカードより前。${sk(l)}で相手のバフを消してから、味方が当てる`],
    ].filter(x => x[0]).sort((a, b) => size(b[0]) * b[1] - size(a[0]) * a[1])[0];
    return say ? [say[2], say[3](say[0])] : r.length ? [0, '相手が動く前に、デバフを付ける'] : null;
  },
  buff(lines) {
    const b = lines.filter(l => l.place <= 2 && l.role === 'buff' && l.kind === 'state'), hit = top(b, l => sum(l, 'up') || any(l, p => p.crit?.rate || p.crit?.bonus) || l.gain), keep = top(b, l => any(l, p => p.cut || p.def || p.dodge || p.guard || p.heal));
    if (hit && (!keep || size(hit) >= size(keep) * 0.6)) return [1, `アタックのカードより前。${sk(hit)}で味方を強くしてから、味方が当てる`];
    if (keep) return [0, `${sk(keep)}で、相手が動く前に味方を倒れにくくする`];
    return b.length ? [1, '味方がアピールする前に、バフを付ける'] : null;
  },
  heal(lines) {
    const h = top(lines, l => l.place <= 2 && l.role === 'heal'); if (!h) return null;
    return [3, h.kinds?.includes('clear') && !h.kinds.includes('heal') ? `${sk(h)}で、味方が受けたデバフをあとから消す` : `${sk(h)}で、HPが減った味方をあとから回復する`];
  },
  defense(lines) {
    const own = lines.filter(l => l.role === 'defense' && l.side === 'self');
    if (own.some(l => l.states?.some(s => /ねらいを自分に集める|ランダム対象のアピール|狙われやすく/.test(s.text)))) return [0, '相手のねらいを自分に集めて、あとに並ぶアタックのカードを守る'];
    if (own.some(l => l.states?.some(s => /アピールされると\d+%で相手/.test(s.text)))) return [4, 'アピールを受けるたびに相手を弱らせるので、フロントに長く立たせる'];
    return own.length ? [4, '倒れにくく、フロントに長く残れる'] : null;
  },
};

/** サポートの中の順番。フロントがだれか倒れると、サポートの上から順に、その場所へ入る（遊んでいる人の話、2027年1月） */
const BENCH = {
  3: '上のほう。フロントがだれか倒れると上から順に入るので、早く回復を始められる',
  5: '下のほう。フロントが減ってから使うカードなので、あとから入るように',
};
/** 置く場所。[場所, 理由, チャレンジでの理由, サポートの中の順番] か、言えなければ null */
export function placeOf(said, types) {
  const lines = said.map(x => x[0]);
  const order = types[0] === 'defense' && types[1] ? [types[1], 'defense'] : types;
  let at = null;
  for (const t of order) if ((at = RULES[t]?.(lines, said))) break;
  if (!at) return null;
  // 残りHPの割合で削る状態は、相手のHPが多いほど、早いほど大きく削れる
  const leak = top(lines, l => l.side === 'rival' && l.place <= 2 && any(l, p => p.leak));
  return [SLOTS[at[0]], at[1], leak ? `${SLOTS[0]}。${sk(leak)}の「${name(leak) || '混乱'}」は残りHPの割合で削るので、相手のHPが多い早いうちほど大きい` : '', BENCH[at[0]] || ''];
}
