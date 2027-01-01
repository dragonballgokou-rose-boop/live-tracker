// ============================================
// Photo Ask — 「賀喜遥香のヨリ、いくら？」に、手元のデータだけで答える
// ============================================
// 画面を持たない部分。質問の文を読み（parse）、答えの中身を作る（answer）。
//   - AI もネットワークも使わない。決まった言葉を探すだけ
//   - 名前やコーデが2つ以上に読める時は、決めずに選んでもらう（choose）
//   - 知らない言葉が残った時も、別の物で答えずにそう言う（sorry）
//   - データに無い値段は作らない。コンプの値段を枚数で割らない
// 画面は js/views/photoAsk.ts。

import type { RatesFile, SeriesEntry } from './photoRates.js';

export type Cut = 'yori' | 'chu' | 'hiki';
export const CUTS: Cut[] = ['yori', 'chu', 'hiki'];
export const CUT_LABEL: Record<Cut, string> = { yori: 'ヨリ', chu: 'チュウ', hiki: 'ヒキ' };

/** scripts/mercari/lib.mjs の buildCutStats と同じ形 */
export interface CutPrice { median: number; n: number; low: number; high: number; ids?: string[]; source?: 'listing'; }
export interface CutStat { seriesId: string; member: string; single: Partial<Record<Cut, CutPrice>>; pair: Record<string, CutPrice>; asOf?: string; }

export interface AskMember { name: string; kana?: string | null; graduated?: boolean; group?: string; nickname?: string | null; }
export interface AskContext {
  data: RatesFile;
  cuts: CutStat[];
  cutsAsOf?: string;
  /** 出品中のコンプ（public/mercari-listings.json の items） */
  listings?: { seriesId: string; member: string; price: number; lastSeenAt?: string }[];
  members: AskMember[];
  /** 今開いている枠。null は「すべて」、'event:名前' はイベントごと */
  open: string | null;
  /** 1つ前の質問。「チュウは？」のような続きの質問に使う */
  prev?: Query | null;
}

export type What = 'comp' | 'single' | 'pair';
export type Intent = 'price' | 'topMember' | 'topCut' | 'topCostume' | 'rank' | 'compare';
export interface Query {
  intent: Intent;
  members: string[];
  /** 衣装の名前（costumesOf の値）。セットの枠なら2つ */
  costumes: string[];
  cuts: Cut[];
  what: What;
  /** 1人分の枚数（3・6）。言われなければ null */
  count: number | null;
  cheap: boolean;
  gen: number | null;
}

export interface Price {
  state: 'sold' | 'listing' | 'rank' | 'none';
  yen?: number; low?: number; high?: number; n?: number; asOf?: string; rank?: string; ids?: string[];
}
export interface Line { label: string; price: Price; member?: string; seriesId?: string; }
export interface LookupTarget { seriesId: string; member: string; what: What; cuts: Cut[]; }
export interface Choice { label: string; sub?: string; query: Query; }

export type Answer =
  | { type: 'one'; query: Query; member: string; costume: string; thing: string; seriesId: string; price: Price; /** 売れた値段と別に、今の出品の平均 */ listing?: Price; refs: Line[]; place?: string; lookup: LookupTarget | null }
  | { type: 'list'; query: Query; title: string; lines: Line[]; note?: string; more?: number }
  | { type: 'choose'; field: 'member' | 'costume'; text: string; choices: Choice[]; all: Choice[] }
  | { type: 'sorry'; text: string; examples: string[] };

export const EXAMPLES = ['賀喜遥香のコンプ、いくら？', '誰が一番高い？', 'どのコーデが高い？'];

// ── 文字をそろえる ────────────────────────────────────────────────────────────

