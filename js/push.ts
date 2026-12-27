// ============================================
// Web Push 通知 クライアントモジュール
// ============================================
// PushSubscription 購読 / Supabase への保存 / 設定更新 / 解除
//
// 保存先: Supabase `push_subscriptions` (endpoint = PK)
// UI からは getCurrentStatus / enable / disable / updatePrefs を呼べば OK

import { supabase } from './supabase.js';
import { savedCode } from './sakuCodes.js';

export interface PushPrefs {
  blog: boolean;
  schedule: boolean;
  live_prev_day: boolean;
  live_day: boolean;
}

export const DEFAULT_PREFS: PushPrefs = {
  blog: true,
  schedule: true,
  live_prev_day: true,
  live_day: true,
};

export interface PushStatus {
  /** Notification / Push / SW が利用できるか */
  supported: boolean;
  /** 権限状態 */
  permission: NotificationPermission | 'unsupported';
  /** 現在このブラウザで subscribe 済みか */
  subscribed: boolean;
  /** Supabase に保存されている prefs（subscribe 済み時のみ） */
  prefs: PushPrefs | null;
  /** クラウドに確かめられなかった時の理由（画面に出す文）。確かめられた時は無い */
  trouble?: string;
}

const VAPID_PUBLIC_KEY = ((import.meta.env as any).VITE_VAPID_PUBLIC_KEY as string | undefined) || '';

export function isPushSupported(): boolean {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

export function hasVapidKey(): boolean {
  return !!VAPID_PUBLIC_KEY;
}

/** base64url 文字列 → Uint8Array (PushManager.subscribe 用) */
function urlBase64ToUint8Array(base64Url: string): Uint8Array {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** ArrayBuffer → base64url */
function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---------- 待ち時間と失敗の理由 ----------

/** 返事を待つ長さ。これを過ぎたら止めて、理由と再試行を出す */
const WAIT_CLOUD = 12_000, WAIT_BROWSER = 15_000;

class PushTrouble extends Error {
  constructor(readonly reason: string, readonly detail = '') { super(detail ? `${reason}: ${detail}` : reason); }
}

/** 終わらない処理を待ち続けない */
function within<T>(work: PromiseLike<T>, ms: number, reason: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new PushTrouble(reason, `${ms / 1000}秒待ちました`)), ms); });
  return Promise.race([Promise.resolve(work), late]).finally(() => clearTimeout(timer));
}

/** クラウドの関数を呼ぶ。つながらない（時間切れ・通信・5xx）と、断られた（それ以外）を分ける */
async function call<T>(name: string, args: Record<string, unknown>): Promise<T | null> {
  if (!supabase) throw new PushTrouble('supabase-not-configured');
  const cut = new AbortController();
  let res;
  try {
    res = await within(supabase.rpc(name, args).abortSignal(cut.signal), WAIT_CLOUD, 'cloud-down');
  } catch (e) {
    cut.abort();
    throw e instanceof PushTrouble ? e : new PushTrouble('cloud-down', String((e as Error)?.message || e));
  }
  const { data, error, status } = res;
  if (!error) return data as T | null;
  console.warn(`[push] ${name} failed:`, status, error);
  // 応答しない時の本文は中継の HTML なので、番号だけを出す
  if (status >= 500) throw new PushTrouble('cloud-down', `エラー ${status}`);
  throw new PushTrouble(status ? 'cloud-refused' : 'cloud-down', [status || '', error.code || '', String(error.message || '').slice(0, 80)].filter(Boolean).join(' '));
}

/** 失敗の理由を、画面に出す文にする */
export function pushTroubleText(reason: string, detail = ''): string {
  const tail = detail ? `（${detail}）` : '';
  switch (reason) {
    case 'permission-denied': return '通知が許可されていません。端末の「設定」の「通知」から、このアプリの通知を許可してください。';
    case 'unsupported': return 'ホーム画面に追加したアプリから開いてください。';
    case 'no-vapid-key': return '通知の鍵が、アプリに入っていません。';
    case 'supabase-not-configured': return 'クラウドの設定が、アプリに入っていません。';
    case 'cloud-down': return `クラウドが応答していません。この端末の設定の問題ではありません。時間をおいて、もう一度試してください。${tail}`;
    case 'cloud-refused': return `クラウドに登録を断られました。${tail}`;
    case 'subscribe-failed': return `この端末で通知の登録ができませんでした。アプリを開き直して、もう一度試してください。${tail}`;
    default: return `通知の準備ができませんでした。アプリを開き直して、もう一度試してください。${tail}`;
  }
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) return reg;
    // iOS PWA で ready が無限待ちになるケースがあるので 3 秒で諦める
    const timeout = new Promise<null>(resolve => setTimeout(() => resolve(null), 3000));
    const ready = navigator.serviceWorker.ready as unknown as Promise<ServiceWorkerRegistration | null>;
    return (await Promise.race([ready, timeout])) as ServiceWorkerRegistration | null;
  } catch { return null; }
}

