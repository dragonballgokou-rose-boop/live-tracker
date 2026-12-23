// ============================================
// メルカリ「売り切れ」価格 → 生写真レート の純粋関数群
// ============================================
// ネットワークもブラウザも使わない部分だけをここに置く。
// `node scripts/mercari/test.mjs` でオフライン検証できる。

const RANK_ORDER = ['S+', 'S', 'S-', 'A+', 'A', 'A-', 'B+', 'B', 'B-', 'C'];

/** 表記ゆれを吸収した比較用文字列（空白除去・NFKC・異体字の寄せ） */
export function normalizeText(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .replace(/[﨑]/g, '崎')
    .replace(/[髙]/g, '高')
    .replace(/[\s　・･]/g, '')
    .toLowerCase();
}

/**
 * 公式メンバー一覧からマッチャを作る。
 * 現役の乃木坂46メンバーだけを対象にし、フルネーム（空白なし）で探す。
 */
export function buildMemberMatchers(officialMembers) {
  return (officialMembers || [])
    .filter(m => m && m.name && !m.graduated && (m.group ?? 'nogi') === 'nogi')
    .map(m => ({ name: m.name, key: normalizeText(m.name) }))
    .filter(m => m.key.length >= 3);
}

/**
 * タイトルに含まれるメンバーを 1 人だけ返す。
 * 0 人、または 2 人以上（まとめ売り・混在）の場合は null。
 */
export function matchSingleMember(title, matchers) {
  const t = normalizeText(title);
  const hits = matchers.filter(m => t.includes(m.key));
  if (hits.length !== 1) return null;
  return hits[0].name;
}

/** シリーズ定義の include / exclude 条件にタイトルが合うか */
export function titleFitsSeries(title, series, globalExclude = []) {
  const t = normalizeText(title);
  const has = w => t.includes(normalizeText(w));
  if ((series.requireAll || []).some(w => !has(w))) return false;
  if ((series.requireAny || []).length && !(series.requireAny || []).some(has)) return false;
  // requireEach: 語のグループごとに、どれか 1 つは入っていること（requireAny を複数並べる形）
  if ((series.requireEach || []).some(group => !(group || []).some(has))) return false;
  if ([...(series.excludeAny || []), ...globalExclude].some(has)) return false;
  // ばら売りらしい語（ヨリ・チュウ・ヒキ等）は、コンプ・6種のような「全部そろい」の語が無い時だけ除外する。
  // 「ダリア ビックリボン ヨリ チュウ ヒキ 6種コンプ」のように全カットを列挙した出品を落とさないため。
  if ((series.partialAny || []).some(has) && !(series.fullSetAny || []).some(has)) return false;
  return true;
}

