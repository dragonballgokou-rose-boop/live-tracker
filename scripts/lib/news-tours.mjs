// ============================================
// ニュース欄からの「発表済みツアー」抽出（純粋関数のみ）
// ============================================
// 公式のライブ一覧 API (/api/list/live) は、ライブ個別ページが作られるまで
// 公演を返さない。一方ツアーの開催決定はニュース欄で先に告知される。
// （例: 6期生全国ツアー2026 は news/detail/102198 で告知されたが、
//   チケット先行が始まるまで live API には現れなかった）
//
// このモジュールはニュース本文から公演日程・会場を「暫定的に」抽出する。
// ネットワークアクセスは行わないので単体テストできる。
//   → scripts/test-news-tours.mjs で検証

/** 都道府県。ラベル「【神奈川公演】」等から推定するのに使う */
const PREFECTURES = [
  '北海道', '青森', '岩手', '宮城', '秋田', '山形', '福島',
  '茨城', '栃木', '群馬', '埼玉', '千葉', '東京', '神奈川',
  '新潟', '富山', '石川', '福井', '山梨', '長野', '岐阜', '静岡', '愛知',
  '三重', '滋賀', '京都', '大阪', '兵庫', '奈良', '和歌山',
  '鳥取', '島根', '岡山', '広島', '山口',
  '徳島', '香川', '愛媛', '高知',
  '福岡', '佐賀', '長崎', '熊本', '大分', '宮崎', '鹿児島', '沖縄',
];

/** 会場名に含まれがちな語。行が会場行かどうかの判定に使う */
const VENUE_KEYWORDS =
  /(Zepp|ゼップ|アリーナ|ARENA|ドーム|DOME|ホール|HALL|会館|スタジアム|STADIUM|劇場|シアター|THEATER|THEATRE|フォーラム|メッセ|コロシアム|体育館|武道館|プラザ|文化センター|市民会館|県民|サンドーム|ガーデン|Garden|グランド|パーク|球場|競技場)/i;

/** 公演日ではなく販売・受付の日付が書かれている行。公演として拾わない。 */
const TICKET_LINE = /(チケット|受付|発売|先行|抽選|申込|申し込み|一般販売|予約)/;

/** ツアー/ライブ告知っぽいニュースかの判定に使う語 */
const LIVE_WORDS = /(ツアー|TOUR|LIVE|ライブ|コンサート|CONCERT|公演)/i;

/** 「日程が決まった」ことを示す語。
 *  裸の「開催」は「開催記念」「開催中」まで拾ってしまうため入れないこと。 */
const DECIDE_WORDS = /(開催決定|開催が決定|開催することが決定|公演決定|追加公演|開催いたします|開催します)/;

/** 明らかに日程告知ではないニュース。
 *  Mobile/モバイル等の会員サービス告知、キャンペーン系をここで落とす。 */
const EXCLUDE_WORDS =
  /(グッズ|物販|配信決定|放送|生配信|中止|延期|払い戻し|払戻|再販|アーカイブ|ダイジェスト|レポート|写真集|CD|シングル発売|アルバム発売|Mobile|モバイル|チャレンジ|キャンペーン|抽選|応募|開催記念|開催中|受付中|プレゼント|スタンプ|壁紙)/i;

/**
 * HTML をプレーンテキストへ。改行構造は保持する（告知は行単位で意味を持つため）。
 * NFKC 正規化で全角数字や康熙部首（⽊ → 木）も揃える。
 */