const SAME: Record<string, string> = { 﨑: '崎', 嵜: '崎', 髙: '高', 遙: '遥', 邉: '辺', 邊: '辺', 櫻: '桜', 冨: '富', 嶋: '島', 澤: '沢', '〜': '~' };
const hira = /[ぁ-ゖ]/g;
/** 全角半角・異体字をそろえる（ひらがなは残す） */
function flat(s: string): string {
  return String(s ?? '').normalize('NFKC').toUpperCase()
    .replace(/[﨑嵜髙遙邉邊櫻冨嶋澤]/g, c => SAME[c])
    .replace(/[\s　]+/g, ' ').replace(/\s*[×✕]\s*/g, '').replace(/ (?=\d)/g, '').trim();
}
/** ひらがなをカタカナに。文字の数は変わらない */
const kata = (s: string) => s.replace(hira, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
const key = (s: string) => kata(flat(s)).replace(/ /g, '');
export const sameName = (a: string, b: string) => key(a) === key(b);

// ── 衣装の名前 ────────────────────────────────────────────────────────────────

/** 枠の名前から、衣装の名前だけを取り出す。「ダリア＋ビッグリボン 6種コンプ」→ [ダリア, ビッグリボン] */
export function costumesOf(s: Pick<SeriesEntry, 'label'>): string[] {
  const t = s.label.normalize('NFKC')
    .replace(/\s*\d+(種|枚)コンプ.*$/, '')
    .replace(/^6期生(全国)?ツアー\s*(2026)?\s*(FINAL)?\s*/i, '')
    .replace(/^6期生/, '');
  return t.split('+').map(x => x.trim()).filter(Boolean);
}

/** よくある書き方・略し方。名前そのもの、×で分けた語、「コーデ」を取った語は自動で足す */
const COSTUME_WORDS: Record<string, string[]> = {
  'アウター×スカート': ['アウスカ'],
  'ビッグリボン': ['ビックリボン', 'ビグリボ', 'ビッグリボ', 'リボン'],
  'ダリア': ['ダリヤ'],
  'デニムセットアップ': ['デニムアップ', 'デニム', 'セットアップ'],
  'スペシャル衣装48': ['スペシャル48', 'スペ衣装48', 'スペ衣48', 'スペ48', 'SP衣装48', 'SP48', '衣装48', 'スペシャル衣装', 'スペ衣装', 'スペ衣', 'スペシャル'],
  'スペシャル3': ['SPECIAL3', 'スペ3', 'SP3', 'スペシャルスリー', 'スペシャル'],
  'フォーマルコーデ': ['フォマール'],
  'ライブT': ['ライブTシャツ', 'ツアーTシャツ', 'ツアーT', 'Tシャツ'],
  '13th BDライブTシャツ': ['13THTシャツ', 'バースデーTシャツ', 'バスラTシャツ', 'BDライブTシャツ', 'Tシャツ'],
  'アニマルルームウェア': ['アニマル', 'ルームウェア'],
  'バブーシュカ': ['バブシュカ'],
};

// ── メンバー ──────────────────────────────────────────────────────────────────

/** ファンの呼び方。アプリの「メンバー」で付けた呼び名も足す（nickname） */
export const NICKNAMES: Record<string, string[]> = {
  '賀喜 遥香': ['かっきー'], '遠藤 さくら': ['さくちゃん'], '川﨑 桜': ['さくたん'], '黒見 明香': ['くろみん'],
  '弓木 奈於': ['ゆみっきー'], '金川 紗耶': ['やんちゃん'], '田村 真佑': ['まゆたん'], '岩本 蓮加': ['れんたん'],
  '一ノ瀬 美空': ['みーきゅん'], '小川 彩': ['あーや'], '林 瑠奈': ['るなぴ'], '池田 瑛紗': ['てれぱん'],
};
/** 音声入力で出やすい、姓の書き間違い */
const MISHEARD: Record<string, string[]> = { '賀喜 遥香': ['柿', '加賀喜'], '海邉 朱莉': ['貝部', '海部', '貝辺'], '小津 玲奈': ['小頭'] };
const GEN: Record<number, string> = {
  3: '伊藤 岩本', 4: '遠藤 賀喜 金川 柴田 田村 筒井 黒見 林 弓木',
  5: '井上 一ノ瀬 菅原 小川 冨里 奥田 中西 五百城 池田 川﨑 岡本', 6: '愛宕 大越 小津 海邉 川端 鈴木 瀬戸口 長嶋 増田 森平 矢田',
};
const genOf = (name: string) => Number(Object.keys(GEN).find(g => GEN[Number(g)].split(' ').includes(name.split(/\s/)[0])) ?? 0);

// ── 質問の文を読む ────────────────────────────────────────────────────────────

interface Word { text: string; member?: string; costume?: string; short?: boolean; other?: string; }

function vocabulary(ctx: AskContext): Word[] {
  const words: Word[] = [];
  for (const m of ctx.members) {
    const [sur, giv = ''] = flat(m.name).split(' ');
    const [ks, kg = ''] = kata(flat(m.kana || '')).split(' ');
    const current = !m.graduated && (m.group ?? 'nogi') === 'nogi';
    const surs = [sur, ks, ...(MISHEARD[m.name] || []).map(kata)].filter(Boolean);
    const givs = [kata(giv), kg].filter(Boolean);
    const full = surs.flatMap(a => (givs.length ? givs.flatMap(b => [a + b, `${a} ${b}`]) : [a]));
    if (!current) { for (const t of full) if (t.length >= 4) words.push({ text: kata(t), other: m.name }); continue; }
    for (const t of full) words.push({ text: kata(t), member: m.name });
    for (const t of [...surs, ...givs]) words.push({ text: kata(t), member: m.name, short: t.length <= (/^[ァ-ヶー]+$/.test(t) ? 2 : 1) });
    for (const t of [...(NICKNAMES[m.name] || []), m.nickname || '']) if (t) words.push({ text: key(t), member: m.name, short: key(t).length <= 2 });
  }
  const costumes = new Set(ctx.data.series.flatMap(costumesOf));
  for (const c of costumes) {
    const own = key(c), parts = kata(flat(c.replace(/×/g, ' '))).split(' ');
    const bare = own.replace(/(コーデ|衣装|記念)$/, '');
    for (const t of new Set([own, bare, ...parts, ...(COSTUME_WORDS[c] || []).map(key)])) if (t.length >= 2) words.push({ text: t, costume: c });
  }
  return words;
}

/** 前後が切れ目か。短い名前（なお・和・林）が、別の言葉の途中に当たらないように */
function bounded(t: string, at: number, end: number): boolean {
  return /(^|[ □ノトハヲモガデ、。,.?!「・ー])$/.test(t.slice(0, at)) && /^($|[ □ノトハガヲモッデダニナ、。,.?!」・]|チャン|サン|クン|ヨリ|チュウ|ヒキ|コンプ|イクラ|値段|推シ|ドッチ|ドチラ|ドレ|ドノ)/.test(t.slice(end));
}

const STOP = new RegExp('^(' + [
  'イクラ', 'オイクラ', 'ドレ(クライ|グライ|ホド)?', 'ドノ(クライ|グライ|カット|コーデ|衣装|枠|種類|子|メンバー|人)?', 'ドッチ', 'ドチラ', 'ナンボ', 'ナニ', 'ナン', '何', '値段', '価格', '金額', '相場', 'レート', 'メルカリ', '売[レリッ]?', '出品中?', '実績', 'データ',
  '生写真', '写真', '乃木坂(46)?', '乃木', 'コーデ', '衣装', '服', '枠', 'シリーズ', 'カット', '今日?', '最新', '現在', '最近', '大体', 'ダイタイ', '平均', '中央値', '予想', '教エ', '知リ', '見セ', '調ベ', '下サイ', 'クダサイ', 'オ?願イ', 'オネガイ', '欲シ', '買[イウエッ]?', '場合', '方',
  '誰', 'ダレ', 'メンバー', '人', '子', '全員', '一番', 'イチバン', '1番', '高[イクメ]?', '安[イクメ]?', 'タカイ', 'ヤスイ', '順位?', 'ランキング', 'トップ', 'TOP', '上位', 'ベスト', 'BEST', '位', '番', '比ベ', '比較', '差', '違イ',
  'コンプ(リート)?', 'セット', 'フル', '全[部種]?', '揃イ?', 'バラ(売リ)?', '単品', '単体', '枚', '種類?', 'ズツ', 'ソレゾレ', '別', '推シ', 'チャン', 'サン', 'クン', '開イ', '期生?', 'アップ',
].join('|') + ')');

/** 分かった言葉（□）と決まり文句を除いて、残った意味のありそうな語 */
function leftovers(t: string, orig: string): string[] {
  const out: string[] = [];
  let i = 0, run = '';
  // 見せる時は、前後の切れ目までの元の書き方で（「着パーカー」ではなく「重ね着パーカー」）
  const whole = (end: number, n: number) => {
    const cut = (j: number) => j < 0 || j >= t.length || /[□ ノハガヲモ、。,.?!「」]/.test(t[j]);
    let a = end - n, b = end;
    while (!cut(a - 1)) a--;
    while (!cut(b)) b++;
    return orig.slice(a, b);
  };
  const kind = (c: string) => (/[ァ-ヶー]/.test(c) ? 'k' : /[一-龠々]/.test(c) ? 'h' : /[A-Z0-9]/.test(c) ? 'a' : '');
  const flush = () => {
    const o = run; run = '';
    if (/[一-龠々]{2,}|[A-Z]{2,}|[一-龠々]\d|\d{2,}/.test(o) || /[ァ-ヶー]{3,}/.test(o)) out.push(whole(i, o.length));
  };
  while (i < t.length) {
    // カタカナの言葉の途中（タキシードの「ドノ」）では、決まり文句を探さない
    const inside = !!run && /[ァ-ヶー]/.test(orig[i] || '') && /[ァ-ヶー]/.test(orig[i - 1] || '');
    const m = inside ? null : STOP.exec(t.slice(i));
    if (m) { flush(); i += m[0].length; continue; }
    const c = t[i];
    // ひらがなで書かれた部分は、助詞や言い回しなので見ない
    if (!kind(c) || /[ぁ-ゖ]/.test(orig[i] || '')) flush(); else run += c;
    i++;
  }
  flush();
  return out;
}

export interface Parsed {
  members: string[][];     // 1人ずつの候補（1つなら決まり）
  costumes: string[][];
  cuts: Cut[]; count: number | null; what: What | null; intent: Intent;
  cheap: boolean; gen: number | null; bare: boolean; here: boolean; latest: boolean;
  unknown: string[]; other: string | null; unsupported: string | null;
  /** 値段ではない質問 */ offTopic: boolean;
  /** 比べる言葉があるのに、相手が読めなかった */ alone: boolean;
}

export function parse(text: string, ctx: AskContext): Parsed {
  const orig = flat(text);
  let t = kata(orig);
  const mask = (at: number, n: number) => { t = t.slice(0, at) + '□'.repeat(n) + t.slice(at + n); };
  const members: { at: number; set: string[] }[] = [], costumes: { at: number; set: string[] }[] = [];
  let other: string | null = null;

  // 長い言葉から先に当てる
  const byText = new Map<string, Word[]>();
  for (const w of vocabulary(ctx)) byText.set(w.text, [...(byText.get(w.text) || []), w]);
  for (const [word, list] of [...byText].sort((a, b) => b[0].length - a[0].length)) {
    for (let at = t.indexOf(word); at >= 0; at = t.indexOf(word, at + 1)) {
      const end = at + word.length, next = t[end] || '', raw = orig.slice(at, end);
      const hits = list.filter(w => {
        if (w.short && !bounded(t, at, end)) return false;
        // 「あるの？」は中西アルノではない
        if (raw === 'あるの' && !/^(ノ|ハ|チャン|サン)/.test(t.slice(end))) return false;
        // 「スペシャル衣装39」を48と読まない（「デニム2枚」は別）
        if (w.costume && !/\d$/.test(word) && /^(衣装|衣)?\d(?!枚|種)/.test(t.slice(end))) return false;
        if (w.costume && /\d$/.test(word) && /\d/.test(next)) return false;
        return true;
      });
      if (!hits.length) continue;
      const set = (k: 'member' | 'costume') => [...new Set(hits.map(w => w[k]).filter(Boolean) as string[])];
      const m = set('member'), c = set('costume');
      // 「ひなのヨリ」は、ひなの（大越）とも、ひな（岡本・川端）の、とも読める
      if (raw === 'ひなの' && !/^(ノ|ハ|チャン|サン|ッテ|$|[ 、?？])/.test(t.slice(end))) {
        for (const w of byText.get('ヒナ') || []) if (w.member && !m.includes(w.member)) m.push(w.member);
      }
      if (m.length) members.push({ at, set: m });
      else if (c.length) costumes.push({ at, set: c });
      else other = other ?? hits[0].other!;
      mask(at, word.length);
      // 「賀喜春香」のように下の名前だけ違う時は、姓を信じる
      if (m.length === 1) { const g = /^[一-龠々]{1,3}(?=[ノハガトッ、?？ ]|$|ヨリ|チャン|サン)/.exec(t.slice(at + word.length)); if (g && !STOP.test(g[0])) mask(at + word.length, g[0].length); }
    }
  }
  // 途中までの衣装の名前（「バブーシュ」など3文字以上）
  const all = [...new Set(ctx.data.series.flatMap(costumesOf))];
  for (const m of [...t.matchAll(/[ァ-ヶー]{3,}/g)]) {
    if (STOP.test(m[0]) || /[ぁ-ゖ]/.test(orig[m.index!]) || /^(衣装|衣)?\d(?!枚|種)/.test(t.slice(m.index! + m[0].length))) continue;
    const set = all.filter(c => key(c).startsWith(m[0]));
    if (set.length) { costumes.push({ at: m.index!, set }); mask(m.index!, m[0].length); }
  }

  // カット。「賀喜より高い」の「より」は比べる言葉
  const cuts: Cut[] = [];
  const cut = (c: Cut, re: RegExp) => { for (const m of [...t.matchAll(re)]) { if (!cuts.includes(c)) cuts.push(c); const at = m.index! + m[0].indexOf(m[1]); mask(at, m[1].length); } };
  const than = /ヨリモ|ヨリ(?=(ドレ|ドノ|何|ズット|チョット|少シ|モット)?[^□ノ]{0,3}[高安上下多少])/g;
  for (const m of [...t.matchAll(than)]) if (/^より/.test(orig.slice(m.index!)) && !/(^|[ノ 、])$/.test(t.slice(0, m.index!))) mask(m.index!, m[0].length);
  cut('yori', /(ヨリ|寄リ|顔アップ)/g);
  cut('chu', /(チュウ|チュー)/g);
  cut('chu', /(?:^|[□ノト、・ ])(中)(?=ノ(?!中)|ハ|ガ|ッ|ト|1枚|一枚|イクラ|、|・| |[?？]|$)/g);
  cut('hiki', /(ヒキ|引キ|全身)/g);
  const unsupported = /座リ|スワリ/.test(t) ? '座りのカット' : /\d+円|\d千円|予算/.test(t) ? '金額から探すこと' : null;
  const offTopic = /何期|誕生日|何歳|年齢|身長|出身|血液型/.test(t);
  if (unsupported) t = t.replace(/座リ|スワリ|\d+円|予算/g, s => '□'.repeat(s.length));

  // 枚数
  const num = /([1-9]|一|二|三|六)(枚|種)/.exec(t);
  const n = num ? Number({ 一: 1, 二: 2, 三: 3, 六: 6 }[num[1]] ?? num[1]) : null;
  const comp = /コンプ|セット|全種|全部|揃/.test(t);
  let what: What | null = null, count: number | null = null;
  if (cuts.length === 3 && !/ズツ|ソレゾレ|別/.test(t) && !/ドレ|ドノ|ドッチ|何/.test(t)) { what = 'comp'; cuts.length = 0; }
  else if (cuts.length === 2 && !/ドッチ|ドチラ|ドレ|ズツ|ソレゾレ|比/.test(t)) what = 'pair';
  else if (cuts.length) what = 'single';
  else if (n === 1 || /バラ|単品|単体/.test(t)) what = 'single';
  else if (n === 2 && !comp) what = 'pair';
  else if (n || comp) { what = 'comp'; count = n === 2 ? 6 : n; }

  const gm = /([3-6])期/.exec(t);
  const cheap = /安|ヤスイ/.test(t);
  const top = /一番|イチバン|1番|最高|最安|ドレ(?!クライ|グライ|ホド)/.test(t) || !members.length && /高|安|タカ|ヤス/.test(t);
  const who = /誰|ダレ|ドノ(子|人|メンバー)|ランキング|高イ順|安イ順|TOP|トップ|上位|ベスト|BEST|高イ(人|子|メンバー)|安イ(人|子|メンバー)/.test(t);
  let intent: Intent = 'price';
  if (/何位|ナンイ|何番/.test(t)) intent = 'rank';
  else if (who) intent = 'topMember';
  else if (/ドノ(コーデ|衣装|枠|生写真|写真|服|シリーズ)|(コーデ|衣装)(別|ゴト)|(コーデ|衣装).*(ドレ(?!クライ|グライ|ホド)|一番)/.test(t)) intent = 'topCostume';
  else if (/ドノ(カット|種類)|カット.*(高|安)/.test(t) || (cuts.length >= 2 && what === 'single')) intent = 'topCut';
  else if (members.length >= 2 || costumes.length >= 2 && /ドッチ|ドチラ|比/.test(t)) intent = 'compare';
  else if (top && !cuts.length) intent = members.length ? (/コノ|□.*ドレ/.test(t) || costumes.length ? 'topCut' : 'topCostume') : 'topMember';
  const unknown = leftovers(t, orig);
  const said = /イクラ|値段|価格|相場|レート|ドレクライ|ドノクライ|ドレグライ|ドノグライ/.test(t);
  members.sort((a, b) => a.at - b.at); costumes.sort((a, b) => a.at - b.at);
  const uniq = (l: { set: string[] }[]) => l.map(x => x.set).filter((s, i, a) => a.findIndex(y => y.join() === s.join()) === i);
  return {
    // 「川端ひな」のように、別々に当たって片方がもう片方を含む時は1人にする
    members: narrow(uniq(members)), costumes: narrow(uniq(costumes)), cuts, count, what, intent, cheap, gen: gm ? Number(gm[1]) : null,
    bare: !said && !unknown.length, here: /コノ(コーデ|衣装|枠|生写真|写真)?|今開/.test(t) && !/コノ中/.test(t), latest: /最新|一番新シイ|新シイ/.test(t), unknown, other, unsupported, offTopic,
    alone: /ドッチ|ドチラ/.test(t) && members.length < 2 && costumes.length < 2 && cuts.length < 2,
  };
}
function narrow(sets: string[][]): string[][] {
  const sure = sets.filter(s => s.length === 1).map(s => s[0]);
  return sets.filter(s => s.length === 1 || !s.some(x => sure.includes(x)));
}

// ── 答えを作る ────────────────────────────────────────────────────────────────

const dateOf = (s: SeriesEntry) => s.saleDate || (s.saleYear ? `${s.saleYear}-06` : '0000-00');
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x));
export const newest = (list: SeriesEntry[]) => list.reduce<SeriesEntry | null>((b, s) => (!b || dateOf(s) > dateOf(b) ? s : b), null);
const thingOf = (q: Query, size?: number) => (q.what === 'comp' ? `${size ?? q.count ?? 3}種コンプ` : `${q.cuts.map(c => CUT_LABEL[c]).join('と')} ${q.what === 'pair' ? '2枚' : '1枚'}`);