/** "12,222円" / "¥12,222" / aria-label 文字列などから価格を取り出す */
export function parsePrice(text) {
  if (text == null) return null;
  const s = String(text).normalize('NFKC');
  const m = /(?:¥\s*([\d,]+))|(?:([\d,]+)\s*円)/.exec(s);
  const raw = m ? (m[1] || m[2]) : (/^[\d,]+$/.test(s.trim()) ? s.trim() : null);
  if (!raw) return null;
  const n = parseInt(raw.replace(/,/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const BLOCK_TEXT_RE = /アクセスが集中|しばらく時間をおいて|Access Denied|ロボットではありません|captcha/i;

/**
 * アクセス制限の画面かどうか。
 * HTML 全体ではなく「画面に見えている文字」で判定する（HTML にはスクリプト由来の
 * "captcha" 等の文字列が普通に含まれ、誤検知する）。
 * 商品カードが出ているなら制限ではない。
 */
export function looksBlocked({ status, visibleText, cellCount }) {
  if (status === 403 || status === 429) return true;
  if ((cellCount || 0) > 0) return false;
  return BLOCK_TEXT_RE.test(String(visibleText || ''));
}

/**
 * config.json の itemSeries（商品 id → シリーズ id、または { seriesId, note }）から、
 * その出品を入れるシリーズ id を返す。指定がない、または設定にないシリーズなら null。
 */
export function overrideSeriesId(id, itemSeries, defIds) {
  if (!id || !itemSeries) return null;
  const v = itemSeries[id];
  const to = typeof v === 'string' ? v : v && v.seriesId;
  return to && defIds.has(to) ? to : null;
}

/**
 * 取得した生の商品一覧（{id,title,price,sold}）を、シリーズ・メンバーに振り分けた観測に変える。
 * 同じ商品 id は最初に当たったシリーズにだけ入れる。
 */
export function classifyItems(items, seriesDefs, matchers, { globalExclude = [], seenAt, itemSeries = {} }) {
  const out = [];
  const used = new Set();
  // 題名では判定できず、人が商品ページを見て枠を決めた出品（config.json の itemSeries）を先に入れる
  const defIds = new Set((seriesDefs || []).map(s => s.id));
  for (const it of items) {
    const to = overrideSeriesId(it && it.id, itemSeries, defIds);
    if (!to || used.has(it.id) || !it.sold || !it.price) continue;
    const member = matchSingleMember(it.title, matchers);
    if (!member) continue;
    used.add(it.id);
    out.push({
      id: it.id, seriesId: to, member, price: it.price,
      title: String(it.title).slice(0, 120), firstSeenAt: seenAt,
    });
  }
  for (const series of seriesDefs) {
    for (const it of items) {
      if (!it || !it.id || used.has(it.id)) continue;
      if (!it.sold) continue;
      if (!it.price) continue;
      if (!titleFitsSeries(it.title, series, globalExclude)) continue;
      const [lo, hi] = series.priceRange || [1, Infinity];
      if (it.price < lo || it.price > hi) continue;
      const member = matchSingleMember(it.title, matchers);
      if (!member) continue;
      used.add(it.id);
      out.push({
        id: it.id,
        seriesId: series.id,
        member,
        price: it.price,
        title: String(it.title).slice(0, 120),
        firstSeenAt: seenAt,
      });
    }
  }
  return out;
}

/**
 * 貯まっている観測のうち、今の設定のシリーズ条件に合わなくなったものを、合う別シリーズへ移すか外す。
 * 条件を直した時（例: 3種シリーズから 6種の出品を外した時）に、古い観測が
 * 最大 windowDays 日残り続けて相場をゆがめないようにする。設定から消えたシリーズの観測も外す。
 */
export function dropUnfitObservations(observations, seriesDefs, globalExclude = [], itemSeries = {}) {
  const defs = seriesDefs || [];
  const byId = new Map(defs.map(s => [s.id, s]));
  const defIds = new Set(byId.keys());
  const fits = (o, s) => {
    if (!titleFitsSeries(o.title, s, globalExclude)) return false;
    const [lo, hi] = s.priceRange || [1, Infinity];
    return o.price >= lo && o.price <= hi;
  };
  const out = [];
  for (const o of observations || []) {
    // 人が枠を決めた出品は、題名の条件より優先する
    const forced = overrideSeriesId(o.id, itemSeries, defIds);
    if (forced) { out.push(forced === o.seriesId ? o : { ...o, seriesId: forced }); continue; }
    const s = byId.get(o.seriesId);
    if (s && titleFitsSeries(o.title, s, globalExclude)) { out.push(o); continue; }
    // 条件を直して元のシリーズに合わなくなった観測は、合う別のシリーズがあればそちらへ移す
    // （例: 「6期生スペシャル3」の 6枚コンプを専用シリーズへ）。どれにも合わなければ外す。
    const to = defs.find(d => d.id !== o.seriesId && fits(o, d));
    if (to) out.push({ ...o, seriesId: to.id });
  }
  return out;
}

/**
 * 既存の観測に今回の観測を足す。
 * - 同じ商品 id は最初に見つけた日時を保ったまま 1 件にする
 * - windowDays より古い観測は落とす
 */
export function mergeObservations(existing, fresh, { now, windowDays }) {
  const byId = new Map();
  for (const o of existing || []) byId.set(o.id, o);
  for (const o of fresh || []) {
    const prev = byId.get(o.id);
    byId.set(o.id, prev ? { ...o, firstSeenAt: prev.firstSeenAt } : o);
  }
  const cutoff = new Date(now).getTime() - windowDays * 86400000;
  return [...byId.values()]
    .filter(o => new Date(o.firstSeenAt).getTime() >= cutoff)
    .sort((a, b) => String(b.firstSeenAt).localeCompare(String(a.firstSeenAt)) || a.id.localeCompare(b.id));
}

function median(nums) {
  const a = [...nums].sort((x, y) => x - y);
  if (a.length === 0) return null;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : Math.round((a[mid - 1] + a[mid]) / 2);
}

/** 1 枚あたりの価格から、既存のランク表（rankPriceYen）でランクを決める */
export function priceToRank(perPhotoYen, rankPriceYen) {
  for (const rank of RANK_ORDER) {
    const band = rankPriceYen?.[rank];
    if (band && perPhotoYen >= band.low) return rank;
  }
  return 'C';
}

/**
 * 観測をシリーズ×メンバーで集計して、photo-rates.json の series 形に直す。
 * market: { median, low, high, n, asOf, perPhoto }
 */
/**
 * 真ん中の値よりこの倍率以上高い売れ値を、相場（中央値・幅）から外すための倍率。
 * 2026-12-23 に「買われてるなら入れて良い」との判断で、既定では外さない（null）。
 * 売り切れを確認できた出品は、高値でもすべて件数・幅・中央値に入れる。
 * 外したくなったら数値（例: 2.5）を渡す。
 */
export const OUTLIER_RATIO = null;

/** 外れた高値を除いた売れ値と、除いた件数・境目の値を返す（ratio が null なら何も外さない） */
export function trimHighOutliers(prices, ratio = OUTLIER_RATIO) {
  const m0 = median(prices);
  if (m0 == null) return { kept: [], excluded: 0, cutoff: null };
  if (ratio == null) return { kept: [...prices], excluded: 0, cutoff: null };
  const cutoff = Math.round(m0 * ratio);
  const kept = prices.filter(p => p < cutoff);
  return { kept, excluded: prices.length - kept.length, cutoff };
}

export function buildSeries(observations, seriesDefs, rankPriceYen, { asOf, minCount = 1, outlierRatio = OUTLIER_RATIO }) {
  const result = [];
  for (const def of seriesDefs) {
    const byMember = new Map();
    for (const o of observations) {
      if (o.seriesId !== def.id) continue;
      if (!byMember.has(o.member)) byMember.set(o.member, []);
      byMember.get(o.member).push(o.price);
    }
    const rates = [];
    for (const [memberName, allPrices] of byMember) {
      if (allPrices.length < minCount) continue;
      const { kept: prices, excluded, cutoff } = trimHighOutliers(allPrices, outlierRatio);
      const med = median(prices);
      const perPhoto = Math.round(med / Math.max(1, def.cutsPerSet || 1));
      rates.push({
        memberName,
        rank: priceToRank(perPhoto, rankPriceYen),
        market: {
          median: med,
          low: Math.min(...prices),
          high: Math.max(...prices),
          n: prices.length,
          perPhoto,
          asOf,
          ...(excluded > 0 ? { excluded, outlierCutoff: cutoff } : {}),
        },
      });
    }
    rates.sort((a, b) => b.market.median - a.market.median || a.memberName.localeCompare(b.memberName, 'ja'));
    result.push({
      id: def.id,
      label: def.label,
      group: 'nogi',
      event: def.event,
      saleDate: def.saleDate,
      saleYear: def.saleDate ? parseInt(def.saleDate.slice(0, 4), 10) : undefined,
      source: 'mercari-sold',
      sourceUrl: def.searchUrls?.[0],
      cutsPerSet: def.cutsPerSet,
      rates,
    });
  }
  return result;
}

/**
 * photo-rates.json にメルカリ由来シリーズを差し込む。
 * - 同じ id の既存シリーズは置き換える（集計サイト由来のシリーズには触らない）
 * - 観測が 0 件のシリーズは、前回の値を残す（ブロックなどで取れなかった回の保護）
 */
export function applyToRatesFile(ratesFile, builtSeries, { generatedAt, sourceUrl }) {
  const out = { ...ratesFile, series: [...ratesFile.series] };
  for (const s of builtSeries) {
    const idx = out.series.findIndex(x => x.id === s.id);
    if (s.rates.length === 0) continue;
    if (idx >= 0) out.series[idx] = s;
    else out.series.unshift(s);
  }
  if (sourceUrl && !out.sources.includes(sourceUrl)) out.sources = [...out.sources, sourceUrl];
  out.generatedAt = generatedAt;
  return out;
}
