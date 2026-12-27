#!/usr/bin/env node
// 公式ページの形を確かめるための、一度だけの読み取り（枝の中だけ。後で本物の取り込みに置き換える）
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';
const N = 'https://www.nogizaka46.com/s/n46', S = 'https://sakurazaka46.com/s/s46';
const get = async url => {
  const api = url.includes('/api/');
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja-JP,ja;q=0.9', Referer: url.startsWith(N) ? N : S, ...(api ? { 'X-Requested-With': 'XMLHttpRequest' } : {}) } });
  await new Promise(f => setTimeout(f, 1500));
  return { status: r.status, body: await r.text() };
};
// 本文は出さず、タグの形だけを見る
const shape = s => s.replace(/>([^<]{40})[^<]*</g, '>$1…<').replace(/\s+/g, ' ');
const around = (s, re, before, after) => { const i = s.search(re); return i < 0 ? '(なし)' : shape(s.slice(Math.max(0, i - before), i + after)); };

for (const u of [`${N}/api/list/blog?ima=0000&rw=3&st=0&ct=48008`, `${N}/api/list/blog?ima=0000&rw=3&st=0&ct=48008&dy=202609`, `${N}/api/list/schedule?dy=202609&list[]=48008`]) {
  const { status, body } = await get(u);
  console.log('==', u, status, body.length);
  try {
    const d = JSON.parse(body.trim().replace(/^[\w$]+\(|\);?$/g, ''));
    console.log('count', d.count, 'len', d.data?.length);
    for (const x of (d.data || []).slice(0, 40)) console.log(JSON.stringify({ ...x, text: x.text ? `(${x.text.length}字)` : x.text }));
  } catch (e) { console.log('parse', e.message, shape(body.slice(0, 400))); }
}
{
  const { status, body } = await get(`${S}/media/list?ima=0000&dy=202701`);
  console.log('== media', status, body.length);
  console.log(around(body, /THE TIME/, 2500, 1500));
  console.log('-- live'); console.log(around(body, /卒業コンサート/, 900, 900));
}
{
  const { status, body } = await get(`${S}/diary/blog/list?ima=0000&ct=47`);
  console.log('== blog', status, body.length);
  console.log(around(body, /diary\/detail\/\d+/, 1500, 3500));
  console.log('-- 見出し'); console.log(around(body, /公式ブログ/, 500, 500));
}
{
  const { status, body } = await get(`${S}/search/artist?ima=0000`);
  console.log('== artist', status, body.length);
  console.log(around(body, /\/artist\/47/, 1200, 1500));
}
