// 乃木フラのカードの「目安の点」を、効果の文面から機械で数える。
// 実戦の強さではない。相手との数値の差、会心、命中、反射、耐性、SPは数えない。
//   攻め: アピール倍率×回数×人数。条件なしの値と、条件が全部そろった値の真ん中（掛け算の平均）。スキル2つの平均
//   守り: HPの上がり幅、受けるアピールの減り方、復活と無効化の回数、自動回復
//   支え: 味方への回復、強化、不調の解除（人数とターン数）
//   妨害: 相手への不調、行動の停止、強化の解除（人数とターン数と確率）
//   割合削り: 相手のHPの何%を削るか。「HP上限の1%」は1、「残りHPの1%」と「行動毎に残りHPを失う」状態は、減っていくので半分で数える。
//             「HP減少分の8%（自身の最大アピールの500%まで）」は、HPが多い相手では上限で止まるので、割合ではなくアピールの上乗せとして数える
const num = s => parseFloat(s);
/** "40~60" は真ん中をとる */
const range = s => { const a = s.split(/[~〜]/).map(num); return a.reduce((x, y) => x + y, 0) / a.length; };
const N = '(\\d+(?:\\.\\d+)?(?:[~〜]\\d+(?:\\.\\d+)?)?)';
const grab = (re, s) => { const m = s.match(re); return m ? range(m[1]) : 0; };
const MARKS = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮';

/** 固定値の上乗せを「アピール倍率の何%ぶん」とみなすか。公開の計算式が無いので仮に置いた値 */
export const UNITS = { stat: 100, hp: 10, rivalHp: 200, sp: 1 };

function fixedOf(s, u, note = s) {
  let f = 0;
  const top = grab(new RegExp(`自身の最大アピールの?${N}%まで`), note) || Infinity;
  s = s.replace(/[（(][^）)]*[）)]/g, ''); // かっこの中は上限などの注記
  for (const m of s.matchAll(new RegExp(`自身の(?:エフォート|サンクス|スマイル|バイタリティ|ディフェンス)の?${N}倍`, 'g'))) f += range(m[1]) * u.stat;
  if (!f && /自身の(?:エフォート|サンクス|スマイル|バイタリティ)を固定値/.test(s)) f += u.stat;
  f += grab(new RegExp(`自身の最大アピールの?${N}%`), s);
  f += grab(new RegExp(`自身の(?:残りHP|HP上限)の?${N}%`), s) * u.hp;
  f += grab(new RegExp(`アピール対象のHP上限の?${N}%`), s) * u.rivalHp;
  f += grab(new RegExp(`SP上限の?${N}倍`), s) * u.sp;
  f += grab(new RegExp(`対象の残りHPの?${N}%`), s) * u.rivalHp / 2;
  f += Math.min(top, grab(new RegExp(`対象のHP減少分の?${N}%`), s) * u.rivalHp / 2);
  return f;
}

/** 割合で削る力がいちばん効くチャレンジは、相手が少人数（攻略サイトの説明、2021年）。大人数への効果も2人分までで数える */
const FEW = 2;
/** 相手のHPの割合で乗る分（%）。続けて書いてある上限（HP上限の4%分まで）があれば、いちばん多い場合はその値 */
function cutOf(s) {
  const few = /人数が少ないほど/.test(s);
  const body = s.replace(/[（(][^）)]*[）)]/g, '').replace(/(\d+(?:\.\d+)?)[~〜](\d+(?:\.\d+)?)%/g, few ? '$2%' : '$&');
  const one = grab(new RegExp(`対象のHP上限の?${N}%`), body) + grab(new RegExp(`対象の残りHPの?${N}%`), body) / 2;
  const cap = one && /×(?:[①-⑮]の)?(?:アピール)?対象のHP上限/.test(body) ? grab(new RegExp(`対象のHP上限の?${N}%分?まで`), s) : 0;
  return { one, top: Math.max(one, cap) };
}

