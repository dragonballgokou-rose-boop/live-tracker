// 自動で作ったファイル（scripts/build-ticket-push.mjs）。直す時は js/ticketTimes.ts と send.ts を直して作り直す

// ============================================
// ticketTimes — チケットの日時と、知らせる時刻の計算（画面と通知の両方が使う。日時はすべて日本時間）
// ============================================

type TicketKind = 'lottery' | 'sale' | 'resale';
/** close 申込の締切 / result 当落の発表 / start 発売・リセールの開始 / pay 入金の締切 */
type DateKey = 'close' | 'result' | 'start' | 'pay';
/** 時刻がまだ分からない時は t なし */
interface TicketDate { d: string; t?: string }
/** won は、一般発売とリセールでは「買えた」 */
type Mark = 'applied' | 'won' | 'lost' | 'paid' | 'skip';

interface Ticket {
  id: string;
  /** 公演かツアーの id。ツアーに付けた物は、中の公演すべてに出る */
  liveId: string;
  kind: TicketKind;
  name: string;
  dates: Partial<Record<DateKey, TicketDate>>;
  /** 人ごとの進み具合と、付けた時刻。s が null なら取り消した */
  marks: Record<string, { s: Mark | null; at: string }>;
  updatedAt: string;
  deleted?: boolean;
}

type When = 'd3' | 'd1' | 'h3' | 'h1' | 'm10' | 'now';
const WHEN: Record<When, string> = {
  d3: '3日前の20時', d1: '前日の20時', h3: '3時間前', h1: '1時間前', m10: '10分前', now: 'その時刻',
};

/** 知らせ方は3つに分ける。limit 締切（申込・入金）/ result 当落 / start 発売・リセールの開始 */
type Group = 'limit' | 'result' | 'start';
type Timing = Record<Group, When[]>;
const DEFAULT_TIMING: Timing = { limit: ['d1', 'h3'], result: ['now'], start: ['d1', 'm10'] };
const groupOf = (k: DateKey): Group => (k === 'result' ? 'result' : k === 'start' ? 'start' : 'limit');

const KEYS: Record<TicketKind, DateKey[]> = {
  lottery: ['close', 'result', 'pay'], sale: ['start', 'pay'], resale: ['start', 'pay'],
};
const KIND_NAME: Record<TicketKind, string> = { lottery: '先行', sale: '一般発売', resale: 'リセール' };

const keyName = (kind: TicketKind, k: DateKey): string =>
  k === 'close' ? '申込の締切' : k === 'result' ? '当落の発表' : k === 'pay' ? '入金の締切' : kind === 'sale' ? '一般発売の開始' : 'リセールの開始';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const stamp = (d: string, t: string) => Date.parse(`${d}T${t}:00+09:00`);
/** その日時。時刻が無い物は、その日の終わりとして並べる */
const timeOf = (x: TicketDate): number => stamp(x.d, x.t || '23:59');

/** 日本時間の年月日と時刻 */
function jst(ms: number): { d: string; t: string } {
  const s = new Date(ms + 9 * HOUR).toISOString();
  return { d: s.slice(0, 10), t: s.slice(11, 16) };
}

/** まだ知らせる意味のある日時か。申し込んだ後の締切や、落選した後の入金は知らせない */
function isLive(kind: TicketKind, k: DateKey, mark?: Mark | null): boolean {
  if (mark === 'skip' || mark === 'paid' || mark === 'lost') return false;
  if (k === 'close' || k === 'start') return !mark;
  if (k === 'result') return mark !== 'won';
  return true;
}

interface Reminder { key: DateKey; at: number; when: When | 'morning' }

/** その人に届く通知を、早い順に */
function reminders(t: Ticket, mark: Mark | null | undefined, timing: Timing): Reminder[] {
  const out = new Map<string, Reminder>();
  for (const key of KEYS[t.kind]) {
    const x = t.dates[key];
    if (!x || !isLive(t.kind, key, mark)) continue;
    const base = timeOf(x), eve = stamp(x.d, '20:00');
    for (const when of timing[groupOf(key)]) {
      const r: Reminder = when === 'd3' || when === 'd1'
        ? { key, when, at: eve - (when === 'd3' ? 3 : 1) * DAY }
        : x.t
          ? { key, when, at: base - ({ h3: 3 * HOUR, h1: HOUR, m10: HOUR / 6, now: 0 })[when] }
          // 時刻が分からない日は、何時間前と言えないので、その日の朝に1回だけ
          : { key, when: 'morning', at: stamp(x.d, '09:00') };
      out.set(`${key}|${r.at}`, r);
    }
  }
  return [...out.values()].sort((a, b) => a.at - b.at);
}

