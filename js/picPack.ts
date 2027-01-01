// カードの画像を楽に入れるための道具。Xの画面から絵の所を見つける findCut と、まとめたファイル(zip)を読む readPack。
// どちらも端末の中だけで動き、外とはやり取りしない
import type { Crop, Face } from './cardPics.js';

/** いちばん長い続き。gap までの切れ目はつながっているとみなす */
function longest(on: boolean[], gap: number): [number, number] {
  let best: [number, number] = [0, 0], from = -1, last = -1;
  const close = () => { if (from >= 0 && last + 1 - from > best[1] - best[0]) best = [from, last + 1]; };
  on.forEach((v, i) => {
    if (!v) return;
    if (from < 0 || i - last - 1 > gap) { close(); from = i; }
    last = i;
  });
  close();
  return best;
}

/**
 * 平らな背景の上にある、横長の絵（Xの投稿の動画や写真）の場所。見つからなければ undefined。
 * 背景がほとんど見えない画面（ゲームの画面など）は、切る所を決められないので探さない
 */
export function findCut(px: Uint8ClampedArray, w: number, h: number): Crop | undefined {
  const tally = new Map<number, number>();
  for (let i = 0; i < px.length; i += 4) { const k = (px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | px[i + 2] >> 4; tally.set(k, (tally.get(k) ?? 0) + 1); }
  const [key, times] = [...tally].reduce((a, b) => (b[1] > a[1] ? b : a));
  if (times < w * h * 0.3) return undefined;
  const bg = [key >> 8, key >> 4 & 15, key & 15].map(v => v * 16 + 8);
  const lit = (x: number, y: number) => { const i = (y * w + x) * 4; return Math.max(Math.abs(px[i] - bg[0]), Math.abs(px[i + 1] - bg[1]), Math.abs(px[i + 2] - bg[2])) > 26; };
  const black = (x: number, y: number) => { const i = (y * w + x) * 4; return Math.max(px[i], px[i + 1], px[i + 2]) < 26; };
  const share = (n: number, f: (i: number) => boolean) => { let c = 0; for (let i = 0; i < n; i++) if (f(i)) c++; return c / n; };

  let [top, bottom] = longest(Array.from({ length: h }, (_, y) => share(w, x => lit(x, y)) > 0.5), Math.round(h * 0.006));
  if (bottom - top < h * 0.08) return undefined;
  let [left, right] = longest(Array.from({ length: w }, (_, x) => share(bottom - top, y => lit(x, top + y)) > 0.35), Math.round(w * 0.3));   // 黒い髪や服で切れて見えても、1枚の絵とみなす
  // 動画の上下や左右に付く黒い帯を外す
  const bandY = (y: number) => share(right - left, x => black(left + x, y)) > 0.9, bandX = (x: number) => share(bottom - top, y => black(x, top + y)) > 0.97;
  /** 端から3つ以内に黒い帯があれば、その分を進める（縮めた時のにじみが帯の外に1つ残るため） */
  const skip = (at: number, step: 1 | -1, n: number, band: (i: number) => boolean) => { for (let near = 0; near < 3 && n > 0; n--) { if (band(at + near * step)) { at += (near + 1) * step; near = 0; } else near++; } return at; };
  top = skip(top, 1, bottom - top, bandY);
  bottom = skip(bottom - 1, -1, bottom - top, bandY) + 1;
  left = skip(left, 1, right - left, bandX);
  right = skip(right - 1, -1, right - left, bandX) + 1;
  const cw = right - left - 2, ch = bottom - top - 2;   // ふちのにじみを1つずつ外す
  if (cw < w * 0.55 || ch < h * 0.06 || cw / ch < 1.2 || cw / ch > 3.4) return undefined;
  return { x: (left + 1) / w, y: (top + 1) / h, w: cw / w, h: ch / h };
}

/**
 * 新カードの動画の題名の絵なら、Xが右下に重ねる音なしのマークと✕が入らない所だけを残す。写真の人、3Dの人、名前は残る。
 * 形は2つ。前の動画は横長（およそ2.27:1）で両端を切り、今の動画は 16:9 で下を切る。ほかの形はそのまま
 */
export function offMarks(c: Crop, w: number, h: number): Crop {
  const shape = (c.w * w) / (c.h * h);
  const [x, y, cw, ch] = shape >= 2.1 ? [0.225, 0.006, 0.66, 0.988] : shape >= 1.6 ? [0.03, 0.03, 0.935, 0.8] : [0, 0, 1, 1];
  return { x: c.x + c.w * x, y: c.y + c.h * y, w: c.w * cw, h: c.h * ch };
}

/** 画像の中から、横長の絵の場所を探す */
export function autoCut(img: HTMLImageElement): Crop | undefined {
  const w = 400, h = Math.round(w * img.naturalHeight / img.naturalWidth), cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, w, h);
  try { const c = findCut(g.getImageData(0, 0, w, h).data, w, h); return c && offMarks(c, img.naturalWidth, img.naturalHeight); } catch { return undefined; }
}