/** ※状態:説明 を読む */
function readStates(text) {
  const out = {};
  for (const part of text.split('※').slice(1)) {
    const m = part.match(/^([^:：\n]{1,24})[:：]([\s\S]*)$/);
    if (!m || /スキル$|発動条件/.test(m[1])) continue;
    const d = m[2];
    out[m[1].trim()] = {
      up: grab(new RegExp(`アピール力[がを]\\+?${N}%(?:上昇|増加|アップ)`), d) || grab(new RegExp(`アピール力\\+${N}%`), d),
      cut: grab(new RegExp(`受ける(?:アピール|ダメージ)[がを]${N}%(?:低下|減少)`), d),
      def: grab(new RegExp(`ディフェンス[がを]${N}%上昇`), d),
      dodge: grab(new RegExp(`回避率[がを]${N}%上昇`), d),
      heal: grab(new RegExp(`自動HP回復を\\+${N}%`), d),
      down: grab(new RegExp(`アピール力[がを]${N}%(?:低下|減少)`), d),
      open: grab(new RegExp(`受けるアピール[がを]${N}%(?:増加|上昇)`), d),
      stop: /行動ができなくなる|アクティブスキルが使用できなく/.test(d),
      noHeal: /HPが回復しなくなる/.test(d),
      guard: /無効化/.test(d) ? grab(/最大(\d+)回/, d) || 1 : 0,
      leak: grab(new RegExp(`残りHPの?${N}%分?を失う`), d),
      counter: grab(/アピールされた場合、(\d+)%の確率でライバル/, d) || grab(/受けた際に(\d+)%の確率でライバル/, d),
    };
  }
  return out;
}
const ONE = { up: 0, cut: 0, def: 0, dodge: 0, heal: 0, down: 0, open: 0, stop: false, noHeal: false, guard: 0, leak: 0, counter: 0 };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const buffValue = s => clamp((s.up + s.cut + s.def / 2 + s.dodge + s.heal * 3) / 50 + s.guard * 0.5, 0.5, 3);
const debuffValue = s => clamp((s.down + s.open) / 50 + (s.stop ? 2 : 0) + (s.noHeal ? 0.7 : 0), 0.5, 3);

