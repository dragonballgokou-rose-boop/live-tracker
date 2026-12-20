-- ============================================
-- 合言葉方式 第1段階: 関数を追加する（既存のアクセスはまだ止めない）
-- ============================================
-- Supabase の SQL Editor で実行する。何度実行しても同じ結果になる。
-- この段階では今のアプリはそのまま動く。新しいアプリ（RPC 版）を公開してから第2段階を流す。
--
-- 実行後、合言葉の設定は「合言葉の設定」ブロック（このファイルの末尾のコメント）を
-- SQL Editor で別に流すこと。合言葉はこのファイルにもリポジトリにも書かない。

create extension if not exists pgcrypto with schema extensions;

-- 既存テーブルに足りない列があれば足す（schema.sql と同じ）
alter table public.lives add column if not exists event_type  text;
alter table public.lives add column if not exists parent_id   text;
alter table public.lives add column if not exists open_time   text;
alter table public.lives add column if not exists start_time  text;
alter table public.lives add column if not exists day_times   text;
alter table public.lives add column if not exists official_id text;

-- ---------- 合言葉の保管場所（API からは見えないスキーマ） ----------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.app_secret (
  id         int primary key default 1 check (id = 1),
  pass_hash  text not null,
  updated_at timestamptz not null default now()
);
revoke all on private.app_secret from public, anon, authenticated;