/** 一覧の小さい枠で、顔が真ん中（横50%・縦47%）に来る見せ方。枠は横3:縦4。画像の端より外は見せない */
export function faceFit(p: { w: number; h: number; face?: Face }): string {
  if (!p.face) return '';
  const [x, y, size] = p.face, box = 3 / 4, r = p.w / p.h;
  const seen = Math.min(1, Math.max(0.5, size * 2.5), r / box), h = 100 / seen, w = h * r / box;
  const at = (want: number, len: number) => Math.min(0, Math.max(100 - len, want)).toFixed(1);
  return `inset:auto;left:${at(50 - x * w, w)}%;top:${at(47 - y * h, h)}%;width:${w.toFixed(1)}%;height:${h.toFixed(1)}%;max-width:none;object-position:50% 50%`;
}

export interface PackItem { name: string; id: string; blob: Blob; face?: Face; }
/** faces.json の1枚分。形が違う物は使わない */
const asFace = (v: unknown): Face | undefined => (Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && n >= 0 && n <= 1) && v[2] > 0 ? v as Face : undefined);
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const MAX_FILES = 1000, MAX_SIZE = 12e6;

/** ファイルの名前からカードの番号へ。「kaki_haruka__monopoly.jpg」も「kaki_haruka/monopoly.jpg」も読む */
export const packId = (name: string): string => name.replace(/\.\w+$/, '').split(/__|\//).slice(-2).join('/').toLowerCase();

/** まとめたファイル(zip)の中の画像を取り出す。faces.json があれば、顔の位置も付ける。zip でなければ例外 */
export async function readPack(file: Blob): Promise<PackItem[]> {
  const buf = await file.arrayBuffer(), v = new DataView(buf), out: PackItem[] = [];
  let faces: Record<string, unknown> = {};
  let end = buf.byteLength - 22;
  for (const stop = Math.max(0, end - 65535); end >= stop && v.getUint32(end, true) !== 0x06054b50;) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error('zip');
  const count = v.getUint16(end + 10, true);
  if (count > MAX_FILES) throw new Error('many');
  for (let i = 0, at = v.getUint32(end + 16, true); i < count; i++) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('zip');
    const how = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true), n = v.getUint16(at + 28, true), head = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, n)), isFaces = /(^|\/)faces\.json$/i.test(name), type = isFaces ? 'application/json' : MIME[name.match(/\.(\w+)$/)?.[1].toLowerCase() ?? ''];
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (!type || /^__MACOSX\/|(^|\/)\./.test(name)) continue;
    const start = head + 30 + v.getUint16(head + 26, true) + v.getUint16(head + 28, true), body = new Blob([buf.slice(start, start + packed)], { type });
    const ok = size <= MAX_SIZE && (how === 0 || (how === 8 && typeof DecompressionStream === 'function'));
    const blob = !ok ? new Blob([]) : how === 0 ? body : new Blob([await new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()], { type });
    if (isFaces) { try { faces = Object(JSON.parse(await blob.text())); } catch { /* 読めない時は、顔の位置なしで入れる */ } continue; }
    out.push({ name, id: packId(name), blob });
  }
  const byId = new Map(Object.entries(faces).map(([name, v]) => [packId(name), asFace(v)]));
  return out.map(x => ({ ...x, face: byId.get(x.id) }));
}
