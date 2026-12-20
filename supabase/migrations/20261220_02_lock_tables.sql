-- ============================================
-- 合言葉方式 第2段階: 匿名キーからの直接の読み書きを止める
-- ============================================
-- 必ず次の 3 つが済んでから実行する:
--   1. 第1段階（20261220_01_passphrase_functions.sql）と合言葉の設定
--   2. 新しいアプリ（RPC 版）が GitHub Pages に公開され、合言葉を入れて同期できることを確認
--   3. GitHub の Secrets に SUPABASE_SERVICE_KEY を登録（通知リマインダー用）
--
-- 戻すとき（緊急時のみ）は末尾の「元に戻す」を流す。

drop policy if exists "allow all for lives"              on public.lives;
drop policy if exists "allow all for members"            on public.members;
drop policy if exists "allow all for attendance"         on public.attendance;
drop policy if exists "allow all for push_subscriptions" on public.push_subscriptions;

alter table public.lives              enable row level security;
alter table public.members            enable row level security;
alter table public.attendance         enable row level security;
alter table public.push_subscriptions enable row level security;

-- ポリシーが無く RLS が有効 = anon / authenticated は 1 行も読めず書けない。
-- 念のためテーブル権限も外す（service_role と関数経由のアクセスだけが残る）。
revoke all on table public.lives, public.members, public.attendance, public.push_subscriptions
  from anon, authenticated;

-- 確認用: 4 テーブルのポリシーが 0 件、anon の権限が無いこと
select c.relname,
       c.relrowsecurity as rls_on,
       (select count(*) from pg_policy p where p.polrelid = c.oid) as policies,
       has_table_privilege('anon', c.oid, 'SELECT') as anon_select,
       has_table_privilege('anon', c.oid, 'DELETE') as anon_delete
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('lives', 'members', 'attendance', 'push_subscriptions')
 order by 1;

-- ============================================
-- 元に戻す（緊急時のみ。今までの「誰でも読み書きできる」状態に戻る）
-- ============================================
-- grant select, insert, update, delete on public.lives, public.members, public.attendance, public.push_subscriptions to anon, authenticated;
-- create policy "allow all for lives"              on public.lives              for all using (true) with check (true);
-- create policy "allow all for members"            on public.members            for all using (true) with check (true);
-- create policy "allow all for attendance"         on public.attendance         for all using (true) with check (true);
-- create policy "allow all for push_subscriptions" on public.push_subscriptions for all using (true) with check (true);
