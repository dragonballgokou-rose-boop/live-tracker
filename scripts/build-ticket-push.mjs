#!/usr/bin/env node
// Edge Function「ticket-push」に貼る1つのファイルを作る。
// 通知の時刻と文面は、アプリと同じ js/ticketTimes.ts を使う（画面の予告と、届く通知がずれないように）。
//   node scripts/build-ticket-push.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs';
const at = p => new URL(`../${p}`, import.meta.url);
const plain = p => readFileSync(at(p), 'utf8').replace(/^export /gm, '');
const out = `// 自動で作ったファイル（scripts/build-ticket-push.mjs）。直す時は js/ticketTimes.ts と send.ts を直して作り直す

${plain('js/ticketTimes.ts')}
${plain('supabase/functions/ticket-push/send.ts')}
Deno.serve(req => handle(req, name => Deno.env.get(name)));
`;
const file = at('supabase/functions/ticket-push/index.ts');
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== out) { console.error('index.ts が古いままです。node scripts/build-ticket-push.mjs を実行してください'); process.exit(1); }
} else writeFileSync(file, out);
