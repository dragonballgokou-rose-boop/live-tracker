// 乃木フラの「相性のいいカード」。1枚の効果の条件を、ほかのカードの効果で満たせる時だけ組にする。
//
// 見ているのは効果の文だけ。実戦で試した組ではなく、育て具合や持っているかどうかも分からない。
// 新しいカードが入ると、全部のカードの組を作り直す。

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sum = (l, f) => Math.max(0, ...(l.props || []).map(f));
const place = l => (l.place <= 2 ? `スキル${l.place}` : l.place === 4 ? 'アドバンススキル' : l.place === 5 ? 'アンコールスキル' : '自動の効果');
const turns = l => (l.turns ? `${l.turns}ターン` : '');
const DEBUFF_ONLY = p => p.down || p.open || p.soft || p.leak || p.dot || p.stop || p.noHeal;

/** そのカードが、ほかのカードに渡せる物 */
function gives(lines) {
  const out = { rival: new Map(), ally: new Map(), own: new Map(), debuffs: new Set(), debuffBest: null, clear: null, up: null, crit: null, open: null, heal: null, pull: null, anyBuff: null };
  const size = l => l.n * clamp(l.turns || 1, 1, 4) * (l.chance ? l.chance / 100 : 1) * (l.cond ? 0.6 : 1) * (l.place === 5 ? 0.3 : l.place === 4 ? 0.8 : 1);
  const top = (k, l, v) => { if (v > 0 && (!out[k] || out[k].v < v)) out[k] = { l, v }; };
  for (const l of lines) {
    if (l.kind === 'state') {
      for (const s of l.states) {
        const m = l.side === 'rival' ? out.rival : l.side === 'self' ? out.own : out.ally, v = size(l);
        if (!m.has(s.name) || m.get(s.name).v < v) m.set(s.name, { l, v });
      }
      if (l.side === 'rival' && (l.props || []).some(DEBUFF_ONLY)) { l.states.forEach(s => out.debuffs.add(s.name)); top('debuffBest', l, size(l)); top('open', l, size(l) * sum(l, p => p.open) / 40); }
      if (l.side !== 'rival' && l.side !== 'self') {
        top('anyBuff', l, size(l) * l.states.length);
        if (l.rank !== '残りHP割合') top('up', l, size(l) * sum(l, p => p.up) / 50);
        top('crit', l, size(l) * sum(l, p => p.crit?.rate || 0) / 25);
      }
      if (l.side === 'self' && l.states.some(s => /ねらいを自分に集める|ランダム対象のアピール/.test(s.text))) top('pull', l, size(l) * 2);
    } else if (l.kind === 'clear' && l.side === 'rival') top('clear', l, size({ ...l, turns: 1 }));
    else if (l.kind === 'heal' && l.side === 'ally') top('heal', l, size({ ...l, turns: 1 }) * (l.rank === '残りHP割合' && !l.high ? 1.2 : 0.8));
  }
  return out;
}

/** 条件がそろった時に良くなること。強さの目安（v）と、言い方（say） */
function gain(l, shown, note) {
  const rest = note.replace(/^.*?(?:なら|たら)、?/, '');
  let m;
  if ((m = rest.match(/アピールが([\d.]+)倍/))) return { v: clamp(+m[1] - 1, 0.3, 2.5), say: `${place(l)}のアピールが${m[1]}倍` };
  if (/^必ず会心/.test(rest)) return { v: 0.7, say: `${place(l)}が必ず会心` };
  if ((m = rest.match(/アピールが(\d+)回増える/))) return { v: 0.6, say: `${place(l)}のアピールが${m[1]}回増える` };
  if (/もう一度くり返す/.test(rest)) return { v: 0.8, say: `${place(l)}をもう一度くり返せる` };
  if (/上乗せ$|上乗せ（/.test(rest)) return { v: 0.6, say: `${place(l)}のアピールに${rest.replace(/を上乗せ.*$/, '')}を上乗せ` };
  if (rest) return { v: 0.5, say: `${place(l)}の${rest.replace(/（[^）]*）$/, '')}` };
  if (l.role === 'attack') return { v: l.kind === 'attack' ? 0.8 : 0.5, say: l.kind === 'attack' ? `${place(l)}で追加のアピール` : `${place(l)}で自分を強くできる` };
  if (l.kind === 'state') return { v: 0.5, say: `${place(l)}で${l.states.map(s => `「${s.name}」`).slice(0, 2).join('と')}を付けられる` };
  if (l.kind === 'heal') return { v: 0.5, say: `${place(l)}で回復できる` };
  if (l.kind === 'clear') return { v: 0.4, say: `${place(l)}で${shown[4]}` };
  return null;
}

