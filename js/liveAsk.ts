// ============================================
// Live Ask — 「次のライブいつ？」「申込の締切は？」「かっきーは有明いつ出る？」に、手元のデータだけで答える
// ============================================
// 画面を持たない部分。生写真の値段は js/photoAsk.ts、画面は js/views/photoAsk.ts。
//   - 公演はアプリに入っている物。チーム・昼夜・開演は official-shows.json（形は js/calendarShows.ts と同じ）を重ねるだけ
//   - 締切はアプリの「チケットの締切」に入っている物
//   - 知らない言葉が残ったら、別の公演で答えずにそう言う。顔ぶれの案内が無い公演は、出るとも出ないとも言わない

import { getDatesForLive } from './store.js';
import { shortLiveName } from './utils.js';
import { KEYS, isLive, jst, keyName, timeOf, type DateKey, type Mark, type Ticket } from './ticketTimes.js';
import type { Live } from './types.js';

export interface OfficialShow { slot?: string; team?: string; open?: string; start?: string; area?: string; venue?: string }
export interface ShowEntry { live: { officialId: string | null; artist: string; name: string; dateStart: string; dateEnd: string }; url: string; day: string; days: Record<string, OfficialShow[]>; teams: Record<string, string[]> }
export interface LiveContext {
  lives: Live[]; entries: ShowEntry[]; tickets: Ticket[];
  mark: (t: Ticket) => Mark | null;
  going: (liveId: string, day: string, slot?: string) => boolean;
  /** 文の中のメンバー。候補が2人以上なら、その人たち。櫻坂など、いない人の名前は other */
  members: (text: string) => { found: string[][]; other?: string | null };
  now: number;
}
export interface InfoLine { label: string; sub?: string; value: string; small?: string }
export type LiveAnswer =
  | { type: 'info'; title: string; sub?: string; big?: string; lines: InfoLine[]; more?: number; note?: string; url?: string }
  | { type: 'who'; text: string; names: string[] }
  | { type: 'no'; text: string };

interface Show { d: string; live: Live; name: string; entry: ShowEntry | null; venue: string; area: string; s: OfficialShow }

