// ============================================
// Nogifra Ask — 「プロデュースに強いのは？」「菅原咲月のジコチューの使い方」に、乃木フラのカードのデータだけで答える
// ============================================
// 画面を持たない部分。データは public/nogifra.json（読むだけ）。
// 遊び方と役割の名前、順位の並べ方は、乃木フラの画面（js/views/nogifra.ts）の物を ctx で受け取る。ここに書き写さない。

import { K, dayLabel, findTitle, leftover, plain, wordIn, type Say, type SayRow } from './askWords.js';

export interface NfCard { id: string; name: string; costume: string; type: string; tier: string; added: string; left?: boolean; same: number; score: Record<string, number>; kind: string[] }
type Fx = [place: number, role: number, who: string, how: string, what: string, notes: string[]];
type Entry = [tip: string, lines: Fx[], more: 0 | 1, mates: [same: number, order: 0 | 1, give: string, take: string][], avoid: string, where: [slot: string, why: string, challenge?: string, bench?: string] | 0];
export interface NfFile { updatedAt: string; source: { name: string; url: string }; cards: NfCard[]; fx?: Record<string, Entry> }
export interface NfMode { id: string; label: string; sub: string; rule: string; weight: string }
export interface NfContext {
  file: NfFile; modes: NfMode[]; roles: [id: string, label: string][];
  /** 乃木フラの画面の並べ方（rowsFor） */
  rows: (cards: NfCard[], by: string, filter: { member?: string; type?: string; kind?: string; withLeft?: boolean }) => { cards: NfCard[]; place: number }[];
  /** 文の中のメンバー。候補が2人以上なら、その人たち */
  members: (text: string) => string[][];
  /** 今のメンバーではない人の名前 */
  other?: (text: string) => string | null | undefined;
  /** 何期生か。わからなければ 0 */
  gen?: (name: string) => number;
  /** 今開いているカード（効果が同じ組の番号） */
  open?: number | null;
  prev?: NfQuery | null;
  /** 前に出したカード。新しい順 */
  seen: number[];
}
export interface NfQuery { by: string; member: string; kind: string; type: string; bench: '' | 'bench' | 'front'; weak: boolean; card?: number; intent: string }

const ROLE_WORDS: Record<string, RegExp> = { attack: K(/攻撃|火力/), defense: K(/耐久|守り|硬い|固い|倒れにくい|盾|タンク/), heal: K(/回復|ヒール|ヒーラー/), buff: K(/強化/), disrupt: K(/弱体|妨害|止める/) };
/** 効果の探し方。左の言葉で聞かれたら、右の決まりに合う効果を持つカード */
const EFFECTS: [RegExp, string, RegExp][] = [
  [K(/復活/), '復活する', /復活/], [K(/割合|%で削|パーセント|最大HP|HP上限を削/), '相手のHPを割合で削る', /相手のHP上限の|相手の残りHPの|残りHPの[\d.〜]+%を失う/], [K(/無敵|無効/), 'アピールを無効にする', /アピールを無効/],
  [K(/(アピール|ダメージ)(を|が)?(防|減|軽減|弱|カット|受けにく)|被ダメ/), '受けるアピールを減らす', /受けるアピール-/],
  [K(/会心/), '会心を上げる', /会心(?:率|アピール)と?[^、]*\+/], [K(/回避/), '回避率を上げる', /回避率\+/], [K(/命中/), '命中率を上げる', /命中率[^、]*\+/], [K(/リフレクト|反射/), 'リフレクトを付ける', /リフレクト\+/], [K(/吸収/), 'HPを吸収する', /HP吸収/],
  [K(/動けな|スタン|行動不能|足止め/), '相手を動けなくする', /動けない/], [K(/(?<!デ)バフ(?:を)?(?:消|けす|解除|はが)/), '相手のバフを消す', /^バフを/], [K(/デバフ(?:を)?(?:消|けす|解除|治|直)/), '味方のデバフを消す', /デバフを(?:[\dす].*)?消す/],
  [K(/アピール力(?:を)?(?:上|あ)/), 'アピール力を上げる', /アピール力\+/], [K(/回復できな/), '回復をできなくする', /回復できない/],
];
/** 乃木フラの話だとわかる言葉 */
const TOPIC = K(/乃木フラ|乃木ふら|のぎふら|フラクタル|(?<!イオン|クレジット|ポスト|ポイント)カード(?!会員)|デッキ|編成|レアリティ|レア度|スキル|パッシブ|アドバンス|バフ|アタック|ディフェンス|フロント|サポート|最強|強い|強さ|弱い|シナジー|相性|お見立て会?|対抗ツアー|プロデュース|チャレンジ|キミプロ|努力タイプ|感謝タイプ|笑顔タイプ/);
/** 生写真の値段の話だとわかる言葉 */
const MONEY = K(/いくら|値段|価格|相場|レート|円|コンプ|生写真|メルカリ|売れ|高い|安い|ヨリ|チュウ|ヒキ/);