/** 効果の文を読む。返すのは、攻め（条件なし・あり）、支え、妨害、自分に付ける状態 */
function readSkill(text, states, u) {
  const body = text.split('※')[0];
  let steps = body.split(/\[([①-⑮])\]/);
  steps = steps.length > 1 ? steps.slice(1).reduce((a, s, i, all) => (i % 2 ? a : [...a, { mark: s, t: all[i + 1].trim() }]), []) : [{ mark: '①', t: body.trim() }];
  const hit = {};            // mark → 攻撃
  const r = { plain: 0, full: 0, support: 0, disrupt: 0, self: [], targets: 1, hits: 0, unknown: 0, steps: steps.length, tags: new Set(), multi: false, leak: 0 };
  const targetsOf = {}, branch = new Set();
  let again = 1;

  for (const { mark, t } of steps) {
    let known = false;
    const bare = /に応じて順番に/.test(t) ? t : t.replace(/[（(](?![^）)]*状態の?[）)])[^）)]*[）)]/g, m => (/努力|感謝|笑顔/.test(m) && m.length < 6 ? m : '')); // かっこの注記を外す
    const cut = Math.max(bare.lastIndexOf('場合、') + 3, bare.lastIndexOf('度に、') + 3);
    const cond = cut > 2 ? bare.slice(0, cut) : '';
    const main = cut > 2 ? bare.slice(cut) : bare;
    const conditional = !!cond;
    const ref = (main.match(/[①-⑮]/) || t.match(/[①-⑮]/) || [])[0];
    const refs = [...new Set((main.match(/[①-⑮]/g) || []))];

    // 「③か④のどちらかを適用」は、両方を半分ずつ数える
    if (/どちらかを適[用応]|か[①-⑮]の効果を適用/.test(t)) { for (const k of t.match(/[①-⑮]/g).slice(-2)) branch.add(k); continue; }
    const half = branch.has(mark) ? 0.5 : 1;

    // 攻撃
    const pct = main.match(new RegExp(`${N}%のアピール`));
    const rel = main.match(new RegExp(`(?:行った(?:合計|直前の)?アピール|合計アピール)の?${N}%分のアピール`));
    const only = /アピールを行[うい]/.test(main) && !pct && !rel;
    if (/アピールを行[うい]/.test(main)) {
      const people = grab(/ライバル(\d+)名に?/, main) || (/状態(?:では?ない)?のライバルに/.test(main) ? 3 : 1);
      const times = grab(/に(\d+)回/, main) || 1;
      const few = x => (/人数が少ないほど/.test(t) && people > 2 ? x.replace(/[~〜]\d+(?:\.\d+)?%/g, '%') : x);
      const a = { m: pct ? range(few(pct[1] + '%').replace('%', '')) : 0, f: only || pct ? fixedOf(few(main.replace(pct ? pct[0] : '', '')), u, t) : 0, people: Math.min(6, people), times, mul: 1, fmul: 1, add: 0, extra: 0, more: 0, redo: 1, cond: conditional, half, rel: rel ? range(rel[1]) / 100 : 0, cut: cutOf(t.slice(cond ? t.indexOf('場合、') + 3 : 0)).one, cutMore: 0 };
      hit[mark] = a; targetsOf[mark] = a.people; known = true;
    }
    // 攻撃を強める条件
    if (ref && hit[ref] && !hit[mark]) {
      for (const k of refs.length ? refs : [ref]) {
        const a = hit[k]; if (!a) continue;
        let m;
        if ((m = main.match(new RegExp(`(?:アピール|[①-⑮]の)倍率(と(?:固定値倍率|固定値|上乗せ倍率))?(?:と固定値の上限値?)?[がを]${N}倍`)))) {
          a.mul *= range(m[2]); if (m[1]) a.fmul *= range(m[2]); known = true;
          const caps = [...t.matchAll(/(?:最大は?|まで|倍率)(\d{3,5})%/g)].map(x => num(x[1])); if (caps.length && a.m) a.cap = Math.max(a.cap || 0, ...caps);
        } else if ((m = main.match(new RegExp(`固定値倍率[がを]${N}倍`)))) { a.fmul *= range(m[1]); known = true; }
        if (/倍率に.*上乗せ/.test(main)) { a.add += 3 * grab(new RegExp(`${N}%の倍率を上乗せ`), main); known = true; }
        else if (/上乗せ(?:する|し)/.test(main)) { a.extra += fixedOf(main, u, t); a.cutMore += cutOf(t).top; known = true; }
        if (/アピール回数/.test(main)) { a.more += grab(/最大で?(\d+)回/, t) || grab(/(\d+)回増加/, main) || 1; known = true; }
        if (/対象[がを].*名増加/.test(main)) { a.people = Math.min(6, a.people + (grab(/最大で?(\d+)名/, t) || grab(/(\d+)名増加/, main) || 1)); known = true; }
      }
    }
    if (/再度/.test(main)) {
      const n = grab(/再実行は最大で?(\d+)回/, t) || 1;
      if (/からスキルを実行/.test(main)) again += n;
      else for (const k of refs) { if (hit[k]) hit[k].redo += n; }
      known = true;
    }

    // だれに効くか（直前に出てくる相手）
    const who = at => {
      let last = null;
      for (const m of main.matchAll(/味方(\d+)名|ライバル(\d+)名|ライバル(?=を|の|に)|(?:アピール|効果)対象|自身(?=を|の残り?HP|のHP|に|と)/g)) {
        if (m.index >= at) break;
        last = m;
      }
      if (!last) return ref && hit[ref] ? { side: 'rival', n: targetsOf[ref] } : { side: 'self', n: 1 };
      if (last[1]) return { side: 'ally', n: num(last[1]) };
      if (last[2]) return { side: 'rival', n: num(last[2]) };
      if (last[0] === 'ライバル') return { side: 'rival', n: 1 };
      if (/対象/.test(last[0])) return sides[ref] || { side: 'rival', n: targetsOf[ref] || 1 };
      return { side: 'self', n: 1 };
    };
    const w = (conditional ? 0.5 : 1) * half;
    // 状態を付ける
    for (const m of main.matchAll(/(\d+)ターンの?間?、?((?:「[^」]+」(?:状態)?と?、?)+)(?:状態)?に(?:する|し)/g)) {
      const names = [...m[2].matchAll(/「([^」]+)」/g)].map(x => x[1]);
      const p = who(m.index);
      const prob = (grab(/(\d+)%の確率で$/, main.slice(0, m.index)) || 100) / 100;
      for (const name of names) {
        const s = states[name] || ONE;
        if (p.side === 'ally') { r.support += w * p.n * num(m[1]) * buffValue(s); r.tags.add('味方を強化'); }
        else if (p.side === 'rival') { r.disrupt += w * p.n * num(m[1]) * prob * debuffValue(s); r.leak += w * Math.min(p.n, FEW) * num(m[1]) * prob * s.leak / 2; r.tags.add(s.stop ? '行動を止める' : s.noHeal ? '回復を止める' : '相手を弱める'); }
        if (p.side === 'self' || /自身と/.test(main.slice(0, m.index))) r.self.push({ name, turns: num(m[1]), w: w * 0.5, s });
      }
      sides[mark] = p; known = true;
    }
    // 回復
    for (const m of main.matchAll(new RegExp(`HPを([^、]*?)${N}%分?回復`, 'g'))) {
      const p = who(m.index + 1);
      if (p.side === 'ally') { r.support += w * p.n * 3 * clamp(range(m[2]) / 50, 0.5, 2); r.tags.add('味方を回復'); }
      else r.tags.add('自分を回復');
      if (p.side !== 'ally') r.selfHeal = (r.selfHeal || 0) + w * clamp(range(m[2]) / 50, 0.5, 2);
      sides[mark] ||= p; known = true;
    }
    // 解除
    for (const m of main.matchAll(/デバフ・サゲ効果(?:状態)?を(?:(\d+)つ|全て|すべて)?(?:全て)?解除/g)) {
      const p = who(m.index);
      if (p.side === 'ally') { r.support += w * p.n * (m[1] ? num(m[1]) : 2); r.tags.add('不調を解除'); }
      sides[mark] ||= p; known = true;
    }
    for (const m of main.matchAll(/バフ・アゲ効果(?:状態)?を(?:(\d+)つ|全て|すべて)?(?:全て)?解除/g)) {
      if (/デバフ・サゲ効果と?$/.test(main.slice(0, m.index))) continue;
      const a = hit[mark] || hit[ref];
      const n = a ? a.people * (/各アピール/.test(t) || a === hit[mark] ? Math.min(a.times, 5) : 1) : who(m.index).n;
      r.disrupt += w * n * (m[1] ? num(m[1]) : 3); r.tags.add('強化を消す'); known = true;
    }
    if (!sides[mark]) { const m = main.match(/味方(\d+)名/); sides[mark] = m ? { side: 'ally', n: num(m[1]) } : hit[mark] ? { side: 'rival', n: hit[mark].people } : ref ? sides[ref] : undefined; }
    // 数えないと決めている物（会心、命中、耐性、反射、状態の強まり、自分の状態を消す）
    if (!known && /(?:会心|命中|回避|耐性|貫通|リフレクト|HP吸収)|効果倍率|増加倍率|回復倍率|低下倍率|状態に変更|解除数|ターン数|確率|対象[がを].*増加|無視|SP|自身の「[^」]+」状態を解除|状態を「[^」]+」状態にする|-\d+%する/.test(main)) known = true;
    if (!known) { r.unknown++; (r.unknownText ||= []).push(t); }
  }

  const list = Object.values(hit);
  let plainSum = 0, fullSum = 0;
  const wide = { plain: 0, full: 0 }, focus = { plain: 0, full: 0 }, cut = { plain: 0, full: 0 };
  for (const a of list) {
    const base = a.people0 ?? a.people;
    const plain = a.rel ? a.rel * plainSum * a.people : (a.m + a.f) * base * a.times;
    const full = a.rel ? a.rel * fullSum * a.people * a.redo : (Math.min((a.m + a.add) * Math.min(a.mul, 20), a.cap || Infinity) + (a.f + a.extra) * Math.min(a.fmul, 20)) * a.people * (a.times + a.more) * Math.min(a.redo, 6);
    if (!a.cond) plainSum += plain * a.half;
    fullSum += full * a.half;
    const to = a.people >= 3 ? wide : focus;
    if (!a.cond) to.plain += plain * a.half;
    to.full += full * a.half;
    const c0 = a.rel ? a.rel * cut.plain : a.cut * Math.min(base, FEW) * a.times;
    const c1 = a.rel ? a.rel * cut.full : (a.cut + a.cutMore) * Math.min(a.fmul, 20) * Math.min(a.people, FEW) * (a.times + a.more) * Math.min(a.redo, 6);
    if (!a.cond) cut.plain += c0 * a.half;
    cut.full += c1 * a.half;
    r.hits += a.times;
    r.targets = Math.max(r.targets, a.people);
  }
  cut.plain += r.leak; cut.full += r.leak;
  r.wide = wide; r.focus = focus; r.cut = cut;
  if (cut.full) r.tags.add('相手のHPを割合で削る');
  r.plain = plainSum; r.full = Math.max(fullSum * Math.min(again, 3), plainSum);
  if (r.hits) r.tags.add(r.targets >= 4 ? '大人数へ' : r.targets === 1 ? '1人に集中' : '数人へ');
  return r;
}
let sides = {};

