// ============================================
// setlists/data/*.txt → public/setlists.json
//
//   node scripts/setlists/build.mjs
//
//   書き方（1公演ずつ、空行で区切る）:
//     @ 2026-05-20            同じ日に2公演あれば「@ 2025-11-09 昼」「@ 2025-11-09 夜」
//     name: 公演の名前
//     venue: 会場
//     fes: TIF、アイドルフェス  （フェスなど合同の公演だけ。ほかの呼び方を「、」で区切る）
//     src: 出典のURL          （何行でも）
//     full: yes | no | unknown （no … 一部だけ、unknown … 抜けがあるかもしれない）
//     1 曲名                   （0 は OVERTURE など。メドレーは「A / B」）
//     = ENCORE                 （区切り）
//   note: の行は覚え書きで、アプリには出さない。
// ============================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** 表記の揺れを同じ曲とみなすための鍵。js/setlists.ts の songKey と同じにする */
export const songKey = t => t.normalize('NFKC').toLowerCase().replace(/ʼ/g, "'").replace(/[^\p{L}\p{N}ー]/gu, '');

/** 出典の書き間違いや、別の書き方 */
const SAME = Object.entries({
  '13日の日曜日': '13日の金曜日', '3番目の風': '三番目の風', '〜Dear White Rice〜 白米様': '白米様',
  'いつか出来るから今日できる': 'いつかできるから今日できる', 'あの日 僕は咄嗟に嘘を付いた': 'あの日 僕は咄嗟に嘘をついた',
  'こにいる理由': 'ここにいる理由', 'その女(ひと)': 'その女', 'ダンケシェ～ン': 'ダンケシェーン', 'シンクロニシティー': 'シンクロニシティ',
  'シークレットグラフィティ': 'シークレットグラフィティー', 'ファンタスティック三色パン': 'ファンタスティック3色パン',
  '何もできずそばにいる': '何もできずにそばにいる', '夜明けまで強がらなくていい': '夜明けまで強がらなくてもいい',
  '白い雲に乗って': '白い雲にのって', '涙がまだ悲しかった頃': '涙がまだ悲しみだった頃',
  '新しい花粉～ミュージカル「見知らぬ世界」より～': '新しい花粉', "We Wish You a Merry X'mas": 'We Wish You a Merry Christmas',
});
const alias = new Map(SAME.map(([a, b]) => [songKey(a), b]));
/** 表示に使う書き方。無い曲は、いちばん多い書き方 */
const SHOW = ['ごめんねFingers crossed', 'Actually...', 'Route 246', 'My rule', 'ハウス！', 'I see...', 'Sing Out!', '私のために 誰かのために', 'あの日 僕は咄嗟に嘘をついた', '世界で一番 孤独なLover', '夏のFree&Easy', 'ひと夏の長さより…', '走れ!Bicycle'];
const shown = new Map(SHOW.map(t => [songKey(t), t]));

/** 曲として数えない物 */
const NOT_SONG = /overture|^ダンスパート|^danceナンバー|^dance inst|ダンスインスト|^inst/i;
/** 「（アレンジver.）」「～X'mas ver.～」などは曲名から分ける */
const VERSION = /\s*(?:[（(]([^（()）]*(?:ver\.?|version|フルバージョン)[^（()）]*)[)）]|[～~〜]([^～~〜]*ver\.?)[～~〜])$/i;

const FAN = /u-ff\.com|48pedia|hinatafan|motoryokoblog|zonosite|muhoric|ameblo|livedoor\.blog|tinpanblog|nogizaka46\.(?:pw|net)|3kisei\.club|hatenablog|plaza\.rakuten|oshikatsu/;
const kindOf = src => (src.some(s => /www\.nogizaka46\.com/.test(s)) ? 'official' : src.some(s => !/^https?:/.test(s)) ? 'app' : src.some(s => !FAN.test(s)) ? 'press' : 'fan');