async function getSubscription(): Promise<PushSubscription | null> {
  const reg = await getRegistration();
  if (!reg) return null;
  try {
    // pushManager 未サポート (iOS Safari 16.3 以下など) でも throw するので try-catch
    if (!('pushManager' in reg)) return null;
    return await reg.pushManager.getSubscription();
  } catch { return null; }
}

/** クラウドに残っている、この端末の prefs。登録が無ければ null。確かめられなければ PushTrouble を投げる */
async function fetchPrefs(endpoint: string): Promise<PushPrefs | null> {
  // テーブルは直接読めないので、endpoint を指定する関数で自分の購読だけを読む
  const data = await call<Partial<PushPrefs>>('lt_push_get', { p_endpoint: endpoint });
  return data ? { ...DEFAULT_PREFS, ...data } : null;
}

/** 現在の購読状態を取得 */
export async function getCurrentStatus(): Promise<PushStatus> {
  if (!isPushSupported()) {
    return { supported: false, permission: 'unsupported', subscribed: false, prefs: null };
  }
  const permission = Notification.permission;
  const sub = await getSubscription();
  if (!sub) {
    return { supported: true, permission, subscribed: false, prefs: null };
  }
  try {
    // iPhone 側だけ登録が済んでいて、クラウドに無い時は「オフ」。そのままでは届かない
    const prefs = await fetchPrefs(sub.endpoint);
    return { supported: true, permission, subscribed: !!prefs, prefs };
  } catch (e) {
    const t = e instanceof PushTrouble ? e : new PushTrouble('unknown', String(e));
    return { supported: true, permission, subscribed: false, prefs: null, trouble: pushTroubleText(t.reason, t.detail) };
  }
}

export interface EnableArgs {
  memberId: string;
  oshiCode?: string | null;
  oshiGroup?: string | null;
}

export type EnableResult = { ok: true; prefs: PushPrefs } | { ok: false; reason: string; text: string };

/** 通知を有効化（権限取得 → subscribe → Supabase 保存）。必ず結果を返し、止まったままにしない */
export async function enablePush(args: EnableArgs): Promise<EnableResult> {
  try {
    return { ok: true, prefs: await enable(args) };
  } catch (e) {
    const t = e instanceof PushTrouble ? e : new PushTrouble('unknown', String((e as Error)?.message || e).slice(0, 80));
    console.warn('[push] enable failed:', t.message);
    return { ok: false, reason: t.reason, text: pushTroubleText(t.reason, t.detail) };
  }
}

async function enable(args: EnableArgs): Promise<PushPrefs> {
  if (!isPushSupported()) throw new PushTrouble('unsupported');
  if (!hasVapidKey())    throw new PushTrouble('no-vapid-key');
  if (!supabase)         throw new PushTrouble('supabase-not-configured');

  // 許可の問いは、答えるまで待つ（ここには時間切れを付けない）
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new PushTrouble('permission-denied');

  let reg = await getRegistration();
  if (!reg) {
    // 起動タイミングで SW 登録が間に合ってないケース: この場で登録を試みる
    const base = (import.meta.env as any).BASE_URL || '/';
    try {
      reg = await within(navigator.serviceWorker.register(base + 'sw.js', { scope: base }), WAIT_BROWSER, 'no-sw');
      // ready を待つ (最長 5 秒)
      await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(r, 5000))]);
    } catch (e) {
      throw e instanceof PushTrouble ? e : new PushTrouble('no-sw', String((e as Error)?.message || e).slice(0, 80));
    }
  }

  let sub: PushSubscription | null;
  try {
    sub = await within(reg.pushManager.getSubscription(), WAIT_BROWSER, 'subscribe-failed')
      ?? await within(reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
      }), WAIT_BROWSER, 'subscribe-failed');
  } catch (e) {
    throw e instanceof PushTrouble ? e : new PushTrouble('subscribe-failed', String((e as Error)?.message || e).slice(0, 80));
  }

  const rawKey = sub.getKey('p256dh');
  const rawAuth = sub.getKey('auth');
  if (!rawKey || !rawAuth) throw new PushTrouble('subscribe-failed', 'no-keys');

  await call('lt_push_upsert', {
    p_endpoint:   sub.endpoint,
    p_p256dh:     bufferToBase64Url(rawKey),
    p_auth:       bufferToBase64Url(rawAuth),
    p_member_id:  args.memberId,
    p_oshi_code:  savedCode(args.oshiCode, args.oshiGroup) ?? null,
    p_oshi_group: args.oshiGroup ?? null,
    p_prefs:      DEFAULT_PREFS,
    p_user_agent: navigator.userAgent,
  });
  return DEFAULT_PREFS;
}

