// ============================================
// Record Ask — 「去年何回行った？」「君の名は希望、何回聴いた？」「12/19のセトリ」「有明の席は？」に、この端末の記録だけで答える
// ============================================
// 参戦の記録と席はこの端末の中の物、セトリは public/setlists.json（js/setlists.ts が読む）。どこにも送らない。
// 回数の数え方は、集計表と同じ（昼と夜の両方に行った日も1回）。推測では足さない。

import { K, addDays, dayLabel, daysTo, findPeople, findTitle, inPeriod, isMe, leftover, periodOf, plain, wordIn, todayJst, type Period, type Say, type SayRow } from './askWords.js';
import { CITY, NAMES, placeWords } from './liveAsk.js';
import { allShows, heardBy, setlistsFor, songKey, songsOf, type HeardSong, type SetShow } from './setlists.js';
import { seatText } from './seatMaps.js';
import { getSeats } from './seats.js';
import { seatSlot } from './showSlots.js';
import { buildAttendanceLookup, getEffectiveDatesForLive, getLiveById, getLives, getMembers, lookupDayAttendance } from './store.js';
import { shortLiveName } from './utils.js';
import type { Live, Member } from './types.js';

export type RecordTopic = 'song' | 'record' | 'seat';
export interface RecordQuery { topic: RecordTopic; who: string; period: Period | null; song?: string; text: string }
export interface RecordContext { /** 名前を言われなかった時の人 */ me: string; now?: number; prev?: RecordQuery | null; /** 答えに出すセトリの画面を開く文 */ }

const SONG = K(/セトリ|セットリスト|曲|聴い|きいた|聞いた|聴け|歌|披露|メドレー/);
const SEAT = K(/席|何列|ブロック/);
const WENT = K(/行った|いった(?!い)|行って(?!み)|いってる|行けた|参戦(した|数|回数|記録|歴|してる)|現場(数|何)|何回(目|行|参戦|いった)|何回$|回数|年別|年ごと|月別|月ごと|(何月|何年|どの年|どの月).*(一番|多)|行く回数|何公演|いつから.*(行|参戦)|(どの|どこの|一番|多い?|よく).*会場|会場.*(一番|多い)|一緒に(行|参戦)|遠征/);
const TITLES = () => [...new Set(allShows().flatMap(s => songsOf(s).map(x => x.title)))];

/** どの話か。セトリの曲名は、読み込んだ後だけわかる */
export function recordTopic(text: string): RecordTopic | null {
  const t = plain(text);
  if (SEAT.test(t) && !/出席|欠席/.test(t)) return 'seat';
  if (SONG.test(t)) return 'song';
  // 「初日」「日常」のような短い曲名は、ほかの言葉と見分けられないので、「曲」「聴いた」と一緒の時だけ
  if (K(/何回|いつ|最後|初めて|やった|最近/).test(t) && (findTitle(t, TITLES(), false)?.word.length ?? 0) > 2) return 'song';
  return WENT.test(t) && !K(/(次|今度|これから|来週|来月|来年|明日).*(行く|行こう)/).test(t) ? 'record' : null;
}

const nick = (m?: Member) => m?.nickname || m?.name || '';
const nameOf = (l: Live) => shortLiveName(l.name, l.artist);
interface Day { live: Live; d: string; status: 'going' | 'planned' }
/** その人の「参戦確定」と「参戦予定」の日。古い順 */
function daysFor(id: string): Day[] {
  const lives = getLives(), map = buildAttendanceLookup(), parents = new Set(lives.map(l => l.parentId).filter(Boolean)), out: Day[] = [];
  for (const live of lives) {
    if (live.eventType === 'tour' && parents.has(live.id)) continue;
    for (const { dateStr: d } of getEffectiveDatesForLive(live)) { const s = lookupDayAttendance(map, live.id, d, id); if (s === 'going' || s === 'planned') out.push({ live, d, status: s }); }
  }
  return out.sort((a, b) => a.d.localeCompare(b.d));
}

// ── 公演のしぼり方（アーティスト、会場、公演の名前）────────────────────────────

