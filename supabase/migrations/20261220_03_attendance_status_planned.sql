-- ============================================
-- 出欠の状態に「参戦予定 (planned)」を許可する
-- ============================================
-- アプリの出欠ボタンは △ = 'planned' を書くが、attendance の check 制約が
-- 'going' / 'notgoing' / 'undecided' しか許可しておらず、'planned' の行が 1 件でもあると
-- 出欠の同期（lt_sync）全体が 23514 で失敗していた。
-- lt_sync は 1 回の関数呼び出しで行われるので、失敗時は何も書き換わっていない（データは消えていない）。
--
-- Supabase の SQL Editor で 1 回実行する。何度実行しても同じ結果になる。

do $$
declare
  c record;
begin
  -- status に掛かっている既存の check 制約を外す（名前が環境によって違っても外せるように）
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.attendance'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.attendance drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.attendance
  add constraint attendance_status_check
  check (status in ('going', 'notgoing', 'undecided', 'planned'));

-- 確認用: 制約の中身
select conname, pg_get_constraintdef(oid) as def
  from pg_constraint
 where conrelid = 'public.attendance'::regclass and contype = 'c';