/** その衣装の枠。枚数を言われたら、その枚数の枠だけ（「ダリア 6種」は2着のセット） */
function seriesFor(ctx: AskContext, costumes: string[], count: number | null): SeriesEntry[] {
  const list = ctx.data.series.filter(s => {
    const c = costumesOf(s);
    if (count && (s.cutsPerSet ?? count) !== count) return false;
    return count === 6 ? costumes.every(x => c.includes(x)) : sameSet(c, costumes);
  });
  return list.sort((a, b) => (a.cutsPerSet ?? 9) - (b.cutsPerSet ?? 9));
}

export function compPrice(s: SeriesEntry, member: string): Price {
  const r = s.rates.find(x => sameName(x.memberName, member));
  if (!r) return { state: 'none' };
  const m = r.market as (typeof r.market & { source?: string }) | undefined;
  if (!m) return { state: 'rank', rank: r.rank };
  return { state: m.source === 'listing' ? 'listing' : 'sold', yen: m.median, low: m.low, high: m.high, n: m.n, asOf: m.asOf };
}
export function cutPrice(ctx: AskContext, list: SeriesEntry[], member: string, what: What, cuts: Cut[]): Price {
  for (const s of list) {
    const e = ctx.cuts.find(c => c.seriesId === s.id && sameName(c.member, member));
    const p = what === 'single' ? e?.single[cuts[0]] : e?.pair[[...cuts].sort().join('+')];
    if (p) return { state: p.source === 'listing' ? 'listing' : 'sold', yen: p.median, low: p.low, high: p.high, n: p.n, asOf: e!.asOf || ctx.cutsAsOf, ids: p.ids };
  }
  return { state: 'none' };
}