interface Filter { label: string; word: string; test: (l: Live) => boolean }
/** 「東京・有明アリーナ」と「有明アリーナ」は同じ会場 */
const venueKey = (v?: string | null) => (v || '').normalize('NFKC').replace(/^(?:東京|大阪|愛知|福岡|神奈川|北海道|宮城|埼玉|千葉|兵庫|広島|沖縄|静岡)(?:都|府|県)?[・\s]+/, '').trim();
function filtersIn(t: string, lives: Live[]): { list: Filter[]; left: string } {
  const list: Filter[] = []; let left = t;
  const use = (word: string, label: string, test: Filter['test']) => { list.push({ label, word, test }); left = left.replace(word, ' '); };
  const artist = /桜坂46|桜坂|サクラザカ/.exec(left) ?? /乃木坂46(?!時間)|乃木坂(?!ノ詩|工事|配信|饅頭|スター|46時間)/.exec(left);
  if (artist) { const a = /乃木/.test(artist[0]) ? '乃木坂46' : '櫻坂46'; use(artist[0], a, l => plain(l.artist).includes(plain(a)) || (!l.artist && plain(l.name).includes(plain(a)))); }
  const nth = /\d+(?:ST|ND|RD|TH)/.exec(left)?.[0];
  // 公演の名前の略し方（バスラ、アンダラなど）
  const names = NAMES.flatMap(([w, key]) => w.map(x => [plain(x), plain(key)] as const)).sort((a, b) => b[0].length - a[0].length);
  const name = names.find(([w]) => left.includes(w) && !(w === 'アンコール' && !/アンコールライブ/.test(left)));
  if (name) use(name[0], `${nth && left.includes(nth) ? nth.toLowerCase() : ''}${NAMES.find(([w]) => w.map(plain).includes(name[0]))![0].find(x => plain(x) === name[0])}`, l => plain(l.name).includes(name[1]) && (!nth || plain(l.name).includes(nth)));
  if (nth) left = left.replace(nth, ' ');
  // 会場と県
  const places = new Map<string, Set<string>>();
  for (const l of lives) for (const w of placeWords({ venue: venueKey(l.venue).normalize('NFKC'), area: l.prefecture || '' })) places.set(plain(w), (places.get(plain(w)) ?? new Set()).add(l.id));
  for (const [c, a] of Object.entries(CITY)) if (!places.has(plain(c)) && places.has(plain(a))) places.set(plain(c), places.get(plain(a))!);
  const place = [...places.keys()].filter(w => w.length > 1 && left.includes(w)).sort((a, b) => b.length - a.length)[0];
  if (place) { const ids = places.get(place)!, l = lives.find(x => ids.has(x.id))!, hall = plain(venueKey(l.venue)).includes(place); use(place, hall && plain((l.prefecture || '').replace(/[都府県]$/, '')) !== place ? venueKey(l.venue) : (l.prefecture || '').replace(/[都府県]$/, '') || l.venue || '', x => ids.has(x.id)); }
  // アプリに入っている公演の名前そのもの
  if (!name) {
    const own = [...new Set(lives.map(nameOf))].map(n => [n, plain(n)] as const).filter(([, k]) => k.length > 3 && left.includes(k)).sort((a, b) => b[1].length - a[1].length)[0];
    if (own) use(own[1], own[0], l => nameOf(l) === own[0]);
  }
  const gen = /([3-6])期生?/.exec(left); if (gen) use(gen[0], `${gen[1]}期生ライブ`, l => plain(l.name).includes(`${gen[1]}期生`));
  // 「去年のツアーで」は、名前にツアーと付く公演だけ
  if (!name && left.includes('ツアー')) use('ツアー', 'ツアー', l => plain(l.name).includes('ツアー'));
  return { list, left };
}
/** 意味を取り終えた後に残ってよい言葉 */
const FILL = K(/(1|一)(回|度)(しか|だけ)|何回目?|回数|何公演|行った(こと|事)?|行って(る|ます|た|い)?|行けた|いった|いってる|行く|参戦(した|数|歴|記録|してる)?|現場|遠征|一番|いちばん|たくさん|多い|多く|よく|ライブ|公演|コンサート|イベント|ツアー|会場|場所|どこ|最後|最近|最新|前回|直近|この前|こないだ|初めて|はじめて|最初|いつ|いくつ|何年|何月|何日|どの|どれ|どっち|どんな|年別|月別|ごと|別|誰|だれ|みんな|全員|ランキング|一緒|これまで|今までに?|全部|合計|トータル|一覧|リスト|教えて|見せて|知りたい|ください|ある|あった|だった|だっけ|っけ|って|ですか|です|ます|した|なに|何|座席|席|何列|ブロック|次|今度|これから|どんな|俺|おれ|私|わたし|僕|ぼく|自分|うち|セトリ|セットリスト|昼公演|夜公演|昼|夜|曲|聴いた|聞いた|聴く|披露|された|する|やった|やる|歌った|目|アンコール|ラスト|定番|順|アーティスト|だけ|くらい|ぐらい|初日|最終日|千秋楽|日目|[人年月日回時数分方本]|さん|ちゃん|くん|[のはがにでをもとかへやねよなるたんしっいう\d]/);
/** 読めなかった言葉を、公演の名前や会場の一部として探す（「神宮」「大感謝祭」）。それでも無ければ、その言葉を返す */
function guess(left: string, lives: Live[], list: Filter[]): string {
  for (const w of leftover(left, FILL)) {
    const hit = (l: Live) => plain(l.name).includes(w) || plain(l.venue).includes(w);
    if (!lives.some(hit)) return w;
    const hall = lives.find(l => plain(l.venue).includes(w)), name = lives.find(l => plain(l.name).includes(w));
    list.push({ label: hall && !name ? venueKey(hall.venue) : [...new Set(lives.filter(hit).map(nameOf))].length === 1 ? nameOf(name!) : w, word: w, test: hit });
  }
  return '';
}
const unknown = (w: string, text: string): Say => ({ type: 'no', text: `「${wordIn(text, w)}」が何のことか、わかりませんでした。アプリに入っている公演の名前や会場で聞いてください。` });
const row = (x: Day): SayRow => ({ label: dayLabel(x.d, true), sub: nameOf(x.live), value: '', small: venueKey(x.live.venue) });