/** そのカードが、ほかのカードに満たしてほしい条件 */
function wants(said, own) {
  const out = [], add = (kind, name, l, shown, note, extra = {}) => { const g = gain(l, shown, note); if (g) out.push({ kind, name, ...g, l, ...extra }); };
  for (const [l, shown] of said) {
    if (l.place === 3) continue;
    for (const note of shown[5]) {
      let m;
      if (/ではない|無し|無いなら/.test(note)) {
        if (/^相手がバフ無し(?:なら|か)/.test(note)) add('clear', '', l, shown, note);
        else if (/^自分がバフも特殊状態も無いなら/.test(note)) add('nobuff', '', l, shown, note);
        continue;
      }
      if ((m = note.match(/^相手が((?:「[^」]+」(?:または)?)+)なら/))) for (const x of m[1].matchAll(/「([^」]+)」/g)) add('rival', x[1], l, shown, note, { mine: own.rival.has(x[1]) });
      else if ((m = note.match(/^場の相手に「([^」]+)」の(?:人|相手)が(\d)人以上いるなら|^「([^」]+)」の相手が場に(\d)人以上いるなら/))) add('rival', m[1] || m[3], l, shown, note, { need: +(m[2] || m[4]), mine: own.rival.has(m[1] || m[3]) });
      else if (/^相手がデバフ付きなら|^相手のデバフが(\d)種類以上なら|^デバフの相手が場に/.test(note)) { const k = +(note.match(/(\d)種類以上/)?.[1] || 1); add('debuff', '', l, shown, note, { need: k, mine: own.debuffs.size >= k }); }
      else if ((m = note.match(/^場の味方の「([^」]+)」が合計(\d+)ターン以上なら/))) add('team', m[1], l, shown, note, { need: +m[2], mine: [own.own, own.ally].some(x => x.has(m[1])) });
      else if (/^自分が(?:バフ付き|バフか特殊状態付き)なら|^自分のバフ(?:と特殊状態)?が(\d+)種類以上なら|^場の味方のバフと特殊状態が合計\d+個以上なら/.test(note)) add('buffed', note.match(/^場の味方.*?(\d+)個/)?.[1] || '', l, shown, note, { mine: !/^場の味方/.test(note) && own.own.size > 0 });
      else if ((m = note.match(/^その味方が「([^」]+)」なら/))) add('has', m[1], l, shown, note, { mine: own.ally.has(m[1]) });
      else if (/^会心が(?:\d回以上)?出たら/.test(note)) add('crit', '', l, shown, note, { mine: said.some(([x]) => x.side === 'self' && sum(x, p => p.crit?.rate || 0) >= 30) });
      else if ((m = note.match(/^自分の残りHPが(\d+)%以上なら/)) && +m[1] >= 50) add('hp', m[1], l, shown, note, { mine: !!own.heal });
    }
  }
  return out;
}

/** 相手に付ける物の言い方 */
const onRival = (l, name) => `${l.chance && l.chance < 100 ? `${l.chance}%で` : ''}相手${l.n}人に「${name}」を${turns(l)}`;
const atAllies = l => (l.n >= 6 ? '場の味方みんな' : `${l.rank === '最大アピール' ? 'アピールの高い' : l.rank === '残りHP割合' ? `HPの${l.high ? '多い' : '少ない'}` : ''}味方${l.self ? l.n - 1 : l.n}人`);

