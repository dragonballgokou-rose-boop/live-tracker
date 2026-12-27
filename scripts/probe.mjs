// 枝の中だけの確かめ（後で消す）
import { parseJsonp, clean, parseNogiSchedule, parseSakuSchedule } from './lib/member-calendar.mjs';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';
const N = 'https://www.nogizaka46.com/s/n46', S = 'https://sakurazaka46.com/s/s46';
const get = async u => { const r = await fetch(u, { headers: { 'User-Agent': UA, Referer: u.startsWith(N) ? N : S, 'X-Requested-With': 'XMLHttpRequest' } }); await new Promise(f => setTimeout(f, 1500)); return r.text(); };
const text = h => String(h || '').replace(/<br\s*\/?>|<\/p>/gi, '\n').split('\n').map(clean).filter(Boolean).join(' / ');
for (const dy of ['202612', '202702', '202608']) {
  const d = parseJsonp(await get(`${N}/api/list/schedule?dy=${dy}`));
  for (const x of d.data || []) if (x.cate === 'live') console.log('LIVE', x.date, x.start_time, x.title, JSON.stringify(x.arti_code), '::', text(x.text).slice(0, 700));
}
for (const dy of ['202304', '202001']) { console.log('古い月', dy, parseNogiSchedule(await get(`${N}/api/list/schedule?dy=${dy}`)).length, parseSakuSchedule(await get(`${S}/media/list?ima=0000&dy=${dy}`)).length); }
const n = parseJsonp(await get(`${N}/api/list/news`));
console.log('news', n.count, n.data?.length, Object.keys(n.data?.[0] || {}));
for (const x of n.data || []) if (/休演|欠席|休業|お休み|出演メンバー|出演者|出演に関する/.test(x.title)) console.log('NEWS', x.code, x.date, x.title, '::', text(x.text).slice(0, 900));