export function scoreCard(card, u = UNITS) {
  const passive = card.passive.flatMap(p => p.effect);
  const ptext = passive.join('\n');
  const pstates = readStates(ptext);
  const skills = card.skills.map(s => { sides = {}; return readSkill(s.text, { ...pstates, ...readStates(s.text) }, u); });
  // アドバンス・アンコールは、いつも出るわけではないので半分で数える
  const extra = passive.filter(e => /^※(?:アドバンス|アンコール)スキル/.test(e)).map(e => { sides = {}; return readSkill(e.replace(/^※[^:：]+[:：]/, ''), pstates, u); });

  const appeal = passive.reduce((a, e) => a + grab(new RegExp(`^アピール力を${N}%アップ`), e), 0);
  const hp = passive.reduce((a, e) => a + grab(new RegExp(`^HP上限を${N}%アップ`), e), 0);
  const auto = passive.reduce((a, e) => a + grab(new RegExp(`^自動HP回復を\\+${N}%`), e), 0);
  const drain = passive.reduce((a, e) => a + grab(new RegExp(`^HP吸収を\\+${N}%`), e), 0);
  const revive = passive.reduce((a, e) => { const m = e.match(/(\d+)度だけ.*リタイアした時.*?(\d+)%分回復/); return a + (m ? num(m[1]) * num(m[2]) : 0); }, 0);

  const self = [];
  for (const e of passive) for (const m of e.matchAll(/(?:^|、)自身を(\d+)ターンの間((?:「[^」]+」(?:状態)?と?)+)/g)) {
    if (/^※/.test(e)) continue;
    for (const x of m[2].matchAll(/「([^」]+)」/g)) self.push({ name: x[1], turns: num(m[1]), w: /ライブ開始時/.test(e) || /^自身を/.test(e) ? 1 : 0.5, s: pstates[x[1]] || ONE });
  }
  const extraSelf = extra.flatMap(x => x.self.map(s => ({ ...s, w: s.w * 0.5 })));
  const all = [...self, ...skills.flatMap(s => s.self.map(x => ({ ...x, w: x.w * 0.5 }))), ...extraSelf];
  const share = x => x.w * Math.min(x.turns, 6) / 6;
  const sum = f => all.reduce((a, x) => a + f(x.s) * share(x), 0);

  const up = appeal + sum(s => s.up);
  const mid = s => (s.plain ? Math.sqrt(s.plain * s.full) : s.full / 2);
  const attack = (skills.reduce((a, s) => a + mid(s), 0) / skills.length + extra.reduce((a, s) => a + mid(s), 0) / 4) * (1 + up / 100);

  const part = k => skills.reduce((a, s) => a + mid(s[k]), 0) / skills.length * (1 + up / 100);
  // 割合で削る分は、自分のアピール力が上がっても増えないので、そのまま数える
  const cut = skills.reduce((a, s) => a + mid(s.cut), 0) / skills.length + extra.reduce((a, s) => a + mid(s.cut), 0) / 4;
  const keep = all.reduce((a, x) => a * (1 - Math.min(0.9, x.s.cut / 100 + (x.s.def / (100 + x.s.def)) / 2 + x.s.dodge / 200) * share(x)), 1);
  const guard = all.reduce((a, x) => a + x.s.guard * 30 * x.w, 0);
  const heal = (auto + sum(s => s.heal)) * 4 + drain * 2 + skills.reduce((a, s) => a + (s.selfHeal || 0) * 15, 0) / 2;
  const defense = (100 + hp) * (1 + (revive + guard + heal) / 100) / Math.max(keep, 0.15);

  const avg = k => skills.reduce((a, s) => a + s[k], 0) / skills.length + extra.reduce((a, s) => a + s[k], 0) / 4;
  const counter = self.reduce((a, x) => a + x.s.counter / 100 * x.turns / 2 * x.w, 0);
  const tags = new Set([...skills, ...extra].flatMap(s => [...s.tags]));
  if (revive) tags.add('復活');
  if (self.some(x => x.s.guard)) tags.add('とどめを無効');
  const steps = [...skills, ...extra].reduce((a, s) => a + s.steps, 0);
  const unknown = [...skills, ...extra].reduce((a, s) => a + s.unknown, 0);
  return {
    raw: { attack, defense, support: avg('support'), disrupt: avg('disrupt') + counter, wide: part('wide'), focus: part('focus'), last: revive + guard + heal, cut },
    skills: skills.map(s => ({ plain: Math.round(s.plain), full: Math.round(s.full), targets: s.targets, hits: s.hits })),
    up: Math.round(appeal), hp: Math.round(hp), tags: [...tags], steps, unknown,
    unknownText: [...skills, ...extra].flatMap(s => s.unknownText || []),
  };
}