const shortMode = (l: string) => plain(l).replace(/(会|ツアー|ライブ)$/, '');
const modeIn = (t: string, modes: NfMode[]) => modes.find(m => t.includes(plain(m.label))) ?? modes.find(m => shortMode(m.label).length >= 3 && t.includes(shortMode(m.label)) && !(shortMode(m.label) === 'アンコール'));
const costumesOf = (f: NfFile) => [...new Set(f.cards.map(c => c.costume))];
const statesOf = (f: NfFile) => new Set(Object.values(f.fx ?? {}).flatMap(e => e[1].flatMap(l => [...[l[4], ...l[5]].join(' ').matchAll(/「([^」]{2,8})」/g)].map(m => m[1]!))));

/** 乃木フラの質問か。onScreen は、乃木フラの画面を開いている時 */
export function isNogifra(text: string, ctx: NfContext, onScreen: boolean): boolean {
  const t = plain(text);
  if (MONEY.test(t) && !/乃木フラ|フラクタル/.test(t) && !(/高イ/.test(t) && ctx.roles.some(([, l]) => t.includes(plain(l))))) return false;
  if (TOPIC.test(t) || modeIn(t, ctx.modes)) return true;
  if (/使イ方|ドウ使|何番目|置ク|置キ|役割/.test(t) && (ctx.open != null || ctx.seen.length || findTitle(t, costumesOf(ctx.file)))) return true;
  if (K(/どう使|使い方|使える|付/).test(t) && [...statesOf(ctx.file)].some(s => t.includes(plain(s)))) return true;
  if (K(/使える|使うべき/).test(t) && ctx.members(text).length) return true;
  const c = findTitle(t, costumesOf(ctx.file));
  // 「チートデイの賀喜は何位？」。曲の話なら、曲の方で答える
  if (c && ctx.members(removeWord(text, c.word)).length && !K(/曲|聴|聞|披露|歌|セトリ|ライブ/).test(t)) return true;
  if (!onScreen) return false;
  return !!findTitle(t, costumesOf(ctx.file), false) || ctx.roles.some(([k]) => ROLE_WORDS[k]?.test(t)) || /^(コレ|コノ|ルール|新シイ|一番|トップ)/.test(t);
}

const call = (c: NfCard) => (/「/.test(c.costume) ? `${c.name}『${c.costume}』` : `${c.name}「${c.costume}」`);
/** 長い効果の文は、聞かれた所だけにする */
const clip = (s: string, hit: (x: string) => boolean) => { if (s.length <= 34) return s; const p = s.split('、'), i = p.findIndex(hit); return i > 0 ? `${p[0]!.includes('：') ? `${p[0]!.split('：')[0]}：` : ''}${p[i]}` : p[0]!; };
const pts = (n: number) => `${Math.round(n)}点`;

