// ============================================
// Ask Words — 「アプリに聞く」の質問を読む時に、どの話題でも使う道具（文字をそろえる、日にち、名前、題名）
// ============================================
// AI もネットワークも使わない。答えは js/nogifraAsk.ts、js/recordAsk.ts、js/planAsk.ts が作る。

/** 答えの1行。ask があれば、押すとそれを聞く。face は顔写真を出す物（乃木フラのカードの id） */
export interface SayRow { label: string; sub?: string; value?: string; small?: string; ask?: string; face?: string }
/** 短い説明の段。head は小さい見出し */
export interface SayTip { head?: string; strong?: string; text: string }
export type Say =
  | { type: 'say'; title: string; sub?: string; face?: string; big?: string; tips?: SayTip[]; rows?: SayRow[]; /** セトリのような長い一覧 */ songs?: { head?: string; items: [string, string][] }[]; /** たたんで置く分 */ fold?: { label: string; rows: SayRow[] }; more?: number; note?: string; url?: { label: string; href: string }; chips?: string[] }
  | { type: 'pick'; text: string; options: { label: string; sub?: string; ask: string }[]; /** 多い時は、選ぶ欄にする */ menu?: string }
  | { type: 'no'; text: string; examples?: string[] };

const SAME: Record<string, string> = { 﨑: '崎', 嵜: '崎', 髙: '高', 遙: '遥', 邉: '辺', 邊: '辺', 櫻: '桜', 冨: '富', 嶋: '島', 澤: '沢' };
/** 全角半角、異体字、空白、記号、ひらがなとカタカナをそろえる */
export const plain = (s?: string | null): string => (s || '').normalize('NFKC').toUpperCase().replace(/[﨑嵜髙遙邉邊櫻冨嶋澤]/g, c => SAME[c]!)
  .replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/[\s「」『』"“”'’‘ʼ!?。、,.…~〜・\-_:&()[\]☆★♪]/g, '');
/** ふつうの書き方で書いた決まりを、そろえた文に当てられる形にする */
export const K = (re: RegExp): RegExp => new RegExp(re.source.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)), re.flags);

// ── 日にち ────────────────────────────────────────────────────────────────────

const WD = '日月火水木金土';
export const dayLabel = (d: string, year = false): string => `${year ? `${d.slice(0, 4)}/` : ''}${+d.slice(5, 7)}/${+d.slice(8, 10)}(${WD[new Date(`${d.slice(0, 10)}T00:00:00Z`).getUTCDay()]})`;
export const addDays = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const daysTo = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
export const todayJst = (now = Date.now()): string => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);

export interface Period { from: string; to: string; label: string; /** 1日だけ */ day?: boolean; word: string }
const two = (n: number) => String(n).padStart(2, '0');
/**
 * 文の中の日にち。toward が past なら「12月」は終わったばかりの12月、next ならこれから来る12月。
 * t は plain() でそろえた文
 */
