// 題名から、ばら売り（ヨリ・チュウ・ヒキ、1枚か2枚か）を読む。
// レートの取得（scripts/mercari/lib.mjs）に同じ関数が入ったら、lookup.mjs はそちらを使う。
import { normalizeText } from '../mercari/lib.mjs';

const CUT_PATTERNS = {
  yori: /ヨリ|寄り/,
  chu: /チュウ|(^|[\s　、,・/【「(（])中([\s　、,・/】」)）]|1枚|$)/,
  hiki: /ヒキ|引き/,
};

/**
 * 題名がばら売りなら { kind: 'single', cuts: ['yori'] } か { kind: 'pair', cuts: ['yori','chu'] } を返す。
 * 2種・複数枚・コンプ・まとめ・「座り」入りなど、1枚と言い切れない物は null（相場に入れない）。
 */
export function parseCut(title) {
  const t = String(title ?? '').normalize('NFKC');
  if (/座り/.test(t)) return null;
  const cuts = Object.keys(CUT_PATTERNS).filter(k => CUT_PATTERNS[k].test(t));
  if (!cuts.length || cuts.length > 2) return null;
  const m = t.match(/(\d+)\s*(種|枚)/g) || [];
  const counts = m.map(x => parseInt(x, 10));
  if (cuts.length === 1) {
    // 「ヨリ2種」「ヨリ 2枚」は同じカットの別テーマ。1枚と数えない
    if (counts.some(n => n !== 1)) return null;
    if (/セミコン|コンプ|まとめ|セット|おまけ/.test(t)) return null;
    return { kind: 'single', cuts };
  }
  // 2カット: 「ヨリ チュウ」「ヨリ＋ヒキ」「セミコンプ」など。3枚以上や別の衣装との組み合わせは除く
  if (counts.some(n => n !== 2)) return null;
  if (/コンプ(?!.*セミ)|まとめ|おまけ/.test(t.replace(/セミコンプ|セミコン/g, ''))) return null;
  return { kind: 'pair', cuts: cuts.sort() };
}

/** コンプの条件の語（コンプ・3種など）を除いた、衣装の条件だけで題名が枠に合うか */
export function titleFitsCostume(title, series, globalExclude = []) {
  const t = normalizeText(title);
  const has = w => t.includes(normalizeText(w));
  const full = new Set((series.fullSetAny || ['コンプ', '3種', '3枚']).map(w => normalizeText(w)));
  const notFull = w => !full.has(normalizeText(w)) && !/^\d+(種|枚)$/.test(normalizeText(w));
  if ((series.requireAll || []).filter(notFull).some(w => !has(w))) return false;
  const any = (series.requireAny || []).filter(notFull);
  if (any.length && !any.some(has)) return false;
  for (const g of series.requireEach || []) {
    const words = g.filter(notFull);
    if (!words.length) continue;
    if (!words.some(has)) return false;
  }
  if (!(series.requireAll || []).filter(notFull).length && !any.length && !(series.requireEach || []).some(g => g.filter(notFull).length)) return false;
  const ex = (series.excludeAny || []).filter(w => !/^\d+(種|枚)$/.test(normalizeText(w)) && !/コンプ/.test(w));
  if (ex.some(has)) return false;
  if ((globalExclude || []).some(has)) return false;
  return true;
}

/** ばら売りの売り切れ（{id,title,price,member,firstSeenAt}）を枠とカットに振り分ける。2つ以上の枠に合う物は入れない */
export function classifyCuts(items, seriesDefs, globalExclude = []) {
  const out = [];
  for (const it of items || []) {
    if (!it || !it.member || !it.price) continue;
    const cut = parseCut(it.title);
    if (!cut) continue;
    const fits = (seriesDefs || []).filter(s => titleFitsCostume(it.title, s, globalExclude));
    // 3種コンプと6種コンプのように同じ衣装の枠が複数あるときは、1人分の枚数が少ない方に寄せる。衣装の違う枠に2つ合う物は入れない
    const sig = s => [...(s.requireEach || []).flat(), ...(s.requireAll || []), ...(s.requireAny || [])]
      .filter(w => !/コンプ|^\d+(種|枚)$|フルコンプ/.test(w)).map(normalizeText).sort().join('|');
    if (!fits.length) continue;
    if (new Set(fits.map(sig)).size > 1) continue;
    const byCostume = fits.sort((a, b) => (a.cutsPerSet || 3) - (b.cutsPerSet || 3));
    out.push({ id: it.id, seriesId: byCostume[0].id, member: it.member, price: it.price, title: String(it.title).slice(0, 120), firstSeenAt: it.firstSeenAt, kind: cut.kind, cuts: cut.cuts });
  }
  return out;
}
