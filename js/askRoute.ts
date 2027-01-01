// ============================================
// Ask Route — 「アプリに聞く」の質問を、どの読み取り方で答えるか決める
// ============================================
// 生写真の値段（js/photoAsk.ts）と、これからのライブと締切（js/liveAsk.ts）の質問は、前からの読み取り方のまま。
// ここは、それ以外の話題だとわかる言葉がある時だけ引き受ける。

import { K, findPeople, plain, type Say } from './askWords.js';
import { PRICE, isLiveQuestion } from './liveAsk.js';
import { planTopic, type PlanTopic } from './planAsk.js';
import { recordTopic, type RecordTopic } from './recordAsk.js';
import { getMembers } from './store.js';

export type Topic = 'help' | 'talk' | 'outside' | 'nogifra' | RecordTopic | PlanTopic;
export interface RouteInfo { nogifra: (text: string) => boolean; hasMember: (text: string) => boolean }

const HELP = K(/^(何|なに)(が|を|か)?(聞|きけ|出来|でき)|聞ける(事|こと|の)|^ヘルプ$|^使い方(は|を)?(教え.*)?$|このアプリ|^例$/);
/** アプリのデータに無い話。曲名や日付が一緒でも、そちらで答えない */
const OUTSIDE = K(/歌詞|天気|気温|コード譜|振り付け|(再生|視聴)回数|センターは誰|誰がセンター|歌ってる人|作詞|作曲/);
const MONEY = K(/いくら|値段|価格|相場|レート|コンプ|生写真|メルカリ|売れ|ヨリ(?=の|は|$)|チュウ|ヒキ|高い|安い/);

/** 前からの読み取り方で答える質問なら null */
export function topicOf(text: string, info: RouteInfo): Topic | null {
  const t = plain(text);
  if (HELP.test(t)) return 'help';
  if (talk(text)) return 'talk';
  if (OUTSIDE.test(t)) return 'outside';
  if (info.nogifra(text)) return 'nogifra';
  const rec = recordTopic(text);
  // 「いくら」「高い」は値段の話。「席」「聴いた」と一緒なら記録の話
  if (rec === 'seat' || rec === 'song' && !MONEY.test(t)) return rec;
  const plan = planTopic(text, info.hasMember(text));
  if (plan && (!MONEY.test(t) || K(/身長|背が|誕生日|何歳|年齢|血液型/).test(t))) return plan;
  return rec && !MONEY.test(t) ? rec : null;
}
/** 「2025年は？」「ハルカは？」「お見立て会なら？」のような、前の質問の続き。値段やライブの質問なら違う */
export function isFollow(text: string): boolean {
  const t = plain(text);
  return t.length > 0 && t.length <= 14 && !PRICE.test(t) && !isLiveQuestion(text) && (/(ハ|ナラ|ダト|デハ|ノ場合|モ)$/.test(t) || findPeople(t, getMembers()).length > 0 || /^(20\d\d年?|去年|今年|一昨年|全部|\d{1,2}月)$/.test(t));
}

/** アプリの使い方と、あいさつ。データを見ずに返す */
const TALK: [RegExp, string, string[]][] = [
  [K(/^(ありがとう?|サンキュー|助かった|すごい|了解|おけ|ok)/), 'どういたしまして。', ['何が聞ける？']],
  [K(/^(こんにちは|こんばんは|おはよう|はじめまして|やあ|ハロー|hello|hi$)/), 'こんにちは。アプリに入っていることなら答えます。', ['何が聞ける？']],
  [K(/席.*(入れ方|登録|追加|入力|記録する|入れたい|書き方)/), 'ライブの画面で公演を開き、「席番号を入れる」を押すと入れられます。', ['前回の席は？']],
  [K(/乃木フラ.*画像|カード.*画像.*(入れ|追加|足)/), 'ランキングの乃木フラで、「まとめて入れる」を押すと、自分の画像を入れられます。', ['新しいカードは？']],
  [K(/合言葉/), '上の雲のボタンを押して、「同期の合言葉」を開くと見られます。', ['何が聞ける？']],
  [K(/通知.*(設定|オン|来ない|届かない|方法|変え|やり方)|知らせ方/), 'TOPのチケットの所にある「知らせ方」で変えられます。', ['申込の締切は？']],
  [K(/機種変|バックアップ|書き出|エクスポート|データ.*(移|保存|引き継)/), '上の下向き矢印のボタンで、データを書き出せます。別の端末では、同期の合言葉を入れるとつながります。', ['何が聞ける？']],
  [K(/推し(メン)?.*(変え|設定|登録|追加|選び方)|メンバー.*追加/), 'メンバーの画面で、その人を開いて直すと選べます。', ['推しの次の予定は？']],
  [K(/ライブ.*(追加|登録|入れ方|足し方)/), 'ライブの画面の「ライブを追加」か、上の雲のボタンの公式の情報から足せます。', ['次のライブいつ？']],
];
export const talk = (text: string): Say | null => { const hit = TALK.find(([re]) => re.test(plain(text))); return hit ? { type: 'no', text: hit[1], examples: hit[2] } : null; };

export const HELP_SAY: Say = {
  type: 'say', title: '聞けること', rows: [
    { label: '生写真の値段', value: '', sub: 'コンプ、ヨリ、誰が高いか', ask: '誰が一番高い？' }, { label: 'これからのライブと締切', value: '', sub: '日にち、会場、出る人、申込', ask: '次のライブいつ？' },
    { label: '乃木フラ', value: '', sub: '強いカード、使い方、置く場所、相性、比べる', ask: 'プロデュースに強いのは？' }, { label: '参戦の記録と席', value: '', sub: '回数、会場、初めて、最後、誰が一番', ask: '今まで何回行った？' },
    { label: 'セトリと曲', value: '', sub: '公演のセトリ、曲を聴いた回数', ask: 'いちばん聴いた曲は？' }, { label: '推しメンの予定とブログ', value: '', sub: 'テレビ、ラジオ、毎週の番組', ask: '推しの次の予定は？' },
    { label: 'メンバーのこと', value: '', sub: '誕生日、年齢、身長、期、組', ask: '誕生日が近いのは？' },
  ],
};
