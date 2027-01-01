// ============================================
// Plan Ask — 「賀喜遥香の次の予定は？」「工事中は次いつ？」「最新のブログ」「誕生日が近いのは？」に、公式から取った手元のデータで答える
// ============================================
// 予定とブログは public/member-calendar/、プロフィールは public/official-member-feeds.json。
// 出る・出ないの決め方は、推しメンの予定のカレンダーと同じ（js/memberCalendar.ts）。確かめられない公演は、出るとは言わない。

import { K, addDays, dayLabel, daysTo, inPeriod, periodOf, plain, todayJst, type Period, type Say, type SayRow } from './askWords.js';
import { loadShows } from './calendarShows.js';
import { genOf } from './liveCasts.js';
import { KINDS, blogUrl, castOf, loadIndex, loadLives, loadPerson, plainName, sameShow, unlisted, withWeekly, type CalendarPerson, type Plan } from './memberCalendar.js';
import { fetchOfficialMemberFeeds, fetchOfficialMembers } from './officialMembers.js';
import { getDatesForLive, getFavoriteMemberId, getLives, getMembers, getOfficialLink } from './store.js';
import type { OfficialMember, OfficialMemberProfile } from './types.js';
import { shortLiveName } from './utils.js';

export type PlanTopic = 'plan' | 'blog' | 'profile';
export interface PlanQuery { topic: PlanTopic; member: string; text: string }
export interface PlanContext {
  /** 文の中のメンバー。候補が2人以上なら、その人たち。今のメンバーではない人は other */
  members: (text: string) => { found: string[][]; other?: string | null };
  /** 生写真の組（A〜E） */
  groups: Record<string, string[]>; now?: number; prev?: PlanQuery | null;
}

const MEDIA = K(/工事中|のぎ中|延長中|テレビ|ＴＶ|TV|ラジオ|番組|配信|雑誌|舞台|映画|放送|レギュラー|出演予定|LOCKS|スタ誕.*(放送|テレビ|番組)/);
const BIRTH = K(/誕生日|バースデー(?!ライブ|T)|何歳|いくつ|年齢|最年少|最年長|若い(?!者)|年上|年下|身長|背が|血液型|[ABO]型|星座|何期|期生(は|って|の)?(誰|だれ|名前|全員|の?メンバー|一覧|全員)|プロフィール|どんな人|何グループ|グループ(は|って)?(誰|だれ|どれ|何|なに)|[A-E]グループ/);
/** どの話か。hasMember は、文の中に公式メンバーの名前がある時 */
export function planTopic(text: string, hasMember: boolean): PlanTopic | null {
  const t = plain(text);
  if (/ブログ/.test(t)) return 'blog';
  if (BIRTH.test(t)) return 'profile';
  if (MEDIA.test(t)) return 'plan';
  if (hasMember && K(/何か出|何かに出|何に出|どこに出|出演情報/).test(t)) return 'plan';
  return K(/予定|スケジュール|仕事/).test(t) && (hasMember || K(/推し/).test(t) || (K(/今日|明日|明後日|今週|来週|週末|今月|来月/).test(t) && !K(/ライブ|公演|チケット/).test(t))) ? 'plan' : null;
}

/** 自分の推しメン（「推しメン」の画面で結んだ公式のメンバー）。いなければ、ほかの人の推しメン */
export function oshiNames(members: OfficialMember[]): string[] {
  const fav = getFavoriteMemberId(), order = [...getMembers()].sort((a, b) => Number(b.id === fav) - Number(a.id === fav));
  return [...new Set(order.flatMap(m => { const l = getOfficialLink(m.id), o = members.find(x => x.code === l?.officialCode && x.group === l?.officialGroup); return o?.name ? [plainName(o.name)] : []; }))];
}