interface NextDate { key: DateKey; date: TicketDate; at: number }
/** 次に気にする日時 */
function nextDate(t: Ticket, mark: Mark | null | undefined, now: number): NextDate | null {
  return KEYS[t.kind].flatMap(key => {
    const date = t.dates[key];
    return date && isLive(t.kind, key, mark) && timeOf(date) > now ? [{ key, date, at: timeOf(date) }] : [];
  }).sort((a, b) => a.at - b.at)[0] ?? null;
}

const WEEK = '日月火水木金土';
function dayText(d: string): string {
  const [y, m, dd] = d.split('-').map(Number) as [number, number, number];
  return `${m}/${dd}(${WEEK[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]})`;
}
const dateText = (x: TicketDate): string => `${dayText(x.d)} ${x.t ? x.t.replace(/^0/, '') : '時刻未定'}`;

function leftText(x: TicketDate, now: number): string {
  const ms = timeOf(x) - now;
  const days = Math.round((stamp(x.d, '00:00') - stamp(jst(now).d, '00:00')) / DAY);
  if (ms <= 0) return '過ぎました';
  if (!x.t) return days <= 0 ? '今日' : days === 1 ? '明日' : `あと${days}日`;
  if (ms < HOUR) return `あと${Math.max(1, Math.floor(ms / 60_000))}分`;
  if (ms < DAY) return `あと${Math.floor(ms / HOUR)}時間`;
  return `あと${Math.floor(ms / DAY)}日`;
}

/** 通知の題と本文 */
function message(t: Ticket, r: Reminder, liveName: string): { title: string; body: string } {
  const x = t.dates[r.key]!, what = keyName(t.kind, r.key);
  const lead: Record<Reminder['when'], string> = {
    d3: `3日後が${what}`, d1: `明日が${what}`, h3: `あと3時間で${what}`, h1: `あと1時間で${what}`, m10: `あと10分で${what}`,
    now: r.key === 'result' ? '当落発表の時刻です' : `${what}の時刻です`, morning: `今日が${what}`,
  };
  const limit = groupOf(r.key) === 'limit' && x.t ? 'まで' : '';
  return { title: lead[r.when], body: `${[t.name || KIND_NAME[t.kind], liveName].filter(Boolean).join('｜')}\n${dateText(x)}${limit}` };
}

// ============================================
// ticket-push — 時刻の来たチケットの通知を送る（Supabase の定期実行が1分ごとに呼ぶ）
//   index.ts は scripts/build-ticket-push.mjs が js/ticketTimes.ts とこのファイルから作る。直すのは元の2つ
// ============================================

// ---------- Web Push（RFC 8291 の暗号化と RFC 8292 の署名） ----------

const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array): string => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const raw = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...a: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of a) { out.set(x, i); i += x.length; }
  return out;
};

interface Vapid { publicKey: string; privateKey: string; subject: string }