/**
 * 渡す側（g）と、ほしい側（w）が合うか。合えば、効き目の目安と、2つの言い方
 * give: 渡す側がすること / take: ほしい側が良くなること / first: 渡す側が先か
 */
function match(g, w) {
  const f = x => clamp(x.v / 10, 0.25, 1);
  if (w.kind === 'rival') { const x = g.rival.get(w.name); if (x && (!w.need || x.l.n >= w.need)) return { v: f(x), give: `${onRival(x.l, w.name)}付ける`, take: w.say, key: w.name }; }
  if (w.kind === 'debuff' && g.debuffBest && g.debuffBest.v >= 5 && g.debuffs.size >= (w.need >= 2 ? 2 : 1)) {
    const x = g.debuffBest; return { v: f(x) * (w.need >= 2 ? clamp(g.debuffs.size / w.need, 0.4, 1) : 0.8), give: w.need >= 2 ? `相手にデバフを${g.debuffs.size}種類付けられる` : `${onRival(x.l, x.l.states[0].name)}付ける`, take: w.need >= 2 ? `デバフが${w.need}種類以上の相手に、${w.say}` : `デバフ付きの相手に、${w.say}`, key: 'debuff' };
  }
  if (w.kind === 'clear' && g.clear && g.clear.l.n >= 2) return { v: f(g.clear) * 1.2, give: `相手${g.clear.l.n}人のバフを消す`, take: `バフの無い相手に、${w.say}`, key: 'clear' };
  if (w.kind === 'team') { const a = g.ally.get(w.name), o = g.own.get(w.name), x = a || o; if (x) { const t = a ? a.l.n * a.l.turns : o.l.turns; return { v: clamp(t / w.need, 0.3, 1), give: a ? `${atAllies(a.l)}に「${w.name}」を${turns(a.l)}付ける` : `自分の「${w.name}」が${turns(o.l)}ある`, take: `味方の「${w.name}」が合計${w.need}ターン以上で、${w.say}`, key: w.name }; } }
  if (w.kind === 'buffed' && g.anyBuff && (!w.name || (g.anyBuff.l.n * g.anyBuff.l.states.length >= 3 && g.anyBuff.l.turns >= 2))) { const x = g.anyBuff; return { v: f(x) * (w.name ? 1.1 : 0.7), give: `${atAllies(x.l)}に「${x.l.states[0].name}」を${turns(x.l)}付ける`, take: w.name ? `味方のバフや特殊状態が合計${w.name}個以上で、${w.say}` : `自分にバフが付くと、${w.say}`, key: 'buffed' }; }
  if (w.kind === 'has') { const x = g.own.get(w.name) || g.ally.get(w.name); if (x) return { v: 0.9, give: `「${w.name}」を自分${g.own.has(w.name) ? '' : 'や味方'}に付けられる`, take: `「${w.name}」の味方に、${w.say}`, key: w.name }; }
  if (w.kind === 'crit' && g.crit) { const x = g.crit; return { v: f(x), give: `${atAllies(x.l)}の会心率を+${sum(x.l, p => p.crit.rate)}%（${turns(x.l)}）`, take: `会心が出ると、${w.say}`, key: 'crit' }; }
  if (w.kind === 'hp') {
    if (g.pull) return { v: 0.45, give: '相手のねらいを自分に集める', take: `自分のHPが${w.name}%以上あると、${w.say}`, key: 'pull' };
    if (g.heal && g.heal.l.n >= 3) return { v: f({ v: g.heal.v * 2 }) * 0.5, give: `${atAllies(g.heal.l)}のHPを回復する`, take: `自分のHPが${w.name}%以上あると、${w.say}`, key: 'hp' };
  }
  return null;
}

/**
 * 組の一覧。cards: [{ said, lines, names（同じ効果の人）, score, types, left }]
 * 答えは番号ごとに { mates: [[組む相手の番号, 順番（0=相手が先、1=このカードが先）, 先のカードがすること, 後のカードが良くなること]], avoid }
 */
