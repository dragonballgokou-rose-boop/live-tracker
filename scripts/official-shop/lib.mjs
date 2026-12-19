// ============================================
// 乃木坂46 OFFICIAL WEB SHOP の生写真シリーズ一覧 — 純粋関数
// ============================================
// ショップのカテゴリページは「<a href="/category/N"> … 名前 … </a>」の並びで、
// 商品ページは「<a href="/product/N"> … 商品名 … </a>」。サインイン不要で読める。

export const SHOP_ORIGIN = 'https://www.nogizaka46shop.com';

export function stripTags(s) {
  return String(s ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

const ENDED = '販売期間は終了しました。';

/** ページ内のリンクを {kind:'category'|'product', id, url, name, ended} で返す（重複 id は最初の名前付きのもの） */
export function extractShopLinks(html) {
  const out = new Map();
  const re = /<a\s[^>]*href=["'](?:https?:\/\/www\.nogizaka46shop\.com)?\/(category|product)\/(\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const kind = m[1];
    const id = m[2];
    let text = stripTags(m[3]);
    const ended = text.includes(ENDED);
    text = text.replace(ENDED, '').trim();
    if (!text || text === '商品一覧をみる') continue;
    const key = `${kind}:${id}`;
    if (out.has(key)) continue;
    out.set(key, { kind, id, url: `${SHOP_ORIGIN}/${kind}/${id}`, name: text, ended });
  }
  return [...out.values()];
}

/** ナビゲーション（アイテムから探す 等）を除いたカテゴリだけ */
const NAV_IDS = new Set(['1', '2', '3', '4', '5', '134']);
export function contentCategories(links) {
  return links.filter(l => l.kind === 'category' && !NAV_IDS.has(l.id));
}

/** 商品名に入っているメンバー名（1人）を返す。見つからなければ null */
export function memberInProductName(name, memberNames) {
  const norm = s => String(s).normalize('NFKC').replace(/[\s　]/g, '').replace(/﨑/g, '崎');
  const n = norm(name);
  const hits = memberNames.filter(mn => n.includes(norm(mn)));
  return hits.length === 1 ? hits[0] : null;
}

/** 発売年月の推定: 名前の「2026年9月」や「14th YEAR」から */
export function guessYearMonth(name) {
  const m = /(\d{4})年\s*(\d{1,2})月/.exec(name);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}`;
  const y = /(20\d{2})/.exec(name);
  return y ? `${y[1]}-01` : null;
}

/**
 * アプリのシリーズと公式のシリーズを突き合わせる。
 * - app 側に officialCategoryId があればそれで一致
 * - なければラベルの主要語（数字＋カタカナ/漢字）がすべて公式名に含まれるかで判定
 */
export function compareWithApp(appSeries, officialSeries) {
  const norm = s => String(s ?? '').normalize('NFKC').replace(/[\s　]/g, '').toLowerCase();
  const matchedOfficial = new Set();
  const app = appSeries.map(s => {
    let hit = null;
    if (s.officialCategoryId) hit = officialSeries.find(o => o.categoryId === String(s.officialCategoryId)) || null;
    if (!hit) {
      const tokens = (String(s.label).normalize('NFKC').match(/[0-9]+|[ァ-ヶー]{2,}|[一-龥]{2,}|[a-z]{3,}/gi) || []).map(norm);
      if (tokens.length) hit = officialSeries.find(o => tokens.every(t => norm(`${o.name} ${o.parentName || ''}`).includes(t))) || null;
    }
    if (hit) matchedOfficial.add(hit.categoryId);
    return { appSeriesId: s.id, label: s.label, official: hit ? { categoryId: hit.categoryId, name: hit.name, url: hit.url } : null };
  });
  const missingInApp = officialSeries.filter(o => !matchedOfficial.has(o.categoryId));
  return { app, missingInApp };
}
