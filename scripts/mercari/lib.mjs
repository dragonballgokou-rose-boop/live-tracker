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
  // requireIf: { 語: [どれか必要な語] }。例: 「個別」とある出品は 3種・3枚と書いてある時だけ入れる
  for (const [w, need] of Object.entries(series.requireIf || {})) {
    if (has(w) && !(need || []).some(has)) return false;
  }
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

/**
 * 長い期間の記録。前の記録に、30日分の記録と今回の分を足す。同じ商品は、いちばん早く見つけた日時を残す
 * （30日分の記録から消えた後に検索でまた見えた商品が、新しく売れた物に見えないように）
 */
export function mergeHistory(prev, recent, fresh, { now, historyDays }) {
  const first = new Map();
  for (const o of [...(prev || []), ...(recent || []), ...(fresh || [])]) {
    const t = first.get(o.id);
    if (!t || String(o.firstSeenAt) < t) first.set(o.id, String(o.firstSeenAt));
  }
  return mergeObservations(mergeObservations(prev, recent, { now, windowDays: historyDays }), fresh, { now, windowDays: historyDays })
    .map(o => ({ ...o, firstSeenAt: first.get(o.id) }));
}

/** 1件を1行で書く（ファイルを小さくし、変わった所だけが差分に出るように） */
export function formatHistory(items, { now, historyDays }) {
  const note = 'メルカリで「売り切れ」と表示された商品の、長い期間の記録。firstSeenAt はこの仕組みが初めて見た日時で、実際に売れた日時ではない。';
  return `{"updatedAt":${JSON.stringify(now)},"historyDays":${historyDays},"note":${JSON.stringify(note)},"items":[\n${items.map(o => JSON.stringify(o)).join(',\n')}\n]}\n`;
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

export function buildSeries(observations, seriesDefs, rankPriceYen, { asOf, minCount = 1, outlierRatio = OUTLIER_RATIO, listings = [], splus = null }) {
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
    // 売れた例が無いメンバーだけ、出品中の値段の平均で並べる（売れた値段とは混ぜない）
    const soldMembers = new Set(rates.map(r => r.memberName));
    const listByMember = new Map();
    for (const l of listings || []) {
      if (l.seriesId !== def.id || soldMembers.has(l.member)) continue;
      if (!listByMember.has(l.member)) listByMember.set(l.member, []);
      listByMember.get(l.member).push(l.price);
    }
    for (const [memberName, prices] of listByMember) {
      const mean = Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
      const perPhoto = Math.round(mean / Math.max(1, def.cutsPerSet || 1));
      rates.push({
        memberName,
        rank: priceToRank(perPhoto, rankPriceYen),
        market: { source: 'listing', median: mean, mean, listingMedian: median(prices), low: Math.min(...prices), high: Math.max(...prices), n: prices.length, perPhoto, asOf },
      });
    }
    if (splus) applySplus(rates, splus);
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
 * S+ の決め方（config.splus）。1枚あたり perPhoto 円以上、または、その枠の売れた人全員の真ん中の値段の ratio 倍以上（売れた件数 minCount 件以上の時だけ）。
 * 理由は market.splus に残し、画面で「なぜS+か」を1行で出す。
 */
export function applySplus(rates, { perPhoto = 2500, ratio = 5, minCount = 3 } = {}) {
  const sold = rates.filter(r => r.market && r.market.source !== 'listing');
  const mid = sold.length ? median(sold.map(r => r.market.median)) : null;
  for (const r of rates) {
    const m = r.market;
    if (!m) continue;
    const byPrice = m.perPhoto >= perPhoto;
    const rel = m.source !== 'listing' && mid ? m.median / mid : null;
    const byRatio = rel != null && rel >= ratio && m.n >= minCount;
    if (byPrice || byRatio) {
      r.rank = 'S+';
      m.splus = { ...(byPrice ? { perPhoto } : {}), ...(byRatio ? { ratio: Math.round(rel * 10) / 10, slotMedian: mid } : {}), ...(m.source !== 'listing' && m.n < minCount ? { fewSales: true } : {}) };
    } else if (rel != null && rel >= ratio && m.n < minCount) {
      // 真ん中の ratio 倍以上だが件数が少ないので S+ にしない、と画面で分かるようにする
      m.splusSkipped = { ratio: Math.round(rel * 10) / 10, slotMedian: mid, n: m.n, minCount };
    }
  }
  return rates;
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

// ============================================
// 新しい衣装の候補（登録にない衣装名の見つけ方）
// ============================================
// どの枠にも入らなかった売り切れ商品の題名から、メンバー名や「生写真」「コンプ」などの
// ありふれた語を除いた語を取り出し、何人ものメンバーで同じ語が出ていれば候補にする。
// 候補は相場には混ぜない（本人が確かめて枠を足すまで、画面の「候補」欄に出すだけ）。

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const MONTH_SERIES_RE = new RegExp(`(20\\d\\d)[.\\s]*(${MONTHS})[-\\s]*([ivx]+|\\d)`, 'i');

const CANDIDATE_STOP = [
  '乃木坂46', '乃木坂', '生写真', 'コンプ', 'フルコンプ', 'セミコンプ', 'セット', 'まとめ', 'まとめ売り',
  'ヨリ', 'チュウ', 'ヒキ', '座り', '座りヨリ', '座りヒキ', 'レア', 'レアポ', '個別', 'ランダム', '封入',
  '公式', '限定', '会場', '会場限定', '月間', '匿名配送', '送料無料', '美品', '即購入', '即購入可', '新品', '未使用',
  'スリーブ', '硬質ケース', '専用', 'ご確認', 'webshop', 'web', '種', '枚', '期生',
];

/** 題名を「衣装名らしい語」の並びにする（比較用に正規化した語と、表示用の語の組） */
export function candidateTokens(title, memberName) {
  let t = String(title ?? '').normalize('NFKC');
  const tokens = [];
  const m = MONTH_SERIES_RE.exec(t);
  if (m) {
    const roman = m[3].toUpperCase();
    tokens.push({ key: `${m[1]}.${m[2].toLowerCase()}-${roman.toLowerCase()}`, label: `${m[1]}.${m[2][0].toUpperCase()}${m[2].slice(1).toLowerCase()}-${roman}` });
    t = t.replace(m[0], ' ');
  }
  // メンバー名（空白入りも）を消す
  if (memberName) {
    const flat = String(memberName).replace(/\s+/g, '');
    const parts = String(memberName).split(/\s+/).filter(Boolean);
    t = t.replace(new RegExp(flat.split('').join('\\s*'), 'g'), ' ');
    if (parts.length === 2) t = t.replace(new RegExp(`${parts[0]}\\s*${parts[1]}`, 'g'), ' ');
  }
  // カタカナどうしをつなぐ ×・x・&・＋ は語の一部として残し、比較用の key では消す（アウター×スカート = アウタースカート）
  t = t.replace(/([ァ-ヶー])\s*[×xX✕&＆+＋]\s*([ァ-ヶー])/g, '$1×$2');
  const pieces = t.split(/[\s　【】\[\]（）()「」『』〈〉<>・/／!！?？、。,，:：;；~〜\-－|｜#＃*＊①-⑳]+/);
  const stop = new Set(CANDIDATE_STOP.map(w => normalizeText(w)));
  for (const raw of pieces) {
    const label = raw.replace(/^\d+(種|枚)?/, '').replace(/(\d+)(種|枚)$/, '').replace(/(コンプ|生写真)+$/g, '').replace(/^(コンプ|生写真)+/g, '');
    if (!label) continue;
    const key = normalizeText(label).replace(/×/g, '');
    if (key.length < 2) continue;
    if (/^[\d.]+$/.test(key)) continue;
    if (!/[ァ-ヶ一-龠a-z]/.test(key)) continue;
    if (stop.has(key)) continue;
    tokens.push({ key, label });
  }
  // 同じ語が 2 回出ても 1 回と数える
  const seen = new Set();
  return tokens.filter(x => (seen.has(x.key) ? false : (seen.add(x.key), true)));
}

/** 登録済みの枠の条件に使っている語（これらは「新しい」衣装ではない） */
function knownSeriesWords(seriesDefs) {
  const words = new Set();
  for (const s of seriesDefs || []) {
    for (const w of [...(s.requireAll || []), ...(s.requireAny || []), ...(s.requireEach || []).flat()]) {
      const k = normalizeText(w).replace(/×/g, '');
      if (k.length >= 2) words.add(k);
    }
  }
  return words;
}

/**
 * どの枠にも入らなかった売り切れ商品（{ id, title, price, member, firstSeenAt }）から、新しい衣装の候補を作る。
 * 何人ものメンバーで同じ語が出ていることを条件にして、1人の出品者の言い回しや誤記を候補にしない。
 * いつも一緒に出る語（「アウタースカート」と「2026.December-IV」など）は 1 つの候補にまとめる。
 */
export function findSeriesCandidates(unmatched, seriesDefs, { minMembers = 4, minItems = 6, mergeOverlap = 0.7, ignoreAny = [] } = {}) {
  // ランダムでない生写真（個別・クリスマスなど）は候補にしない
  const ignore = ignoreAny.map(w => normalizeText(w));
  if (ignore.length) unmatched = (unmatched || []).filter(it => { const t = normalizeText(it && it.title); return !ignore.some(w => t.includes(w)); });
  const known = knownSeriesWords(seriesDefs);
  const byKey = new Map();
  for (const it of unmatched || []) {
    if (!it || !it.member || !it.price) continue;
    for (const tok of candidateTokens(it.title, it.member)) {
      if (known.has(tok.key) || [...known].some(k => tok.key.includes(k) || k.includes(tok.key))) continue;
      if (!byKey.has(tok.key)) byKey.set(tok.key, { key: tok.key, labels: new Map(), items: new Map() });
      const e = byKey.get(tok.key);
      e.labels.set(tok.label, (e.labels.get(tok.label) || 0) + 1);
      e.items.set(it.id, it);
    }
  }
  let groups = [...byKey.values()]
    .map(e => ({ ...e, members: new Set([...e.items.values()].map(i => i.member)) }))
    .filter(e => e.members.size >= minMembers && e.items.size >= minItems)
    .sort((a, b) => b.items.size - a.items.size || a.key.localeCompare(b.key));
  // ほとんど同じ商品で出る語は 1 つにまとめる（多い方の語を名前にする）
  const merged = [];
  for (const g of groups) {
    const host = merged.find(h => {
      let both = 0;
      for (const id of g.items.keys()) if (h.items.has(id)) both++;
      return both / Math.min(g.items.size, h.items.size) >= mergeOverlap;
    });
    if (host) {
      host.aliases.push(topLabel(g.labels));
      for (const [id, it] of g.items) host.items.set(id, it);
      for (const m of g.members) host.members.add(m);
    } else {
      merged.push({ key: g.key, label: topLabel(g.labels), aliases: [], items: new Map(g.items), members: new Set(g.members) });
    }
  }
  return merged.map(h => {
    const items = [...h.items.values()];
    const prices = items.map(i => i.price);
    const seen = items.map(i => i.firstSeenAt).filter(Boolean).sort();
    return {
      key: h.key,
      label: h.label,
      aliases: h.aliases,
      memberCount: h.members.size,
      itemCount: items.length,
      low: Math.min(...prices),
      median: median(prices),
      high: Math.max(...prices),
      firstSeenAt: seen[0] || null,
      lastSeenAt: seen[seen.length - 1] || null,
      sampleIds: items.slice(0, 5).map(i => i.id),
    };
  });
}

function topLabel(labels) {
  return [...labels.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
}

/** 枠に入らなかった商品の記録を、今回の分と合わせて windowDays 日分だけ残す（同じ id は最初に見た日時を保つ） */
export function mergeUnmatched(existing, fresh, { now, windowDays, max = 3000 }) {
  return mergeObservations(existing, fresh, { now, windowDays }).slice(0, max);
}
/**
 * 出品中をメンバーごとに探す検索を選ぶ。1人1回の検索（「乃木坂46 生写真 名前 コンプ」の新しい順）で、
 * その人の全部の枠の出品をまとめて拾い、題名で枠に分ける。1回に perRun 人まで。
 * 新しい枠で値段の無い枠が多い人を毎回（3人まで）、残りは回ごとに順番に回す。
 */
export function planMemberListingSearches(matchers, { perRun = 11, query = '乃木坂46 生写真 {name} コンプ', now = null, needByMember = {}, onlyMembers = null, alwaysMembers = [], extraQueries = [] } = {}) {
  let rows = (matchers || []).map(m => ({ name: m.name, need: needByMember[m.name] || 0, always: alwaysMembers.includes(m.name) }));
  if (onlyMembers && onlyMembers.length) rows = rows.filter(r => onlyMembers.includes(r.name));
  // alwaysMembers（こうへいさんが毎回と決めた人）を先頭に、次に値段の無い枠が多い人
  rows.sort((a, b) => (b.always - a.always) || b.need - a.need || a.name.localeCompare(b.name, 'ja'));
  let picked = rows;
  if (!onlyMembers && rows.length > perRun) {
    // 毎回探すのは、新しい枠で値段の無い枠が2つ以上ある人だけ（3人まで）。残りは順番に回し、1日でほぼ全員を一巡する
    const fixed = Math.min(perRun, rows.filter(r => r.always).length + Math.min(3, rows.filter(r => !r.always && r.need >= 2).length));
    const rest = rows.slice(fixed);
    const take = perRun - fixed;
    // 取得は1日3回（8:30・14:30・21:30）なので、日本時間の朝・昼・夜で1つずつ進める
    const ms = now ? Date.parse(now) : Date.now();
    const jst = new Date(ms + 9 * 3600000);
    const h = jst.getUTCHours();
    const slot = Math.floor(ms / 86400000) * 3 + (h < 12 ? 0 : h < 18 ? 1 : 2);
    const start = (slot * take) % rest.length;
    picked = [...rows.slice(0, fixed), ...[...rest, ...rest].slice(start, start + take)];
  }
  const steps = picked.map(r => ({ member: r.name, queries: [query.replace('{name}', r.name.replace(/\s+/g, ''))], pages: 1, status: 'on_sale' }));
  // 追加の検索（extraQueries）: 例えば「コンプ」を付けない検索を1ページ。1枚売り・2枚組（ヨリ・チュウ・ヒキ）の値段を集める
  for (const x of extraQueries || []) {
    if (!x || !x.member || !x.query) continue;
    if (onlyMembers && onlyMembers.length && !onlyMembers.includes(x.member)) continue;
    steps.push({ member: x.member, queries: [x.query.replace('{name}', x.member.replace(/\s+/g, ''))], pages: 1, status: x.status || 'sold_out', extra: true });
  }
  return steps;
}

/** 新しい枠（発売が新しい順に n 枠）のうち、売れた例が無い枠の数をメンバーごとに数える */
export function listingNeedByMember(seriesDefs, soldItems, matchers, n = 4) {
  const newest = [...(seriesDefs || [])].filter(s => s.saleDate).sort((a, b) => b.saleDate.localeCompare(a.saleDate)).slice(0, n);
  const need = {};
  for (const m of matchers || []) {
    need[m.name] = newest.filter(s => !(soldItems || []).some(o => o.seriesId === s.id && o.member === m.name)).length;
  }
  return need;
}

// ── 出品中から外すまとめ売り・おまけ付き ───────────────────────
// 3種の枠で「2コンプ」（2組や2衣装分）や、缶バッジなど写真以外が付いた出品は、1人3種の値段にならないので出品中の平均に入れない。
// 6種の枠（2衣装のコンプ）の「2コンプ」はその枠の中身なので外さない。売れた方の値段はこれでは変えない。
const BUNDLE_COUNT_RE = /(?:[2２二]\s*(?:コンプ|組|セット)|コンプ\s*[×xX✕]\s*[2２])/;
const BUNDLE_GOODS_RE = /(缶バッ[ジチ]|バッジ|アクスタ|アクリルスタンド|キーホルダー|タオル|うちわ|ステッカー|ポストカード|クリアファイル|ペンライト)/;
export function listingExcludeReason(title, series, allSeries = [], globalExclude = []) {
  const t = String(title || '');
  if (BUNDLE_GOODS_RE.test(t)) return 'goods';
  if ((series?.cutsPerSet ?? 3) <= 3 && BUNDLE_COUNT_RE.test(t)) return 'multi-set';
  // 2つ以上の3種の枠に当てはまる題名（別の衣装の名前も入っている）は、どちらの3種か分からないので外す
  if ((series?.cutsPerSet ?? 3) <= 3 && (allSeries || []).filter(s => (s.cutsPerSet ?? 3) <= 3 && titleFitsSeries(t, s, globalExclude)).length > 1) return 'multi-costume';
  return null;
}
export function dropBundleListings(items, seriesDefs, globalExclude = []) {
  const byId = new Map((seriesDefs || []).map(s => [s.id, s]));
  const kept = [], dropped = [];
  for (const l of items || []) {
    const r = listingExcludeReason(l.title, byId.get(l.seriesId), seriesDefs, globalExclude);
    (r ? dropped : kept).push(r ? { ...l, reason: r } : l);
  }
  return { kept, dropped };
}

// ── 出品中（売れていない）の出品 ──────────────────────────────
/**
 * 出品中の観測を貯める。今回見えた物は値段と lastSeenAt を新しくする。
 * 売り切れとして見えた物（soldIds）は外す（売れた値段の方へ移る）。
 * keepHours 時間見えなかった物は、取り下げか値下げ後に消えた物として外す。
 */
export function mergeListings(existing, fresh, { now, soldIds = new Set(), keepHours = 72 } = {}) {
  const t0 = Date.parse(now);
  const map = new Map();
  for (const l of existing || []) if (l && l.id) map.set(l.id, l);
  for (const f of fresh || []) {
    const prev = map.get(f.id);
    map.set(f.id, { ...f, firstSeenAt: prev ? prev.firstSeenAt : now, lastSeenAt: now });
  }
  return [...map.values()].filter(l => !soldIds.has(l.id) && (t0 - Date.parse(l.lastSeenAt || l.firstSeenAt)) <= keepHours * 3600000);
}

/** 出品中の検索をする枠を選ぶ。売れた例のある人が minSoldMembers 人より少ない枠を、少ない順（同じなら新しい順）に maxPages まで */
export function planListingSearches(seriesDefs, soldMembersBySeries = {}, { maxPages = 8, minSoldMembers = 10, alwaysSeries = [], priorityBelow = 10, now = null } = {}) {
  // 売れた例のある人が priorityBelow 人より少ない枠と alwaysSeries を先に、次に発売が新しい枠から。上限を超えた枠は次の回に回す
  const prio = r => (r.sold < priorityBelow || alwaysSeries.includes(r.s.id)) ? 0 : 1;
  const rows = (seriesDefs || []).map(s => ({ s, sold: soldMembersBySeries[s.id] || 0, sale: s.saleDate || '0000-00' }))
    // alwaysSeries の枠は、売れた人が増えても出品中を探し続ける（売れた例が無い人が残っている間のため）
    .filter(r => (r.sold < minSoldMembers || alwaysSeries.includes(r.s.id)) && (r.s.queries || []).length)
    .sort((a, b) => prio(a) - prio(b) || b.sale.localeCompare(a.sale) || a.sold - b.sold);
  // 上限に入らない時は、新しい半分は毎回、残りは回ごとに順番に（取得は1日3回なので、約7時間ごとに次へ進む）
  let picked = rows;
  if (rows.length > maxPages) {
    const fixed = Math.min(maxPages, Math.max(Math.ceil(maxPages / 2), rows.filter(r => prio(r) === 0).length));
    const rest = rows.slice(fixed);
    const slot = Math.floor((now ? Date.parse(now) : Date.now()) / (7 * 3600000));
    const take = maxPages - fixed;
    const start = (slot * take) % rest.length;
    picked = [...rows.slice(0, fixed), ...[...rest, ...rest].slice(start, start + take)];
  }
  return picked.map(r => ({ id: r.s.id, queries: [r.s.queries[0]], pages: 1, status: 'on_sale' }));
}
// ── ばら売り（ヨリ・チュウ・ヒキ） ─────────────────────────────
// 題名の書き方の違いを拾う。「中」は名前（中西など）にも出るので、前後が区切りのときだけ数える
export const CUT_LABELS = { yori: 'ヨリ', chu: 'チュウ', hiki: 'ヒキ' };
const CUT_PATTERNS = {
  yori: /ヨリ|寄り/,
  chu: /チュウ|(^|[\s　、,・/【「(（])中([\s　、,・/】」)）]|1枚|$)/,
  hiki: /ヒキ|引き/,
};
const CUT_MULTI_RE = /(\d+)\s*(種|枚)|セミコン|コンプ|まとめ|セット|おまけ|＋|\+|&|＆/;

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
    // 「デニムセットアップ」のような衣装名の「セット」は数えない
    if (/セミコン|コンプ|まとめ|セット(?!アップ)|おまけ/.test(t)) return null;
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

/** 枠×メンバーごとに、カット別の1枚の値段と、2枚の組の値段をまとめる。件数が minCount 未満は few: true */
export function buildCutStats(cutItems, { minCount = 3 } = {}) {
  const map = new Map();
  for (const it of cutItems || []) {
    const k = `${it.seriesId}::${it.member}`;
    if (!map.has(k)) map.set(k, { seriesId: it.seriesId, member: it.member, single: {}, pair: {} });
    const e = map.get(k);
    const bucket = it.kind === 'single' ? e.single : e.pair;
    const ck = it.cuts.join('+');
    (bucket[ck] ||= []).push(it);
  }
  const stat = list => {
    const prices = list.map(x => x.price);
    return { median: median(prices), n: prices.length, low: Math.min(...prices), high: Math.max(...prices), few: prices.length < minCount, ids: list.map(x => x.id) };
  };
  return [...map.values()].map(e => {
    const single = Object.fromEntries(Object.entries(e.single).map(([k, v]) => [k, stat(v)]));
    const pair = Object.fromEntries(Object.entries(e.pair).map(([k, v]) => [k, stat(v)]));
    const top = Object.entries(single).sort((a, b) => b[1].median - a[1].median)[0];
    return { seriesId: e.seriesId, member: e.member, single, pair, topCut: top ? top[0] : null };
  });
}


/** ばら売りを振り分ける時に使う、全体で外す語。セミコンプ・ヨリのみなどはばら売りの書き方なので外さない */
export function cutGlobalExclude(globalExclude = []) {
  return (globalExclude || []).filter(w => !/セミコン|ヨリのみ|チュウのみ|ヒキのみ/.test(w));
}

/**
 * ばら売りの観測を貯める。売れた物（sold）は firstSeenAt から windowDays 日、出品中（on_sale）は lastSeenAt から keepHours 時間残す。
 * 出品中だった物が売れたら sold に変わる。
 */
export function mergeCuts(existing, fresh, { now, windowDays = 30, keepHours = 72 } = {}) {
  const t0 = Date.parse(now);
  const map = new Map();
  for (const c of existing || []) if (c && c.id) map.set(c.id, c);
  for (const f of fresh || []) {
    const prev = map.get(f.id);
    const status = (prev && prev.status === 'sold') ? 'sold' : f.status;
    map.set(f.id, { ...f, status, firstSeenAt: prev ? prev.firstSeenAt : now, lastSeenAt: now });
  }
  return [...map.values()].filter(c => c.status === 'sold'
    ? (t0 - Date.parse(c.firstSeenAt)) <= windowDays * 86400000
    : (t0 - Date.parse(c.lastSeenAt || c.firstSeenAt)) <= keepHours * 3600000);
}