export function periodOf(t: string, today: string, toward: 'past' | 'next'): Period | null {
  const y = +today.slice(0, 4), week = new Date(`${today}T00:00:00Z`).getUTCDay();
  const year = (n: number, word: string): Period => ({ from: `${n}-01-01`, to: `${n}-12-31`, label: `${n}年`, word });
  const month = (yy: number, m: number, word: string): Period => ({ from: `${yy}-${two(m)}-01`, to: `${yy}-${two(m)}-31`, label: `${yy === y ? '' : `${yy}年`}${m}月`, word });
  const day = (d: string, label: string, word: string): Period => ({ from: d, to: d, label, day: true, word });
  const near = (mmdd: string): number => (toward === 'past' ? (`${y}-${mmdd}` > today ? y - 1 : y) : `${y}-${mmdd}` < today ? y + 1 : y);
  /** 季節。夏は6〜8月のように、3か月ずつ */
  const season = (a: number, b: number, name: string, word: string, yy?: number): Period => { const n = yy ?? (toward === 'past' ? (two(a) > today.slice(5, 7) ? y - 1 : y) : two(b) < today.slice(5, 7) ? y + 1 : y); return { from: `${n}-${two(a)}-01`, to: `${n}-${two(b)}-31`, label: `${n}年の${name}（${a}〜${b}月）`, word }; };
  let m: RegExpExecArray | null;
  const rel: [RegExp, number][] = [[K(/一昨年|おととし/), y - 2], [K(/去年|昨年|きょねん/), y - 1], [K(/今年|ことし|本年/), y], [K(/来年/), y + 1]];
  const at = rel.find(([re]) => re.test(t)), full = /(20\d\d)(?:年|\/|(?!\d))/.exec(t), yy = full ? +full[1]! : at?.[1], yw = full?.[0] ?? (at ? at[0].exec(t)![0] : '');
  const rest = yw ? t.replace(yw, '') : t;
  if ((m = /(\d{1,2})(?:月|\/)(\d{1,2})日?/.exec(rest)) && +m[1]! <= 12 && +m[1]! && +m[2]! <= 31 && +m[2]!) { const md = `${two(+m[1]!)}-${two(+m[2]!)}`, d = `${yy ?? near(md)}-${md}`; return day(d, dayLabel(d, d.slice(0, 4) !== String(y)), yw + m[0]); }
  if ((m = /(\d{1,2})月/.exec(rest)) && +m[1]! <= 12 && +m[1]!) return month(yy ?? (toward === 'past' ? (+m[1]! > +today.slice(5, 7) ? y - 1 : y) : +m[1]! < +today.slice(5, 7) ? y + 1 : y), +m[1]!, yw + m[0]);
  const s4 = yy ? /春(?!愁)|(?<!真)夏(?!ノ?(全国)?ツアー|ノFREE|桜|ツ)|秋/.exec(rest) : null;
  if (yy && s4) { const [a, b] = { 春: [3, 5], 夏: [6, 8], 秋: [9, 11] }[s4[0]] as [number, number], at = t.indexOf(yw); return season(a, b, s4[0], /^ノ?[春夏秋]/.test(t.slice(at + yw.length)) ? t.slice(at, t.indexOf(s4[0], at) + 1) : yw, yy); }
  if (yy) return year(yy, yw);
  const rule: [RegExp, (w: string) => Period][] = [
    [K(/一昨日|おととい/), w => day(addDays(today, -2), '一昨日', w)], [K(/昨日|きのう/), w => day(addDays(today, -1), '昨日', w)], [K(/明後日|あさって/), w => day(addDays(today, 2), '明後日', w)], [K(/明日|あした/), w => day(addDays(today, 1), '明日', w)], [K(/今日|きょう|本日|今夜/), w => day(today, '今日', w)],
    [K(/今週末|週末/), w => { const s = addDays(today, week === 0 ? 0 : 6 - week); return { from: s, to: addDays(s, week === 0 ? 0 : 1), label: '今週末', word: w }; }],
    [K(/今週/), w => ({ from: toward === 'past' ? addDays(today, -((week + 6) % 7)) : today, to: addDays(today, (7 - week) % 7), label: '今週', word: w })], [K(/来週/), w => { const s = addDays(today, (7 - week) % 7 + 1); return { from: s, to: addDays(s, 6), label: '来週', word: w }; }],
    [K(/春(?!愁)/), w => season(3, 5, '春', w)], [K(/(?<!真)夏(?!の?(全国)?ツアー|のFREE|桜|ツ)/), w => season(6, 8, '夏', w)], [K(/秋/), w => season(9, 11, '秋', w)],
    [K(/先月/), w => { const d = addDays(`${today.slice(0, 7)}-01`, -1); return { ...month(+d.slice(0, 4), +d.slice(5, 7), w), label: '先月' }; }], [K(/今月/), w => ({ ...month(y, +today.slice(5, 7), w), label: '今月' })],
    [K(/来月/), w => { const d = addDays(`${today.slice(0, 7)}-28`, 5); return { ...month(+d.slice(0, 4), +d.slice(5, 7), w), label: '来月' }; }],
  ];
  const r = rule.find(([re]) => re.test(t));
  return r ? r[1](r[0].exec(t)![0]) : null;
}
export const inPeriod = (d: string, p: Period | null): boolean => !p || (p.from <= d && d <= p.to);

