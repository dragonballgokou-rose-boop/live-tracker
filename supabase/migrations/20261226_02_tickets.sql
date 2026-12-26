-- ============================================
-- チケットの締切: 日時の共有と、時刻どおりの通知
-- ============================================
-- Supabase の SQL Editor で実行する。何度実行しても同じ結果になる。
-- 今ある表と関数は変えない（追加だけ）。席番号の設定（seats）の前でも後でもよい。
-- 前提: 20261220_01_passphrase_functions.sql（private.check_pass と push_subscriptions）を実行してあること。
-- このあと Edge Function「ticket-push」を作り、鍵を渡すまで、通知は届かない。鍵はこのファイルに書かない。

-- 合言葉の仕組みが無い所に、まちがって流した時は、何も作らずに止まる
do $$
begin
  if to_regprocedure('private.check_pass(text)') is null or to_regclass('public.push_subscriptions') is null then
    raise exception '合言葉の関数が見つかりません。live-tracker の Supabase プロジェクトを開いているか確かめてください。';
  end if;
end;
$$;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- ---------- 日時の表 ----------
create table if not exists public.tickets (
  id         text primary key,
  live_id    text not null,
  kind       text not null check (kind in ('lottery', 'sale', 'resale')),
  name       text not null default '',
  dates      jsonb not null default '{}'::jsonb,
  marks      jsonb not null default '{}'::jsonb,
  deleted    boolean not null default false,
  updated_at timestamptz not null
);
-- 匿名キーでは直接読み書きできない。下の関数だけが触れる
alter table public.tickets enable row level security;
revoke all on public.tickets from public, anon, authenticated;