export function askRecord(text: string, topic: RecordTopic, ctx: RecordContext, follow = false): { say: Say; query?: RecordQuery } {
  const today = todayJst(ctx.now), members = getMembers(), full = plain(text);
  if (topic === 'song') return askSong(text, ctx, today, members, follow);
  let t = full;
  const people = findPeople(t, members); for (const p of people) for (const n of [p.name, p.nickname]) if (n) t = t.replace(plain(n), ' ');
  const prev = follow ? ctx.prev : null, who = people[0]?.id ?? (isMe(t) ? ctx.me : prev?.who ?? ctx.me), person = members.find(m => m.id === who);
  const period = periodOf(t, today, 'past') ?? prev?.period ?? null; if (period) t = t.replace(period.word, ' ');
  // 続きの質問では、前の会場や公演の名前を引き継ぐ
  const got = filtersIn(t, getLives()), filters = got.list, odd = topic === 'seat' ? '' : guess(got.left, getLives(), filters);
  if (odd) return { say: unknown(odd, text) };
  if (prev && !filters.length) filters.push(...filtersIn(periodOf(plain(prev.text), today, 'past') ? plain(prev.text).replace(periodOf(plain(prev.text), today, 'past')!.word, ' ') : plain(prev.text), getLives()).list);
  const has = (re: RegExp) => K(re).test(t) || (!!prev && !WENT.test(t) && K(re).test(plain(prev.text))), ok = (l: Live) => filters.every(f => f.test(l));
  const query: RecordQuery = { topic, who, period, text: prev && !WENT.test(t) && !SEAT.test(t) ? prev.text : text };
  const what = [period?.label, filters.map(f => f.label).join('の')].filter(Boolean).join('、'), whose = members.length > 1 ? nick(person) : '';
  const no = (text: string, examples?: string[]) => ({ say: { type: 'no', text, examples } as Say, query });
  if (!members.length) return no('参戦を付ける人が、まだ登録されていません。「メンバー」の画面で足せます。');

  if (topic === 'seat') return { say: seats(), query };

  const mine = daysFor(who), done = mine.filter(x => x.d <= today && x.status === 'going'), hit = done.filter(x => ok(x.live) && inPeriod(x.d, period));
  const late = mine.filter(x => x.d < today && x.status === 'planned' && ok(x.live) && inPeriod(x.d, period)).length;
  const notes = (list = hit) => [late ? `終わったのに「参戦予定」のままの日が${late}日あり、数えていません。` : '', period && period.to >= today && !period.day ? '今日までの分です。' : '', list.some(x => bothSlots(x, who)) ? '昼と夜の両方に行った日は、1回と数えます。' : ''].filter(Boolean).join('');
  const count = <T,>(list: T[], key: (x: T) => string) => { const m = new Map<string, number>(); for (const x of list) { const k = key(x); if (k) m.set(k, (m.get(k) ?? 0) + 1); } return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')); };
  const table = (title: string, list: [string, number][], unit = '回'): Say => ({ type: 'say', title: `${whose ? `${whose}が` : ''}${what ? `${what}に` : ''}${title}`, rows: list.slice(0, 8).map(([label, n]) => ({ label, value: `${n}${unit}` })), more: Math.max(0, list.length - 8), note: notes() });

  // 2人で一緒に行った日
  const pair = people.length === 1 && people[0]!.id !== ctx.me && K(/^\s*(さん|ちゃん|くん)?と(?!いう|って)/).test(t);
  if (people.length > 1 || pair || has(/一緒/)) {
    const group = people.length > 1 ? people : people.length && people[0]!.id !== ctx.me ? [members.find(m => m.id === ctx.me)!, people[0]!] : [];
    if (!group.length) return no('誰と誰のことか、名前を入れて聞いてください。');
    const sets = group.map(p => new Map(daysFor(p.id).filter(x => x.d <= today && x.status === 'going').map(x => [`${x.live.id}|${x.d}`, x]))), last = has(/最後|最近|前回|いつ/) && !has(/何回/), both = [...sets[0]!].filter(([k, x]) => sets.every(s => s.has(k)) && ok(x.live) && inPeriod(x.d, period)).map(x => x[1]).reverse();
    return { say: { type: 'say', title: `${group.map(nick).join('と')}が一緒に行った${what ? `（${what}）` : ''}`, big: last && both.length ? dayLabel(both[0]!.d, true) : `${both.length}回`, note: last && both.length ? `新しい順です。全部で${both.length}回。` : '', rows: both.slice(0, 5).map(row), more: Math.max(0, both.length - 5) }, query };
  }
  if (has(/(誰|だれ|どの人).*(一番|多|行っ)|(一番|多).*(誰|だれ|人)|みんな|全員|ランキング/)) {
    const list = members.map(m => [nick(m), daysFor(m.id).filter(x => x.d <= today && x.status === 'going' && ok(x.live) && inPeriod(x.d, period)).length] as [string, number]).sort((a, b) => b[1] - a[1]);
    return { say: { type: 'say', title: `${what ? `${what}に` : ''}行った回数`, rows: list.map(([label, n]) => ({ label, value: `${n}回` })) }, query };
  }
  if (!done.length) return no(`${whose ? `${whose}の` : ''}「参戦確定」の記録がまだありません。集計表で「参戦確定」にすると数えます。`);
  if (period?.day && !has(/何回/)) {
    const on = mine.filter(x => x.d === period.from && x.status === 'going'), plan = mine.filter(x => x.d === period.from && x.status === 'planned');
    if (on.length) return { say: { type: 'say', title: `${dayLabel(period.from, true)}は、行っています`, sub: whose || undefined, rows: on.map(row), chips: [`${+period.from.slice(0, 4)}年${+period.from.slice(5, 7)}月${+period.from.slice(8)}日のセトリ`] }, query };
    return no(`${dayLabel(period.from, true)}の参戦の記録は、ありません。${plan.length ? `「参戦予定」の「${nameOf(plan[0]!.live)}」はあります。` : ''}`);
  }
  if (!hit.length) return no(`${whose ? `${whose}が` : ''}${what ? `${what}に` : ''}行った記録はありません。${late ? notes() : ''}`, [period && period.from.slice(0, 4) === today.slice(0, 4) ? '去年何回行った？' : '今まで何回行った？', '最後に行ったライブは？']);
  if (has(/(どの|どこの|一番|よく|多い).*(会場|場所)|会場|どこに一番/)) return { say: table('行った会場', count(hit, x => venueKey(x.live.venue))), query };
  if (has(/(何年|どの年).*(一番|多)|(一番|多).*(何年|年は|年$)|年(別|ごと)|毎年/)) return { say: table('行った回数（年ごと）', count(hit, x => `${x.d.slice(0, 4)}年`).sort((a, b) => b[0].localeCompare(a[0]))), query };
  if (has(/(何月|どの月).*(一番|多)|(一番|多).*(何月|月は|月$)|月(別|ごと)|毎月/)) return { say: table('行った回数（月ごと）', period ? count(hit, x => `${+x.d.slice(5, 7)}月`) : count(hit, x => `${x.d.slice(0, 4)}年${+x.d.slice(5, 7)}月`)), query };
  if (has(/(どの|何の|一番|よく|多い).*(ライブ|ツアー|公演|アーティスト)/) && !has(/最後|最近|前回|初めて|最初/)) { const by = has(/アーティスト/); return { say: table(by ? '行った回数（アーティストごと）' : 'よく行った公演', count(hit, x => (by ? x.live.artist || 'そのほか' : nameOf(x.live)))), query }; }
  if (has(/初めて|はじめて|最初|一番古い|デビュー|いつから/)) { const f = hit[0]!; return { say: { type: 'say', title: `${whose ? `${whose}が` : ''}${what ? `${what}に` : ''}初めて行った日`, big: dayLabel(f.d, true), rows: [{ label: nameOf(f.live), small: venueKey(f.live.venue), value: '' }], note: 'アプリに入っている記録の中で、いちばん古い日です。', chips: [`${f.d.slice(0, 4)}年${+f.d.slice(5, 7)}月${+f.d.slice(8)}日のセトリ`] }, query }; }
  if (has(/最後|最近|前回|直近|この前|こないだ|いつ(行|参戦)|いつぶり/) && !has(/何回/)) { const l = hit.at(-1)!, n = daysTo(l.d, today); return { say: { type: 'say', title: `${whose ? `${whose}が` : ''}${what ? `${what}に` : ''}最後に行った日`, big: dayLabel(l.d, true), rows: [{ label: nameOf(l.live), small: venueKey(l.live.venue), value: '' }], note: n ? `${n}日前です。` : '今日です。', chips: [`${l.d.slice(0, 4)}年${+l.d.slice(5, 7)}月${+l.d.slice(8)}日のセトリ`, ...(getSeats().some(s => s.date === l.d && s.memberId === who) ? [`${l.d.slice(0, 4)}年${+l.d.slice(5, 7)}月${+l.d.slice(8)}日の席`] : [])] }, query }; }
  const listed = [...hit].reverse(), all = has(/一覧|全部|リスト|どこ(に|へ)?行|何に行|どの(ライブ|公演)に|どんな/);
  const others = members.filter(m => m.id !== who).map(m => [m, daysFor(m.id).filter(x => x.d <= today && x.status === 'going' && ok(x.live) && inPeriod(x.d, period)).length] as const).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 4);
  return { say: { type: 'say', title: `${whose ? `${whose}が` : ''}${what ? `${what}に` : ''}行った回数`, big: `${hit.length}回`, rows: listed.slice(0, all ? 20 : 5).map(row), fold: !all && hit.length > 5 ? { label: `ほかの${hit.length - 5}回`, rows: listed.slice(5).map(row) } : undefined, more: all ? Math.max(0, hit.length - 20) : 0, note: notes(), chips: others.map(([m]) => `${nick(m)}は？`) }, query };

  function seats(): Say {
    const all = getSeats().filter(s => (!people.length || s.memberId === who)).map(s => ({ s, live: getLiveById(s.liveId) })).filter((x): x is { s: typeof x.s; live: Live } => !!x.live).sort((a, b) => b.s.date.localeCompare(a.s.date));
    if (!all.length) return { type: 'no', text: `${people.length ? `${nick(person)}の` : ''}席は、まだ1つも入っていません。公演を開いて「席」から入れられます。` };
    // 「アリーナ席だったのは？」は席の言葉で、「神宮の席」は公演や会場で探す
    const words = leftover(got.left, FILL), inSeat = words.filter(w => all.some(x => plain(seatText(x.s.seat!)).includes(w))), odd = guess(words.filter(w => !inSeat.includes(w)).join(' '), getLives(), filters);
    if (odd) return unknown(odd, text);
    let hit = all.filter(x => ok(x.live) && inPeriod(x.s.date, period) && inSeat.every(w => plain(seatText(x.s.seat!)).includes(w)));
    if (!filters.length && !period && !inSeat.length) {
      if (has(/次|今度|これから/)) { const d = all.map(x => x.s.date).filter(d => d >= today).sort()[0]; hit = all.filter(x => x.s.date === d); }
      else if (has(/前回|最後|最近|この前|こないだ/)) { const d = all.map(x => x.s.date).find(d => d < today); hit = all.filter(x => x.s.date === d); }
    }
    if (!hit.length) return { type: 'no', text: `${what ? `${what}の` : has(/次|今度|これから/) ? 'これからの公演の' : ''}席は、まだ入っていません。`, examples: ['前回の席は？'] };
    return { type: 'say', title: `${what ? `${what}の` : ''}席`, rows: hit.slice(0, 12).map(({ s, live }) => ({ label: seatText(s.seat!) || '場所だけ', sub: `${dayLabel(s.date, true)}${seatSlot(s.id) ? ({ 1: ' 昼', 2: ' 夜', 3: '' })[seatSlot(s.id)!] : ''} ${nameOf(live)}`, value: '', small: members.length > 1 ? nick(members.find(m => m.id === s.memberId)) : venueKey(live.venue) })), more: Math.max(0, hit.length - 12) };
  }
}
const bothSlots = (x: Day, who: string): boolean => { const map = buildAttendanceLookup(); return ['1', '2'].every(k => map.get(`${x.live.id}_${x.d}#${k}|${who}`) === 'going'); };