/** 決まり文句を除いて残った、意味のありそうな言葉。読めていない言葉があるのに、ほかの物で答えないために使う */
export const leftover = (t: string, known: RegExp): string[] => t.replace(new RegExp(known.source, 'g'), ' ').split(/[\s□]+/).filter(x => x.length > 1);

/** 読めなかった言葉を、質問に書いてあったままの形に戻す */
export const wordIn = (text: string, w: string): string => text.normalize('NFKC').match(/[ァ-ヶー]+|[一-龠々]+|[A-Za-z0-9]+/g)?.find(r => plain(r).includes(w)) ?? w;

// ── 題名（曲、衣装）──────────────────────────────────────────────────────────

/** 英語の題名の、カタカナでの呼び方と、よくある略し方。曲にも乃木フラの衣装にも使う */
const ALIAS: Record<string, string[]> = {
  Monopoly: ['モノポリー'], 'Actually...': ['アクチュアリー'], 'Route 246': ['ルート246', 'ルートニーヨンロク'], 'Sing Out!': ['シングアウト'], 'I see...': ['アイシー'], 'Same numbers': ['セイムナンバーズ', 'セイムナンバー'], "Under's Love": ['アンダーズラブ', 'アンダーズラヴ'],
  'Hard to say': ['ハードトゥセイ'], 'Never say never': ['ネバーセイネバー'], 'Just a sec.': ['ジャスタセック', 'JUSTASEC'], 'Keep in touch': ['キープインタッチ'], '好きというのはロックだぜ！': ['好きロック', 'スキロック', 'ロックだぜ'], 'ごめんねFingers crossed': ['フィンガーズクロスト', 'ごめフィン', 'フィンクロ'],
  '君の名は希望': ['君の名は', 'キミノナハ'], 'ジコチューで行こう！': ['ジコチュー', 'ジコ中'], '裸足でSummer': ['裸足でサマー', 'ハダサマ', '裸サマ'], 'おいでシャンプー': ['おいシャン'], 'シンクロニシティ': ['シンクロ'], 'インフルエンサー': ['インフル'], 'ガールズルール': ['ガルル'],
  '走れ!Bicycle': ['走れバイシクル', '走れ自転車'], 'ぐるぐるカーテン': ['ぐるカー'], '制服のマネキン': ['制マネ'], '夏のFree&Easy': ['フリーアンドイージー', 'フリイジ', '夏フリ'], '何度目の青空か？': ['何空', 'なんあお'], '帰り道は遠回りしたくなる': ['帰り道'], '夜明けまで強がらなくてもいい': ['夜明けまで'],
  'おひとりさま天国': ['おひとりさま', 'おひ天', 'お一人様天国'], '人は夢を二度見る': ['人夢', '人は夢を'], 'ここにはないもの': ['ここない'], '絶望の一秒前': ['絶望の1秒前'], 'チャンスは平等': ['チャン平'], 'ネーブルオレンジ': ['ネーブル'], '君に叱られた': ['君𠮟', '君叱'], '僕は僕を好きになる': ['僕僕'], 'Wilderness world': ['ウィルダネスワールド'],
  '君ロス': ['キミロス'], 'しあわせの保護色': ['幸せの保護色'], 'タイムリミット片想い': ['タイムリミット'], 'さざ波は戻らない': ['さざ波'], '思い出が止まらなくなる': ['思い出が止まらない'], '「じゃあね」が切ない': ['じゃあねが切ない'], '真夏の全国ツアー2024・白衣装': ['全ツ2024', '白衣装'], '真夏の全国ツアー2018・アンダー衣装': ['全ツ2018', 'アンダー衣装'],
};
const aliasOf = (() => { const m = new Map(Object.entries(ALIAS).map(([k, v]) => [plain(k), v.map(plain)])); return (title: string) => m.get(plain(title)) ?? m.get(plain(title).replace(/MV$|衣装$/, '')) ?? []; })();