/** ばら売りのファイル（public/mercari-cuts.json）の1件 */
export interface CutItem { id: string; seriesId: string; member: string; price: number; title: string; kind: 'single' | 'pair'; cuts: Cut[]; status?: 'sold' | 'on_sale'; firstSeenAt: string; lastSeenAt?: string; }
/** 売れた例が無いカットだけ、出品中の平均を足す。売れた値段とは混ぜない */
export function withCutListings(stats: CutStat[], items: CutItem[] = []): CutStat[] {
  const out = stats.map(s => ({ ...s, single: { ...s.single }, pair: { ...s.pair } }));
  const groups = new Map<string, CutItem[]>();
  for (const i of items) if (i.status === 'on_sale') { const k = [i.seriesId, i.member.replace(/\s/g, ''), i.kind, [...i.cuts].sort().join('+')].join('|'); groups.set(k, [...(groups.get(k) || []), i]); }
  for (const l of groups.values()) {
    const { seriesId, member, kind, cuts } = l[0], key = [...cuts].sort().join('+');
    let e = out.find(s => s.seriesId === seriesId && sameName(s.member, member));
    if (!e) out.push(e = { seriesId, member, single: {}, pair: {} });
    const at = e[kind] as Record<string, CutPrice>, p = l.map(i => i.price);
    at[key] ||= { median: Math.round(p.reduce((a, b) => a + b, 0) / p.length), n: p.length, low: Math.min(...p), high: Math.max(...p), source: 'listing' };
  }
  return out;
}