-- 合言葉の確認。違えば例外（クライアントには 'invalid passphrase' だけが返る）
create or replace function private.check_pass(p_pass text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  h text;
begin
  select s.pass_hash into h from private.app_secret s where s.id = 1;
  if h is null or p_pass is null or length(p_pass) = 0
     or extensions.crypt(p_pass, h) <> h then
    raise exception 'invalid passphrase' using errcode = '28P01';
  end if;
end;
$$;
revoke all on function private.check_pass(text) from public, anon, authenticated;

-- ---------- 読み出し: 3 テーブルをまとめて返す ----------
create or replace function public.lt_fetch_all(p_pass text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_pass(p_pass);
  return jsonb_build_object(
    'lives',      coalesce((select jsonb_agg(to_jsonb(t)) from public.lives t),      '[]'::jsonb),
    'members',    coalesce((select jsonb_agg(to_jsonb(t)) from public.members t),    '[]'::jsonb),
    'attendance', coalesce((select jsonb_agg(to_jsonb(t)) from public.attendance t), '[]'::jsonb)
  );
end;
$$;

-- 合言葉が合っているかだけを確かめる（入力画面用）
create or replace function public.lt_check(p_pass text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_pass(p_pass);
  return true;
end;
$$;

-- ---------- 書き込み: 1 テーブル分を、端末の内容に揃える ----------
-- 今までのアプリの同期と同じ動き: p_rows を upsert し、p_rows に無い行は消す。
-- テーブル名は固定の 3 つだけ受け付ける（動的 SQL は使わない）。
-- lives.official_id はアプリが送らない列なので、送られなければ今の値を残す。
create or replace function public.lt_sync(p_pass text, p_table text, p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  keep_ids text[];
begin
  perform private.check_pass(p_pass);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows must be a JSON array';
  end if;
  select coalesce(array_agg(e->>'id'), '{}') into keep_ids from jsonb_array_elements(p_rows) e;

  if p_table = 'lives' then
    insert into public.lives as t
      (id, name, artist, venue, date_start, date_end, date, memo, icon, icon_img, color, prefecture,
       event_type, parent_id, open_time, start_time, day_times, official_id, created_at, updated_at)
    select id, name, artist, venue, date_start, date_end, date, memo, icon, icon_img, color, prefecture,
           event_type, parent_id, open_time, start_time, day_times, official_id, created_at, updated_at
      from jsonb_populate_recordset(null::public.lives, p_rows)
    on conflict (id) do update set
      name = excluded.name, artist = excluded.artist, venue = excluded.venue,
      date_start = excluded.date_start, date_end = excluded.date_end, date = excluded.date,
      memo = excluded.memo, icon = excluded.icon, icon_img = excluded.icon_img, color = excluded.color,
      prefecture = excluded.prefecture, event_type = excluded.event_type, parent_id = excluded.parent_id,
      open_time = excluded.open_time, start_time = excluded.start_time, day_times = excluded.day_times,
      official_id = coalesce(excluded.official_id, t.official_id),
      created_at = excluded.created_at, updated_at = excluded.updated_at;
    delete from public.lives where not (id = any(keep_ids));

  elsif p_table = 'members' then
    insert into public.members as t (id, name, nickname, color, avatar, created_at, updated_at)
    select id, name, nickname, color, avatar, created_at, updated_at
      from jsonb_populate_recordset(null::public.members, p_rows)
    on conflict (id) do update set
      name = excluded.name, nickname = excluded.nickname, color = excluded.color, avatar = excluded.avatar,
      created_at = excluded.created_at, updated_at = excluded.updated_at;
    delete from public.members where not (id = any(keep_ids));

  elsif p_table = 'attendance' then
    insert into public.attendance as t (id, live_id, member_id, status, created_at, updated_at)
    select id, live_id, member_id, status, created_at, updated_at
      from jsonb_populate_recordset(null::public.attendance, p_rows)
    on conflict (id) do update set
      live_id = excluded.live_id, member_id = excluded.member_id, status = excluded.status,
      created_at = excluded.created_at, updated_at = excluded.updated_at;
    delete from public.attendance where not (id = any(keep_ids));

  else
    raise exception 'unknown table';
  end if;
end;
$$;

-- ---------- 通知の購読: 端末ごとの endpoint を知っている行だけ触れる ----------
-- endpoint はブラウザが発行する推測できない URL。合言葉は不要（通知だけ使う人もいるため）。
create or replace function public.lt_push_get(p_endpoint text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select s.prefs from public.push_subscriptions s where s.endpoint = p_endpoint;
$$;

-- 登録（あれば上書き）。今までのアプリと同じく prefs も送られた値にする
create or replace function public.lt_push_upsert(
  p_endpoint text, p_p256dh text, p_auth text, p_member_id text,
  p_oshi_code text, p_oshi_group text, p_prefs jsonb, p_user_agent text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000 then
    raise exception 'invalid endpoint';
  end if;
  insert into public.push_subscriptions as s
    (endpoint, p256dh, auth, member_id, oshi_code, oshi_group, prefs, user_agent, updated_at)
  values (p_endpoint, p_p256dh, p_auth, p_member_id, p_oshi_code, p_oshi_group,
          coalesce(p_prefs, '{"blog":true,"schedule":true,"live_prev_day":true,"live_day":true}'::jsonb),
          left(p_user_agent, 500), now())
  on conflict (endpoint) do update set
    p256dh = excluded.p256dh, auth = excluded.auth, member_id = excluded.member_id,
    oshi_code = excluded.oshi_code, oshi_group = excluded.oshi_group, prefs = excluded.prefs,
    user_agent = excluded.user_agent, updated_at = now();
end;
$$;

-- 一部だけ更新（prefs / 推しメン）。null の引数は変えない
create or replace function public.lt_push_update(
  p_endpoint text, p_prefs jsonb, p_member_id text, p_oshi_code text, p_oshi_group text, p_set_oshi boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.push_subscriptions s set
    prefs      = coalesce(p_prefs, s.prefs),
    member_id  = case when p_set_oshi then p_member_id  else s.member_id  end,
    oshi_code  = case when p_set_oshi then p_oshi_code  else s.oshi_code  end,
    oshi_group = case when p_set_oshi then p_oshi_group else s.oshi_group end,
    updated_at = now()
  where s.endpoint = p_endpoint;
$$;

create or replace function public.lt_push_delete(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions s where s.endpoint = p_endpoint;
$$;

-- ---------- 実行権限: 公開関数だけ anon に渡す ----------
revoke all on function public.lt_fetch_all(text)       from public;
revoke all on function public.lt_check(text)           from public;
revoke all on function public.lt_sync(text, text, jsonb) from public;
revoke all on function public.lt_push_get(text)        from public;
revoke all on function public.lt_push_upsert(text, text, text, text, text, text, jsonb, text) from public;
revoke all on function public.lt_push_update(text, jsonb, text, text, text, boolean) from public;
revoke all on function public.lt_push_delete(text)     from public;

grant execute on function public.lt_fetch_all(text)       to anon, authenticated;
grant execute on function public.lt_check(text)           to anon, authenticated;
grant execute on function public.lt_sync(text, text, jsonb) to anon, authenticated;
grant execute on function public.lt_push_get(text)        to anon, authenticated;
grant execute on function public.lt_push_upsert(text, text, text, text, text, text, jsonb, text) to anon, authenticated;
grant execute on function public.lt_push_update(text, jsonb, text, text, text, boolean) to anon, authenticated;
grant execute on function public.lt_push_delete(text)     to anon, authenticated;

-- ============================================
-- 合言葉の設定（このファイルとは別に、SQL Editor で直接流す。合言葉はどこにも保存しない）
-- ============================================
-- insert into private.app_secret (id, pass_hash)
-- values (1, extensions.crypt('ここに合言葉', extensions.gen_salt('bf')))
-- on conflict (id) do update set pass_hash = excluded.pass_hash, updated_at = now();