export interface Found { titles: string[]; /** 質問の中で当たった言葉 */ word: string; /** 題名どおり（略し方や途中までではない） */ exact: boolean }
/**
 * 文の中の題名。題名どおり → 略し方 → 途中まで、の順で、いちばん長く当たった物。
 * loose を切ると、途中まで（「インフルエン」）は見ない
 */
export function findTitle(t: string, titles: string[], loose = true): Found | null {
  const keys = titles.map(x => [x, plain(x)] as const), best = (list: [string, string][]): [string[], string] | null => {
    const n = Math.max(0, ...list.map(x => x[1].length)), top = list.filter(x => x[1].length === n);
    return n ? [[...new Set(top.map(x => x[0]))], top[0]![1]] : null;
  };
  // 「アンダー」は曲名だが、「アンダーライブ」の中では別の言葉
  const free = (k: string) => { const at = t.indexOf(k); return at >= 0 && !(k === 'アンダー' && /^(ライブ|ラ|メンバ|衣装|ズ)/.test(t.slice(at + k.length))) && !(k.length <= 2 && !/^($|[ハノガヲッデニトモ])/.test(t.slice(at + k.length))); };
  const exact = best(keys.filter(([, k]) => k.length > 1 && free(k)).map(([x, k]) => [x, k]));
  const short = best(keys.flatMap(([x]) => aliasOf(x).filter(a => a.length > 1 && t.includes(a)).map(a => [x, a] as [string, string])));
  if (exact && (!short || exact[1].length >= short[1].length)) return { titles: exact[0], word: exact[1], exact: true };
  if (short) return { titles: short[0], word: short[1], exact: false };
  if (!loose) return null;
  const part: [string, string][] = [];
  for (const [x, k] of keys) for (let n = Math.min(k.length - 1, t.length); n >= 3; n--) { const head = k.slice(0, n); if (t.includes(head) && (n > 3 || /[一-龠]/.test(head)) && !/^(ライブ|全国ツ|ボクノコ)/.test(head)) { part.push([x, head]); break; } }
  const p = best(part);
  return p ? { titles: p[0], word: p[1], exact: false } : null;
}

// ── 人の名前 ──────────────────────────────────────────────────────────────────

/** 名前の後に来てよい言葉。短い名前が、別の言葉の途中に当たらないように */
const AFTER = /^($|[ハノガヲトモッデニヤカ]|サン|チャン|クン|君|サマ|達|タチ|$)/;
/** アプリに登録した人（参戦を付ける人） */
export function findPeople<T extends { name: string; nickname?: string | null }>(t: string, people: T[]): T[] {
  const words = people.flatMap(p => [p.name, p.nickname].filter(Boolean).map(w => [plain(w), p] as const)).filter(([w]) => w).sort((a, b) => b[0].length - a[0].length);
  const out: { at: number; p: T }[] = [];
  let left = t;
  for (const [w, p] of words) { const at = left.indexOf(w); if (at < 0 || !AFTER.test(left.slice(at + w.length))) continue; if (!out.some(x => x.p === p)) out.push({ at, p }); left = left.slice(0, at) + '□'.repeat(w.length) + left.slice(at + w.length); }
  return out.sort((a, b) => a.at - b.at).map(x => x.p);
}
/** 自分のこと。「私、起きる。」という曲があるので、曲名を取った後の文で見る */
export const isMe = (t: string): boolean => K(/(俺|おれ|私|わたし|僕|ぼく|自分|うち)(は|が|の|って|$)/).test(t);