/** 今出品中のコンプの平均。売れた値段とは混ぜない */
export function listingPrice(ctx: AskContext, seriesId: string, member: string): Price | undefined {
  const l = (ctx.listings || []).filter(i => i.seriesId === seriesId && sameName(i.member, member)), p = l.map(i => i.price);
  if (!p.length) return undefined;
  return { state: 'listing', yen: Math.round(p.reduce((a, b) => a + b, 0) / p.length), low: Math.min(...p), high: Math.max(...p), n: p.length, asOf: l.map(i => i.lastSeenAt || '').sort().pop() || undefined };
}

const RANKS = ['S+', 'S', 'S-', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C'];
function order(a: Price, b: Price, cheap: boolean): number {
  const known = (p: Price) => (p.yen != null ? 0 : p.state === 'rank' ? 1 : 2);
  if (known(a) !== known(b)) return known(a) - known(b);
  const d = a.yen != null ? b.yen! - a.yen! : RANKS.indexOf(a.rank || 'C') - RANKS.indexOf(b.rank || 'C');
  return cheap ? -d : d;
}
const sorry = (text: string): Answer => ({ type: 'sorry', text, examples: EXAMPLES });

/** 質問の文から答えまで */
export function ask(text: string, ctx: AskContext): Answer {
  if (!text.trim()) return sorry('聞きたいことを入れてください。');
  const p = parse(text, ctx);
  if (p.unsupported) return sorry(`${p.unsupported}は、まだできません。値段は、メンバーとコーデとカットで聞いてください。`.replace('座りのカットは、まだできません', '座りのカットは、集めていません'));
  if (p.other) return sorry(`${p.other}さんの値段は集めていません。今いる乃木坂46のメンバーだけです。`);

  if (p.offTopic) return sorry('答えられるのは、生写真の値段と、これからのライブと申込の締切です。');
  if (p.alone) return sorry('比べる相手がわかりませんでした。名前を2つ入れて聞いてください。');

  const prev = ctx.prev || null;
  const open = ctx.open && !ctx.open.startsWith('event:') ? ctx.data.series.find(s => s.id === ctx.open) || null : null;
  const anything = p.members.length || p.costumes.length || p.cuts.length || p.what || p.intent !== 'price' || p.here || p.latest;
  if (p.unknown.length) {
    const w = p.unknown[0];
    if (!anything || !p.members.length && p.intent === 'price' || !p.costumes.length) return sorry(`「${w}」が何のことか、わかりませんでした。コーデやメンバーの名前を、別の書き方で入れてみてください。`);
  }
  const follow = !!prev && p.bare && !p.here && !p.latest;
  if (!anything) return sorry('メンバーの名前を入れて聞いてください。');

  // 続きの質問（「チュウは？」「井上和は？」）は、言わなかった所を前の質問から借りる
  const q: Query = {
    intent: p.intent, cheap: p.cheap, gen: p.gen,
    members: p.members.filter(m => m.length === 1).map(m => m[0]),
    costumes: [], cuts: p.cuts, what: p.what ?? 'comp', count: p.count,
  };
  if (follow && p.intent === 'price') {
    if (!p.what) { q.what = prev!.what; q.cuts = prev!.cuts; q.count = prev!.count; }
    if (!p.members.length && prev!.members.length) q.members = prev!.members.slice(0, 1);
    if (!p.members.length && !p.what && prev!.intent === 'topMember') q.intent = 'topMember';
  } else if (follow && !p.members.length && ['topCut', 'topCostume', 'rank'].includes(p.intent)) q.members = prev!.members.slice(0, 1);

  // コーデを決める
  const unsureCostume = p.costumes.find(c => c.length > 1);
  if (unsureCostume) return choose('costume', 'どのコーデですか？', unsureCostume.map(c => ({ ...q, costumes: [c] })), ctx);
  if (p.costumes.length) q.costumes = p.costumes.map(c => c[0]);
  else if (p.latest) q.costumes = costumesOf(newest(ctx.data.series.filter(s => s.rates.length))!);
  else if (q.intent !== 'topCostume') {
    // 「誰が一番高い？」は、いつも開いている枠で答える
    if (follow && prev!.costumes.length && p.intent !== 'topMember') q.costumes = prev!.costumes;
    else if (open) q.costumes = costumesOf(open);
  }

  const unsureMember = p.members.find(m => m.length > 1);
  if (unsureMember) return choose('member', '誰のことですか？', unsureMember.map(m => ({ ...q, members: [...q.members, m] })), ctx);
  if (q.intent === 'price' && !q.members.length && (p.costumes.length || p.latest || p.here) && q.what === 'comp') q.intent = 'topMember';
  if (q.intent === 'price' && !q.members.length && q.what === 'comp' && !p.costumes.length) return sorry('メンバーの名前を入れて聞いてください。');
  return settle(q, ctx);
}

/** 足りない所（メンバー・コーデ）があれば聞き返し、そろっていれば答える。候補を選んだ後もここから */
export function settle(q: Query, ctx: AskContext): Answer {
  if (['price', 'rank', 'topCostume', 'topCut'].includes(q.intent) && !q.members.length) return choose('member', '誰の値段ですか？', null, ctx, q);
  if (!q.costumes.length && q.intent !== 'topCostume') {
    const inEvent = ctx.open?.startsWith('event:') ? ctx.data.series.filter(s => (s.event || s.label) === ctx.open!.slice(6)) : null;
    const open = ctx.data.series.find(s => s.id === ctx.open);
    const sets = [...new Set((inEvent || []).map(costumesOf).filter(c => c.length === 1).map(c => c[0]))];
    if (open) return answer({ ...q, costumes: costumesOf(open) }, ctx);
    if (sets.length === 1) return answer({ ...q, costumes: sets }, ctx);
    // 「すべて」を開いている時に値段だけ聞かれたら、コーデ別に全部出す
    if (q.intent === 'price' && q.what === 'comp' && q.members.length === 1) return answer({ ...q, intent: 'topCostume' }, ctx);
    const some = sets.length ? sets : recentCostumes(ctx).slice(0, 5);
    return choose('costume', 'どのコーデですか？', some.map(c => ({ ...q, costumes: [c] })), ctx, q);
  }
  return answer(q, ctx);
}

/** 新しい順の衣装の名前 */
export function recentCostumes(ctx: AskContext): string[] {
  return [...ctx.data.series].sort((a, b) => dateOf(b).localeCompare(dateOf(a))).flatMap(costumesOf).filter((c, i, a) => a.indexOf(c) === i);
}
function choose(field: 'member' | 'costume', text: string, some: Query[] | null, ctx: AskContext, base?: Query): Answer {
  const names = ctx.members.filter(m => !m.graduated && (m.group ?? 'nogi') === 'nogi').map(m => m.name);
  const label = (x: Query) => (field === 'member' ? x.members[x.members.length - 1] : x.costumes[0]);
  const sub = (x: Query) => {
    if (field === 'member') return undefined;
    const s = newest(ctx.data.series.filter(y => costumesOf(y).includes(x.costumes[0])));
    return s ? dateOf(s).replace('-', '/') : undefined;
  };
  const make = (x: Query): Choice => ({ label: label(x), sub: sub(x), query: x });
  const all = !base ? [] : field === 'member' ? names.map(m => ({ ...base, members: [m] })) : recentCostumes(ctx).map(c => ({ ...base, costumes: [c] }));
  return { type: 'choose', field, text, choices: (some || []).map(make), all: all.map(make) };
}

/** 中身の決まった質問に答える */
export function answer(q: Query, ctx: AskContext): Answer {
  const names = q.costumes.join('＋');
  // コンプは、合わせた衣装の名前どおりの枠。2着を比べる時は1着ずつ
  let list = seriesFor(ctx, q.costumes, q.what === 'comp' ? q.count : null);
  const base = seriesFor(ctx, q.costumes, null);

  if (q.intent === 'topCostume') {
    const m = q.members[0];
    const rows = ctx.data.series.map(s => ({ s, price: q.what === 'comp' ? compPrice(s, m) : cutPrice(ctx, [s], m, q.what, q.cuts) }))
      .filter(r => r.price.yen != null && (q.what !== 'comp' || (r.s.cutsPerSet ?? 3) === (q.count ?? 3)));
    rows.sort((a, b) => order(a.price, b.price, q.cheap));
    if (!rows.length) return sorry(`${m}さんの${thingOf(q)}が売れた例は、どのコーデでもまだありません。`);
    return { type: 'list', query: q, title: `${m}・コーデ別の${thingOf(q, q.count ?? 3)}`, lines: rows.map(r => ({ label: costumesOf(r.s).join('＋'), price: r.price, member: m, seriesId: r.s.id })) };
  }

  if (q.intent === 'compare' && q.costumes.length >= 2 && q.members.length <= 1) {
    if (!q.members.length) return choose('member', '誰の値段で比べますか？', null, ctx, q);
    const lines = q.costumes.map(c => { const s = seriesFor(ctx, [c], null); return { label: c, seriesId: s[0]?.id, member: q.members[0], price: q.what === 'comp' ? (s[0] ? compPrice(s[0], q.members[0]) : { state: 'none' } as Price) : cutPrice(ctx, s, q.members[0], q.what, q.cuts) }; });
    lines.sort((a, b) => order(a.price, b.price, q.cheap));
    return { type: 'list', query: q, title: `${q.members[0]}・${thingOf(q)}`, lines };
  }

  if (!list.length && q.what === 'comp') {
    if (!base.length) return sorry(q.costumes.length > 1 ? `「${names}」を合わせたコンプは集めていません。1つずつ聞いてください。` : `「${names}」は集めていません。`);
    return sorry(`${names}の${q.count}種コンプは集めていません。${base.map(s => `${s.cutsPerSet ?? 3}種`).join('と')}なら答えられます。`);
  }
  if (!list.length) list = base;
  if (!list.length) return sorry(`「${names}」は集めていません。`);
  const s = list[0], size = s.cutsPerSet ?? 3;

  if (q.intent === 'compare') {
    const lines = q.members.map(m => ({ label: m, member: m, seriesId: s.id, price: q.what === 'comp' ? compPrice(s, m) : cutPrice(ctx, list, m, q.what, q.cuts) }));
    lines.sort((a, b) => order(a.price, b.price, q.cheap));
    return { type: 'list', query: q, title: `${names}・${thingOf(q, size)}`, lines };
  }

  if (q.intent === 'topMember') {
    let rows: Line[];
    if (q.what === 'comp') rows = s.rates.map(r => ({ label: r.memberName, member: r.memberName, seriesId: s.id, price: compPrice(s, r.memberName) }));
    else {
      const cuts = q.cuts.length ? [q.cuts] : CUTS.map(c => [c]);
      rows = ctx.cuts.filter(c => c.seriesId === s.id).flatMap(c => cuts.map(k => ({ label: q.cuts.length ? c.member : `${c.member} ${CUT_LABEL[k[0]]}`, member: c.member, seriesId: s.id, price: cutPrice(ctx, [s], c.member, q.what, k) }))).filter(r => r.price.yen != null);
    }
    if (q.gen) rows = rows.filter(r => genOf(r.member!) === q.gen);
    const thing = q.what === 'comp' || q.cuts.length ? thingOf(q, size) : 'ばら売りの1枚';
    if (!rows.length) return sorry(`${names}の${thing}は、${q.gen ? `${q.gen}期生では` : ''}売れた例がまだありません。`);
    // 売れた値段と出品中の値段は、並べても混ぜて順位にしない: 売れた人が先
    rows.sort((a, b) => Number(a.price.state === 'listing') - Number(b.price.state === 'listing') || order(a.price, b.price, q.cheap));
    return { type: 'list', query: q, title: `${names}・${q.gen ? `${q.gen}期生の` : ''}${thing}`, lines: rows.slice(0, 5), more: Math.max(0, rows.length - 5) };
  }

  const m = q.members[0];
  if (q.intent === 'topCut' || (q.what === 'single' && !q.cuts.length)) {
    const cuts = q.cuts.length ? q.cuts : CUTS;
    const lines = cuts.map(c => ({ label: `${CUT_LABEL[c]} 1枚`, member: m, seriesId: s.id, price: cutPrice(ctx, list, m, 'single', [c]) }));
    const known = lines.filter(l => l.price.yen != null).length;
    if (known > 1) lines.sort((a, b) => order(a.price, b.price, q.cheap));
    const c = compPrice(s, m);
    return {
      type: 'list', query: q, title: `${m}・${names}のカット別`, lines: known ? lines : c.yen != null ? [...lines, { label: `${size}種コンプ`, member: m, seriesId: s.id, price: c }] : lines,
      note: known > 1 ? undefined : known ? 'ほかのカットが売れた例がないので、まだ比べられません。' : 'カット別に売れた例がないので、まだ比べられません。',
    };
  }
  if (q.what === 'pair' && q.cuts.length !== 2) {
    const e = ctx.cuts.find(c => c.seriesId === s.id && sameName(c.member, m));
    const lines = Object.keys(e?.pair || {}).map(k => ({ label: k.split('+').map(c => CUT_LABEL[c as Cut]).join('と'), member: m, seriesId: s.id, price: cutPrice(ctx, [s], m, 'pair', k.split('+') as Cut[]) }));
    if (!lines.length) return { type: 'one', query: q, member: m, costume: names, thing: '2枚の組', seriesId: s.id, price: { state: 'none' }, refs: refs(ctx, q, list, m), lookup: null };
    return { type: 'list', query: q, title: `${m}・${names}の2枚の組`, lines };
  }

  // 3枚と6枚の両方がある衣装で、枚数を言わなかった時は、両方出す
  if (q.what === 'comp' && list.length > 1 && !q.count && q.intent === 'price') {
    return { type: 'list', query: q, title: `${m}・${names}`, lines: list.map(x => ({ label: `${x.cutsPerSet}枚コンプ`, member: m, seriesId: x.id, price: compPrice(x, m) })) };
  }
  let price = q.what === 'comp' ? compPrice(s, m) : cutPrice(ctx, list, m, q.what, q.cuts);
  if (q.what === 'comp' && price.state === 'none') price = listingPrice(ctx, s.id, m) || price;
  let place: string | undefined;
  if (q.intent === 'rank' && price.state === 'sold' && q.what === 'comp') {
    const sold = s.rates.map(r => compPrice(s, r.memberName)).filter(x => x.state === 'sold');
    place = `売れた例のある${sold.length}人の中で${sold.filter(x => x.yen! > price.yen!).length + 1}番目`;
  }
  return {
    type: 'one', query: q, member: m, costume: q.what === 'comp' ? costumesOf(s).join('＋') : names, thing: thingOf(q, size), seriesId: s.id, price, place,
    listing: q.what === 'comp' && price.state === 'sold' ? listingPrice(ctx, s.id, m) : undefined,
    refs: price.state === 'none' || q.what !== 'comp' ? refs(ctx, q, list, m) : [],
    lookup: price.state === 'none' || price.state === 'listing' ? { seriesId: s.id, member: m, what: q.what, cuts: q.cuts } : null,
  };
}

/** 答えの下に添える値段。聞かれた物ではないとわかる名前を付ける */
function refs(ctx: AskContext, q: Query, list: SeriesEntry[], m: string): Line[] {
  const out: Line[] = [];
  if (q.what !== 'comp') {
    for (const c of CUTS) {
      if (q.what === 'single' && q.cuts.includes(c)) continue;
      const p = cutPrice(ctx, list, m, 'single', [c]);
      if (p.yen != null) out.push({ label: `${CUT_LABEL[c]} 1枚`, price: p, member: m, seriesId: list[0].id });
    }
    const comp = compPrice(list[0], m);
    if (comp.yen != null) out.push({ label: `${list[0].cutsPerSet ?? 3}種コンプ`, price: comp, member: m, seriesId: list[0].id });
  }
  return out;
}

// ── メルカリの検索を開くリンク ────────────────────────────────────────────────
// 質問の文は使わない。決まった名前（メンバー・衣装・カット）だけで組み立てる
export function searchUrl(t: { member: string; costume: string; what: What; cuts: Cut[] }, sold = true): string {
  const words = ['乃木坂', '生写真', t.member.replace(/\s/g, ''), ...t.costume.replace(/[×＋]/g, ' ').split(' '), ...(t.what === 'comp' ? ['コンプ'] : t.cuts.map(c => CUT_LABEL[c]))];
  return `https://jp.mercari.com/search?keyword=${encodeURIComponent(words.join(' '))}&status=${sold ? 'sold_out' : 'on_sale'}&sort=created_time&order=desc`;
}