-- ---------- 通知を送るための表（API からは見えない） ----------
create table if not exists private.push_config (
  id            int primary key default 1 check (id = 1),
  token         text not null,              -- 自分の定期実行だけが関数を動かせるようにする合図
  function_url  text,
  api_key       text,
  vapid_public  text,
  vapid_private text,
  vapid_subject text,
  app_url       text,
  last_run      timestamptz                 -- 送る仕組みが最後に動いた時刻
);
insert into private.push_config (id, token)
values (1, encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;

-- チケットの通知を受ける端末と、その知らせ方。合言葉を入れた端末だけが入れられる
create table if not exists private.push_ticket (
  endpoint   text primary key references public.push_subscriptions (endpoint) on delete cascade,
  ticket     jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists private.push_sent (
  endpoint   text not null,
  what       text not null,
  claimed_at timestamptz not null default now(),
  done_at    timestamptz,
  primary key (endpoint, what)
);
create table if not exists private.push_test (
  endpoint text primary key,
  asked_at timestamptz not null default now()
);
revoke all on private.push_config, private.push_ticket, private.push_sent, private.push_test from public, anon, authenticated;

-- ---------- アプリが使う関数 ----------
-- 送られた行を合わせて、全部の行を返す。日時などは後から直した方、申込や当落の印は人ごとに新しい方を残す。
-- alive は、送る仕組みが最近動いているか（止まっていればアプリが画面で知らせる）
create or replace function public.lt_tickets_sync(p_pass text, p_rows jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_pass(p_pass);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows must be a JSON array';
  end if;
  insert into public.tickets as t (id, live_id, kind, name, dates, marks, deleted, updated_at)
  select r.id, r.live_id, r.kind, left(coalesce(r.name, ''), 200), coalesce(r.dates, '{}'::jsonb), coalesce(r.marks, '{}'::jsonb),
         coalesce(r.deleted, false), least(r.updated_at, now())
    from jsonb_populate_recordset(null::public.tickets, p_rows) r
  on conflict (id) do update set
    live_id    = case when excluded.updated_at > t.updated_at then excluded.live_id else t.live_id end,
    kind       = case when excluded.updated_at > t.updated_at then excluded.kind    else t.kind    end,
    name       = case when excluded.updated_at > t.updated_at then excluded.name    else t.name    end,
    dates      = case when excluded.updated_at > t.updated_at then excluded.dates   else t.dates   end,
    deleted    = case when excluded.updated_at > t.updated_at then excluded.deleted else t.deleted end,
    marks      = (
      select coalesce(jsonb_object_agg(k.key, case
               when t.marks -> k.key is null then excluded.marks -> k.key
               when excluded.marks -> k.key is null then t.marks -> k.key
               when (excluded.marks -> k.key ->> 'at') > (t.marks -> k.key ->> 'at') then excluded.marks -> k.key
               else t.marks -> k.key end), '{}'::jsonb)
        from (select jsonb_object_keys(t.marks) union select jsonb_object_keys(excluded.marks)) as k(key)),
    updated_at = greatest(t.updated_at, excluded.updated_at);
  return jsonb_build_object(
    'rows',  coalesce((select jsonb_agg(to_jsonb(t)) from public.tickets t), '[]'::jsonb),
    'alive', coalesce((select c.last_run > now() - interval '10 minutes' from private.push_config c where c.id = 1), false)
  );
end;
$$;

-- この端末にチケットの通知を送るか（null ならやめる）。日時の中身が届くので、合言葉が要る
create or replace function public.lt_push_ticket(p_pass text, p_endpoint text, p_ticket jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_pass(p_pass);
  if p_ticket is null or jsonb_typeof(p_ticket) <> 'object' then
    delete from private.push_ticket where endpoint = p_endpoint;
    return;
  end if;
  insert into private.push_ticket (endpoint, ticket) values (p_endpoint, p_ticket)
  on conflict (endpoint) do update set ticket = excluded.ticket, updated_at = now();
end;
$$;

-- ためしの1通。その端末の endpoint を知っている人だけが、自分の端末に送れる
create or replace function public.lt_push_test(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.push_subscriptions s where s.endpoint = p_endpoint) then
    raise exception 'unknown endpoint';
  end if;
  insert into private.push_test (endpoint) values (p_endpoint)
  on conflict (endpoint) do update set asked_at = now();
end;
$$;

-- ---------- 送る側（Edge Function）だけが使う関数 ----------
-- 合図が合えば、送るのに要る物をまとめて返し、動いた時刻を残す
create or replace function public.lt_ticket_push_load(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.push_config;
begin
  select * into c from private.push_config where id = 1;
  if c.token is null or p_token is distinct from c.token then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if c.vapid_private is null then
    raise exception 'keys are not set';
  end if;
  return jsonb_build_object(
    'vapid',   jsonb_build_object('publicKey', c.vapid_public, 'privateKey', c.vapid_private, 'subject', c.vapid_subject),
    'app',     c.app_url,
    'tickets', coalesce((select jsonb_agg(to_jsonb(t)) from public.tickets t where not t.deleted), '[]'::jsonb),
    'lives',   coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'artist', l.artist, 'tour', l.event_type = 'tour'))
                           from public.lives l where l.id in (select t.live_id from public.tickets t where not t.deleted)), '[]'::jsonb),
    'subs',    coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
                                  'ticket', p.ticket, 'updated_at', p.updated_at, 'test', x.asked_at is not null))
                           from public.push_subscriptions s
                           left join private.push_ticket p on p.endpoint = s.endpoint
                           left join private.push_test x on x.endpoint = s.endpoint
                          where p.endpoint is not null or x.endpoint is not null), '[]'::jsonb),
    'done',    coalesce((select jsonb_agg(jsonb_build_array(d.endpoint, d.what)) from private.push_sent d where d.done_at is not null), '[]'::jsonb)
  );
end;
$$;

