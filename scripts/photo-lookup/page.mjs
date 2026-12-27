/** 検索結果のページから商品カードを読む（ブラウザの中で動く）。scripts/mercari/scrape.mjs と同じ物 */
export function extractInPage() {
  const cells = [...document.querySelectorAll('li[data-testid="item-cell"]')];
  return cells.map(li => {
    const a = li.querySelector('a[href*="/item/"], a[href*="/shops/product/"]');
    const href = a ? a.getAttribute('href') : '';
    const idMatch = /\/(?:item|shops\/product)\/([A-Za-z0-9]+)/.exec(href || '');
    const img = li.querySelector('[role="img"][aria-label], [aria-label]');
    const label = img ? img.getAttribute('aria-label') || '' : '';
    const nameEl = li.querySelector('[data-testid="thumbnail-item-name"]');
    const title = (nameEl && nameEl.textContent) || label.replace(/の画像.*$/, '') || '';
    // 価格は <span data-testid="item-tile-price"><span>¥</span><span>4,999</span></span>（2026-12 時点）
    const priceEl = li.querySelector('[data-testid="item-tile-price"]') || li.querySelector('[class*="number"]');
    const priceText = (priceEl && priceEl.textContent) || '';
    const text = li.textContent || '';
    const sold = /売り切れ|SOLD/i.test(label) || /SOLD/.test(text) ||
      !!li.querySelector('[data-testid="thumbnail-sticker"]');
    return { id: idMatch ? idMatch[1] : null, title: title.trim(), label, priceText, sold };
  });
}
