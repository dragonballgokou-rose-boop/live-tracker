// トレード計算用のまとめ（public/trade-rates.json）を、売れた記録（最大90日分）から作る。
// 値段 = 基準 × メンバー × 衣装 とみなして差を分け、その人のその衣装が売れた値段と混ぜる。
// 売れた値段を1件ずつ隠して当てると、ずれの真ん中は 約14%（衣装を見ないと 約29%）だった（2027-01-02）。

const MIN_PRICE = 300;      // メルカリの最低価格
const OUTLIER = 3;          // 同じ人・同じ衣装の真ん中から3倍以上離れた値段は外す
const OUTLIER_MIN = 4;      // 外すかどうかを決めるのに必要な件数
const BLEND = 2;            // 計算の値を「売れた2件分」の重さで混ぜる
const MIN_COSTUME = 20;     // 衣装として選べるようにする件数
const MIN_CUT = 10;         // ヨリ・チュウ・ヒキの倍率を出し直すのに必要な件数
const CUT_DEFAULT = { yori: 1.2, chu: 0.95, hiki: 0.95 };

const key = s => String(s || '').replace(/\s/g, '');
function median(v) {
  const a = [...v].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
function groupBy(rows, k) {
  const g = new Map();
  for (const r of rows) { const x = k(r); if (g.has(x)) g.get(x).push(r); else g.set(x, [r]); }
  return g;
}

/**
 * @param items  売れた記録 [{ seriesId, member, price, firstSeenAt }]
 * @param series シリーズの設定 [{ id, label, event, cutsPerSet }]
 * @param cuts   ばら売りの記録 [{ seriesId, member, price, kind, cuts, status }]
 */
export function buildTradeRates(items, series, cuts, { now }) {
  const S = new Map(series.map(s => [s.id, s]));
  const all = [];
  for (const o of items || []) {
    const n = S.get(o.seriesId)?.cutsPerSet;
    if (!n || !o.member || !(o.price >= MIN_PRICE)) continue;
    all.push({ m: key(o.member), s: o.seriesId, p: o.price / n, l: Math.log(o.price / n), at: o.firstSeenAt });
  }
  const pair = r => `${r.m}|${r.s}`;
  const rows = [...groupBy(all, pair).values()].flatMap(v => {
    if (v.length < OUTLIER_MIN) return v;
    const c = median(v.map(r => r.p));
    return v.filter(r => r.p >= c / OUTLIER && r.p <= c * OUTLIER);
  });
  if (!rows.length) return null;

  const byM = groupBy(rows, r => r.m), byS = groupBy(rows, r => r.s), byMS = groupBy(rows, pair);
  const mu = median(rows.map(r => r.l)), M = new Map(), C = new Map();
  for (let i = 0; i < 400; i++) {
    for (const [m, v] of byM) M.set(m, median(v.map(r => r.l - mu - (C.get(r.s) || 0))));
    for (const [s, v] of byS) C.set(s, median(v.map(r => r.l - mu - M.get(r.m))));
  }
  const base = mu + mean(rows.map(r => C.get(r.s)));
  const model = (m, s) => mu + M.get(m) + C.get(s);

  // 選べる衣装は3枚コンプだけ（6枚コンプは2つの衣装が混ざる）。6期生だけの衣装は6期生の人だけに出す
  const only6 = id => /6期生/.test(S.get(id).label);
  const six = new Set(rows.filter(r => only6(r.s)).map(r => r.m));
  const costumes = [...byS.keys()].filter(s => S.get(s).cutsPerSet === 3 && byS.get(s).length >= MIN_COSTUME).sort((a, b) => C.get(b) - C.get(a));
  const costumePrice = (m, s) => {
    if (only6(s) && !six.has(m)) return null;
    const v = (byMS.get(`${m}|${s}`) || []).map(r => r.l);
    const l = v.length ? (v.length * median(v) + BLEND * model(m, s)) / (v.length + BLEND) : model(m, s);
    return [Math.round(Math.exp(l)), v.length];
  };

  const cutRatio = {};
  for (const c of Object.keys(CUT_DEFAULT)) {
    const v = (cuts || []).filter(x => x.kind === 'single' && x.status === 'sold' && x.cuts?.[0] === c && M.has(key(x.member)) && C.has(x.seriesId))
      .map(x => x.price / Math.exp(model(key(x.member), x.seriesId)));
    cutRatio[c] = { ratio: v.length >= MIN_CUT ? Math.round(median(v) * 20) / 20 : CUT_DEFAULT[c], n: v.length };
  }

  const from = rows.reduce((a, r) => (r.at < a ? r.at : a), rows[0].at);
  return {
    updatedAt: now,
    from,
    n: rows.length,
    note: 'メルカリで売れたコンプの値段を枚数で割った、1枚あたりの値段。fair は衣装の差をならした値段。costumes は [値段, 売れた件数]。',
    costumes: costumes.map(s => ({ id: s, label: S.get(s).label.replace(/\s*3[種枚]コンプ/, ''), n: byS.get(s).length, ratio: Math.round(Math.exp(C.get(s) - (base - mu)) * 100) / 100 })),
    cuts: cutRatio,
    members: [...byM].map(([m, v]) => ({
      name: m, n: v.length, fair: Math.round(Math.exp(base + M.get(m))),
      median: Math.round(median(v.map(r => r.p))), mean: Math.round(mean(v.map(r => r.p))),
      costumes: costumes.map(s => costumePrice(m, s)),
    })).sort((a, b) => b.fair - a.fair || a.name.localeCompare(b.name)),
  };
}

/** 1人を1行で書く（差分を小さくするため） */
export function formatTradeRates(t) {
  const { members, ...head } = t;
  return `${JSON.stringify(head).slice(0, -1)},"members":[\n${members.map(m => JSON.stringify(m)).join(',\n')}\n]}\n`;
}
