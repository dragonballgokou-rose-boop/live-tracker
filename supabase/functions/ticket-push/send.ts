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

export interface Vapid { publicKey: string; privateKey: string; subject: string }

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

export async function encrypt(text: string, p256dh: string, auth: string): Promise<Uint8Array<ArrayBuffer>> {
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
export interface Load {
  vapid: Vapid; app: string | null; tickets: Row[]; subs: Sub[]; done: [string, string][];
  lives: { id: string; name: string; artist: string | null; tour: boolean }[];
}
export interface Job { sub: Sub; what: string; payload: { title: string; body: string; url?: string; tag: string }; ttl: number }

/** 止まっていた後に送ってよい遅れ */
const GRACE = 60 * 60_000;
/** 直した直後の時計のずれや、1分ごとの間に印を付けた時の分 */
const SLACK = 3 * 60_000;

export function due(x: Load, now: number): Job[] {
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

export async function send(job: Job, v: Vapid, now: number): Promise<'ok' | 'gone' | 'retry'> {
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

export async function handle(req: Request, env: Env, now = Date.now()): Promise<Response> {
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
