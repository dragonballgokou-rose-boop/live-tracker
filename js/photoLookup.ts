// ============================================
// Photo Lookup — データが無い時に「調べて」を頼み、結果を受け取る
// ============================================
// アプリからメルカリは読めない。頼みごとを Supabase に1行だけ残し、Mac が数分おきに見て調べる。
//   - 送るのは決まった項目だけ（枠・メンバー・コンプか1枚か・カット）。質問の文は送らない
//   - 待っている間だけ、画面が見えている時に20秒おきに見る。10分でやめ、次に聞いた時に続きを見る
//   - 受け取る側がまだ無い時（関数が無い・合言葉が無い）は off を返す。画面はメルカリへのリンクだけにする
import { supabase } from './supabase.js';
import { getPassphrase } from './passphrase.js';
import type { CutPrice, LookupTarget } from './photoAsk.js';

export type LookupState = 'waiting' | 'running' | 'done' | 'none' | 'stopped' | 'limit' | 'off';
export interface LookupResult {
  state: LookupState;
  /** 売れた値段。無ければ出品中の値段だけのこともある */
  sold?: CutPrice | null;
  listing?: CutPrice | null;
  checkedAt?: string | null;
  /** Mac が最後に頼みごとを見に来た時刻 */
  macSeenAt?: string | null;
  /** うまく読めなかった */
  failed?: boolean;
  /** 登録の無い枠や人なので、調べていない */
  skipped?: boolean;
}

const EVERY = 20_000, LIMIT = 10 * 60_000, AWAKE = 15 * 60_000;
export const macAsleep = (r: LookupResult, now = Date.now()) => !r.macSeenAt || now - Date.parse(r.macSeenAt) > AWAKE;

async function call(t: LookupTarget): Promise<LookupResult> {
  const pass = getPassphrase();
  if (!supabase || !pass) return { state: 'off' };
  // 同じ頼みごとは1つにまとまる（6時間以内に調べてあれば、その結果が返る）
  const { data, error } = await supabase.rpc('lt_photo_ask', { p_pass: pass, p_series: t.seriesId, p_member: t.member, p_what: t.what, p_cuts: t.cuts });
  if (error || !data) return { state: 'off' };
  return data as LookupResult;
}

/** 頼んで、結果が出るまで cb に知らせる。返る関数でやめる */
export function lookup(t: LookupTarget, cb: (r: LookupResult) => void): () => void {
  const until = Date.now() + LIMIT;
  let timer = 0, over = false;
  const step = async () => {
    if (over) return;
    if (document.visibilityState === 'visible') {
      const r = await call(t).catch((): LookupResult => ({ state: 'off' }));
      if (over) return;
      cb(r);
      if (r.state !== 'waiting' && r.state !== 'running') return;
    }
    if (Date.now() < until) timer = window.setTimeout(step, EVERY);
  };
  void step();
  return () => { over = true; clearTimeout(timer); };
}