const norm = (s?: string | null) => (s || '').normalize('NFKC').toUpperCase().replace(/櫻/g, '桜').replace(/[\s「」『』"'!?。、,.~・\-_:&]/g, '');
const kata = (s: string) => s.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
/** 質問はカタカナにそろえてから読むので、探す言葉もそろえる（ふつうの書き方で書いておける） */
const K = (re: RegExp) => new RegExp(kata(re.source), re.flags);
const nameKey = (s?: string | null) => norm((s || '').replace(/乃木坂46|櫻坂46|[（(]仮[)）]/g, ''));
const day = (s?: string | null) => (s || '').slice(0, 10);
const WD = '日月火水木金土';
export const dateLabel = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8)}(${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 締切までの残り。1日を切ったら時間で */
const leftOf = (ms: number) => (ms >= 86_400_000 ? `あと${Math.floor(ms / 86_400_000)}日` : `あと${Math.max(1, Math.floor(ms / 3_600_000))}時間`);
const team = (t?: string) => (t || '').replace(/^Team /, '');
const same = (a: string, b: string) => norm(a) === norm(b);

function entryOf(l: Live, list: ShowEntry[]): ShowEntry | null {
  const s = day(l.dateStart || l.date), e = day(l.dateEnd || l.dateStart || l.date), n = nameKey(l.name);
  return list.find(x => (!l.artist || l.artist.trim() === x.live.artist) && s <= x.live.dateEnd && x.live.dateStart <= e
    && ((!!l.officialId && l.officialId === x.live.officialId) || nameKey(x.live.name) === n)) ?? null;
}

/** これからの公演を、日ごと・昼夜ごとに早い順 */
export function showsAhead(ctx: LiveContext): Show[] {
  const today = jst(ctx.now).d, parents = new Set(ctx.lives.map(l => l.parentId).filter(Boolean));
  const out: Show[] = [];
  for (const live of ctx.lives) {
    if (parents.has(live.id) || !(live.dateStart || live.date)) continue;
    const entry = entryOf(live, ctx.entries), known = entry ? Object.keys(entry.days).sort() : [];
    let days = getDatesForLive(live).map(x => x.dateStr);
    // 長い期間で、公式に初日から最終日まで日程が出ている時は、公演のある日だけにする
    if (days.length > 7 && known[0] === days[0] && known.at(-1) === days.at(-1)) days = days.filter(d => entry!.days[d]);
    for (const d of days) {
      if (d < today) continue;
      const mine = (live.dayTimes || []).find(t => t.date === d) ?? (days.length === 1 && live.startTime ? { openTime: live.openTime, startTime: live.startTime } : null);
      const own = (live.dayTimes || []).filter(t => t.date === d), known2 = entry?.days[d] ?? [{}];
      // 自分で昼夜2公演にした日（公式がもう分かれていれば公式の方）
      const list: OfficialShow[] = known2.length < 2 && own.length > 1 ? own.map((t, i) => ({ ...known2[0], slot: t.slot || '昼夜'[i], open: t.openTime, start: t.startTime })) : known2;
      for (const o of list) {
        const s = list.length === 1 && mine ? { ...o, open: mine.openTime || o.open, start: mine.startTime || o.start } : o;
        out.push({ d, live, name: shortLiveName(live.name, live.artist), entry, venue: (live.venue || o.venue || '').normalize('NFKC'), area: live.prefecture || o.area || '', s });
      }
    }
  }
  return out.sort((a, b) => a.d.localeCompare(b.d) || (a.s.start || '99').localeCompare(b.s.start || '99'));
}

// ── 質問を読む ────────────────────────────────────────────────────────────────

export const PRICE = K(/いくら|値段|価格|相場|レート|高い|高く|安い|安く|高値|安値|円|ヨリ(?=の|は|$|いく|、|\d)|チュウ|ヒキ|コンプ|生写真|メルカリ|売れ|コーデ|衣装/);
const LIVE = K(/ライブ(?!T|ティ)|チーム|公演|締切|締め切|〆切|しめきり|申込|申し込|応募|当落|当選|落選|入金|一般発売|チケット|先行|リセール|開演|開場|会場|いつ|何日|何時|出る|出演|でる|ツアー(?!T)|バスラ|アンダラ|スタ誕|卒コン|スマイル|SMILE|エフォート|EFFORT|予定|日程|昼公演|夜公演/);
/** ライブの質問か。値段の言葉があれば、生写真の質問 */
export const isLiveQuestion = (text: string): boolean => { const t = kata(norm(text)); return !PRICE.test(t) && LIVE.test(t); };

/** 公演名の略し方。右は公演名（nameKey）に入っている言葉 */
export const NAMES: [string[], string][] = [
  [['バスラ', 'バースデーライブ', 'バースデイライブ', 'BIRTHDAYLIVE', 'バースデー'], 'BIRTHDAYLIVE'],
  [['アンダーライブ', 'アンダラ'], 'アンダーライブ'], [['スター誕生', 'スタ誕'], 'スター誕生'], [['SIXLIVE', 'シックスライブ', 'SIX'], 'SIXLIVE'],
  [['アンコール'], 'アンコール'], [['真夏の全国ツアー', '全国ツアー', '真夏', '全ツ', '夏ツアー', '夏の'], '真夏の全国ツアー'],
  [['卒業コンサート', '卒コン', '卒業ライブ', '卒業'], '卒業'], [['アリーナツアー', 'アリツアー'], 'アリーナツアー'],
];
const TEAMS: Record<string, string[]> = { SMILE: ['チームスマイル', 'スマイル', 'TEAMSMILE'], EFFORT: ['チームエフォート', 'エフォート', 'TEAMEFFORT'] };
/** 都市の名前で聞かれたら、その都道府県の公演で答える */
export const CITY: Record<string, string> = { 名古屋: '愛知', 横浜: '神奈川', 札幌: '北海道', 仙台: '宮城', 神戸: '兵庫', さいたま: '埼玉', 幕張: '千葉', 博多: '福岡' };
/** 受付の呼び方。右は受付の名前に入っている言葉 */
const ROUNDS: [string[], string][] = [[['モバイル会員', 'モバイル', 'モバ会員', 'モバ先行'], 'モバイル'], [['ファンクラブ', 'FC'], 'ファンクラブ'], [['のぎ動画'], 'のぎ動画'], [['LEMINO', 'レミノ'], 'LEMINO'], [['イオンカード', 'イオン'], 'イオン'], [['ローソンチケット', 'ローソン', 'ローチケ'], 'ローソン'], [['楽天チケット', '楽天'], '楽天'], [['オフィシャル'], 'オフィシャル']];
const HALL = /(スーパーアリーナ|アリーナ|ドーム|競技場|スタジアム|ホール|体育館|体育センター|メッセ)$/;
/** 会場の呼び方。「東京・有明アリーナ」→ 有明アリーナ、有明 */
export function placeWords(s: Pick<Show, 'venue' | 'area'>): string[] {
  const out = new Set<string>();
  for (const x of s.venue.split(/[・\s()]+/).filter(Boolean)) {
    if (/^第.体育館$/.test(x)) continue;
    const core = x.replace(HALL, '');
    for (const w of [x, core, x.replace(/^(国立|日本)/, ''), core.replace(/^(国立|日本)/, '')]) if (w.length >= 2) out.add(w);
  }
  if (s.area) { out.add(s.area); if (s.area.length > 2) out.add(s.area.replace(/[都府県]$/, '')); }
  return [...out].map(w => kata(norm(w)));
}
/** 意味を取り終えた後に残ってよい言葉 */
const FILLER = K(/最終日|最終|千秋楽|最後|初日|開始|ライブ|LIVE|公演|コンサート|締め切り|締切り|締切|〆切|しめきり|申し込み|申込み|申込|申し込|応募|当落|当選|落選|結果|発表|入金|一般発売|発売|チケット|先行|抽選|受付|リセール|トレード|開演|開場|会場|場所|予定|日程|スケジュール|何日|何曜日|曜日|何時|時間|何処|どこ|いつ|だれ|誰|メンバー|顔ぶれ|出るの|出る|出ます|出演する|出演|でる|出|行く|参戦|次回|次|つぎ|今度|直近|一番近い|これから|今後|近い|昼夜|昼|夜|教えて|知りたい|あります|ある|ですか|です|まで|から|なの|ツアー|全部|チーム|TEAM|って|だっけ|さん|ちゃん|日|月|じゃ|どの|どっち|どちら|何|なに|始まる|始まり|終わり|の|は|が|に|で|を|も|と|か|ね|よ|や|り/g);
const LONG = new RegExp(FILLER.source.split('|').filter(x => x.length > 1 && x !== 'ナノ').join('|'), 'g');
const FROM = { past: K(/セトリ|セットリスト|何回|回数|行った|前回|去年|昨日|この前|座席|席/), next: K(/次|つぎ|今度|直近|近い|行く|参戦/), go: K(/行く|参戦/), who: K(/誰|だれ|メンバー|顔ぶれ/),
  close: K(/締切|締め切|〆切|しめきり/), start: K(/発売|リセール|トレード/), ticket: K(/申込|申し込|応募|チケット|先行/) };

/** who は、「誰のことですか？」で選んだ人 */
export function askLive(text: string, ctx: LiveContext, who?: string): LiveAnswer {
  const raw = kata(norm(text)), today = jst(ctx.now).d;
  if (FROM.past.test(raw)) return { type: 'no', text: '答えられるのは、これからのライブと申込の締切です。終わったライブや席は、ライブの画面で見られます。' };
  let left = raw;
  /** 長い言葉から順に取り、取った所は消す */
  const take = (words: string[]): string | null => { const w = [...words].sort((a, b) => b.length - a.length).find(x => x && left.includes(x)); if (w) left = left.replace(w, '\n'); return w ?? null; };

  // 日にち
  let from = '', to = '', when = '';
  const M = /(\d{1,2})(?:月|\/)(\d{1,2})日?/.exec(raw), m = /(\d{1,2})月/.exec(raw);
  const inYear = (mm: number, dd: number) => { const y = +today.slice(0, 4), d = `${y}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`; return d < today && !(mm === +today.slice(5, 7) && dd === 1) ? `${y + 1}${d.slice(4)}` : d; };
  const week = new Date(`${today}T00:00:00Z`).getUTCDay();
  if (M) { from = to = inYear(+M[1]!, +M[2]!); when = dateLabel(from); left = left.replace(M[0], '\n'); }
  else if (m) { from = inYear(+m[1]!, 1); to = `${from.slice(0, 8)}31`; when = `${+m[1]!}月`; left = left.replace(m[0], '\n'); }
  else if (take(['今日'])) { from = to = today; when = '今日'; }
  else if (take(['明日'])) { from = to = addDays(today, 1); when = '明日'; }
  else if (take(['今週末', '週末'])) { from = addDays(today, week === 0 ? 0 : 6 - week); to = addDays(from, week === 0 ? 0 : 1); when = '今週末'; }
  else if (take(['今週'])) { from = today; to = addDays(today, (7 - week) % 7); when = '今週'; }
  else if (take(['来週'])) { from = addDays(today, (7 - week) % 7 + 1); to = addDays(from, 6); when = '来週'; }
  else if (take(['今月'])) { from = today; to = `${today.slice(0, 7)}-31`; when = '今月'; }
  else if (take(['来月'])) { from = `${addDays(`${today.slice(0, 7)}-28`, 4).slice(0, 7)}-01`; to = `${from.slice(0, 7)}-31`; when = '来月'; }

  // 公演・会場・チーム・メンバー
  const all = showsAhead(ctx);
  const artist = /桜坂|サクラザカ/.test(raw) ? '櫻坂46' : /乃木坂/.test(raw) ? '乃木坂46' : null;
  left = left.replace(/桜坂46|桜坂|サクラザカ|乃木坂46|乃木坂/g, '\n');
  const places = new Map<string, Set<Show>>();
  for (const s of all) for (const w of placeWords(s)) places.set(w, (places.get(w) ?? new Set()).add(s));
  const teams = [...new Set(all.map(s => s.s.team).filter((x): x is string => !!x))];
  const teamWord = take(teams.flatMap(t => [norm(t), norm(team(t)), ...(TEAMS[team(t)] ?? [])]));
  const wantTeam = teamWord ? teams.find(t => [norm(t), norm(team(t)), ...(TEAMS[team(t)] ?? [])].includes(teamWord))! : null;
  for (const [c, a] of Object.entries(CITY)) if (!places.has(kata(c)) && places.has(kata(norm(a)))) places.set(kata(c), places.get(kata(norm(a)))!);
  const place = take([...places.keys()]);
  const roundWord = take(ROUNDS.flatMap(([w]) => w.map(kata))), roundIn = roundWord ? ROUNDS.find(([w]) => w.map(kata).includes(roundWord))![1] : null;
  const nameWord = take(NAMES.flatMap(([w]) => w.map(kata))), nameIn = nameWord ? NAMES.find(([w]) => w.map(kata).includes(nameWord))![1] : null;
  const nameWord2 = nameIn ? take(NAMES.flatMap(([w]) => w.map(kata))) : null, nameIn2 = nameWord2 ? NAMES.find(([w]) => w.map(kata).includes(nameWord2))![1] : null;
  const nth = /\d+(?:ST|ND|RD|TH)/.exec(left)?.[0] ?? null;
  if (nth) take([nth]);
  const slot = /昼夜/.test(raw) ? null : /昼/.test(raw) ? '昼' : /夜/.test(raw) ? '夜' : null;
  // 「田村保乃の卒コン」の名前は、出る人ではなく公演の名前
  const star = all.map(s => /^(\S{3,5}?)\s*卒業/.exec(s.name)?.[1]).find(n => n && raw.includes(kata(norm(n))));
  if (star) take([kata(norm(star))]);
  const m1 = who ? { found: [[who]] } : star || nameIn === '卒業' ? { found: [] } : ctx.members(text.replace(/[櫻桜]坂(46)?|さくらざか|乃木坂(46)?/g, ' '));
  if ('other' in m1 && m1.other) return { type: 'no', text: `${m1.other}さんの出る日は、まだ答えられません。答えられるのは、乃木坂46の、案内にチームの顔ぶれが出ている公演だけです。` };
  const unsure = m1.found.find(x => x.length > 1);
  if (unsure) return { type: 'who', text: '誰のことですか？', names: unsure };
  /** 2人以上を言われたら、みんなが出る日 */
  const people = m1.found.map(x => x[0]!.replace(/\s/g, '')), member = people.length ? people.join('と') : null;

  /** 「さくらはスマイル？」は、その人の本当のチームで答える */
  const askedTeam = member && wantTeam ? wantTeam : null;
  const hit = (s: Show) => (!artist || s.live.artist === artist) && (!from || (s.d >= from && s.d <= to)) && (!wantTeam || !!askedTeam || s.s.team === wantTeam)
    && (!place || places.get(place)!.has(s)) && (!nameIn || kata(nameKey(s.live.name)).includes(kata(nameIn))) && (!nameIn2 || kata(nameKey(s.live.name)).includes(kata(nameIn2))) && (!star || s.name.includes(star)) && (!nth || nameKey(s.live.name).includes(nth));

  // わからない言葉
  if (!member) {
    const rest = left.replace(FILLER, '\n').split('\n').filter(x => x.length >= 2 || /[一-龠]/.test(x));
    if (rest.length) return { type: 'no', text: `「${left.replace(LONG, '\n').split('\n').map(x => x.replace(/[ノハガニデヲモト]+$/, '')).find(x => x.includes(rest[0]!)) ?? rest[0]}」が何のことか、わかりませんでした。アプリに入っている、これからのライブだけ答えられます。` };
  }

  // ── 締切 ──
  const wantKey: DateKey | null = /当落|当選|落選/.test(raw) ? 'result' : /入金/.test(raw) ? 'pay' : FROM.start.test(raw) ? 'start' : FROM.close.test(raw) ? 'close' : null;
  if (wantKey || FROM.ticket.test(raw)) {
    const live = new Map(ctx.lives.map(l => [l.id, l]));
    const okLive = (l?: Live) => !!l && (!artist || l.artist === artist) && (!nameIn || kata(nameKey(l.name)).includes(kata(nameIn))) && (!nameIn2 || kata(nameKey(l.name)).includes(kata(nameIn2))) && (!star || l.name.includes(star)) && (!nth || nameKey(l.name).includes(nth))
      && (!place || [...places.get(place)!].some(s => s.live.id === l.id || s.live.parentId === l.id));
    const rows = ctx.tickets.filter(t => !roundIn || kata(norm(t.name)).includes(kata(roundIn))).flatMap(t => KEYS[t.kind].flatMap(k => {
      const x = t.dates[k], l = live.get(t.liveId);
      if (!x || timeOf(x) < ctx.now || !isLive(t.kind, k, ctx.mark(t)) || !okLive(l) || (from && (x.d < from || x.d > to))) return [];
      if (wantKey && k !== wantKey || (/リセール|トレード/.test(raw) && t.kind !== 'resale') || (/一般発売/.test(raw) && t.kind !== 'sale')) return [];
      return [{ at: timeOf(x), line: { label: `${dateLabel(x.d)}${x.t ? ` ${x.t}` : ''}`, sub: `${shortLiveName(l!.name, l!.artist)}\n${t.name}`, value: leftOf(timeOf(x) - ctx.now), small: wantKey ? undefined : keyName(t.kind, k) } as InfoLine }];
    })).sort((a, b) => a.at - b.at);
    const what = wantKey === 'result' ? '当落の発表' : wantKey === 'pay' ? '入金の締切' : wantKey === 'start' ? '発売の開始' : wantKey === 'close' ? '申込の締切' : 'チケットの日時';
    if (!rows.length) return { type: 'no', text: `これからの${when ? `（${when}の）` : ''}${what}は、アプリに入っていません。${wantKey === 'pay' ? '入金の締切は公式の案内に出ないので、手で入れた物だけです。' : ''}` };
    return { type: 'info', title: what, lines: rows.slice(0, 6).map(r => r.line), more: Math.max(0, rows.length - 6) };
  }

  // ── 顔ぶれ ──
  if (FROM.who.test(raw) && !member) {
    const list = all.filter(hit).filter(s => s.s.team && s.entry?.teams[s.s.team] && (!slot || s.s.slot === slot)), e = list[0]?.entry, on = new Set(list.filter(s => s.entry === e).map(s => s.s.team));
    if (!e) return { type: 'no', text: 'その公演の顔ぶれは、公式の案内にまだありません。' };
    return { type: 'info', title: shortLiveName(e.live.name, e.live.artist), sub: '公式の案内の顔ぶれ', url: e.url,
      lines: Object.entries(e.teams).filter(([t]) => on.has(t)).map(([t, names]) => ({ label: team(t), sub: names.join('、'), value: `${names.length}人` })) };
  }

  // ── 公演 ──
  let list = all.filter(hit);
  const at = place ? [...places.get(place)!] : [], inArea = at.find(s => s.area && [s.area, s.area.replace(/[都府県]$/, ''), ...Object.keys(CITY).filter(c => CITY[c] === s.area.replace(/県$/, ''))].some(x => kata(norm(x)) === place));
  const label = [artist && !nameIn && !place ? artist : '', when, inArea ? inArea.area.replace(/[都府県]$/, '') : at[0]?.venue ?? '', slot ? `${slot}公演` : '', wantTeam ? team(wantTeam) : ''].filter(Boolean).join(' ');
  if (!list.length) return { type: 'no', text: `${label ? `「${label}」の` : 'これからの'}ライブは、アプリに入っていません。` };
  if (FROM.go.test(raw)) { list = list.filter(s => ctx.going(s.live.id, s.d, s.s.slot)); if (!list.length) return { type: 'no', text: '行く予定にしているライブは、まだありません。' }; }
  let note: string | undefined;
  if (member) {
    const known = list.filter(s => s.s.team && s.entry!.teams[s.s.team]);
    if (!known.length) return { type: 'no', text: `${label || 'これからのライブ'}は、公式の案内にメンバーごとの顔ぶれがまだありません。` };
    const mine = known.filter(s => people.every(p => s.entry!.teams[s.s.team!]!.some(n => same(n, p))));
    if (known.length < list.length) note = '顔ぶれの案内がまだ無い公演は、入れていません。';
    if (!mine.length) return { type: 'no', text: people.length > 1 ? `${member}が一緒に出る公演は、案内の顔ぶれにありませんでした。` : `${member}さんの名前は、案内の顔ぶれにありませんでした。` };
    list = mine;
  }
  if (/最終日|千秋楽|最後/.test(raw)) list = list.slice(-1);
  else if (/初日/.test(raw)) list = list.slice(0, 1);
  if (slot) { list = list.filter(s => (s.s.slot ? s.s.slot === slot : false)); if (!list.length) return { type: 'no', text: `${slot}公演と案内に書かれた日は、ありませんでした。` }; }

  const line = (s: Show, named: boolean): InfoLine => ({ label: `${dateLabel(s.d)}${s.s.slot ? ` ${s.s.slot}` : ''}${s.s.team ? ` ${team(s.s.team)}` : ''}`, sub: named ? s.name : undefined, value: s.s.start ? `${s.s.start}開演` : '時刻は未発表', small: s.venue || s.area || '会場は未発表' });
  const own = askedTeam ? [...new Set(list.map(s => team(s.s.team)))].join('と') : '';
  const head = member ? `${member}${own ? `は${own}` : 'の出る日'}` : FROM.go.test(raw) ? '次に行くライブ' : '';
  const url = list.length && list.every(s => s.entry?.url === list[0]!.entry?.url) ? list[0]!.entry?.url : undefined;
  const single = FROM.next.test(raw) || !(artist || place || nameIn || from || wantTeam || slot || member);
  if (single) {
    const d = list[0]!.d, on = list.filter(s => s.d === d), n = Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
    return { type: 'info', title: head || `次の${artist ? `${artist}の` : ''}ライブ`, sub: on.length === 1 ? on[0]!.name : undefined, big: `${dateLabel(d)}`, lines: on.map(s => ({ ...line(s, on.length > 1), label: on.length > 1 ? s.name : s.venue || s.area || '会場は未発表', sub: on.length > 1 ? s.venue || s.area : [s.s.slot && `${s.s.slot}公演`, team(s.s.team)].filter(Boolean).join(' ') || undefined, small: s.s.open ? `${s.s.open}開場` : undefined })), note: [n === 0 ? '今日です。' : `あと${n}日です。`, note].filter(Boolean).join(''), url };
  }
  const names = [...new Set(list.map(s => s.name))];
  return { type: 'info', title: head || (names.length === 1 ? names[0]! : label || 'これからのライブ'), sub: head && names.length === 1 ? names[0] : undefined, lines: list.slice(0, 10).map(s => line(s, names.length > 1)), more: Math.max(0, list.length - 10), note, url };
}
