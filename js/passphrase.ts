// ============================================
// クラウド同期の合言葉（端末ごとに一度入力して保存）
// ============================================
// Supabase のテーブルは匿名キーでは直接読み書きできない。
// 合言葉を添えて RPC（lt_fetch_all / lt_sync）を呼ぶ。合言葉はアプリに埋め込まない。

const PASS_KEY = 'livetracker:sync-passphrase';
export const PASSPHRASE_REQUIRED_EVENT = 'livetracker:passphrase-required';

export function getPassphrase(): string | null {
  try {
    const v = localStorage.getItem(PASS_KEY);
    return v && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

export function setPassphrase(value: string): void {
  localStorage.setItem(PASS_KEY, value);
}

export function clearPassphrase(): void {
  localStorage.removeItem(PASS_KEY);
}

/** 合言葉が無い・違うときに投げる */
export class PassphraseError extends Error {
  constructor(public readonly kind: 'missing' | 'invalid') {
    super(kind === 'missing' ? 'passphrase missing' : 'invalid passphrase');
    this.name = 'PassphraseError';
  }
}

/** Supabase のエラーが「合言葉違い」か */
export function isInvalidPassphraseError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return !!e && (e.code === '28P01' || /invalid passphrase/i.test(String(e.message || '')));
}

/** 保存済みの合言葉を返す。無ければ入力を促すイベントを出して投げる */
export function requirePassphrase(): string {
  const p = getPassphrase();
  if (!p) {
    window.dispatchEvent(new CustomEvent(PASSPHRASE_REQUIRED_EVENT, { detail: { reason: 'missing' } }));
    throw new PassphraseError('missing');
  }
  return p;
}

/** RPC の結果が合言葉違いなら、保存値を消して入力を促す */
export function handlePassphraseFailure(err: unknown): never {
  if (isInvalidPassphraseError(err)) {
    clearPassphrase();
    window.dispatchEvent(new CustomEvent(PASSPHRASE_REQUIRED_EVENT, { detail: { reason: 'invalid' } }));
    throw new PassphraseError('invalid');
  }
  throw err;
}
