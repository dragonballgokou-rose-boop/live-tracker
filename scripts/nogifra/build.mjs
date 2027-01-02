#!/usr/bin/env node
// 乃木フラのカードを取り込み、public/nogifra.json を作る。
// 元: 「乃木フラ スキルフローチャート図鑑」（個人制作・非公式）。
//   アプリに入れるのは、カードの名前・衣装・タイプ、文面から数えた数字、効果を短く言いかえた行（explain.mjs）。図鑑の文、図、画像は写さない。
// 元が読めない、または様子がおかしい時は、前のデータを残して終わる。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rankAll, topTypes, AXES, MODES, JOBS } from './score.mjs';
import { detail } from './explain.mjs';
import { pairUp } from './mates.mjs';
import { placeOf } from './place.mjs';
import { debutOf, lookBack } from './next.mjs';

const SITE = 'https://ryomochi0918.github.io/nogifra-characters/';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'public/nogifra.json');
/** 図鑑は「Same numbersMV」と続けて書くので、公式Xの告知と同じ「Same numbers MV」にする */
export const titleOf = s => s.trim().replace(/(?<=\S)MV$/, ' MV').replace(/\s+MV$/, ' MV');
const squash = s => String(s).replace(/\s+/g, '');
/** 画面では、ゲームと同じ「フロント」と言う */
const front = s => s.replace(/場の(?=味方|相手)/g, 'フロントの').replace(/(味方|相手)が場に/g, '$1がフロントに');
const frontAll = x => (typeof x === 'string' ? front(x) : Array.isArray(x) ? x.map(frontAll) : x);

/** 読んだ物が思っていた形かを確かめる。違えば理由を返す */
export function problem(cards, before) {
  if (!Array.isArray(cards) || cards.length < 100) return 'カードの数が少なすぎます';
  if (before && cards.length < before * 0.95) return `カードが減っています（${before} → ${cards.length}）`;
  const bad = cards.find(c => !c?.name || !c.costume || !/^(努力|感謝|笑顔)$/.test(c.attribute) || !/^\d{4}-\d\d-\d\d$/.test(c.addedDate)
    || !Array.isArray(c.skills) || !c.skills.length || c.skills.some(s => typeof s.text !== 'string' || s.text.length > 6000)
    || !Array.isArray(c.passive) || c.passive.some(p => !Array.isArray(p.effect)) || !/^data\/[a-z0-9_]+\/[\w.-]+_skill\d\.mmd$/i.test(c.skills[0].file));
  return bad ? `読めない形のカードがあります（${String(bad?.name).slice(0, 20)}）` : '';
}

