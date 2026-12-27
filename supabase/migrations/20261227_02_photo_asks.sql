-- ============================================
-- 生写真の値段の「調べて」
-- ============================================
-- アプリが頼みごとを1行残し、Mac が5分おきに取りに来て、結果を同じ行に書く。
--   ・Supabase の中の定期実行（cron）は使わない。だれも聞かなければ、Mac の5分おきの1回だけ
--   ・残せるのは決まった項目だけ。質問の文は入らない
--   ・同じ頼みごとは1行にまとまり、6時間以内に調べてあれば前の結果を返す
--   ・1日20件まで。うまく読めない時は3回でやめる。メルカリに断られたら、その日は止まる
-- 表は直接は読み書きできない。合言葉を添えた関数だけ。2回流しても同じ。

create table if not exists public.photo_asks (
  id        bigint generated always as identity primary key,
  key       text not null unique,
  series_id text not null,
  member    text not null,
  what      text not null check (what in ('comp', 'single', 'pair')),
  cuts      text[] not null default '{}',
  state     text not null default 'waiting' check (state in ('waiting', 'running', 'done', 'none')),
  asked_at  timestamptz not null default now(),
  taken_at  timestamptz,
  done_at   timestamptz,
  tries     int not null default 0,
  result    jsonb
);
create index if not exists photo_asks_open on public.photo_asks (asked_at) where state in ('waiting', 'running');
alter table public.photo_asks enable row level security;
revoke all on public.photo_asks from anon, authenticated;

create table if not exists private.photo_ask_mac (
  id            int primary key default 1 check (id = 1),
  seen_at       timestamptz,
  stopped_until timestamptz
);
insert into private.photo_ask_mac (id) values (1) on conflict do nothing;

-- 頼む、または結果を見る（アプリ）
create or replace function public.lt_photo_ask(p_pass text, p_series text, p_member text, p_what text, p_cuts text[] default '{}')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  r public.photo_asks;
  m private.photo_ask_mac;
  cuts text[] := (select coalesce(array_agg(distinct c order by c), '{}') from unnest(coalesce(p_cuts, '{}')) c);
  today timestamptz := date_trunc('day', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
begin
  perform private.check_pass(p_pass);
  if p_series !~ '^[a-z0-9-]{3,80}$' or p_member !~ '^[^[:cntrl:]<>]{2,20}$' or p_what not in ('comp', 'single', 'pair')
     or not cuts <@ array['yori', 'chu', 'hiki'] or cardinality(cuts) <> (case p_what when 'comp' then 0 when 'single' then 1 else 2 end) then
    raise exception 'bad request';
  end if;
  k := concat_ws('|', p_series, p_member, p_what, array_to_string(cuts, '+'));
  select * into m from private.photo_ask_mac where id = 1;
  select * into r from public.photo_asks a where a.key = k;
  -- 新しく頼む: 初めてか、前の結果が6時間より古い時（うまく読めなかった時は10分）
  if r.id is null or (r.state in ('done', 'none') and r.done_at < now() - case when r.result ? 'failed' then interval '10 minutes' else interval '6 hours' end) then
    if m.stopped_until > now() then return jsonb_build_object('state', 'stopped'); end if;
    if (select count(*) from public.photo_asks a where a.asked_at >= today) >= 20 then return jsonb_build_object('state', 'limit'); end if;
    insert into public.photo_asks as a (key, series_id, member, what, cuts) values (k, p_series, p_member, p_what, cuts)
    on conflict (key) do update set state = 'waiting', asked_at = now(), taken_at = null, done_at = null, tries = 0, result = null
    returning * into r;
    delete from public.photo_asks a where a.asked_at < now() - interval '30 days';
  elsif r.state in ('waiting', 'running') and m.stopped_until > now() then
    return jsonb_build_object('state', 'stopped');
  end if;
  return coalesce(r.result, '{}'::jsonb) || jsonb_build_object('state', r.state, 'checkedAt', r.done_at, 'macSeenAt', m.seen_at);
end;
$$;

-- つながるか確かめる（Mac に入れる時だけ）
create or replace function public.lt_photo_ask_ping(p_pass text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_pass(p_pass);
end;
$$;

-- 頼みごとを取りに来る（Mac）。1回に3件まで。途中で終わった物は15分たったらもう一度
create or replace function public.lt_photo_ask_take(p_pass text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m private.photo_ask_mac;
  out jsonb;
begin
  perform private.check_pass(p_pass);
  update private.photo_ask_mac set seen_at = now() where id = 1 returning * into m;
  if m.stopped_until > now() then return '[]'::jsonb; end if;
  update public.photo_asks a set state = 'none', done_at = now(), result = '{"failed": true}'
   where a.state = 'running' and a.tries >= 3 and a.taken_at < now() - interval '15 minutes';
  with t as (
    update public.photo_asks a set state = 'running', taken_at = now(), tries = a.tries + 1
     where a.id in (select b.id from public.photo_asks b
                     where b.state = 'waiting' or (b.state = 'running' and b.taken_at < now() - interval '15 minutes')
                     order by b.asked_at limit 3 for update skip locked)
    returning a.id, a.series_id, a.member, a.what, a.cuts)
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) into out from t;
  return out;
end;
$$;

-- 結果を書く（Mac）。stopped は、断られたので日付が変わるまで止める
create or replace function public.lt_photo_ask_done(p_pass text, p_id bigint, p_state text, p_result jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_pass(p_pass);
  if p_state = 'stopped' then
    update private.photo_ask_mac set stopped_until = (date_trunc('day', now() at time zone 'Asia/Tokyo') + interval '1 day') at time zone 'Asia/Tokyo' where id = 1;
    update public.photo_asks set state = 'waiting', taken_at = null where state = 'running';
  elsif p_state in ('done', 'none') and coalesce(pg_column_size(p_result), 0) < 4000 then
    update public.photo_asks set state = p_state, done_at = now(), result = p_result where id = p_id and state = 'running';
  else
    raise exception 'bad result';
  end if;
end;
$$;

revoke all on function public.lt_photo_ask(text, text, text, text, text[])     from public;
revoke all on function public.lt_photo_ask_ping(text)                          from public;
revoke all on function public.lt_photo_ask_take(text)                          from public;
revoke all on function public.lt_photo_ask_done(text, bigint, text, jsonb)     from public;
grant execute on function public.lt_photo_ask(text, text, text, text, text[])  to anon, authenticated;
grant execute on function public.lt_photo_ask_ping(text)                       to anon, authenticated;
grant execute on function public.lt_photo_ask_take(text)                       to anon, authenticated;
grant execute on function public.lt_photo_ask_done(text, bigint, text, jsonb)  to anon, authenticated;
