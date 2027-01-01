// 乃木フラのカードに、自分で選んだ画像を付ける。画像はこの端末の IndexedDB だけに置く。
// 同期(Supabase)・書き出し・シェア画像のどれからも読まない。ここから外へ送る処理は無い
const DB = 'nogifra-card-pics', STORE = 'pics', CROP_KEY = 'nogifra-pic-crop';
const LONG = 900;

/** 顔の中心 x, y（画像の幅・高さに対する割合）と、顔の幅（画像の高さに対する割合） */
export type Face = [number, number, number];
export interface Pic { url: string; blob: Blob; w: number; h: number; face?: Face; }
/** 切り取る所。元の画像に対する割合 */
export interface Crop { x: number; y: number; w: number; h: number; }
interface Saved { id: string; type: string; data: ArrayBuffer; w: number; h: number; face?: Face; }

const pics = new Map<string, Pic>();
/** 選んだ元の画像。アプリを開いている間だけ持ち、切り取り直しに使う */
const sources = new Map<string, Blob>();
let loaded: Promise<void> | null = null;

const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, ng) => { r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
function open(): Promise<IDBDatabase> {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
  return ask(r);
}
async function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    const t = db.transaction(STORE, mode), done = new Promise<void>((ok, ng) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => ng(t.error); });
    const [value] = await Promise.all([ask(run(t.objectStore(STORE))), done]);
    return value;
  } finally { db.close(); }
}
function put(s: Saved): void {
  const old = pics.get(s.id);
  if (old) URL.revokeObjectURL(old.url);
  const blob = new Blob([s.data], { type: s.type });
  pics.set(s.id, { url: URL.createObjectURL(blob), blob, w: s.w, h: s.h, face: s.face });
}

/** 端末にある画像を読む。読めない時は、画像なしで進む */
export function loadPics(): Promise<void> {
  return loaded ??= store<Saved[]>('readonly', s => s.getAll()).then(all => all.forEach(put)).catch(() => { /* 保存場所が使えない端末 */ });
}
export const picOf = (id: string): Pic | undefined => pics.get(id);
export const picCount = (): number => pics.size;

/** iPhoneの画面をそのまま撮った形（縦長）か。カードだけの画像はこれより短い */
export const isScreen = (w: number, h: number): boolean => h / w > 1.9;
const shape = (w: number, h: number) => (h / w).toFixed(2);
const crops = (): Record<string, Crop> => { try { return JSON.parse(localStorage.getItem(CROP_KEY) ?? '{}'); } catch { return {}; } };
/** 同じ形のスクショを、前にどこで切り取ったか */
export const lastCrop = (w: number, h: number, from = ''): Crop | undefined => crops()[from + shape(w, h)];
export function keepCrop(w: number, h: number, c: Crop, from = ''): void { try { localStorage.setItem(CROP_KEY, JSON.stringify({ ...crops(), [from + shape(w, h)]: c })); } catch { /* 覚えないだけ */ } }

export function readImage(blob: Blob): Promise<HTMLImageElement> {
  const img = new Image(), url = URL.createObjectURL(blob);
  return new Promise((ok, ng) => { img.onload = () => ok(img); img.onerror = () => { URL.revokeObjectURL(url); ng(new Error('image')); }; img.src = url; });
}
export const setSource = (id: string, blob: Blob): void => { sources.set(id, blob); };
/** 切り取り直す時の元。さっき選んだ画像があればそれ、無ければ入っている画像 */
export const sourceOf = (id: string): Blob | undefined => sources.get(id) ?? pics.get(id)?.blob;

/** 切り取って小さくし、端末に入れる。端末に残せたら true（残せない時は、閉じるまで見える）。face を渡さなければ、前の画像の顔の位置は消える */
export async function savePic(id: string, img: HTMLImageElement, c: Crop = { x: 0, y: 0, w: 1, h: 1 }, face?: Face): Promise<boolean> {
  const sw = c.w * img.naturalWidth, sh = c.h * img.naturalHeight, k = Math.min(1, LONG / Math.max(sw, sh));
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(sw * k)); cv.height = Math.max(1, Math.round(sh * k));
  cv.getContext('2d')!.drawImage(img, c.x * img.naturalWidth, c.y * img.naturalHeight, sw, sh, 0, 0, cv.width, cv.height);
  const blob = await new Promise<Blob | null>(ok => cv.toBlob(ok, 'image/jpeg', 0.86));
  if (!blob) throw new Error('blob');
  const s: Saved = { id, type: blob.type, data: await blob.arrayBuffer(), w: cv.width, h: cv.height, ...(face && { face }) };
  put(s);
  try {
    await store('readwrite', x => x.put(s));
    void navigator.storage?.persist?.().catch(() => false);   // 空きが減った時に消されにくくする
    return true;
  } catch { return false; }
}

/** 外す。返す関数を呼ぶと元に戻る */
export async function removePic(id: string): Promise<() => Promise<void>> {
  const old = pics.get(id);
  if (old) URL.revokeObjectURL(old.url);
  pics.delete(id);
  await store('readwrite', x => x.delete(id)).catch(() => undefined);
  return async () => {
    if (!old) return;
    const s: Saved = { id, type: old.blob.type, data: await old.blob.arrayBuffer(), w: old.w, h: old.h, ...(old.face && { face: old.face }) };
    put(s);
    await store('readwrite', x => x.put(s)).catch(() => undefined);
  };
}
