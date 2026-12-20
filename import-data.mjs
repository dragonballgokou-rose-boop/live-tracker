import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';

// 一度きりのデータ取り込み用。テーブルは匿名キーでは書けないので service_role キーを使う。
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_KEY=... node import-data.mjs
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('SUPABASE_URL と SUPABASE_SERVICE_KEY を環境変数で指定してください');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

const data = JSON.parse(readFileSync('/home/user/live-tracker/import-data.json', 'utf8'));

// lives テーブル用に変換
const lives = data.lives.map(live => ({
  id:          live.id,
  name:        live.name || '',
  artist:      live.artist      || null,
  venue:       live.venue       || null,
  date_start:  live.dateStart   || null,
  date_end:    live.dateEnd     || null,
  date:        live.date        || null,
  memo:        live.memo        || null,
  icon:        live.icon        || null,
  icon_img:    live.iconImg     || null,
  color:       live.color       || null,
  prefecture:  live.prefecture  || null,
  created_at:  live.createdAt   || null,
  updated_at:  live.updatedAt   || null,
}));

// members テーブル用に変換
const members = data.members.map(member => ({
  id:         member.id,
  name:       member.name || '',
  nickname:   member.nickname  || null,
  color:      member.color     || null,
  avatar:     member.avatar    || null,
  created_at: member.createdAt || null,
  updated_at: member.updatedAt || null,
}));

// attendance テーブル用に変換（not_going → notgoing）
const attendance = data.attendance.map(att => ({
  id:         att.id,
  live_id:    att.liveId,
  member_id:  att.memberId,
  status:     att.status === 'not_going' ? 'notgoing' : att.status,
  created_at: att.createdAt || null,
  updated_at: att.updatedAt || null,
}));

async function importAll() {
  console.log(`Lives: ${lives.length}件`);
  console.log(`Members: ${members.length}件`);
  console.log(`Attendance: ${attendance.length}件`);

  // Lives を upsert
  console.log('\n--- Lives をインポート中 ---');
  const { error: livesErr } = await supabase.from('lives').upsert(lives, { onConflict: 'id' });
  if (livesErr) { console.error('Lives エラー:', livesErr.message); process.exit(1); }
  console.log('✓ Lives 完了');

  // Members を upsert
  console.log('--- Members をインポート中 ---');
  const { error: membersErr } = await supabase.from('members').upsert(members, { onConflict: 'id' });
  if (membersErr) { console.error('Members エラー:', membersErr.message); process.exit(1); }
  console.log('✓ Members 完了');

  // Attendance を upsert（チャンクで送る）
  console.log('--- Attendance をインポート中 ---');
  const CHUNK = 50;
  for (let i = 0; i < attendance.length; i += CHUNK) {
    const chunk = attendance.slice(i, i + CHUNK);
    const { error: attErr } = await supabase.from('attendance').upsert(chunk, { onConflict: 'id' });
    if (attErr) { console.error(`Attendance エラー (chunk ${i}):`, attErr.message); process.exit(1); }
    process.stdout.write(`  ${Math.min(i + CHUNK, attendance.length)}/${attendance.length}\r`);
  }
  console.log('\n✓ Attendance 完了');

  console.log('\n✅ インポート完了！');
}

importAll().catch(e => { console.error(e); process.exit(1); });
