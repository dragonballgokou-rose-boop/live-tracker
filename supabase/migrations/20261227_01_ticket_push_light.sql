-- ============================================
-- チケットの通知を軽くする
-- ============================================
-- 前は1分ごとに毎回、送る関数（Edge Function）を呼んでいた。無料枠の Supabase には重いおそれがあるので、
--   ・定期実行は5分ごと
--   ・関数を呼ぶのは、知らせる時刻が来た時と、1時間に1回の動作確認だけ
--   ・「ためしに1通送る」は、頼まれたその場で呼ぶ
-- に変える。表も、残っている日時も、鍵も変えない。関数 ticket-push もそのまま使う。2回流しても同じ。

-- 送る関数を呼ぶ
create or replace function private.push_call()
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

-- p_now までの16分に、知らせる時刻が来た日時があるか。16分見るので、失敗しても3回までやり直せる。
-- だれに何を送るかは関数が決めるので、ここは広めに見る（js/ticketTimes.ts の When と同じ並び）。
-- 日時は文字のまま比べる（おかしな日付が入っていても止まらないように）
create or replace function private.push_due(p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with n as (select p_now at time zone 'Asia/Tokyo' as l),
  d as (
    select v.value ->> 'd' as d, v.value ->> 't' as t
      from public.tickets k, jsonb_each(k.dates) v
     where not k.deleted and jsonb_typeof(v.value) = 'object'
  )
  select exists (select 1 from private.push_ticket) and exists (
    select 1 from d, n
     where (d.t is not null and exists (
              select 1 from unnest(array['0 min', '10 min', '1 hour', '3 hours']::interval[]) o
               where d.d || ' ' || d.t >  to_char(n.l + o - interval '16 min', 'YYYY-MM-DD HH24:MI')
                 and d.d || ' ' || d.t <= to_char(n.l + o, 'YYYY-MM-DD HH24:MI')))
        or (to_char(n.l, 'HH24:MI') >= '20:00' and to_char(n.l, 'HH24:MI') < '20:16'
            and d.d in (to_char(n.l + interval '1 day', 'YYYY-MM-DD'), to_char(n.l + interval '3 days', 'YYYY-MM-DD')))
        or (d.t is null and to_char(n.l, 'HH24:MI') >= '09:00' and to_char(n.l, 'HH24:MI') < '09:16'
            and d.d = to_char(n.l, 'YYYY-MM-DD'))
  );
$$;

-- 5分ごとの定期実行。用がなければ何も呼ばない。毎時0分からの5分は、動いているかの確認を兼ねて必ず呼ぶ
create or replace function private.push_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if extract(minute from now()) < 5 or private.push_due(now()) or exists (select 1 from private.push_test) then
    perform private.push_call();
  end if;
end;
$$;

-- ためしの1通。頼まれたその場で送る。続けて押されても、20秒は1回だけ
create or replace function public.lt_push_test(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
begin
  if not exists (select 1 from public.push_subscriptions s where s.endpoint = p_endpoint) then
    raise exception 'unknown endpoint';
  end if;
  insert into private.push_test as x (endpoint) values (p_endpoint)
  on conflict (endpoint) do update set asked_at = now() where x.asked_at < now() - interval '20 seconds';
  get diagnostics n = row_count;
  if n > 0 then perform private.push_call(); end if;
end;
$$;

-- 動作確認が1時間に1回になるので、「動いている」と見る長さを130分にする。ほかは前と同じ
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
    'alive', coalesce((select c.last_run > now() - interval '130 minutes' from private.push_config c where c.id = 1), false)
  );
end;
$$;

revoke all on function private.push_call()                 from public, anon, authenticated;
revoke all on function private.push_due(timestamptz)       from public, anon, authenticated;
revoke all on function private.push_tick()                 from public, anon, authenticated;
revoke all on function public.lt_push_test(text)           from public;
revoke all on function public.lt_tickets_sync(text, jsonb) from public;
grant execute on function public.lt_push_test(text)           to anon, authenticated;
grant execute on function public.lt_tickets_sync(text, jsonb) to anon, authenticated;

select cron.schedule('lt-ticket-push', '*/5 * * * *', 'select private.push_tick()');