export function askNogifra(text: string, ctx: NfContext): { say: Say; query?: NfQuery; cards?: number[] } {
  const { file, modes, roles } = ctx, label = (id: string) => (id === 'total' ? '総合' : roles.find(r => r[0] === id)?.[1] ?? modes.find(m => m.id === id)?.label ?? id);
  const bySame = (n: number) => { const all = file.cards.filter(c => c.same === n); return all.find(c => !c.left) ?? all[0]; };
  const no = (text: string, examples?: string[]) => ({ say: { type: 'no', text, examples } as Say });
  let t = plain(text);

  // ── 読む ──
  const compare = K(/どっち|どちら|比べ|比較|対決|VS/).test(t), both = K(/この2枚|2枚|この二枚|この2つ/).test(t);
  if (compare || both) { const two = pairOf(text, ctx); if (two) return versus(two, t);
    if (both) return no('どの2枚か、わかりませんでした。カードを1枚ずつ開いてから聞くか、名前と衣装を2つ入れてください。', ['賀喜遥香のMonopolyと菅原咲月のジコチュー、どっちが強い？']); }
  const mode = modeIn(t, modes);
  if (mode) t = t.replace(plain(mode.label), ' ').replace(shortMode(mode.label), ' ');
  const states = statesOf(file), state = [...states].filter(s => t.includes(plain(s)) && !/特殊|不調$/.test(s)).sort((a, b) => b.length - a.length)[0];
  const effect = EFFECTS.find(([re]) => re.test(t));
  const bench = K(/サポート(枠|に(置|お|入|出)|の?(上|下)のほう)|控え|あとから(出|強)/).test(t) || (/サポート/.test(t) && !roles.some(r => r[1] === 'サポート')) ? 'bench' : K(/フロント/).test(t) ? 'front' : '';
  const slot = /([1-6])番目?/.exec(t)?.[1] ?? (K(/センター|先に動|最初に動/).test(t) ? '1' : '');
  const typed = ['努力', '感謝', '笑顔'].find(x => t.includes(x)) ?? '';
  let role = '';
  const w = bench === 'bench' ? t.replace(/サポート/g, '') : t;
  // 「デバフ」の中の「バフ」を読まないように、長い名前から
  for (const [k, l] of [...roles].sort((a, b) => b[1].length - a[1].length)) if (w.includes(plain(l))) { role = k; break; }
  if (!role) role = Object.keys(ROLE_WORDS).find(k => ROLE_WORDS[k]!.test(w)) ?? '';
  // 「バフが強い」は型で絞る。「相手のバフを消す」のような効果の質問は、効果で探す
  const costume = findTitle(t, costumesOf(file));
  const cut = costume ? t.replace(costume.word, ' ') : t;
  const named = people(costume ? removeWord(text, costume.word) : text, ctx);
  const unsure = named.find(x => x.length > 1);
  if (unsure) return { say: { type: 'pick', text: '誰のことですか？', options: unsure.map(n => ({ label: n, ask: swapName(text, n, ctx) })) } };
  const member = named[0]?.[0] ?? '';

  const has = (re: RegExp) => K(re).test(cut), gen = ctx.gen ? +(/([3-6])期/.exec(cut)?.[1] ?? 0) : 0, genOk = (c: NfCard) => !gen || ctx.gen!(c.name) === gen;
  const gone = !member && ctx.other?.(text);
  if (gone) return no(`${gone.replace(/\s/g, '')}のカードは、ありません。`, examples());
  const wantMates = has(/相性|組ませ|組み合わせ|組む|シナジー|一緒に/), wantWhere = has(/どこに|置く場所|置き場|何番目|配置|(フロント|サポート枠?)(と|か|or)/) || (has(/置く|置いた|出す/) && has(/どこ|フロント/)), wantRank = has(/何位|順位|点数|何点|評価|ランク/), wantFx = has(/スキル|効果|パッシブ|アドバンス/), wantUse = has(/使い方|どう使|使いどころ|説明|どんな|どう(です|なの|$)/);
  const pointed = has(/^(これ|このカード|そのカード|この子|今のカード)|このカード|これ(は|の|って|どう)/);

  if (has(/編成(を)?(組|作|考|教)|デッキ(を)?(組|作|考|教)|(おすすめ|最強)の?(編成|デッキ)|勝ち方|勝てる/)) return no('編成を組むことや、相手との勝ち負けは、まだ答えられません。役割ごとの強いカードと、置く場所なら答えられます。', [`${modes.find(m => m.id === 'match')?.label ?? modes[0]!.label}でサポート枠に置くなら誰？`, 'バフが強いのは？', 'デバフのカードは？']);
  if (mode && has(/ルール|どんな(遊び|ライブ|モード)|って(何|なに)|とは|仕組み/)) return { say: { type: 'say', title: mode.label, sub: mode.sub, tips: [{ text: mode.rule }, { head: '点の重さ（見立て）', text: mode.weight }], chips: [`${mode.label}に強いのは？`] }, query: base({ by: mode.id, intent: 'top' }) };
  if (!mode && has(/ルール|遊び方/)) return { say: { type: 'pick', text: 'どの遊び方のルールですか？', options: modes.map(m => ({ label: m.label, ask: `${m.label}のルールは？` })) } };
  if (has(/レアリティ|レア度|何レア/)) { const n = new Map<string, number>(); for (const c of file.cards) n.set(c.tier || '不明', (n.get(c.tier || '不明') ?? 0) + 1); return { say: { type: 'say', title: 'レアリティ', rows: [...n].sort((a, b) => b[1] - a[1]).map(([l, c]) => ({ label: l, value: `${c}枚` })), note: 'アプリに入っているカードの分です。' } }; }
  if (has(/点(の|は)?(付け方|つけ方|どう|どうやって|計算)|何で点/)) return { say: { type: 'say', title: '点の付け方', tips: [{ text: 'カードの効果の文から数えた目安です。全部のカードの中の位置を、0〜100点にしています。実戦の強さとは違うことがあります。くわしくは、乃木フラの画面の下の「点の付け方」にあります。' }] } };

  // ── どのカードか ──
  let list = file.cards.filter(c => (!member || c.name === member) && (!costume || costume.titles.includes(c.costume)) && (!typed || c.type === typed) && genOk(c));
  // 「筒井あやめの混乱のやつ」は、その効果を持つカードだけ
  if (member && state) { const own = list.filter(c => (file.fx?.[String(c.same)]?.[1] ?? []).some(l => [l[4], ...l[5]].join(' ').includes(`「${state}」`))); if (own.length) list = own; }
  let card: NfCard | undefined;
  if (costume) {
    if (!list.length) {
      const own = file.cards.filter(c => c.name === member);
      return no(member ? `${member}の「${costume.titles[0]}」は、カードの一覧にありません。${own.length ? '' : `${member}のカードは、まだ入っていません。`}` : `「${costume.titles[0]}」のカードは、ありません。`, own.length ? [`「${costume.titles[0]}」のカードは誰がいる？`, `${member}のカード一覧`] : undefined);
    }
    if (new Set(list.map(c => c.same)).size === 1) card = list.find(c => c.name === member) ?? list[0];
    else if (member) return { say: pickCard(`${member}の、どのカードですか？`, list) };
  } else if (pointed || (!member && !mode && !role && !state && !effect && !bench && (wantMates || wantWhere || wantRank || wantFx || wantUse))) {
    const n = ctx.open ?? ctx.seen[0];
    if (n == null) return no('どのカードのことか、わかりませんでした。名前と衣装を入れて聞いてください。', examples());
    card = bySame(n);
  } else if (member && !mode && !role && !bench && (wantMates || wantWhere || wantFx || wantUse || (wantRank && !has(/一番/)))) {
    if (list.length === 1) card = list[0];
    else if (list.length) return { say: pickCard(`${member}の、どのカードですか？`, list) };
  }
  if (member && !file.cards.some(c => c.name === member)) return no(`${member}のカードは、まだ入っていません。`, examples());

  if (card) return one(card);
  // 読めなかった言葉があるのに、ほかの物で答えない。効果の文に出てくる言葉なら、それで探す
  const odd = leftover(cutNames(cut, text, ctx), NF_FILL).filter(w => ![state && plain(state), typed].includes(w))[0];
  if (odd && !effect && !state) {
    const hit = ctx.rows(file.cards, mode?.id ?? 'total', { member, type: typed }).flatMap(r => { const l = (file.fx?.[String(r.cards[0]!.same)]?.[1] ?? []).find(l => plain([l[4], ...l[5]].join(' ')).includes(odd)); return l && genOk(r.cards[0]!) ? [{ r, l }] : []; });
    if (!hit.length) return no(`「${wordIn(text, odd)}」が何のことか、わかりませんでした。`, examples());
    return { say: { type: 'say', title: `効果に「${wordIn(text, odd)}」が出てくるカード`, sub: `${hit.length}組を、${label(mode?.id ?? 'total')}の点の高い順に`, rows: hit.slice(0, 6).map(({ r, l }) => ({ ...row(r.cards[0]!, mode?.id ?? 'total', r), sub: `${r.cards[0]!.costume}\n${l[2]}に ${clip(l[4], x => plain(x).includes(odd))}` })), more: Math.max(0, hit.length - 6) }, cards: hit.slice(0, 6).map(x => x.r.cards[0]!.same) };
  }

  // ── 衣装だけ ──
  const q = base({ by: mode?.id ?? (role && !has(/型|カード|一覧/) ? role : 'total'), member, kind: role, type: typed, bench, weak: has(/弱い|最下位|ワースト/), intent: 'top' });
  if (costume) return { say: top(`${costume.titles.length > 1 ? costume.word : `「${costume.titles[0]}」`}のカード`, ctx.rows(file.cards, q.by, { withLeft: true }).map(r => ({ ...r, cards: r.cards.filter(c => list.includes(c)) })).filter(r => r.cards.length), q.by, 16), query: q };

  // 「お見立て会なら？」「デバフは？」は、前の質問の一部だけ替える
  const p = ctx.prev, bare = plain(text).length <= 14 && !has(/強い|一番|最強|カード|一覧|誰|だれ|どれ/);
  if (p && bare) {
    if (p.card != null && !member) { const c = bySame(p.card); if (c && mode) return one(c, mode.id); }
    // 遊び方の順位を見ている時の「デバフは？」は、その遊び方のままデバフのカードにしぼる
    if (!mode) q.by = role && !modes.some(m => m.id === p.by) ? role : p.by;
    if (!member && p.card == null) q.member = p.member;
    if (!role && (mode || member)) q.kind = p.kind;
    if (!typed) q.type = p.type;
    if (!bench) q.bench = p.bench;
  }
  if (has(/新しい|最新|新カード|新しく|追加|最近/)) {
    const fresh = [...file.cards].filter(c => (!q.member || c.name === q.member) && (!q.type || c.type === q.type)).sort((a, b) => b.added.localeCompare(a.added)).slice(0, 5);
    const d = fresh[0]?.added ?? '';
    return { say: { type: 'say', title: `${q.member ? `${q.member}の` : ''}新しいカード`, rows: fresh.map(c => ({ ...row(c, 'total'), value: dayLabel(c.added), small: c.kind.map(label).join('・') })), note: d ? '日にちは、図鑑に入った日です。' : undefined }, query: q, cards: fresh.map(c => c.same) };
  }
  if (has(/何枚|枚数|何種/)) {
    const n = list.filter(c => (!role || c.kind.includes(role))).length;
    return { say: { type: 'say', title: `${[member && `${member}の`, typed && `${typed}タイプの`, role && `${label(role)}の`].filter(Boolean).join('') || '乃木フラの'}カード`, big: `${n}枚`, chips: member ? [`${member}のカード一覧`] : ['新しいカードは？'] }, query: q };
  }

  // ── 効果で探す ──
  if ((state || effect) && !(role && !state && !has(/付|消|でき|上げ|復活|割合/) && effect![1] === '')) {
    const re = state ? new RegExp(`「${state}」`) : effect![2], name = state ? `「${state}」が付く` : effect![1];
    // 自分にだけ付くか、味方か相手かは、行に書く
    const hits = (c: NfCard) => (file.fx?.[String(c.same)]?.[1] ?? []).filter(l => re.test(l[4]));
    const by = mode?.id ?? 'total', rows = ctx.rows(file.cards, by, { member, type: typed }).filter(r => hits(r.cards[0]!).length && genOk(r.cards[0]!));
    if (rows.length) return { say: { type: 'say', title: `${member ? `${member}の、` : ''}${name}カード`, sub: `${rows.length}組を、${label(by)}の点の高い順に`, rows: rows.slice(0, 6).map(r => { const l = hits(r.cards[0]!)[0]!; return { ...row(r.cards[0]!, by, r), sub: `${r.cards[0]!.costume}\n${l[2]}に ${clip(l[4], x => re.test(x))}` }; }), more: Math.max(0, rows.length - 6) }, query: { ...q, intent: 'effect' }, cards: rows.slice(0, 6).map(r => r.cards[0]!.same) };
    if (state) return no(`「${state}」を付けるカードは、見つかりませんでした。`);
  }

  // ── 置く場所で探す ──
  if (q.bench || slot) {
    const by = mode?.id ?? (role || q.by), where = (c: NfCard) => file.fx?.[String(c.same)]?.[5] || null, hard = mode?.id === 'challenge';
    const at = (c: NfCard) => { const x = where(c); return x ? (hard && x[2] ? x[2] : x[0]) : ''; };
    const fit = (c: NfCard) => (q.bench === 'bench' ? /^サポート枠/.test(at(c)) : slot ? inSlot(at(c), +slot) : /^フロント/.test(at(c)));
    const all = ctx.rows(file.cards, by, { member: q.member, type: q.type, kind: q.kind }).filter(r => genOk(r.cards[0]!)), rows = all.filter(r => fit(r.cards[0]!)), also = q.bench === 'bench' ? all.filter(r => at(r.cards[0]!) === 'どちらでも') : [];
    const line = (r: { cards: NfCard[]; place: number }): SayRow => { const c = r.cards[0]!, x = where(c)!; return { ...row(c, by, r), sub: `${c.costume}\n${(at(c) === 'どちらでも' ? 'どちらでも' : at(c).split('。')[0])}・${c.kind.map(label).join('・')}` }; };
    const what = q.bench === 'bench' ? 'サポート枠' : slot ? `フロントの${slot}番目` : 'フロント';
    if (!rows.length && !also.length) return no(`${q.member ? `${q.member}の` : ''}${what}に向くカードは、見つかりませんでした。`, examples());
    const shown = rows.slice(0, 6);
    return { say: { type: 'say', title: `${q.member ? `${q.member}の、` : ''}${what}に向くカード`, sub: `${label(by)}の点の高い順`, rows: shown.map(line), more: Math.max(0, rows.length - 6),
      fold: also.length ? { label: `フロントでもサポート枠でもよいカード（${also.length}）`, rows: also.slice(0, 6).map(line) } : undefined,
      note: '置く場所は、効果の文と遊ぶ人の話からの目安です。' }, query: { ...q, by }, cards: shown.map(r => r.cards[0]!.same) };
  }

  // ── 順位 ──
  let rows = ctx.rows(file.cards, q.by, { member: q.member, type: q.type, kind: q.kind && q.by !== q.kind ? q.kind : '' }).filter(r => genOk(r.cards[0]!));
  if (!rows.length) return no('当てはまるカードがありません。', examples());
  const only = !!q.member && !mode && !role && !has(/強い|最強|一番|おすすめ/);
  const how = [gen && `${gen}期生の`, q.member && `${q.member}の`, q.type && `${q.type}タイプの`, q.kind && q.by !== q.kind && `${label(q.kind)}の`].filter(Boolean).join('');
  const title = only ? `${q.member}のカード` : q.kind && q.by === 'total' ? `${how}カード` : q.by === 'total' ? `${how}総合で${q.weak ? '低い' : '強い'}カード` : mode || modes.some(m => m.id === q.by) ? `${label(q.by)}に${q.weak ? '向かない' : '強い'}、${how}カード`.replace('、カード', 'カード') : `${how}${label(q.by)}が${q.weak ? '弱い' : '強い'}カード`;
  if (q.weak) rows = [...rows].reverse();
  const say = top(title, rows, q.by, only ? 20 : 6);
  return { say: { ...say, ...(mode && say.type === 'say' ? { chips: [`${mode.label}のルールは？`] } : {}) } as Say, query: q, cards: rows.slice(0, 6).map(r => r.cards[0]!.same) };

  // ── 部品 ──
  function base(x: Partial<NfQuery>): NfQuery { return { by: 'total', member: '', kind: '', type: '', bench: '', weak: false, intent: '', ...x }; }
  function examples(): string[] { return [`${modes[1]?.label ?? modes[0]!.label}に強いのは？`, '賀喜遥香のカード一覧', 'デバフのカードは？']; }
  function row(c: NfCard, by: string, r?: { cards: NfCard[]; place: number }): SayRow {
    return { label: `${c.name}${r && r.cards.length > 1 ? ` ほか${r.cards.length - 1}人` : ''}`, sub: `${c.costume}\n${c.kind.map(label).join('・')}`, value: pts(c.score[by] ?? 0), small: r ? `${label(by)} ${r.place}位` : undefined, ask: `${call(c)}の使い方`, face: c.id };
  }
  function top(title: string, rows: { cards: NfCard[]; place: number }[], by: string, max: number): Say {
    return { type: 'say', title, sub: /カード$/.test(title) && by === 'total' ? '総合の点の高い順' : undefined, rows: rows.slice(0, max).map(r => row(r.cards[0]!, by, r)), more: Math.max(0, rows.length - max), note: '点は、効果の文から数えた目安です。' };
  }
  function pickCard(text: string, list: NfCard[]): Say {
    const tail = wantMates ? 'と相性のいいカードは？' : wantWhere ? 'はどこに置く？' : wantFx ? 'の効果' : wantRank ? `は${mode ? `${mode.label}で` : ''}何位？` : 'の使い方';
    return { type: 'pick', text, options: [...list].sort((a, b) => (b.score.total ?? 0) - (a.score.total ?? 0)).map(c => ({ label: c.costume, sub: c.kind.map(label).join('・'), ask: `${call(c)}${tail}` })) };
  }
  /** その見方での順位 */
  function placeOf(c: NfCard, by: string): string { const r = ctx.rows(file.cards, by, { member: c.name }).find(r => r.cards.some(x => x.same === c.same)); return r ? `${r.place}位` : ''; }

  function one(c: NfCard, by = mode?.id): { say: Say; query: NfQuery; cards: number[] } {
    const e = file.fx?.[String(c.same)], out = { query: base({ card: c.same, by: by ?? 'total', member: c.name, intent: 'card' }), cards: [c.same] };
    const title = c.name, sub = `${c.costume}・${c.type}タイプ・${c.kind.map(label).join('と')}`, me = call(c), where = e?.[5] || null;
    const more = (not: string) => [[`${me}の使い方`, 'use'], [`${me}はどこに置く？`, 'where'], [`${me}と相性のいいカードは？`, 'mates'], [`${me}の効果`, 'fx']].filter(x => x[1] !== not).map(x => x[0]!);
    const spots: { head: string; strong: string; text: string }[] = where ? [
      { head: '置く場所の目安', strong: where[0], text: `${where[1]}。` },
      ...(where[2] ? [{ head: `${modes.find(m => m.id === 'challenge')?.label ?? 'チャレンジ'}の時`, strong: where[2].split('。')[0]!, text: `${where[2].slice(where[2].indexOf('。') + 1)}。` }] : []),
      ...(where[3] ? [{ head: 'サポート枠に置くなら', strong: where[3].split('。')[0]!, text: `${where[3].slice(where[3].indexOf('。') + 1)}。` }] : []),
    ] : [];
    const spot = spots[0];
    if (wantMates) {
      const rows = (e?.[3] ?? []).flatMap(([same, order, give, take]) => { const o = bySame(same); return o ? [{ ...row(o, 'total'), label: o.name, sub: `${o.costume}\n${order ? '先にこのカード' : '先に相手'}：${give}\nあと：${take}`, value: '', small: '' }] : []; });
      if (!rows.length) return { say: { type: 'no', text: `${me}と、効果の条件が合うカードは見つかりませんでした。`, examples: more('mates').slice(0, 2) }, ...out };
      return { say: { type: 'say', title, sub, face: c.id, tips: [{ head: '相性のいいカード', text: e?.[4] ?? '' }], rows, note: '効果の文だけで選んだ組です。実戦では試していません。', chips: more('mates') }, ...out };
    }
    if (wantWhere) return { say: where ? { type: 'say', title, sub, face: c.id, tips: spots, note: 'センターを1番目と数えています。', chips: more('where') } : { type: 'no', text: `${me}の置く場所は、効果の文からは言えません。` }, ...out };
    if (wantFx) {
      const PLACE = ['', 'スキル1', 'スキル2', 'パッシブ', 'アドバンス', 'アンコール'], only = has(/パッシブ/) ? [3] : has(/アドバンス/) ? [4] : /スキル([12])/.exec(cut) ? [+/スキル([12])/.exec(cut)![1]!] : [1, 2, 3, 4, 5];
      const lines = (e?.[1] ?? []).filter(l => only.includes(l[0])), by = new Map<number, string[]>();
      for (const l of lines) by.set(l[0], [...(by.get(l[0]) ?? []), `${l[2]}${l[3] ? `（${l[3]}）` : ''}：${l[4]}${l[5].length ? `（${l[5].join('、')}）` : ''}`]);
      if (!by.size) return { say: { type: 'no', text: `${me}の効果は、読み取れていません。` }, ...out };
      return { say: { type: 'say', title, sub, face: c.id, tips: [...by].map(([p, x]) => ({ head: PLACE[p] ?? '', text: x.join('\n') })), chips: more('fx') }, ...out };
    }
    const views = ['total', ...modes.map(m => m.id)].filter(k => (c.score[k] ?? 0) > 0).map(k => ({ label: label(k), value: pts(c.score[k]!), small: placeOf(c, k) }));
    if (wantRank || (by && !wantUse)) {
      const k = by ?? (role || 'total');
      return { say: { type: 'say', title, sub, face: c.id, big: `${label(k)} ${placeOf(c, k) || '点なし'}`, rows: views, tips: by && by !== 'total' && e?.[0] ? [{ head: '使い方', text: e[0] }] : undefined, note: '点は、効果の文から数えた目安です。', chips: more('').slice(0, 3) }, ...out };
    }
    return { say: { type: 'say', title, sub, face: c.id, tips: [...(e?.[0] ? [{ head: '使い方', text: e[0] }] : [{ text: '使い方は、効果の文からは言えません。' }]), ...(spot ? [spot] : [])], rows: views, chips: more('use') }, ...out };
  }

  function versus([a, b]: [NfCard, NfCard], t: string): { say: Say; query: NfQuery; cards: number[] } {
    const m = modeIn(t, modes), keys = ['total', ...modes.map(x => x.id)], out = { query: base({ by: m?.id ?? 'total', intent: 'compare' }), cards: [a.same, b.same] };
    if (a.same === b.same) return { say: { type: 'say', title: 'この2枚は、効果が同じです', sub: `${call(a)}と${call(b)}`, tips: a.type === b.type ? undefined : [{ text: `違うのはタイプです（${a.type}と${b.type}）。` }] }, ...out };
    const win = (k: string) => { const d = Math.round(a.score[k] ?? 0) - Math.round(b.score[k] ?? 0); return Math.abs(d) < 3 ? null : d > 0 ? a : b; };
    const by = m?.id ?? 'total', w = win(by), other = m ? [] : keys.slice(1).filter(k => win(k) && win(k) !== w);
    const name = (c: NfCard) => (a.name === b.name ? c.costume : c.name);
    return { say: { type: 'say', title: w ? `${label(by)}は、${name(w)}` : `${label(by)}は、ほぼ同じ`, sub: `${call(a)}\n${call(b)}`,
      rows: [...new Set([by, ...keys])].map(k => ({ label: label(k), value: `${Math.round(a.score[k] ?? 0)} 対 ${Math.round(b.score[k] ?? 0)}`, small: win(k) ? name(win(k)!) : 'ほぼ同じ' })),
      tips: [...(w && other.length ? [{ text: `${other.map(label).join('、')}は、${name(w === a ? b : a)}が上です。` }] : []), { head: name(a), text: role1(a) }, { head: name(b), text: role1(b) }], note: '点は、効果の文から数えた目安です。' }, ...out };
  }
  function role1(c: NfCard): string { return `${c.kind.map(label).join('と')}。${file.fx?.[String(c.same)]?.[0].split('。')[0] ?? ''}。`.replace('。。', '。'); }
}