/**
 * この端末がクラウドにも登録されているようにする。登録済みなら、推しメンの設定は触らない。
 * iPhone 側だけ登録が済んでいると、画面はオンでも届かないため（チケットの通知が使う）
 */
export async function ensurePush(args: EnableArgs): Promise<EnableResult> {
  const endpoint = await currentEndpoint();
  if (endpoint) {
    try {
      const prefs = await fetchPrefs(endpoint);
      if (prefs) return { ok: true, prefs };
    } catch (e) {
      const t = e instanceof PushTrouble ? e : new PushTrouble('unknown', String(e));
      return { ok: false, reason: t.reason, text: pushTroubleText(t.reason, t.detail) };
    }
  }
  return enablePush(args);
}

/** 通知を無効化（subscribe 解除 & Supabase 行削除） */
export async function disablePush(): Promise<void> {
  const sub = await getSubscription();
  if (sub) {
    try { await sub.unsubscribe(); } catch { /* noop */ }
    if (supabase) {
      await supabase.rpc('lt_push_delete', { p_endpoint: sub.endpoint });
    }
  }
}

/** 特定カテゴリの on/off を切り替える */
export async function updatePrefs(partial: Partial<PushPrefs>): Promise<PushPrefs | null> {
  const sub = await getSubscription();
  if (!sub) return null;
  try {
    const next: PushPrefs = { ...((await fetchPrefs(sub.endpoint)) || DEFAULT_PREFS), ...partial };
    await call('lt_push_update', {
      p_endpoint: sub.endpoint, p_prefs: next,
      p_member_id: null, p_oshi_code: null, p_oshi_group: null, p_set_oshi: false,
    });
    return next;
  } catch { return null; }
}

/**
 * 推しメンが変更されたときに oshi_code/oshi_group を追従させる。
 * endpoint が既に存在する場合のみ UPDATE する（購読していなければ何もしない）。
 */
export async function syncOshiToSubscription(args: {
  memberId: string;
  oshiCode?: string | null;
  oshiGroup?: string | null;
}): Promise<void> {
  if (!supabase) return;
  const sub = await getSubscription();
  if (!sub) return;
  await supabase.rpc('lt_push_update', {
    p_endpoint:   sub.endpoint,
    p_prefs:      null,
    p_member_id:  args.memberId,
    p_oshi_code:  savedCode(args.oshiCode, args.oshiGroup) ?? null,
    p_oshi_group: args.oshiGroup ?? null,
    p_set_oshi:   true,
  });
}

/** この端末の宛先。通知がオフなら null（チケットの通知が使う） */
export async function currentEndpoint(): Promise<string | null> {
  if (!isPushSupported() || Notification.permission !== 'granted') return null;
  return (await getSubscription())?.endpoint ?? null;
}

/** ためしの1通を頼む（送るのはサーバー）。頼めたら空、だめなら理由の文 */
export async function sendTestPush(): Promise<string> {
  const endpoint = await currentEndpoint();
  if (!endpoint) return 'この端末の通知がオフです。';
  try {
    await call('lt_push_test', { p_endpoint: endpoint });
    return '';
  } catch (e) {
    return e instanceof PushTrouble ? pushTroubleText(e.reason, e.detail) : '送れませんでした。';
  }
}