-- 送る前に取る。同じ通知を2回送らない。途中で倒れた物は2分後に取り直せる
create or replace function public.lt_ticket_push_claim(p_endpoint text, p_what text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
begin
  insert into private.push_sent as d (endpoint, what) values (p_endpoint, p_what)
  on conflict (endpoint, what) do update set claimed_at = now()
    where d.done_at is null and d.claimed_at < now() - interval '2 minutes';
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- 結果を残す。ok = 送れた / gone = もう無い端末 / それ以外 = 次の回でやり直す
create or replace function public.lt_ticket_push_result(p_endpoint text, p_what text, p_result text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_what = 'test' then delete from private.push_test where endpoint = p_endpoint; end if;
  if p_result = 'gone' then
    delete from public.push_subscriptions where endpoint = p_endpoint;
    delete from private.push_sent where endpoint = p_endpoint;
  elsif p_what = 'test' or p_result <> 'ok' then
    delete from private.push_sent where endpoint = p_endpoint and what = p_what;
  else
    update private.push_sent set done_at = now() where endpoint = p_endpoint and what = p_what;
  end if;
end;
$$;

-- 1回が無事に終わった印。これが無い間、アプリは「届かない」と出す
create or replace function public.lt_ticket_push_alive()
returns void
language sql
security definer
set search_path = ''
as $$
  update private.push_config set last_run = now() where id = 1;
  delete from private.push_sent where claimed_at < now() - interval '30 days';
$$;

-- 鍵と行き先を入れる（GitHub の「チケット通知の鍵を渡す」が1回だけ使う）
create or replace function public.lt_push_setup(
  p_public text, p_private text, p_subject text, p_function_url text, p_api_key text, p_app_url text)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.push_config set
    vapid_public = p_public, vapid_private = p_private, vapid_subject = p_subject,
    function_url = p_function_url, api_key = p_api_key, app_url = p_app_url
  where id = 1;
$$;

-- ---------- 1分ごとに送る側を呼ぶ ----------
create or replace function private.push_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.push_config;
begin
  select * into c from private.push_config where id = 1;
  if c.function_url is null or c.vapid_private is null then return; end if;
  perform net.http_post(
    url := c.function_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', c.api_key, 'x-lt-token', c.token)
      || case when c.api_key like 'eyJ%' then jsonb_build_object('Authorization', 'Bearer ' || c.api_key) else '{}'::jsonb end,
    timeout_milliseconds := 30000
  );
end;
$$;

-- ---------- 実行権限 ----------
revoke all on function public.lt_tickets_sync(text, jsonb)                          from public;
revoke all on function public.lt_push_ticket(text, text, jsonb)                     from public;
revoke all on function public.lt_push_test(text)                                    from public;
revoke all on function public.lt_ticket_push_load(text)                             from public, anon, authenticated;
revoke all on function public.lt_ticket_push_claim(text, text)                      from public, anon, authenticated;
revoke all on function public.lt_ticket_push_result(text, text, text)               from public, anon, authenticated;
revoke all on function public.lt_ticket_push_alive()                                from public, anon, authenticated;
revoke all on function public.lt_push_setup(text, text, text, text, text, text)     from public, anon, authenticated;
revoke all on function private.push_tick()                                          from public, anon, authenticated;
grant execute on function public.lt_tickets_sync(text, jsonb)                       to anon, authenticated;
grant execute on function public.lt_push_ticket(text, text, jsonb)                  to anon, authenticated;
grant execute on function public.lt_push_test(text)                                 to anon, authenticated;
grant execute on function public.lt_ticket_push_load(text)                          to service_role;
grant execute on function public.lt_ticket_push_claim(text, text)                   to service_role;
grant execute on function public.lt_ticket_push_result(text, text, text)            to service_role;
grant execute on function public.lt_ticket_push_alive()                             to service_role;
grant execute on function public.lt_push_setup(text, text, text, text, text, text)  to service_role;

-- 同じ名前なら上書きされるので、2回流しても1つのまま
select cron.schedule('lt-ticket-push', '* * * * *', 'select private.push_tick()');
-- 毎分の実行の記録がたまり続けないように、この仕事の分だけ7日で消す
select cron.schedule('lt-ticket-push-tidy', '17 19 * * *', $$
  delete from cron.job_run_details d using cron.job j
   where j.jobid = d.jobid and j.jobname like 'lt-ticket-push%' and d.end_time < now() - interval '7 days'
$$);