// ── 曲とセトリ ────────────────────────────────────────────────────────────────

const HEADS: Record<string, string> = { ENCORE: 'アンコール', 'W ENCORE': 'ダブルアンコール', 'TRIPLE ENCORE': 'トリプルアンコール', 'AFTER配信': 'アフター配信' };
const showName = (s: SetShow) => `${shortLiveName(s.name, '乃木坂46')}${s.slot ? ` ${s.slot}` : ''}`;
const showRow = (s: SetShow): SayRow => ({ label: dayLabel(s.date, true), sub: showName(s), value: '', small: s.venue, ask: `${s.date.slice(0, 4)}年${+s.date.slice(5, 7)}月${+s.date.slice(8)}日${s.slot ? `の${s.slot}` : ''}のセトリ` });

function askSong(text: string, ctx: RecordContext, today: string, members: Member[], follow: boolean): { say: Say; query: RecordQuery } {
  const shows = allShows(), prev = follow ? ctx.prev : null;
  let t = plain(text);
  const setlist = K(/セトリ|セットリスト/).test(t);
  const found = setlist && periodOf(t, today, 'past') ? null : findTitle(t, TITLES(), K(/何回|いつ|聴|聞い|披露|やった|歌/).test(t));
  if (found) t = t.replace(found.word, ' ');
  const people = findPeople(t, members); for (const p of people) for (const n of [p.name, p.nickname]) if (n) t = t.replace(plain(n), ' ');
  const who = people[0]?.id ?? prev?.who ?? ctx.me, person = members.find(m => m.id === who), whose = members.length > 1 ? nick(person) : '';
  const period = periodOf(t, today, 'past') ?? (found ? null : prev?.period ?? null); if (period) t = t.replace(period.word, ' ');
  const has = (re: RegExp) => K(re).test(t), query: RecordQuery = { topic: 'song', who, period, song: found?.titles[0] ?? prev?.song, text };
  const out = (say: Say) => ({ say, query }), no = (text: string, examples?: string[]) => out({ type: 'no', text, examples });
  if (!shows.length) return no('セトリのデータを読み込めませんでした。時間をおいて、もう一度聞いてください。');
  const heard = who ? heardBy(who) : null, past = shows.filter(s => s.date <= today);
  const gaps = (n = heard) => [n?.missing.length ? `セトリのない${n.missing.length}公演は、数えていません。` : '', n?.choose.length ? `昼か夜かを選んでいない${n.choose.length}日も、数えていません。` : ''].filter(Boolean).join('');
  const when = period ? `${period.label}の` : '';
  // セトリの公演を、名前と会場でしぼる。登録していない公演もあるので、セトリの方の名前と会場でも見る
  const lives = getLives(), got = filtersIn(t, lives), filters = got.list, gen = /([3-6])期生?/.exec(t)?.[1], nth = /(\d)日目|DAY(\d)/.exec(t), dayNo = nth?.[1] ?? nth?.[2];
  const like = (s: SetShow) => (!gen || plain(s.name).includes(`${gen}期生`)) && (!dayNo || plain(s.name).includes(`DAY${dayNo}`)) && filters.every(f => f.test({ id: '', name: [s.name, ...(s.fes ?? [])].join(' '), artist: '乃木坂46', venue: s.venue } as Live) || plain(s.venue).includes(plain(f.label)) || plain(s.name).includes(f.word) || (s.fes ?? []).some(x => plain(x).includes(f.word))
    || lives.some(l => f.test(l) && (l.dateStart || '') <= s.date && s.date <= (l.dateEnd || l.dateStart || '') && setlistsFor(l, s.date, lives).some(x => x.id === s.id)));
  /** 読めなかった言葉があれば、それを返す。公演や会場の名前の一部なら、しぼり込みに使う */
  const odd = (): string => { for (const w of leftover(got.left.replace(/[3-6]期生?|\d日目|DAY\d/g, ' '), FILL)) { const hit = (s: SetShow) => plain([s.name, s.venue, ...(s.fes ?? [])].join(' ')).includes(w); if (!past.some(hit)) return w; filters.push({ label: w, word: w, test: () => false }); } return ''; };
  // どのライブのセトリか
  if (setlist && !found) { const w = odd(); return out(w ? unknown(w, text) : oneShow()); }

  if (found && found.titles.length > 1) return out({ type: 'pick', text: 'どの曲ですか？', options: found.titles.slice(0, 12).map(x => ({ label: x, ask: text.length > 20 ? `${x}、何回聴いた？` : `${x}、${has(/披露|やった|歌/) ? '最後に披露したのはいつ？' : '何回聴いた？'}` })) });
  const title = found?.titles[0] ?? (prev?.song && !has(/曲/) ? prev.song : undefined);
  if (title) {
    const key = songKey(title), at = past.filter(s => inPeriod(s.date, period) && songsOf(s).some(x => x.key === key)).reverse(), ear: HeardSong | undefined = heard?.songs.find(s => s.key === key), times = (ear?.times ?? []).filter(x => inPeriod(x.date, period));
    const played = has(/披露|やった|やって|歌/) && !has(/聴|聞い/), first = has(/初めて|はじめて|最初|初披露|初めの/), last = has(/最後|最近|いつ|前回|直近/);
    const mine = () => times.map(x => ({ label: dayLabel(x.date, true), sub: shortLiveName(x.live.name, x.live.artist), value: '', small: venueKey(x.live.venue) })).reverse();
    if (!played && !(last && !has(/聴|聞い/))) {
      if (first || (last && times.length)) { if (times.length) { const x = first ? times[0]! : times.at(-1)!; return out({ type: 'say', title: `${whose ? `${whose}が` : ''}「${title}」を${first ? '初めて' : '最後に'}聴いた日`, big: dayLabel(x.date, true), rows: [{ label: shortLiveName(x.live.name, x.live.artist), value: '', small: venueKey(x.live.venue) }], note: gaps() }); } }
      const rows = mine();
      return out({ type: 'say', title: `${whose ? `${whose}が` : ''}${when}「${title}」を聴いた回数`, big: `${times.length}回`, rows: rows.slice(0, 6), fold: rows.length > 6 ? { label: `ほかの${rows.length - 6}回`, rows: rows.slice(6) } : undefined,
        note: `${at.length ? `ライブでは、アプリにあるセトリで${at.length}回披露されています。最後は${dayLabel(at[0]!.date, true)}。` : 'アプリにあるセトリでは、まだ披露されていません。'}${gaps()}`, chips: [`${title}、最後に披露したのはいつ？`] });
    }
    if (!at.length) return no(`「${title}」は、アプリにある${when}セトリには出てきません。`);
    const x = first ? at.at(-1)! : at[0]!;
    return out({ type: 'say', title: `${when}「${title}」の${first ? '初めての' : last ? '最後の' : ''}披露`, big: first || last ? dayLabel(x.date, true) : `${at.length}回`, rows: (first ? [...at].reverse() : at).slice(0, 5).map(showRow), more: 0, note: `アプリにある${past.length}公演のセトリから数えています。${first || last ? `全部で${at.length}回。` : ''}`, chips: [`${title}、何回聴いた？`] });
  }

  if (has(/(聴|聞)(い|け)?(た事|たこと|てい|て)?(が)?(な|無)い|まだ聴|聞けてない|聴けてない|未聴/)) {
    const ear = new Set(heard?.songs.map(s => s.key)), since = addDays(today, -730), n = new Map<string, number>(), all = new Map<string, string>();
    for (const s of past) for (const x of songsOf(s)) { all.set(x.key, x.title); if (s.date >= since && !ear.has(x.key)) n.set(x.key, (n.get(x.key) ?? 0) + 1); }
    const list = [...n].sort((a, b) => b[1] - a[1]), left = [...all.keys()].filter(k => !ear.has(k)).length;
    return out({ type: 'say', title: `${whose ? `${whose}が` : ''}まだ聴いていない曲`, big: `${left}曲`, sub: `セトリに出てくる${all.size}曲のうち`, rows: list.slice(0, 8).map(([k, c]) => ({ label: all.get(k)!, value: `${c}回`, small: 'この2年の披露', ask: `${all.get(k)!}、最後に披露したのはいつ？` })), more: Math.max(0, list.length - 8), note: gaps() });
  }
  if (has(/(1|一)(回|度)(しか|だけ)|レアな?曲|珍しい曲/)) {
    const w = odd(); if (w) return out(unknown(w, text));
    const n = new Map<string, { t: string; at: SetShow[] }>(); for (const s of past) for (const x of songsOf(s)) { const o = n.get(x.key) ?? { t: x.title, at: [] }; o.at.push(s); n.set(x.key, o); }
    const list = [...n.values()].filter(x => x.at.length === 1 && like(x.at[0]!) && inPeriod(x.at[0]!.date, period)).reverse();
    return out({ type: 'say', title: '1回だけ披露された曲', big: `${list.length}曲`, rows: list.slice(0, 8).map(x => ({ label: x.t, value: '', small: dayLabel(x.at[0]!.date, true), ask: `${x.t}、最後に披露したのはいつ？` })), more: Math.max(0, list.length - 8), note: `アプリにある${past.length}公演のセトリの中で数えています。` });
  }
  if (has(/(1|一)曲目|最初の曲|ラスト|最後の曲|(アンコール).*(曲|多|よく|一番)/) || (has(/(よく|一番|多く|多い|定番|ランキング).*(披露|やった|やる|歌|曲)|(曲).*(多い|一番|ランキング)|で(やった|披露した|歌った)曲/) && !has(/聴|聞/))) {
    const w = odd(); if (w) return out(unknown(w, text));
    const from = past.filter(s => inPeriod(s.date, period) && like(s)), open = has(/(1|一)曲目|最初の曲/), en = has(/アンコール/), end = has(/ラスト|最後の曲/);
    const pick = (s: SetShow) => { const part = en ? s.parts.filter(p => /ENCORE/i.test(p.head ?? '')) : s.parts, l = songsOf({ ...s, parts: part }); return s.full === 'no' ? [] : open ? l.slice(0, 1) : end ? l.slice(-1) : l; };
    const n = new Map<string, [string, number]>(); for (const s of from) for (const k of new Map(pick(s).map(x => [x.key, x.title]))) n.set(k[0], [k[1], (n.get(k[0])?.[1] ?? 0) + 1]);
    const list = [...n.values()].sort((a, b) => b[1] - a[1]);
    if (!list.length) return no(`${when}セトリが、アプリにありません。`);
    return out({ type: 'say', title: `${when}${filters.length ? `${filters.map(f => f.label).join('の')}で` : ''}${en ? 'アンコールで' : ''}${open ? '1曲目に' : end ? '最後に' : ''}よく披露された曲`, sub: `${from.length}公演のセトリから`, rows: list.slice(0, 8).map(([label, c]) => ({ label, value: `${c}回`, ask: `${label}、何回聴いた？` })) });
  }
  if (!heard?.shows.length) return no(`${whose ? `${whose}の` : ''}「参戦確定」で、セトリのある公演がまだありません。集計表で「参戦確定」にすると数えます。`, ['最近のライブのセトリ']);
  // 「武道館で何聴いた？」。公演や会場の言葉があれば、その公演の分だけ
  const lost = odd(); if (lost) return out(unknown(lost, text));
  const at = (x: { date: string; show: SetShow }) => inPeriod(x.date, period) && like(x.show), where = filters.length ? `${filters.map(f => f.label).join('の')}で` : '';
  const songs = heard.songs.map(s => ({ ...s, times: s.times.filter(at) })).filter(s => s.times.length).sort((a, b) => b.times.length - a.times.length), n = heard.shows.filter(at).length;
  if (has(/何曲/)) return out({ type: 'say', title: `${whose ? `${whose}が` : ''}${when}${where}聴いた曲`, big: `${songs.length}曲`, rows: songs.slice(0, 5).map(s => ({ label: s.title, value: `${s.times.length}回`, ask: `${s.title}、何回聴いた？` })), note: `セトリのある${n}公演から数えています。${gaps()}`, chips: ['まだ聴いてない曲は？'] });
  if (has(/一番|多|ランキング|よく|トップ|たくさん|聴|聞/)) return songs.length ? out({ type: 'say', title: `${whose ? `${whose}が` : ''}${when}${where}いちばん聴いた曲`, rows: songs.slice(0, 8).map(s => ({ label: s.title, value: `${s.times.length}回`, ask: `${s.title}、何回聴いた？` })), note: `セトリのある${n}公演から数えています。${gaps()}`, chips: ['まだ聴いてない曲は？'] }) : no(`${when}${where}聴いた曲は、ありません。`);
  return no('どの曲のことか、わかりませんでした。曲の名前を入れて聞いてください。', ['君の名は希望、何回聴いた？', 'いちばん聴いた曲は？', '最近のライブのセトリ']);

  function oneShow(): Say {
    const slot = /昼/.test(t) ? '昼' : /夜/.test(t) ? '夜' : '';
    const went = has(/行った|参戦|前回|聴いた/) && heard?.shows.length;
    let hit: SetShow[];
    if (went) hit = heard!.shows.filter(x => inPeriod(x.date, period) && filters.every(f => f.test(x.live))).map(x => x.show);
    else {
      const fes = filters.length || period ? null : past.filter(s => (s.fes ?? []).some(x => t.includes(plain(x))));
      hit = fes?.length ? fes : past.filter(s => inPeriod(s.date, period) && like(s));
    }
    if (slot) hit = hit.filter(s => !s.slot || s.slot === slot);
    if (!hit.length) return { type: 'no', text: `${period?.label ?? filters.map(f => f.label).join('の')}${period || filters.length ? 'の' : ''}セトリは、アプリにありません。`, examples: ['最近のライブのセトリ'] };
    const days = [...new Set(hit.map(s => s.date))];
    if (hit.length > 1 && (period?.day || days.length > 1) && !went && !has(/最近|最新|最後|最終|直近|千秋楽|初日/) && (period || filters.length)) {
      const l = [...hit].reverse();
      return { type: 'pick', text: 'どの公演のセトリですか？', options: l.slice(0, 10).map(s => ({ label: `${dayLabel(s.date, true)}${s.slot ? ` ${s.slot}` : ''}`, sub: shortLiveName(s.name, '乃木坂46'), ask: showRow(s).ask! })) };
    }
    const s = has(/初日/) ? hit.find(x => x.date.slice(0, 4) === hit.at(-1)!.date.slice(0, 4))! : hit.at(-1)!, i = heard?.shows.findIndex(x => x.show.id === s.id) ?? -1, before = new Map<string, number>();
    if (i >= 0) for (const x of heard!.shows.slice(0, i)) for (const y of songsOf(x.show)) before.set(y.key, (before.get(y.key) ?? 0) + 1);
    let no = 0;
    const mark = (k: string) => { if (i < 0) return ''; const n = (before.get(k) ?? 0) + 1; before.set(k, n); return n === 1 ? '初めて' : `${n}回目`; };
    return { type: 'say', title: showName(s), sub: `${dayLabel(s.date, true)}・${s.venue}・${songsOf(s).length}曲`,
      songs: s.parts.map(p => ({ head: p.head && (HEADS[p.head] ?? p.head), items: p.items.flatMap((x): [string, string][] => ('inst' in x ? [] : 'medley' in x ? [[`${++no}. メドレー（${x.medley.map(y => y.title).join('、')}）`, '']] : [[`${++no}. ${x.title}`, mark(x.key)]])) })),
      note: [s.kind === 'own' ? '自分で入れたセトリです。' : s.kind === 'fan' ? 'ファンのまとめの情報です。違う所があるかもしれません。' : '', s.full === 'no' ? '一部の曲だけです。' : s.full === 'unknown' ? '曲の抜けや違いがあるかもしれません。' : ''].join(''), url: /^https:\/\//.test(s.src[0] ?? '') ? { label: '出典', href: s.src[0]! } : undefined };
  }
}
