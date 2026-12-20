-- ============================================
-- Live Tracker - Supabase Schema
-- ============================================
-- Supabase ダッシュボードの SQL Editor に貼り付けて実行してください

-- ============================================
-- テーブル定義
-- ============================================

create table if not exists lives (
  id          text primary key,
  name        text not null,
  artist      text,
  venue       text,
  date_start  text,
  date_end    text,
  date        text,
  memo        text,
  icon        text,
  icon_img    text,
  color       text,
  prefecture  text,
  event_type  text,
  parent_id   text,
  open_time   text,
  start_time  text,
  day_times   text,
  created_at  timestamptz,
  updated_at  timestamptz
);

-- カラム追加（既存テーブルへのマイグレーション）
alter table lives add column if not exists event_type  text;
alter table lives add column if not exists parent_id   text;
alter table lives add column if not exists open_time   text;
alter table lives add column if not exists start_time  text;
alter table lives add column if not exists day_times   text;
-- 公式ライブ情報との紐付け用 ID（重複追加/再マッチを防ぐ）
alter table lives add column if not exists official_id text;
create index if not exists lives_official_id_idx on lives (official_id);

create table if not exists members (
  id          text primary key,
  name        text not null,
  nickname    text,
  color       text,
  avatar      text,
  created_at  timestamptz,
  updated_at  timestamptz
);

-- attendance.live_id は通常の live.id、または
-- 日付別記録の場合は "{liveId}_{dateStr}" の複合キーになります
create table if not exists attendance (
  id          text primary key,
  live_id     text not null,
  member_id   text not null,
  status      text not null check (status in ('going', 'notgoing', 'undecided', 'planned')),
  created_at  timestamptz,
  updated_at  timestamptz
);

-- ============================================
-- インデックス
-- ============================================

create index if not exists attendance_live_id_idx    on attendance (live_id);
create index if not exists attendance_member_id_idx  on attendance (member_id);

-- ============================================
-- Row Level Security (RLS)
-- RLS は有効。ポリシーは作らない（下の注記を参照）
-- ============================================

alter table lives      enable row level security;
alter table members    enable row level security;
alter table attendance enable row level security;

-- 匿名キー（公開されている）からの直接の読み書きは許可しない。
-- アプリは合言葉付きの関数（lt_fetch_all / lt_sync / lt_push_*）経由で読み書きする。
-- 関数と権限は supabase/migrations/20261220_01_*.sql と 20261220_02_*.sql を参照。
-- （以前の「allow all」ポリシーは、誰でも全データを消せる状態だったため削除した）

-- ============================================
-- Web Push 通知
-- ============================================
-- 1 行 = 1 デバイス × 1 メンバー（member_id）の購読
-- prefs の既定値 & スキーマ:
--   { "blog": true, "schedule": true, "live_prev_day": true, "live_day": true }

create table if not exists push_subscriptions (
  endpoint      text primary key,
  p256dh        text not null,
  auth          text not null,
  member_id     text not null,
  oshi_code     text,
  oshi_group    text,
  prefs         jsonb not null default '{"blog":true,"schedule":true,"live_prev_day":true,"live_day":true}'::jsonb,
  user_agent    text,
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

create index if not exists push_subscriptions_member_id_idx on push_subscriptions (member_id);
create index if not exists push_subscriptions_oshi_idx      on push_subscriptions (oshi_group, oshi_code);

alter table push_subscriptions enable row level security;
-- ポリシーは作らない。通知の購読は lt_push_* 関数経由（上の注記を参照）