async function sign(endpoint: string, v: Vapid, nowMs: number): Promise<string> {
  const pub = raw(v.publicKey);
  const key = await crypto.subtle.importKey('jwk',
    { kty: 'EC', crv: 'P-256', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33, 65)), d: v.privateKey.replace(/=+$/, '') },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: v.subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64(sig)}, k=${b64(pub)}`;
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

async function encrypt(text: string, p256dh: string, auth: string): Promise<Uint8Array<ArrayBuffer>> {
  const theirs = raw(p256dh);
  const mine = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey));
  const peer = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, mine.privateKey, 256));
  const ikm = await hkdf(raw(auth), shared, join(enc.encode('WebPush: info\0'), theirs, pub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, sealed);
}

// ---------- 何を送るか ----------

interface Sub { endpoint: string; p256dh: string; auth: string; ticket: { member?: string; timing?: Partial<Timing> } | null; updated_at: string | null; test: boolean }
interface Row { id: string; live_id: string; kind: TicketKind; name: string; dates: Ticket['dates']; marks: Ticket['marks']; updated_at: string }
interface Load {
  vapid: Vapid; app: string | null; tickets: Row[]; subs: Sub[]; done: [string, string][];
  lives: { id: string; name: string; artist: string | null; tour: boolean }[];
}
interface Job { sub: Sub; what: string; payload: { title: string; body: string; url?: string; tag: string }; ttl: number }

/** 止まっていた後に送ってよい遅れ */
const GRACE = 60 * 60_000;
/** 直した直後の時計のずれや、1分ごとの間に印を付けた時の分 */
const SLACK = 3 * 60_000;

function due(x: Load, now: number): Job[] {
  const jobs: Job[] = [], done = new Set(x.done.map(d => d.join('\n'))), lives = new Map(x.lives.map(l => [l.id, l]));
  for (const sub of x.subs) {
    if (sub.test) jobs.push({ sub, what: 'test', ttl: 600, payload: { title: 'ためしの通知', body: 'チケットの通知は、この形で届きます。', url: x.app ?? undefined, tag: 'ticket:test' } });
    if (!sub.ticket) continue;
    const t0 = sub.ticket.timing ?? {};
    const pick = (g: Group): When[] => (Array.isArray(t0[g]) ? t0[g]!.filter(w => w in WHEN) : DEFAULT_TIMING[g]);
    const timing: Timing = { limit: pick('limit'), result: pick('result'), start: pick('start') };
    for (const r of x.tickets) {
      const t: Ticket = { id: r.id, liveId: r.live_id, kind: r.kind, name: r.name, dates: r.dates, marks: r.marks, updatedAt: r.updated_at };
      const live = lives.get(r.live_id), artist = (live?.artist ?? '').trim();
      let name = (live?.name ?? '').trim();
      if (artist && name.startsWith(artist)) name = name.slice(artist.length).replace(/^[\s　・:：]+/, '') || name;
      for (const m of reminders(t, r.marks[sub.ticket.member ?? '']?.s, timing)) {
        const date = t.dates[m.key]!, target = timeOf(date), late = now - m.at;
        if (late < 0 || late > GRACE) continue;
        // 入れた時や通知をオンにした時に、もう過ぎていた分は送らない
        if (m.at < Date.parse(r.updated_at) - SLACK || m.at < Date.parse(sub.updated_at ?? '') - SLACK) continue;
        // 締切や開始を過ぎてから「あと3時間」とは言わない
        if (m.when !== 'now' && now >= target) continue;
        const what = `${r.id}|${m.key}|${m.at}`;
        if (done.has(`${sub.endpoint}\n${what}`)) continue;
        const text = message(t, m, name);
        jobs.push({
          sub, what, ttl: Math.max(300, Math.round(((m.when === 'now' ? now + 12 * 3_600_000 : target) - now) / 1000)),
          payload: {
            ...text,
            ...(late > 5 * 60_000 && m.when !== 'now' ? { title: `${leftText(date, now)}：${keyName(t.kind, m.key)}` } : {}),
            url: x.app ? `${x.app}#/?ticket=${r.id}` : undefined, tag: `ticket:${what}`,
          },
        });
      }
    }
  }
  return jobs;
}

async function send(job: Job, v: Vapid, now: number): Promise<'ok' | 'gone' | 'retry'> {
  const res = await fetch(job.sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await sign(job.sub.endpoint, v, now), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(job.ttl), Urgency: 'high' },
    body: await encrypt(JSON.stringify(job.payload), job.sub.p256dh, job.sub.auth),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.ok) return 'ok';
  console.warn(`push ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.status === 404 || res.status === 410 ? 'gone' : 'retry';
}

// ---------- Supabase ----------

type Env = (name: string) => string | undefined;

/** 鍵は新しい形と前の形のどちらでも。使えた方を覚える */
function database(env: Env) {
  const list = [env('SUPABASE_SERVICE_ROLE_KEY')];
  try { list.unshift(...Object.values(JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>)); } catch { /* 無ければ前の形だけ */ }
  const keys = list.filter((k): k is string => !!k);
  return async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    let last = 'no key';
    while (keys.length) {
      const key = keys[0]!;
      const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
        method: 'POST', body: JSON.stringify(args),
        headers: { 'Content-Type': 'application/json', apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) },
      });
      const text = await res.text();
      if (res.ok) return text ? JSON.parse(text) : null;
      last = `${name} ${res.status} ${text.slice(0, 200)}`;
      if (res.status !== 401) break;
      keys.shift();
    }
    throw new Error(last);
  };
}

async function handle(req: Request, env: Env, now = Date.now()): Promise<Response> {
  const token = req.headers.get('x-lt-token');
  if (!token) return new Response('forbidden', { status: 403 });
  const rpc = database(env);
  let x: Load;
  try { x = await rpc('lt_ticket_push_load', { p_token: token }) as Load; } catch (e) {
    const s = String(e);
    console.error(s);
    return /forbidden/.test(s) ? new Response('forbidden', { status: 403 }) : Response.json({ error: 'load failed' }, { status: 500 });
  }
  const count = { ok: 0, gone: 0, retry: 0 };
  await Promise.all(due(x, now).map(async job => {
    const at = { p_endpoint: job.sub.endpoint, p_what: job.what };
    try {
      if (!(await rpc('lt_ticket_push_claim', at))) return;
      const result = await send(job, x.vapid, now).catch(e => { console.warn(String(e)); return 'retry' as const; });
      count[result]++;
      await rpc('lt_ticket_push_result', { ...at, p_result: result });
    } catch (e) { count.retry++; console.error(String(e)); }
  }));
  await rpc('lt_ticket_push_alive', {});
  return Response.json(count);
}

Deno.serve(req => handle(req, name => Deno.env.get(name)));
