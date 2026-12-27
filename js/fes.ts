// ============================================
// fes — フェスなど合同の公演を、公式ライブ情報の同期の候補に出す
//
//   公式のライブ一覧（official-lives.json）には、グループの単独公演しか載らない。
//   - これからの物 … 公式の予定（member-calendar の group の一覧）から。会場は載っていないので空
//   - 終わった物 … セトリのあるフェス（setlists.json の fes）と、公式の予定に残っている物
//   もう登録してある物は出さない。登録してある記録には何も書かない。
// ============================================
import { addLive, getLives } from './store.js';
import { loadIndex, loadLives, planUrl, plainName, ARTIST } from './memberCalendar.js';
import { loadSetlists, fesShows, setlistsFor } from './setlists.js';
import { computeDiff, findSimilarLocalLives } from './officialLives.js';
import { extractPrefecture } from './views/lives.js';
import type { DiffResult, Live, OfficialLive } from './types.js';

/** official … 同期の候補の形。songs … セトリの曲数（無ければ、まだセトリが無い） */
export interface Fes { official: OfficialLive; songs?: number; who?: string }

const FES = /\bfes|フェス|festival|collection|コレクション|girls\s?award|vmaj|taiban|対バン|\bjam\b/i;
/** 協賛や主催の名前を外す */
const tidy = (t: string) => t.replace(/^[^「]*「|」[^」]*$/g, '').replace(/\s*supported by.*$/i, '').replace(/^.*?\bpresents\s+/i, '').trim();
const key = (s: string) => plainName(s).toLowerCase().replace(/乃木坂46|櫻坂46|[「」『』"'’!~〜～\-_:・.,&()（）]/g, '');
const onDay = (l: Live, date: string) => (l.dateStart || l.date || '').slice(0, 10) <= date && date <= (l.dateEnd || l.dateStart || l.date || '').slice(0, 10);

const prefOf = (v: string) => extractPrefecture(v) || (/TOKYO|代々木|有明|お台場|青海|武道館/.test(v) ? '東京' : /MM$/.test(v) ? '神奈川' : null);

let coming: Fes[] | null = null;
let loading: Promise<void> | null = null;

/** 読めなければ、フェスの候補が出ないだけ */
export function loadFes(): Promise<void> {
  if (coming) return Promise.resolve();
  loading ??= (async () => {
    const [index, nogi, saku] = await Promise.all([loadIndex(), loadLives('nogi'), loadLives('saku'), loadSetlists()]);
    if (nogi || saku) coming = ([['nogi', nogi], ['saku', saku]] as const).flatMap(([group, file]) => (file?.plans ?? [])
      // 一部の人だけが出る物（トークやゲームの催し）と、配信は出さない
      .filter(p => p.k === 'live' && !p.m?.length && FES.test(p.t.normalize('NFKC')) && !/リピート配信|ライブ配信/.test(p.t))
      .map(p => ({ official: {
        officialId: `fes-${p.d}`, artist: ARTIST[group]!, name: tidy(p.t), venue: null, prefecture: null, dateStart: p.d, dateEnd: p.d,
        eventType: 'live', iconImg: null, sourceUrl: planUrl(group, p), scrapedAt: index?.updatedAt ?? '',
      } as OfficialLive })));
    loading = null;
  })().catch(() => { loading = null; });
  return loading;
}

function registered(f: Fes, lives: Live[]): boolean {
  const { dateStart: date, name, artist } = f.official, a = key(name);
  return lives.some(l => {
    // ツアーは、公演の無い日も期間に入る。中の公演の方で見る
    if (l.eventType === 'tour' || !onDay(l, date)) return false;
    if (l.officialId === f.official.officialId && (l.artist || artist) === artist) return true;
    const b = key(l.name);
    if (b.length > 3 && (a.includes(b) || b.includes(a))) return true;
    return f.songs !== undefined && setlistsFor(l, date, lives).some(s => !!s.fes);
  });
}

/** まだ登録していないフェス。past は新しい順 */
export function fesCandidates(today: string, lives = getLives()): { next: Fes[]; past: Fes[] } {
  const known: Fes[] = fesShows().map(s => {
    const [, name, who] = /^(.*?)(?:（乃木坂46 (.+)）)?$/.exec(s.name)!;
    return { songs: s.count, ...(who ? { who } : {}), official: {
      officialId: `fes-${s.date}`, artist: ARTIST.nogi!, name: name!, venue: s.venue, prefecture: prefOf(s.venue), dateStart: s.date, dateEnd: s.date,
      eventType: 'live', iconImg: null, sourceUrl: s.src, scrapedAt: '',
    } as OfficialLive };
  });
  const same = (f: Fes) => known.some(k => k.official.dateStart === f.official.dateStart && k.official.artist === f.official.artist);
  const all = [...known, ...(coming ?? []).filter(f => !same(f))].filter(f => !registered(f, lives));
  const past = all.filter(f => f.official.dateStart < today).sort((a, b) => b.official.dateStart.localeCompare(a.official.dateStart));
  return { next: all.filter(f => f.official.dateStart >= today), past };
}

/** 公式の一覧との差分に、これからのフェスを「新規」として足す */
export function computeDiffWithFes(official: OfficialLive[], lives: Live[], today: string): DiffResult {
  const diff = computeDiff(official, lives);
  const more = fesCandidates(today, lives).next
    .filter(f => !official.some(o => o.artist === f.official.artist && o.dateStart <= f.official.dateStart && f.official.dateStart <= o.dateEnd && key(o.name).includes(key(f.official.name))))
    .map(f => ({ official: f.official, similar: findSimilarLocalLives(f.official, lives) }));
  return { ...diff, toAdd: [...diff.toAdd, ...more] };
}

/** 終わったフェスを登録する */
export function addFes(f: Fes): Live {
  const o = f.official;
  return addLive({
    name: o.name, artist: o.artist, venue: o.venue ?? null, prefecture: o.prefecture ?? null, dateStart: o.dateStart, dateEnd: o.dateEnd,
    eventType: 'live', iconImg: null, memo: null, officialId: o.officialId,
  });
}