export function pairUp(cards) {
  const G = cards.map(c => gives(c.lines)), W = cards.map((c, i) => wants(c.said, G[i])), bare = W.map(a => a.filter(w => w.kind === 'nobuff').sort((a, b) => b.v - a.v)[0]);
  const N = cards.length, out = cards.map(() => []), strong = c => 0.5 + c.score.total / 200;
  // 渡すカードと受けるカードの組を全部出す。満たせるカードが少ない条件ほど、組む意味が大きいとみる
  const put = (from, to, kind, key, v, give, take) => { out[to].push({ j: from, order: 0, kind, key, v: v * strong(cards[from]), give, take }); out[from].push({ j: to, order: 1, kind, key, v: v * strong(cards[to]), give, take }); };
  const ok = (i, j) => i !== j && !cards[i].names.every(n => cards[j].names.includes(n)) && !cards[j].names.every(n => cards[i].names.includes(n));
  cards.forEach((c, to) => {
    for (const w of W[to]) {
      if (w.kind === 'nobuff' || (bare[to] && /^(?:buffed|crit|team|has)$/.test(w.kind))) continue;
      const hits = []; for (let i = 0; i < N; i++) if (ok(i, to)) { const m = match(G[i], w); if (m) hits.push([i, m]); }
      const rare = clamp(1.7 - 0.22 * Math.log(hits.length || 1), 0.55, 1.6);
      for (const [i, m] of hits) put(i, to, w.kind, m.key, w.v * m.v * (w.mine ? 0.45 : 1) * rare, m.give, m.take);
    }
    if (!c.types.includes('attack')) return;
    const a = (c.score.attack / 100) ** 2;
    for (let i = 0; i < N; i++) {
      if (!ok(i, to)) continue;
      const { up, open } = G[i];
      if (up && !bare[to]) put(i, to, 'up', 'up', 0.5 * clamp(up.v / 8, 0.2, 1) * a, `${atAllies(up.l)}のアピール力を+${sum(up.l, p => p.up)}%（${turns(up.l)}）`, `アタック${Math.round(c.score.attack)}点で、アピール力が上がる効果が大きい${up.l.n < 6 && up.l.rank === '最大アピール' ? '。アピールを高く育てていると届きやすい' : ''}`);
      if (open) put(i, to, 'open', 'open', 0.45 * clamp(open.v / 10, 0.2, 1) * a, `相手${open.l.n}人の受けるアピールを+${sum(open.l, p => p.open)}%（${turns(open.l)}）`, `アタック${Math.round(c.score.attack)}点で、あとから当てると効果が大きい`);
    }
  });
  const used = new Map(), GENERIC = /^(?:up|open|hp|pull|buffed|debuff|clear|crit)$/; // どのカードにも同じ人ばかり出ないよう、広く合う理由では少しずつ譲る
  return cards.map((c, i) => {
    const best = new Map(); // 同じカードとの組は、いちばん効く理由だけ
    for (const x of out[i]) { if (cards[x.j].left) continue; const r = GENERIC.test(x.key) ? { ...x, v: x.v / (1 + (used.get(x.j) || 0) / 30) } : x; if (!best.has(x.j) || best.get(x.j).v < r.v) best.set(x.j, r); }
    const mates = [], keys = new Map(), people = new Set(c.names);
    for (const x of [...best.values()].sort((a, b) => b.v - a.v || a.j - b.j)) {
      if (mates.length >= 4 || x.v < 0.16) break;
      const k = `${x.order}${x.key}`, who = cards[x.j].names[0];
      if ((keys.get(k) || 0) >= (GENERIC.test(x.key) && x.key !== 'crit' ? 1 : 2) || people.has(who)) continue;
      keys.set(k, (keys.get(k) || 0) + 1); people.add(who); used.set(x.j, (used.get(x.j) || 0) + 1); mates.push([x.j, x.order, x.give, x.take]);
    }
    return { mates, avoid: bare[i] ? `味方にバフを付けるカードとは合いません。自分にバフや特殊状態が無い時に、${bare[i].say}になるためです。` : '' };
  });
}