export function htmlToText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .normalize('NFKC')
    .replace(/[ \t　]+/g, ' ')
    .split('\n')
    .map(l => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** ニュースのタイトルが「ツアー/ライブの日程告知」らしいか */
export function looksLikeTourAnnouncement(title) {
  const t = String(title || '').normalize('NFKC').trim();
  if (!t) return false;
  if (EXCLUDE_WORDS.test(t)) return false;
  if (!LIVE_WORDS.test(t)) return false;
  return DECIDE_WORDS.test(t);
}

/** 「【神奈川公演】」「＜大阪公演＞」等から都道府県を推定 */
export function inferPrefecture(line) {
  const s = String(line || '').normalize('NFKC');
  for (const p of PREFECTURES) {
    // ラベル内、または「〇〇公演」の形で登場するもののみ採用
    const re = new RegExp(`[【\\[<＜(（]?\\s*${p}(?:都|府|県)?\\s*公演`);
    if (re.test(s)) return p === '北海道' ? '北海道' : suffixed(p);
  }
  return null;
}

function suffixed(p) {
  if (p === '東京') return '東京都';
  if (p === '大阪' || p === '京都') return `${p}府`;
  if (p === '北海道') return '北海道';
  return `${p}県`;
}

/** 会場行らしいか */
export function looksLikeVenue(line) {
  const s = String(line || '').trim();
  if (!s || s.length > 40) return false;
  // 「■「15th YEAR BIRTHDAY LIVE at TOKYO DOME」」のような見出し行は会場ではない
  if (/^[■□◆◇★☆▼▽▲△]/.test(s)) return false;
  if (/(開場|開演|受付|発売|チケット|問い合わせ|お問合せ)/.test(s)) return false;
  // 「会場:明治神宮野球場」のように会場と明記された行は、名前に関係なく会場とみなす
  // （「野球場」が会場の語に無く、真夏の全国ツアー2027 の東京公演が落ちていた）
  if (/^[【\[<＜(（]?\s*会場\s*[】\]>＞)）]?\s*[:：]\s*\S/.test(s)) return true;
  return VENUE_KEYWORDS.test(s);
}

/**
 * 1 行から公演日を抜き出す。
 * 「2026年10月26日(月)・27日(火)」のように年月が省略される continuation にも対応。
 * carry は直前に確定した {year, month} を引き継ぐためのもの。
 */
export function extractDatesFromLine(line, carry = {}) {
  const s = String(line || '').normalize('NFKC');
  const dates = [];
  let year = carry.year || null;
  let month = carry.month || null;

  // 「2026年10月から12月にかけて」のように日を伴わない年月表記でも
  // 年/月を確定させておく。これをしないと後続の「10月26日」「26日」が
  // 年月未確定として全て捨てられる（6期生ツアーの告知がこの形式だった）。
  const ym = s.match(/(\d{4})\s*年/);
  if (ym) year = parseInt(ym[1], 10);
  const mo = s.match(/(\d{1,2})\s*月/);
  if (mo) {
    const m2 = parseInt(mo[1], 10);
    if (m2 >= 1 && m2 <= 12) month = m2;
  }

  const re = /(?:(\d{4})\s*年\s*)?(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*日/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    // 「3日間」「10日前」等は公演日ではない
    const after = s.slice(re.lastIndex, re.lastIndex + 1);
    if (after === '間' || after === '前' || after === '後') continue;

    if (m[1]) year = parseInt(m[1], 10);
    if (m[2]) month = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);

    // 年か月が一度も確定していない断片は捨てる（誤検出防止）
    if (!year || !month) continue;
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;

    dates.push(
      `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    );
  }

  return { dates, carry: { year, month } };
}

/**
 * ニュース本文テキストから公演（日程 + 会場）の一覧を抽出する。
 * 返り値: [{ dateStart, dateEnd, dates, venue, prefecture }]
 */
export function extractPerformances(text) {
  const lines = String(text || '').split('\n');
  const out = [];
  let carry = {};
  let pendingPref = null;
  // 既に別の公演の会場として使った行。前方探索で横取りしないよう記録する。
  const usedVenueLines = new Set();
  // 「日程」欄で日付行が続き、会場が最後にまとめて書かれる告知
  //   2027年1月16日(土)開場16:30／開演18:00
  //   2027年1月17日(日)開場16:30／開演18:00
  //   [会場] 東京・有明アリーナ
  // では、先の日付行の前方探索が次の日付行で止まり会場が付かない。
  // そうした「直後が日付行」の公演を保留しておき、続く公演で会場が
  // 見つかったらそれを引き継がせる（乃木坂スター誕生!SIX LIVE で 1/16 が落ちていた）。
  let awaitingVenue = [];
  // 逆に「会場:有明アリーナ / 日程: / 2/17 / 2/18 … 2/22」と会場が先に来て
  // 日付行が続く告知では、後退探索が直前の日付行で止まるため 2 行目以降に
  // 会場が付かない（15th YEAR BIRTHDAY LIVE で 2/18〜2/22 が落ちていた）。
  // 直前の空でない行が会場付きの公演行なら、その会場を引き継ぐ。
  let lastPerf = null;
  let lastPerfLine = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;

    const pref = inferPrefecture(line);
    if (pref) pendingPref = pref;

    const { dates, carry: nextCarry } = extractDatesFromLine(line, carry);
    carry = nextCarry;
    if (dates.length === 0) continue;
    // 「チケット先行は8月30日(日)より」等は公演日ではない
    if (TICKET_LINE.test(line)) continue;

    // 会場は同じ行 → 後続数行 → 直前数行 の順に探す。
    // 「会場:東京体育館 / 日程:2026年9月29日」のように会場が先に来る
    // 告知フォーマットがあるため、前方も見る必要がある。
    let venue = looksLikeVenue(line) ? line.trim() : null;
    if (!venue) {
      for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
        const cand = lines[j];
        if (!cand.trim()) continue;
        if (extractDatesFromLine(cand, carry).dates.length > 0) break;
        if (looksLikeVenue(cand) && !usedVenueLines.has(j)) {
          venue = cand.trim(); usedVenueLines.add(j); break;
        }
      }
    }
    if (!venue) {
      for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
        const cand = lines[j];
        if (!cand.trim()) continue;
        // 別の日付行に達したら、そこから上は別公演なので打ち切り
        if (extractDatesFromLine(cand, {}).dates.length > 0) break;
        // 既に他の公演の会場として使われた行は横取りしない
        if (usedVenueLines.has(j)) break;
        if (looksLikeVenue(cand)) {
          venue = cand.trim(); usedVenueLines.add(j); break;
        }
      }
    }

    if (!venue && lastPerf && lastPerf.venue && prevNonEmptyLine(lines, i) === lastPerfLine) {
      venue = lastPerf.venue;
    }

    const sorted = [...new Set(dates)].sort();
    const perf = {
      dates: sorted,
      dateStart: sorted[0],
      dateEnd: sorted[sorted.length - 1],
      venue: venue ? cleanVenue(venue) : null,
      prefecture: pendingPref,
    };
    out.push(perf);
    lastPerf = perf;
    lastPerfLine = i;

    if (perf.venue) {
      for (const p of awaitingVenue) {
        p.venue = perf.venue;
        if (!p.prefecture) p.prefecture = perf.prefecture;
      }
      awaitingVenue = [];
    } else if (nextLineIsPerformanceDate(lines, i, carry)) {
      awaitingVenue.push(perf);
    } else {
      awaitingVenue = [];
    }
  }

  return dedupePerformances(out);
}

/** i 行目より前で最後の空でない行の番号（無ければ -1） */
function prevNonEmptyLine(lines, i) {
  for (let j = i - 1; j >= 0; j--) if (lines[j].trim()) return j;
  return -1;
}

/** i 行目の次の空でない行が、公演日の行（販売・受付の行ではない）か */
function nextLineIsPerformanceDate(lines, i, carry) {
  for (let j = i + 1; j < lines.length; j++) {
    const cand = lines[j];
    if (!cand.trim()) continue;
    return extractDatesFromLine(cand, carry).dates.length > 0 && !TICKET_LINE.test(cand);
  }
  return false;
}

function cleanVenue(s) {
  return String(s)
    .replace(/^[【\[<＜(（]\s*/, '')
    .replace(/\s*[】\]>＞)）]$/, '')
    .replace(/^(会場|場所)\s*[:：]\s*/, '')
    .trim();
}

function dedupePerformances(list) {
  const seen = new Map();
  for (const p of list) {
    const key = `${p.dateStart}_${p.dateEnd}_${p.venue || ''}`;
    if (!seen.has(key)) seen.set(key, p);
  }
  return [...seen.values()].sort((a, b) => a.dateStart.localeCompare(b.dateStart));
}

/** タイトルから公演名を取り出す（「」内を優先、告知語尾を除去） */
export function extractLiveName(title) {
  const t = String(title || '').normalize('NFKC').trim();
  const quoted = t.match(/[「『"]([^」』"]+)[」』"]/);
  const base = quoted ? quoted[1] : t;
  return base
    .replace(/(開催決定|開催が決定|公演決定)[!！]*\s*$/, '')
    .replace(/[!！]+\s*$/, '')
    .trim();
}

/**
 * 抽出結果から OfficialLive 互換の「暫定」エントリを組み立てる。
 * provisional: true を必ず立て、正式データと区別できるようにする。
 */
export function buildProvisionalLive({
  artist, idPrefix, newsId, title, url, performances, scrapedAt,
}) {
  if (!performances || performances.length === 0) return null;

  const name = extractLiveName(title);
  if (!name) return null;

  const allDates = performances.flatMap(p => p.dates).sort();
  const dateStart = allDates[0];
  const dateEnd   = allDates[allDates.length - 1];
  if (!dateStart) return null;

  const venues = new Set(performances.map(p => p.venue).filter(Boolean));
  const isTour = venues.size > 1;

  const base = {
    officialId: `${idPrefix}-news${newsId}-${slug(name)}`,
    artist,
    name: name.startsWith(artist) ? name : `${artist} ${name}`,
    venue: isTour ? null : (performances[0].venue || null),
    prefecture: isTour ? null : (performances[0].prefecture || null),
    dateStart,
    dateEnd,
    eventType: isTour ? 'tour' : 'live',
    iconImg: null,
    sourceUrl: url,
    scrapedAt,
    // --- ニュース由来であることを示すマーカー ---
    provisional: true,
    sourceType: 'news',
  };

  if (isTour) {
    base.children = groupLegs(performances).map(p => ({
      dateStart: p.dateStart,
      dateEnd: p.dateEnd,
      venue: p.venue || null,
      prefecture: p.prefecture || null,
    }));
  }

  return base;
}

/**
 * 同じ会場で日付が連続する（間が 1 日以内の）公演を 1 つの公演地にまとめる。
 * 「有明 2/17, 2/18, … 2/22」を 6 件ではなく「有明 2/17〜2/22」1 件にする。
 */
export function groupLegs(performances) {
  const sorted = [...performances].sort((a, b) => a.dateStart.localeCompare(b.dateStart));
  const legs = [];
  for (const p of sorted) {
    const last = legs[legs.length - 1];
    if (last && p.venue && last.venue === p.venue && dayGap(last.dateEnd, p.dateStart) <= 1) {
      if (p.dateEnd > last.dateEnd) last.dateEnd = p.dateEnd;
      last.dates = [...new Set([...last.dates, ...p.dates])].sort();
      if (!last.prefecture) last.prefecture = p.prefecture;
    } else {
      legs.push({ ...p, dates: [...p.dates] });
    }
  }
  return legs;
}

function dayGap(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

function slug(s) {
  return String(s)
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}\-]/gu, '')
    .slice(0, 40) || 'x';
}

/** 照合用の名前正規化（空白・記号・年号表記ゆれを吸収） */
export function normalizeName(s) {
  return String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s　]/g, '')
    .replace(/[「」『』"'()（）【】\-–—~〜!！?？.,、。/／]/g, '');
}

/**
 * 暫定エントリのうち、正式（API 由来）エントリと重複するものを除外する。
 * 「同じアーティストで名前が一致 or 一方が他方を含む」なら正式側を優先。
 */
export function dropSupersededProvisionals(officialLives, provisionalLives) {
  const kept = [];
  for (const prov of provisionalLives) {
    const pn = normalizeName(prov.name);
    const superseded = officialLives.some(off => {
      if (off.artist !== prov.artist) return false;
      const on = normalizeName(off.name);
      if (!on || !pn) return false;
      return on === pn || on.includes(pn) || pn.includes(on);
    });
    if (!superseded) kept.push(prov);
  }
  return kept;
}

function cleanInline(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * ニュース一覧レスポンス（JSON / JSONP / HTML のいずれか）から
 * {id, title} の配列を取り出す。
 *
 * 公式 CMS のレスポンス形状は不明・変わりうるので、
 * よくあるキー名を順に試し、駄目なら HTML 内の detail リンクから拾う。
 */
export function parseNewsList(body, contentType = '', detailPathRe = null) {
  const trimmed = String(body || '').trim();
  const ct = String(contentType || '').toLowerCase();
  const looksJson =
    ct.includes('json') ||
    trimmed.startsWith('{') || trimmed.startsWith('[') ||
    /^[a-zA-Z_][\w$]*\s*\([\s\S]*\)\s*;?$/.test(trimmed);

  if (looksJson) {
    let text = trimmed;
    const jsonp = text.match(/^[a-zA-Z_][\w$]*\s*\(([\s\S]*)\)\s*;?$/);
    if (jsonp) text = jsonp[1];
    try {
      const data = JSON.parse(text);
      const list = Array.isArray(data)
        ? data
        : (data.list || data.data || data.items || data.result || data.results || data.news || []);
      if (Array.isArray(list) && list.length) {
        const mapped = list
          .map(it => ({
            id: String(it.code ?? it.id ?? it.newsId ?? it.no ?? '').trim(),
            title: cleanInline(it.title ?? it.subject ?? it.name ?? ''),
          }))
          .filter(it => it.id && it.title);
        if (mapped.length) return mapped;
      }
    } catch { /* HTML フォールバックへ落ちる */ }
  }

  if (!detailPathRe) return [];

  const out = [];
  const seen = new Set();
  const re = new RegExp(detailPathRe.source, 'g');
  let m;
  while ((m = re.exec(body)) !== null) {
    const id = m[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const title = cleanInline(String(body).slice(m.index, m.index + 400)).slice(0, 120);
    if (title) out.push({ id, title });
  }
  return out;
}

/**
 * 暫定エントリ同士の重複を除去する。
 * 同じツアーが複数のニュース（開催決定 / 先行受付 など）で告知されると
 * 別々の officialId で二重に入ってしまうため、名前で畳む。
 * 公演情報が多い方（children が多い / 期間が長い方）を残す。
 */
export function dedupeProvisionals(lives) {
  const byKey = new Map();
  for (const l of lives) {
    const key = `${l.artist}::${normalizeName(l.name)}`;
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, l); continue; }
    if (richness(l) > richness(prev)) byKey.set(key, l);
  }
  return [...byKey.values()];
}

function richness(l) {
  const childCount = Array.isArray(l.children) ? l.children.length : 0;
  const span = l.dateStart && l.dateEnd
    ? (Date.parse(l.dateEnd) - Date.parse(l.dateStart)) / 86400000
    : 0;
  return childCount * 1000 + (Number.isFinite(span) ? span : 0);
}

/**
 * 抽出に失敗したニュース本文から、診断用の短い抜粋を作る。
 * 実ページの構造が想定と違う場合に、CI の出力から原因を追えるようにするためのもの。
 */
export function buildFailureDiagnostic(text, maxLen = 900) {
  const t = String(text || '');
  const dateHits  = (t.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g) || []).length;
  const venueHits = t.split('\n').filter(l => looksLikeVenue(l)).length;

  // 日付があればその周辺、無ければ最初の会場らしい行の周辺を抜き出す。
  // 日程ブロックは会場名の近くにあるため、原因調査にはそちらが有用。
  let at = t.search(/\d{4}\s*年\s*\d{1,2}\s*月/);
  if (at < 0) {
    const vLine = t.split('\n').find(l => looksLikeVenue(l));
    if (vLine) at = t.indexOf(vLine);
  }
  const from = at >= 0 ? Math.max(0, at - 120) : 0;
  const excerpt = t.slice(from, from + maxLen).replace(/\n+/g, ' / ').trim();

  return { dateHits, venueHits, excerpt };
}
