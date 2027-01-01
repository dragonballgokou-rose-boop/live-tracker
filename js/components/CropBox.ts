// 画像のどこを使うかを選ぶ画面。枠の中を動かし、角で大きさを変える
import type { Crop } from '../cardPics.js';
import { showModal, closeModal } from './GlassModal.js';

const MIN = 0.12;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function openCrop(img: HTMLImageElement, start: Crop, onDone: (c: Crop | null) => void): void {
  let c = { ...start };
  showModal('使う所を選ぶ', `
    <div class="crop">
      <p>枠の中を押したまま動かし、角で大きさを変えます。</p>
      <div class="crop-stage"><div class="crop-box" tabindex="0" role="group" aria-label="使う所。矢印キーで動かせます">${['nw', 'ne', 'sw', 'se'].map(k => `<i data-c="${k}"></i>`).join('')}</div></div>
      <div class="form-actions"><button type="button" class="btn btn-secondary" data-whole>切り取らない</button><button type="button" class="btn btn-primary" data-ok>この形で入れる</button></div>
    </div>`, { detent: 'large' });
  const root = document.querySelector<HTMLElement>('#modal-body .crop')!, stage = root.querySelector<HTMLElement>('.crop-stage')!, box = root.querySelector<HTMLElement>('.crop-box')!;
  img.alt = '';
  img.draggable = false;
  stage.prepend(img);
  const place = () => { box.style.cssText = `left:${c.x * 100}%;top:${c.y * 100}%;width:${c.w * 100}%;height:${c.h * 100}%`; };
  place();

  let hold: { id: number; x: number; y: number; c: Crop; corner: string } | null = null;
  box.addEventListener('pointerdown', e => {
    if (hold) return;
    hold = { id: e.pointerId, x: e.clientX, y: e.clientY, c: { ...c }, corner: (e.target as HTMLElement).dataset.c ?? '' };
    box.setPointerCapture?.(e.pointerId);
  });
  box.addEventListener('pointermove', e => {
    if (!hold || e.pointerId !== hold.id) return;
    const r = stage.getBoundingClientRect(), dx = (e.clientX - hold.x) / r.width, dy = (e.clientY - hold.y) / r.height, o = hold.c, k = hold.corner;
    if (!k) c = { ...o, x: clamp(o.x + dx, 0, 1 - o.w), y: clamp(o.y + dy, 0, 1 - o.h) };
    else {
      let l = o.x, t = o.y, rr = o.x + o.w, b = o.y + o.h;
      if (k[1] === 'w') l = clamp(l + dx, 0, rr - MIN); else rr = clamp(rr + dx, l + MIN, 1);
      if (k[0] === 'n') t = clamp(t + dy, 0, b - MIN); else b = clamp(b + dy, t + MIN, 1);
      c = { x: l, y: t, w: rr - l, h: b - t };
    }
    place();
  });
  const end = (e: PointerEvent) => { if (hold?.id === e.pointerId) hold = null; };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  // この中の指は、画面を閉じる動きやスクロールに使わない
  stage.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
  stage.addEventListener('touchmove', e => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }, { passive: false });
  box.addEventListener('keydown', e => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (!d) return;
    e.preventDefault();
    c = { ...c, x: clamp(c.x + d[0] * 0.01, 0, 1 - c.w), y: clamp(c.y + d[1] * 0.01, 0, 1 - c.h) };
    place();
  });
  const done = (v: Crop | null) => { closeModal(); onDone(v); };
  root.querySelector('[data-ok]')!.addEventListener('click', () => done(c));
  root.querySelector('[data-whole]')!.addEventListener('click', () => done(null));
}