export const AXES = ['attack', 'defense', 'support', 'disrupt'];
/** 遊び方ごとの重さ（合わせて100）。wide=3人以上へのアピール、focus=1〜2人へのアピール、last=復活・無効化・回復で長くもつ力、cut=相手のHPを割合で削る力。
 *  ルールから考えた見立てで、ゲームが決めている数ではない。画面の説明（js/views/nogifra.ts の MODES）とそろえる */
export const MODES = {
  challenge: { cut: 45, focus: 15, defense: 15, disrupt: 15, support: 10 },
  produce: { wide: 50, last: 20, attack: 15, defense: 15 },
  match: { attack: 45, disrupt: 30, defense: 25 },
  tour: { last: 40, defense: 25, attack: 25, disrupt: 10 },
  encore: { last: 40, support: 30, defense: 15, attack: 15 },
};
const PARTS = [...AXES, 'wide', 'focus', 'last', 'cut'];

/** 生の値を、全カードの中での位置（0〜100点）に直す。総合は得意な役割ほど重く数える（60:25:10:5） */
export function rankAll(cards, u = UNITS) {
  const rows = cards.map(c => ({ card: c, ...scoreCard(c, u), score: {} }));
  for (const k of PARTS) {
    // 割合で削るカードは全体の一部なので、持っているカードどうしで比べる（持っていなければ0点）
    const v = rows.map(r => r.raw[k]).filter(x => k !== 'cut' || x > 0).sort((a, b) => a - b);
    for (const r of rows) {
      const below = v.filter(x => x < r.raw[k]).length, same = v.filter(x => x === r.raw[k]).length;
      r.score[k] = r.raw[k] <= 0 ? 0 : (below + same / 2) / v.length * 100;
    }
  }
  for (const r of rows) {
    const s = AXES.map(k => r.score[k]).sort((a, b) => b - a);
    r.score.total = s[0] * 0.6 + s[1] * 0.25 + s[2] * 0.1 + s[3] * 0.05;
    for (const [mode, w] of Object.entries(MODES)) r.score[mode] = Object.entries(w).reduce((a, [k, n]) => a + r.score[k] * n, 0) / 100;
  }
  return rows;
}