/** robots.txt が、この読み方を断っているか（全員あての決まりだけを見る） */
export function refused(robots, pathname) {
  let all = false, fresh = true;
  for (const line of robots.split(/\r?\n/)) {
    const m = line.replace(/#.*/, '').match(/^\s*(user-agent|disallow)\s*:\s*(\S*)/i);
    if (!m) continue;
    if (/user-agent/i.test(m[1])) { all = (fresh ? false : all) || m[2] === '*'; fresh = false; continue; }
    fresh = true;
    if (all && m[2] && pathname.startsWith(m[2].replace(/\*.*$/, ''))) return true;
  }
  return false;
}

export function build(cards, members, now) {
  const gone = new Set(members.filter(m => m.graduated).map(m => squash(m.name)));
  const here = new Set(members.filter(m => !m.graduated).map(m => squash(m.name)));
  // 効果がまったく同じカード（13thバスラなど）は、画面で1行にまとめる
  const same = new Map(), fx = {}, groups = [];
  const rows = rankAll(cards);
  const out = rows.map(r => {
    const c = r.card;
    const key = JSON.stringify([c.skills.map(s => s.text.replace(/\s/g, '')), c.passive.map(p => p.effect)]);
    if (!same.has(key)) { same.set(key, same.size); const d = detail(c, r.types); fx[same.get(key)] = [d.tip, d.lines, d.more ? 1 : 0]; groups.push({ uses: d.uses, where: placeOf(d.said, topTypes(r.score)), said: d.said, lines: d.said.map(x => x[0]), names: [], score: r.score, types: r.types, left: true }); }
    const g = groups[same.get(key)], name = squash(c.name), left = gone.has(name) || !here.has(name);
    g.names.push(name); if (!left) g.left = false;
    const slug = c.skills[0].file.replace(/^data\//, '').replace(/_skill\d\.mmd$/i, '');
    return {
      id: slug, name, costume: titleOf(c.costume), type: c.attribute, tier: /^(?:NOGI|S{0,2}R|UR|LR)$/.test(c.tier) ? c.tier : '', // 知らない値や空なら、画面には出さない
      added: c.addedDate, debut: debutOf(slug, c.addedDate),
      ...(left ? { left: true } : {}),
      same: same.get(key),
      score: Object.fromEntries(['total', ...AXES, ...Object.keys(MODES), ...Object.keys(JOBS)].map(k => [k, Math.round(r.score[k] * 10) / 10])),
      skills: r.skills.map(s => [s.plain, s.full, s.hits ? s.reach ?? s.targets : 0, s.shift ? 1 : 0]),
      kind: r.types, ...(r.unknown ? { part: r.unknown } : {}),
    };
  });
  pairUp(groups).forEach((p, i) => { fx[i] = frontAll([...fx[i], p.mates, p.avoid || '', groups[i].where || 0, groups[i].uses]); });
  return { version: 1, updatedAt: now, source: { name: '乃木フラ スキルフローチャート図鑑', url: SITE }, next: lookBack(out), cards: out, fx };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (/SHOW_NOGIFRA = false/.test(fs.readFileSync(path.join(ROOT, 'js/views/nogifra.ts'), 'utf8'))) { console.log('止めてあるので読みません'); process.exit(0); }
  const before = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
  const local = process.argv[2];
  let cards;
  try {
    if (local) cards = JSON.parse(fs.readFileSync(local, 'utf8'));
    else {
      const ask = url => fetch(url, { headers: { 'User-Agent': 'live-tracker (personal, twice a day)' }, signal: AbortSignal.timeout(60_000) });
      const file = new URL('data/characters.json', SITE), robots = await ask(new URL('/robots.txt', SITE));
      if (robots.status >= 500) throw new Error(`robots.txt が読めません（HTTP ${robots.status}）`);
      if (robots.ok && refused(await robots.text(), file.pathname)) throw new Error('robots.txt で断られています');
      console.log(`robots.txt: HTTP ${robots.status}`);
      const res = await ask(file);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      cards = await res.json();
    }
  } catch (e) { console.log(`::warning::図鑑を読めませんでした。前のデータを残します: ${e.message}`); process.exit(0); }
  const why = problem(cards, before?.cards.length);
  if (why) { console.log(`::warning::${why}。前のデータを残します`); process.exit(0); }
  const members = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/official-members.json'), 'utf8')).members.filter(m => m.group === 'nogi');
  const data = build(cards, members, new Date().toISOString());
  if (before && JSON.stringify([before.cards, before.fx, before.next]) === JSON.stringify([data.cards, data.fx, data.next])) { console.log(`図鑑を読みました（${data.cards.length}枚）。変わりなし`); process.exit(0); }
  const old = new Set(before?.cards.map(c => c.id));
  fs.writeFileSync(OUT, `{"version":1,"updatedAt":${JSON.stringify(data.updatedAt)},"source":${JSON.stringify(data.source)},"next":${JSON.stringify(data.next)},"cards":[\n${data.cards.map(c => JSON.stringify(c)).join(',\n')}\n],\n"fx":{\n${Object.entries(data.fx).map(([k, v]) => `"${k}":${JSON.stringify(v)}`).join(',\n')}\n}}\n`);
  console.log(`${data.cards.length}枚。新しく入ったカード: ${data.cards.filter(c => !old.has(c.id)).slice(0, 10).map(c => `${c.name} ${c.costume}`).join('、') || 'なし'}`);
}