export function build(text) {
  const titles = new Map(), songs = [], ids = new Map(), shows = [];
  const split = raw => {
    const m = VERSION.exec(raw), ver = m ? (m[1] ?? m[2]).trim() : '';
    const t = m ? raw.slice(0, m.index).trim() : raw.trim();
    return [alias.get(songKey(t)) ?? t, ver];
  };
  const blocks = text.split(/\n(?=@ )/).map(b => b.trim()).filter(b => b.startsWith('@'));
  // 1周目: いちばん多い書き方を数える
  for (const b of blocks) for (const l of b.split('\n')) {
    const m = /^\d+ (.+)$/.exec(l.trim());
    if (m && !NOT_SONG.test(m[1])) for (const x of m[1].split(' / ')) {
      const [t] = split(x), k = songKey(t);
      if (!titles.has(k)) titles.set(k, new Map());
      titles.get(k).set(t, (titles.get(k).get(t) ?? 0) + 1);
    }
  }
  const song = raw => {
    const [t, ver] = split(raw), k = songKey(t);
    if (!ids.has(k)) {
      ids.set(k, songs.length);
      // 「！」「？」「…」は、日本語の曲名では全角にそろえる
      songs.push(shown.get(k) ?? [...titles.get(k)].sort((a, b) => b[1] - a[1])[0][0].replace(/\s+/g, ' ').replace(/・・・|\.\.\./g, '…')
        .replace(/([ぁ-んァ-ヶ一-龥ー])([!?])$/, (_, c, m) => c + (m === '!' ? '！' : '？')).replace(/＆/g, '&'));
    }
    return ver ? [ids.get(k), ver] : ids.get(k);
  };
  for (const b of blocks) {
    const s = { src: [], parts: [] };
    let part = null;
    for (const raw of b.split('\n')) {
      const l = raw.trim();
      let m;
      if ((m = /^@ (\d{4}-\d\d-\d\d)(?: (.+))?$/.exec(l))) { s.date = m[1]; if (m[2]) s.slot = m[2]; }
      else if ((m = /^(name|venue): (.*)$/.exec(l))) s[m[1]] = m[2].trim();
      else if ((m = /^fes: (.*)$/.exec(l))) s.fes = m[1].split('、').map(x => x.trim()).filter(Boolean);
      else if ((m = /^src: (.+)$/.exec(l))) s.src.push(m[1].trim());
      else if ((m = /^full: (\w+)$/.exec(l))) { if (m[1] !== 'yes') s.full = m[1]; }
      else if ((m = /^= (.+)$/.exec(l))) s.parts.push(part = { head: m[1], items: [] });
      else if ((m = /^\d+ (.+)$/.exec(l))) {
        if (!part) s.parts.push(part = { items: [] });
        const x = m[1].trim();
        part.items.push(NOT_SONG.test(x) ? { inst: x } : x.includes(' / ') ? { medley: x.split(' / ').map(song) } : song(x));
      } else if (l && !/^note:/.test(l)) throw new Error(`読めない行 (${s.date}): ${l}`);
    }
    if (!s.date || !s.src.length || !s.parts.length) throw new Error(`足りない公演: ${b.slice(0, 60)}`);
    shows.push({ date: s.date, ...(s.slot ? { slot: s.slot } : {}), name: s.name, venue: s.venue, ...(s.fes ? { fes: s.fes } : {}), kind: kindOf(s.src), src: s.src, ...(s.full ? { full: s.full } : {}), parts: s.parts });
  }
  shows.sort((a, b) => a.date.localeCompare(b.date) || '昼夜'.indexOf(a.slot ?? '') - '昼夜'.indexOf(b.slot ?? ''));
  const seen = new Set();
  for (const s of shows) { const k = `${s.date}|${s.slot ?? ''}|${s.venue}`; if (seen.has(k)) throw new Error(`同じ公演が2つ: ${k}`); seen.add(k); }
  return { version: '1', artist: '乃木坂46', songs, shows };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = path.join(here, 'data');
  const text = fs.readdirSync(dir).filter(f => f.endsWith('.txt')).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n\n');
  const out = build(text);
  fs.writeFileSync(path.join(here, '../../public/setlists.json'), `${JSON.stringify(out)}\n`);
  const n = k => out.shows.filter(s => s.kind === k).length;
  console.log(`${out.shows.length}公演 ${out.songs.length}曲（公式 ${n('official')} / 報道 ${n('press')} / アプリのまとめ ${n('app')} / ファンのまとめ ${n('fan')}）`);
}