/** 意味を取り終えた後に残ってよい言葉 */
const NF_FILL = K(/衣装|高い|低い|使うべき|やつ|HPを?回復|必須|必要|欠かせない|べき|アピールを?|乃木フラ|乃木ふら|のぎふら|乃木坂的?フラクタル|フラクタル|カード|一覧|リスト|全部|すべて|見せて|教えて|知りたい|ください|強い(の|順)?|強く|強さ|最強|一番|いちばん|弱い|最下位|ワースト|誰|だれ|どれ|どの|どんな|どう|おすすめ|オススメ|ランキング|順位|何位|点数|何点|評価|ランク|使える|使えば|使って|使い方|使う|使いどころ|使い|いい|良い|よい|向いてる|向いてい?る|向く|置く|置け|置き|置いた|置か|出す|入れる|入れた|場所|サポート枠?|控え|フロント|センター|番目|上のほう|下のほう|先に|最初|動く|タイプ|型|なかで|中で|メンバー|キャラ|ある|いる|持って|付ける|付く|つける|つく|付与|付け|できる|出来る|でき|相手|味方|自分|効果|スキル|パッシブ|アドバンス|新しい|最新|新カード|新しく|追加|された|最近|何枚|枚数|何種|努力|感謝|笑顔|アタック|ディフェンス|デバフ|バフ|攻撃|火力|耐久|守り|硬い|固い|回復|ヒール|ヒーラー|強化|弱体|妨害|止める|遊び|人気|トップ|TOP|ベスト|なら|って|だと|では|です|ます|ですか|んだ|けど|[3-6]期生?|ちゃん|さん|くん|[の中人子枚組番型は\dがにでをもとかへやねよなるたんしっいうえだ]/);
/** 名前の所を空ける */
function cutNames(t: string, text: string, ctx: NfContext): string {
  for (const n of new Set(ctx.file.cards.map(c => c.name))) { if (t.includes(plain(n))) t = t.replace(plain(n), ' '); }
  for (let n = 1; n <= 8; n++) for (let a = 0; a + n <= text.length; a++) { const part = text.slice(a, a + n), k = plain(part); if (k && t.includes(k) && ctx.members(part).length) { t = t.replace(k, ' '); } }
  for (const c of ctx.file.cards) if (c.left && t.includes(plain(c.name).slice(0, 2))) t = t.replace(plain(c.name).slice(0, 2), ' ');
  return t;
}
/** 「フロントの3〜4番目」に、その番号が入るか */
function inSlot(at: string, n: number): boolean {
  if (!/^フロント/.test(at)) return false;
  const m = /(\d)〜(\d)番目/.exec(at);
  // センターは最初に動く。2番目からのカードは、いちばん前に置く物
  return m ? (+m[1]! <= n && n <= +m[2]!) || (n === 1 && m[1] === '2') : true;
}
/** 卒業した人のカードもあるので、名前はカードの方でも探す */
function people(text: string, ctx: NfContext): string[][] {
  const names = [...new Set(ctx.file.cards.map(c => c.name))], t = plain(text), full = names.filter(n => t.includes(plain(n)));
  if (full.length) return full.map(n => [n]);
  const got = ctx.members(text).map(l => l.map(n => names.find(x => plain(x) === plain(n)) ?? n.replace(/\s/g, '')));
  if (got.length) return got;
  const left = [...new Set(ctx.file.cards.filter(c => c.left).map(c => c.name))].filter(n => { const s = plain(n).slice(0, 2); return new RegExp(`${s}($|[ハノガヲトモ]|サン|チャン)`).test(t); });
  return left.length ? [left] : [];
}
/** そろえた言葉 word に当たる所を、元の文から取る */
function removeWord(text: string, word: string): string {
  for (let a = 0; a < text.length; a++) for (let b = a + 1; b <= text.length; b++) { const p = plain(text.slice(a, b)); if (p === word) { while (b < text.length && !plain(text[b])) b++; return `${text.slice(0, a)} ${text.slice(b)}`; } if (p.length > word.length) break; }
  return text;
}
/** 2人以上に読める名前を、選んだ名前に替えた質問にする */
function swapName(text: string, name: string, ctx: NfContext): string {
  for (let n = Math.min(8, text.length); n > 0; n--) for (let a = 0; a + n <= text.length; a++) {
    const part = text.slice(a, a + n), got = ctx.members(part);
    if (got.length === 1 && got[0]!.length > 1 && !ctx.members(part.slice(1)).length && !ctx.members(part.slice(0, -1)).length) return `${text.slice(0, a)}${name}${text.slice(a + n)}`;
  }
  return `${name}の${text}`;
}
/** 比べる2枚。「賀喜遥香のMonopolyと菅原咲月のジコチュー」、名前だけなら総合のいちばん高いカード、「この2枚」なら前に出た2枚 */
function pairOf(text: string, ctx: NfContext): [NfCard, NfCard] | null {
  const { file } = ctx, all = costumesOf(file);
  const mode = modeIn(plain(text), ctx.modes)?.id ?? 'total';
  const read = (s: string): NfCard | null => {
    const c = findTitle(plain(s), all), who = people(c ? removeWord(s, c.word) : s, ctx), n = who[0]?.length === 1 ? who[0][0]! : '';
    if (!c && !n) return null;
    const l = file.cards.filter(x => (!c || c.titles.includes(x.costume)) && (!n || x.name === n));
    if (c && !n && new Set(l.map(x => x.same)).size > 1) return null;
    return [...l].sort((a, b) => (b.score[mode] ?? 0) - (a.score[mode] ?? 0))[0] ?? null;
  };
  const marks = [...text.matchAll(/と|、|,|VS|vs|か(?=[^っなら])|\s/g)].map(m => [m.index!, m.index! + m[0].length] as const);
  const member = people(text, ctx);
  for (const [a, b] of marks) {
    const x = read(text.slice(0, a)); let y = read(text.slice(b));
    // 「賀喜遥香のMonopolyとビリヤニ」は、後ろも同じ人
    const c2 = findTitle(plain(text.slice(b)), all);
    if (x && c2 && member.length === 1 && !people(removeWord(text.slice(b), c2.word), ctx).length) y = file.cards.find(c => c.name === x.name && c2.titles.includes(c.costume)) ?? y;
    if (x && y && x.id !== y.id) return [x, y];
  }
  const recent = [...new Set([...(ctx.open != null ? [ctx.open] : []), ...ctx.seen])].slice(0, 2).map(n => file.cards.find(c => c.same === n && !c.left) ?? file.cards.find(c => c.same === n)!);
  return recent.length === 2 && /2枚|二枚|2ツ|^(ドッチ|ドチラ)/.test(plain(text)) ? [recent[1]!, recent[0]!] : null;
}