export async function askPlan(text: string, topic: PlanTopic, ctx: PlanContext, follow = false): Promise<{ say: Say; query?: PlanQuery }> {
  const today = todayJst(ctx.now), t = plain(text), has = (re: RegExp) => K(re).test(t) || (follow && !!ctx.prev && plain(text).length < 8 && K(re).test(plain(ctx.prev.text)));
  const official = (await fetchOfficialMembers().catch(() => null))?.members ?? [], read = ctx.members(text);
  const unsure = read.found.find(x => x.length > 1);
  const oshi = oshiNames(official), mine = /推シ/.test(t) ? oshi[0] : undefined;
  const name = read.found[0]?.length === 1 ? plainName(read.found[0][0]) : read.other ? plainName(read.other) : mine ?? (follow && !K(/近い|誰|だれ|一番|高い|低い|メンバー|の?人は|今月|来月/).test(t) ? ctx.prev?.member ?? '' : '');
  const query: PlanQuery = { topic, member: name, text: follow && ctx.prev && !BIRTH.test(t) && !MEDIA.test(t) ? ctx.prev.text : text }, out = (say: Say) => ({ say, query }), no = (text: string, examples?: string[]) => out({ type: 'no', text, examples });
  if (unsure) return out({ type: 'pick', text: '誰のことですか？', options: unsure.map(n => ({ label: n.replace(/\s/g, ''), ask: `${n.replace(/\s/g, '')}の${ASKS.find(([re]) => re.test(t))?.[1] ?? '予定'}` })) });
  if (topic === 'profile') return out(await profile());

  const index = await loadIndex();
  if (!index) return no('予定を読み込めませんでした。時間をおいて、もう一度聞いてください。');
  const personOf = (n: string) => index.members.find(p => plainName(p.name) === n);
  const pick = (what: string): Say => ({ type: 'pick', text: `誰の${what}ですか？`, menu: 'メンバーを選ぶ', options: index.members.map(p => ({ label: p.name, ask: `${plainName(p.name)}の${what}` })) });

  if (topic === 'blog') {
    if (!name) {
      const feeds = await fetchOfficialMemberFeeds(), group = /桜坂/.test(t) ? 'saku' : 'nogi';
      const all = Object.entries(feeds?.feeds ?? {}).flatMap(([k, f]) => { const m = official.find(x => `${x.group}:${x.code}` === k), b = f.blog[0]; return m?.name && m.group === group && !m.graduated && b?.date ? [{ n: plainName(m.name), b }] : []; }).sort((a, b) => b.b.date!.localeCompare(a.b.date!));
      if (!all.length) return out(pick('最新のブログ'));
      return out({ type: 'say', title: '新しいブログ', rows: all.slice(0, 8).map(({ n, b }) => ({ label: n, sub: b.title || '（題名なし）', value: dayLabel(b.date!), small: b.date!.slice(11, 16), ask: `${n}の最新のブログ` })) });
    }
    const p = personOf(name), data = p && await loadPerson(p.key);
    if (!p || !data) return no(`${name}のブログは、アプリに入っていません。`);
    const period = periodOf(t, today, 'past'), list = data.blog.filter(b => inPeriod(b[1].slice(0, 10), period)), b = list[0];
    if (!b) return no(`${name}の${period?.label ?? ''}のブログは、ありません。`);
    const rows = list.slice(0, 5).map(x => ({ label: x[2] || '（題名なし）', value: dayLabel(x[1], x[1].slice(0, 4) !== today.slice(0, 4)), small: x[1].slice(11, 16) }));
    if (has(/何回|何本|何件|何個/)) return out({ type: 'say', title: `${name}の${period ? `${period.label}の` : ''}ブログ`, big: `${list.length}件`, rows, note: period || p.full ? undefined : `${p.from ?? ''}からの分です。`, url: { label: '最新を読む', href: blogUrl(p.group, b[0]) } });
    return out({ type: 'say', title: `${name}の${period ? `${period.label}の` : '最新の'}ブログ`, big: b[2] || '（題名なし）', sub: undefined, rows: list.slice(1, 4).map(x => ({ label: x[2] || '（題名なし）', value: dayLabel(x[1]), small: x[1].slice(11, 16) })), note: `${dayLabel(b[1], b[1].slice(0, 4) !== today.slice(0, 4))} ${b[1].slice(11, 16)}${daysTo(b[1].slice(0, 10), today) ? `、${daysTo(b[1].slice(0, 10), today)}日前` : '、今日'}。`, url: { label: '公式で読む', href: blogUrl(p.group, b[0]) } });
  }

  // ── 予定 ──
  const period = periodOf(t, today, 'next'), kind = (Object.entries({ tv: /テレビ|TV|番組|放送/, radio: /ラジオ/, web: /配信/, book: /雑誌|本$/, stage: /舞台/, movie: /映画/, event: /イベント/ }) as [string, RegExp][]).find(([, re]) => re.test(t))?.[0];
  const show = PROGRAMS.find(([re]) => re.test(t));
  if (show) {
    const p = personOf(name) ?? personOf(oshi[0] ?? '') ?? index.members.find(x => x.group === 'nogi')!, [data, group] = await Promise.all([loadPerson(p.key), loadLives('nogi')]);
    const rows = [...(data ? withWeekly(p, data, group?.shows).plans : []), ...(group?.shows ?? [])].filter(x => x.d >= today && show[1].test(x.t) && inPeriod(x.d, period)).sort(order), seen = new Set<string>();
    const list = rows.filter(x => !seen.has(x.d + x.s) && !!seen.add(x.d + x.s)), a = list[0];
    if (!a) return no(`「${show[2]}」の${period ? `${period.label}の` : 'これからの'}放送は、公式の予定にまだありません。`);
    return out({ type: 'say', title: show[2], sub: a.t.replace(/「.*$/, '').trim() || undefined, big: `${dayLabel(a.d)}${a.s ? ` ${a.s}` : ''}`, rows: list.slice(1, 4).map(x => ({ label: dayLabel(x.d), value: x.s ?? '', small: '' })), note: `${daysTo(today, a.d) ? `あと${daysTo(today, a.d)}日。` : '今日です。'}${a.s && +a.s.slice(0, 2) >= 24 ? `${a.s}は、次の日の${+a.s.slice(0, 2) - 24}:${a.s.slice(3)}です。` : ''}${a.why ? `時刻は${a.why === 'いつもの時刻' ? 'いつもの回からの目安です' : a.why}。` : ''}` });
  }
  const who = name || oshi[0];
  if (!who) return out(pick(period ? `${period.label}の予定` : '次の予定'));
  const p = personOf(who);
  if (!p) return no(`${who}の予定は、アプリに入っていません。`);
  const all = (await plansOf(p)).filter(x => x.plan.d >= today);
  if (!all.length && !(await loadPerson(p.key))) return no('予定を読み込めませんでした。時間をおいて、もう一度聞いてください。');
  const hit = all.filter(x => inPeriod(x.plan.d, period) && (!kind || x.plan.k === kind || (kind === 'tv' && x.plan.k === 'tv')) && !(x.plan.all && /乃木坂工事中|工事延長中/.test(x.plan.t) && !kind && !period?.day));
  const what = `${period ? `${period.label}の` : ''}${kind ? KINDS[kind] ?? '' : '予定'}`;
  if (!hit.length) return no(`${who}の${what}は、公式の予定にまだありません。`, [`${who}の次の予定`]);
  // 毎週の番組は1行にまとめ、次からの日を添える
  const same = new Map<string, typeof hit>(); for (const x of hit) { const k = `${x.plan.k}|${title(x.plan)}|${x.plan.s ?? ''}`; same.set(k, [...(same.get(k) ?? []), x]); }
  const lines = [...same.values()].flatMap(l => (l.length > 2 && l[0]!.plan.k !== 'live' ? [{ ...l[0]!, next: l.slice(1).map(x => `${+x.plan.d.slice(5, 7)}/${+x.plan.d.slice(8)}`) }] : l.map(x => ({ ...x, next: [] as string[] })))).sort((a, b) => order(a.plan, b.plan));
  const row = (x: { plan: Plan; next: string[] }): SayRow => ({ label: dayLabel(x.plan.d), sub: `${title(x.plan)}${x.next.length ? `\n次は ${x.next.slice(0, 4).join('、')}${x.next.length > 4 ? ' …' : ''}` : ''}`, value: x.plan.s ?? (KINDS[x.plan.k] ?? ''), small: x.plan.s ? KINDS[x.plan.k] ?? '' : '' });
  return out({ type: 'say', title: `${who}の${period || kind ? what : 'これからの予定'}`, rows: lines.slice(0, 8).map(row), more: Math.max(0, lines.length - 8), note: !kind && !period?.day ? '毎週の工事中は省いています。' : undefined, chips: kind ? undefined : [`${who}の最新のブログ`, '工事中は次いつ？'] });

  async function plansOf(p: CalendarPerson): Promise<{ plan: Plan }[]> {
    const [data0, group] = await Promise.all([loadPerson(p.key), loadLives(p.group), loadShows()]);
    if (!data0) return [];
    const data = withWeekly(p, data0, group?.shows), plans = group?.plans ?? [], lives: { plan: Plan }[] = [], have = new Set<string>();
    for (const live of getLives()) for (const { dateStr: d } of getDatesForLive(live)) {
      if (d < today || d > addDays(today, 200) || (live.eventType === 'tour' && getLives().some(l => l.parentId === live.id))) continue;
      const c = castOf(p, live, d, plans, data.off);
      if (c.state !== 'no') have.add(d);
      if (c.state === 'yes') lives.push({ plan: { d, s: null, e: null, k: 'live', c: 'live', t: shortLiveName(live.name, live.artist), id: live.id } });
    }
    const named = data.plans.filter(x => x.k !== 'live' || (!x.all && !getLives().some(l => sameShow(l, x) && getDatesForLive(l).some(y => y.dateStr === x.d))));
    return [...lives, ...named.map(plan => ({ plan })), ...unlisted(p, plans, data.off).filter(x => x.sure && !have.has(x.d)).map(plan => ({ plan }))].sort((a, b) => order(a.plan, b.plan));
  }

  // ── プロフィール ──
  async function profile(): Promise<Say> {
    const feeds = (await fetchOfficialMemberFeeds())?.feeds ?? {}, ofName = (n: string) => official.find(m => plainName(m.name) === n);
    const people = official.filter(m => m.name && !m.graduated && m.group === (/桜坂/.test(t) ? 'saku' : 'nogi')).map(m => ({ n: plainName(m.name), p: feeds[`${m.group}:${m.code}`]?.profile })).filter((x): x is { n: string; p: OfficialMemberProfile } => !!x.p);
    const age = (b: string) => +today.slice(0, 4) - +b.slice(0, 4) - (today.slice(5) < b.slice(5) ? 1 : 0), next = (b: string) => `${+today.slice(0, 4) + (b.slice(5) < today.slice(5) ? 1 : 0)}-${b.slice(5)}`, left = (b: string) => daysTo(today, next(b));
    const group = (n: string) => Object.entries(ctx.groups).find(([, l]) => l.some(x => plainName(x) === n))?.[0];
    const jp = (b: string) => `${+b.slice(0, 4)}年${+b.slice(5, 7)}月${+b.slice(8)}日`, full = (b?: string | null): b is string => /^\d{4}-\d\d-\d\d$/.test(b ?? '');
    const born = people.filter(x => full(x.p.birthday)).map(x => ({ n: x.n, b: x.p.birthday as string }));
    const no = (text: string): Say => ({ type: 'no', text, examples: ['誕生日が近いのは？', '賀喜遥香の誕生日'] });

    if (name) {
      const m = ofName(name), p = m && feeds[`${m.group}:${m.code}`]?.profile;
      if (!p) return no(`${name}のプロフィールは、アプリに入っていません。`);
      const g = genOf(name), gp = group(name), b = full(p.birthday) ? p.birthday : '';
      const facts: [RegExp, string, string][] = [[/誕生日|バースデー/, '誕生日', b && jp(b)], [/何歳|イクツ|年齢/, '年齢', b && `${age(b)}歳`], [/身長|背ガ/, '身長', p.height ?? ''], [/血液型/, '血液型', p.bloodType ? `${p.bloodType}型` : ''], [/星座/, '星座', p.zodiac ?? ''], [/何期|期生/, '期', g ? `${g}期生` : ''], [/グループ/, '生写真の組', gp ? `${gp}グループ` : '']];
      const ask = [...facts].reverse().find(([re]) => re.test(t)) ?? (follow && ctx.prev ? facts.find(([re]) => re.test(plain(ctx.prev!.text))) : undefined), rest = facts.filter(f => f[2] && f !== ask).map(f => ({ label: f[1], value: f[2] }));
      if (ask && !ask[2]) return no(`${name}の${ask[1]}は、データにありません。`);
      return { type: 'say', title: ask ? `${name}の${ask[1]}` : name, big: ask?.[2], rows: rest, note: ask?.[1] === '誕生日' && b ? (left(b) ? `次の誕生日まで、あと${left(b)}日です。` : '今日が誕生日です。') : undefined, chips: ask ? undefined : [`${name}の次の予定`, `${name}の最新のブログ`, `${name}のカード一覧`] };
    }
    if (!people.length) return no('プロフィールを読み込めませんでした。時間をおいて、もう一度聞いてください。');
    const gp = /([A-E])グループ/.exec(t)?.[1];
    if (gp && ctx.groups[gp]) return { type: 'say', title: `生写真の${gp}グループ`, rows: ctx.groups[gp].map(n => ({ label: n.replace(/\s/g, ''), value: '', ask: `${n.replace(/\s/g, '')}のコンプ、いくら？` })) };
    const g = +(/([3-6])期/.exec(t)?.[1] ?? 0), blood = /(AB|A|B|O)型/.exec(t)?.[1], list = people.filter(x => (!g || genOf(x.n) === g) && (!blood || x.p.bloodType === blood));
    const named = (title: string, l: { n: string; v: string; s?: string }[], note?: string): Say => ({ type: 'say', title, rows: l.slice(0, 12).map(x => ({ label: x.n, value: x.v, small: x.s })), more: Math.max(0, l.length - 12), note });
    if (has(/身長|背が/)) { const cm = (x: { p: OfficialMemberProfile }) => parseFloat(x.p.height ?? '') || 0, low = has(/低|小さ/), l = list.filter(cm).sort((a, b) => (low ? cm(a) - cm(b) : cm(b) - cm(a))); return named(`${g ? `${g}期生の` : ''}身長の${low ? '低い' : '高い'}順`, l.slice(0, 8).map(x => ({ n: x.n, v: x.p.height! }))); }
    if (blood) return named(`${blood}型のメンバー（${list.length}人）`, list.map(x => ({ n: x.n, v: genOf(x.n) ? `${genOf(x.n)}期生` : '' })));
    const inG = born.filter(x => !g || genOf(x.n) === g);
    if (has(/最年少|最年長|年上|年下|若い|何歳|年齢/)) { const old = has(/最年長|年上/); return named(`${g ? `${g}期生の` : ''}年齢の${old ? '高い' : '低い'}順`, [...inG].sort((a, b) => (old ? a.b.localeCompare(b.b) : b.b.localeCompare(a.b))).slice(0, 8).map(x => ({ n: x.n, v: `${age(x.b)}歳`, s: jp(x.b) }))); }
    if (has(/誕生日|バースデー/)) {
      const per = periodOf(t, today, 'next'), l = inG.filter(x => !per || (per.day ? next(x.b) === per.from || `${per.from.slice(0, 4)}-${x.b.slice(5)}` === per.from : x.b.slice(5, 7) >= per.from.slice(5, 7) && x.b.slice(5, 7) <= per.to.slice(5, 7) && (per.label.endsWith('月') || inPeriod(next(x.b), per)))).sort((a, b) => (per ? a.b.slice(5).localeCompare(b.b.slice(5)) : left(a.b) - left(b.b)));
      if (!l.length) return no(`${per?.label ?? ''}が誕生日のメンバーは、いません。`);
      return named(per ? `${per.label}が誕生日のメンバー` : '誕生日が近いメンバー', (per ? l : l.slice(0, 5)).map(x => ({ n: x.n, v: `${+x.b.slice(5, 7)}/${+x.b.slice(8)}`, s: per ? `${+next(x.b).slice(0, 4) - +x.b.slice(0, 4)}歳` : left(x.b) ? `あと${left(x.b)}日、${+next(x.b).slice(0, 4) - +x.b.slice(0, 4)}歳` : '今日' })));
    }
    if (g) return named(`${g}期生（${list.length}人）`, list.map(x => ({ n: x.n, v: full(x.p.birthday) ? `${age(x.p.birthday)}歳` : '' })));
    return { type: 'pick', text: '誰のことですか？', menu: 'メンバーを選ぶ', options: people.map(x => ({ label: x.n, ask: `${x.n}のプロフィール` })) };
  }
}

