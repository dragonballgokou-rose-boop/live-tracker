-- ============================================
-- 席番号（公演の日ごと・人ごと）を、合言葉を知っている人どうしで共有する
-- ============================================
-- Supabase の SQL Editor で実行する。何度実行しても同じ結果になる。
-- 今ある表と関数は変えない（追加だけ）。流すまでは、アプリは席を端末の中だけに残す。
-- 前提: 20261220_01_passphrase_functions.sql（private.check_pass）を実行してあること。

create table if not exists public.seats (
  id         text primary key,
  live_id    text not null,
  date       date not null,
  member_id  text not null,
  seat       jsonb,
  deleted    boolean not null default false,
  updated_at timestamptz not null
);
-- 匿名キーでは直接読み書きできない。下の関数だけが触れる
alter table public.seats enable row level security;
revoke all on public.seats from public, anon, authenticated;

-- 送られた行のうち、クラウドより新しい物だけを書き、全部の行を返す。
-- 消した記録は deleted = true で残る（古い端末が戻さないように）。
create or replace function public.lt_seats_sync(p_pass text, p_rows jsonb default '[]'::jsonb)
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
  insert into public.seats as t (id, live_id, date, member_id, seat, deleted, updated_at)
  select id, live_id, date, member_id, seat, coalesce(deleted, false), least(updated_at, now())
    from jsonb_populate_recordset(null::public.seats, p_rows)
  on conflict (id) do update set
    seat = excluded.seat, deleted = excluded.deleted, updated_at = excluded.updated_at
    where excluded.updated_at > t.updated_at;
  return coalesce((select jsonb_agg(to_jsonb(t)) from public.seats t), '[]'::jsonb);
end;
$$;
revoke all on function public.lt_seats_sync(text, jsonb) from public;
grant execute on function public.lt_seats_sync(text, jsonb) to anon, authenticated;