const order = (a: Plan, b: Plan) => a.d.localeCompare(b.d) || (a.s ?? '99').localeCompare(b.s ?? '99');
/** 「TOKYO FM「SCHOOL OF LOCK!…」賀喜遥香」から、後ろの名前の並びを取る */
const title = (p: Plan) => p.t.replace(/」[^「」]*$/, '」').replace(/^「(.*)」$/, '$1');
/** 呼び方 → 予定の題名に入っている言葉、画面に出す名前 */
/** 「オールナイトニッポン次いつ？」のように、番組や雑誌の名前だけで聞かれた時。全員の予定から、名前の合う物を探す */
export async function askProgram(text: string, now?: number): Promise<Say | null> {
  if (PROGRAMS.some(([re]) => re.test(plain(text)))) return null;
  const words = plain(text.replace(/ノンノ|のんの/g, 'non-no')).replace(new RegExp(K(/いつ|何時|次|今度|放送|やる|ある|出る|誰|だれ|どこ|番組|テレビ|ラジオ|舞台|雑誌|教えて|って|です|の?予定/).source, 'g'), ' ').split(/\s+/).map(w => w.replace(/^[ノハガニヲデ]+|(カラ|[ノハガニヲデ])+$/g, '')).filter(w => w.length > 2), today = todayJst(now);
  const index = words.length ? await loadIndex() : null;
  if (!index) return null;
  const all = (await Promise.all(index.members.filter(m => m.group === 'nogi').map(async m => ((await loadPerson(m.key))?.plans ?? []).map(p => ({ p, n: plainName(m.name) }))))).flat();
  const list = all.filter(({ p }) => p.d >= today && p.k !== 'live' && words.every(w => plain(p.t).includes(w))).sort((a, b) => order(a.p, b.p)), first = list[0];
  if (!first) return null;
  // 同じ番組に、同じ日に出る人をまとめる。全員の予定なら名前は書かない
  const days = new Map<string, { p: Plan; who: string[] }>(); for (const { p, n } of list) { const k = `${p.d}|${p.s}|${p.t}`, o = days.get(k) ?? { p, who: [] }; o.who.push(n); days.set(k, o); }
  const rows = [...days.values()], name = (x: { who: string[] }) => (x.who.length <= 4 ? x.who.join('、') : ''), a = rows[0]!;
  return { type: 'say', title: a.p.t.replace(new RegExp(`(${a.who.map(n => [...n].join('\\s*')).join('|')})[、\\s]*`, 'g'), '').trim(), sub: name(a) || undefined, big: `${dayLabel(a.p.d)}${a.p.s ? ` ${a.p.s}` : ''}`, rows: rows.slice(1, 5).map(x => ({ label: dayLabel(x.p.d), sub: x.p.t === a.p.t ? name(x) : x.p.t, value: x.p.s ?? '', small: '' })), more: Math.max(0, rows.length - 5), note: a.p.s && +a.p.s.slice(0, 2) >= 24 ? `${a.p.s}は、次の日の${+a.p.s.slice(0, 2) - 24}:${a.p.s.slice(3)}です。` : undefined };
}
const PROGRAMS: [RegExp, RegExp, string][] = [[/延長中/, /工事延長中/, '乃木坂工事延長中'], [/工事中|ノギ中/, /乃木坂工事中/, '乃木坂工事中'], [K(/スタ誕|スター誕生/), /スター誕生/, '乃木坂スター誕生！SIX'], [/LOCKS|スクールオブロック|SCHOOLOFLOCK/, /乃木坂LOCKS/, '乃木坂LOCKS!']];
/** 誰かを選んだ後に、聞き直す言葉 */
const ASKS: [RegExp, string][] = [[/ブログ/, '最新のブログ'], [/誕生日|バースデー/, '誕生日'], [/何歳|年齢|イクツ/, '年齢'], [/身長/, '身長'], [/血液型/, '血液型'], [/何期/, '何期'], [/テレビ/, 'テレビ'], [/ラジオ/, 'ラジオ']];
