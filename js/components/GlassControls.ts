// ============================================
// GlassControls — 画面の中のタブと切り替えスイッチを、ボトムタブと同じ「水のレンズ」で動かす
//
//   - 止まっている間は CSS だけで描く（index.css の「Liquid Glass controls」節）。
//     待っている間の負荷は無く、画面に何個あっても重くならない
//   - 押した時だけ、1枚の canvas をその場に重ねてレンズを描く。動くレンズは画面に常に1つ
//   - 着いてから本来のボタンを押す。画面の作り直しと動きがぶつからない（ボトムタブと同じ順番）
//   - 押したままなぞると、レンズが指について動く
//
//   ボトムタブ（BottomTabBar.ts / tabLensGL.ts）は変えず、ばねの調整値だけを借りる。
//   使い方: 下の GROUPS にある形で HTML を書けば、そのまま効く。
//   スイッチは <span class="glass-switch"><input type="checkbox"><i></i></span>
// ============================================
import { TUNING } from './BottomTabBar.js';

/** 枠 → 中のボタン。選ばれている物は active / history-chip-active */
const GROUPS: Record<string, string> = {
  '.live-filter-bar':    '.live-filter-btn',
  '.view-mode-toggle':   '.view-mode-btn',
  '.event-type-tabs':    '.event-type-tab',
  '.official-sync-tabs': '.os-tab',
  '.history-filter':     '.history-chip:not([data-member])',
  '.glass-menu-list':    '.glass-menu-item',
};
const ROOTS = Object.keys(GROUPS).join(',');
const isActive = (el: Element) => el.classList.contains('active') || el.classList.contains('history-chip-active');

/** canvas が枠からはみ出す量(px)。レンズが浮いた時の膨らみを収める */
const MARGIN_X = 18, MARGIN_Y = 16;
/** これより長い並びは、大きな絵を作らず簡易表示で動かす */
const MAX_WIDTH = 1100;

type RGBA = [number, number, number, number];
interface Slot { l: number; r: number; y: number; h: number; }
interface Frame { cx: number; cy: number; w: number; h: number; lift: number; rest: RGBA; }

// ── レンズを描く ────────────────────────────────────────────────────────────
// 並びの絵は上下2段（上: ふつうの色、下: 選ばれた時の色）。レンズの中だけ下の段を曲げて映す。
// 光の当たり方と曲がり方は tabLensGL.ts と同じ式を、小さい部品の大きさに合わせて縮めたもの
export const CONTROL_FRAG = `
precision highp float;
uniform vec2 uSize, uMargin, uBar, uCenter, uHalf;
uniform float uDpr, uLift, uRadius;
uniform vec4 uRest;      // 収まっている時の形の色（浮くと消える）
uniform vec3 uPage;      // 枠の外の色
uniform sampler2D uRow;

float pill(vec2 p, vec2 h, float r, float n, out vec2 normal) {
  vec2 q = abs(p) - h + r;
  vec2 m = max(q, 0.0001);
  vec2 g = pow(m / r, vec2(n - 1.0));
  normal = normalize(g) * sign(p + 0.0001);
  return r * pow(pow(m.x / r, n) + pow(m.y / r, n), 1.0 / n) + min(max(q.x, q.y), 0.0) - r;
}
vec4 row(vec2 p, float level) {
  vec2 uv = p / uBar;
  if (uv.x < 0.0 || uv.y < 0.005 || uv.x > 1.0 || uv.y > 0.995) return vec4(0.0);
  return texture2D(uRow, vec2(uv.x, (uv.y + level) * 0.5));
}
float line(float d, float at, float w) { return smoothstep(w, 0.0, abs(d - at)); }

void main() {
  vec2 pos = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr - uMargin;
  vec2 p = pos - uCenter, n, bn;
  float px = 1.0 / uDpr;
  float depth = -pill(p, uHalf, min(uHalf.x, uHalf.y), mix(2.0, 2.5, uLift), n);
  float inside = smoothstep(-0.5 * px, 0.5 * px, depth);
  vec4 base = row(pos, 0.0);
  if (inside <= 0.0) { gl_FragColor = base; return; }

  float L = clamp(uLift, 0.0, 1.2);
  float s = uHalf.y / 35.5;               // ボトムタブのレンズに対する大きさ
  // 枠の縁: レンズの端ほど外側が映り、縁が内側へ押し込まれて見える
  float o = clamp(1.0 - depth / (19.0 * s), 0.0, 1.0);
  vec2 bh = uBar * 0.5;
  vec3 edge;
  for (int i = 0; i < 3; i++) {
    float k = (10.0 + (float(i) - 1.0) * 0.9) * s;
    edge[i] = pill(pos + n * k * o * sqrt(o) * L - bh, bh, uRadius, 2.0, bn);
  }
  float outBar = smoothstep(-0.5, 0.5, edge.g);
  vec3 rgb = uRest.rgb * uRest.a;
  float a = uRest.a;
  float band = outBar * 0.66 * min(L, 1.0);
  rgb = uPage * band + rgb * (1.0 - band);
  a = band + a * (1.0 - band);
  rgb += vec3(line(edge.r, 0.0, 0.7), line(edge.g, 0.0, 0.7), line(edge.b, 0.0, 0.7)) * 0.20 * L;
  rgb += 0.045 * L;                       // 水の中の明るさ
  a = min(1.0, a + 0.045 * L);

  // 中身: 中央は拡大、縁は折り返して映す。色ごとに少しずらしてにじませる
  float t = clamp(1.0 - depth / (15.0 * s), 0.0, 1.0);
  float bend = t * t * 18.0 * s * L;
  float mag = 1.0 + 0.14 * L;
  vec4 ink = vec4(0.0);
  for (int i = 0; i < 3; i++) {
    vec4 c = row(uCenter + (p - n * bend * (0.88 + 0.12 * float(i))) / mag, 1.0);
    ink[i] = c[i];
    ink.a = max(ink.a, c.a);
  }
  ink *= 1.0 - outBar * min(L, 1.0);
  rgb = rgb * (1.0 - ink.a) + ink.rgb;
  a = a + ink.a * (1.0 - a);

  // レンズの縁: 外側に細い影、すぐ内側に虹色の光
  float corner = 4.0 * n.x * n.x * n.y * n.y;
  float glow = (0.10 + 0.20 * abs(n.y) + 0.22 * corner) * L;
  rgb += vec3(line(depth, 0.9, 0.7), line(depth, 1.15, 0.7), line(depth, 1.4, 0.8)) * glow;
  float dark = line(depth, 0.2, 0.6) * 0.5 * L;
  rgb *= 1.0 - dark; a = a + dark * (1.0 - a);
  gl_FragColor = mix(base, vec4(min(rgb, vec3(1.0)), min(a, 1.0)), inside);
}`;

const VERT = `attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;
const UNIFORMS = ['uSize', 'uMargin', 'uBar', 'uCenter', 'uHalf', 'uDpr', 'uLift', 'uRadius', 'uRest', 'uPage', 'uRow'];

class ControlLens {
  canvas: HTMLCanvasElement | null = null;
  private gl: WebGLRenderingContext | null = null;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private failed = false;

  private init(): boolean {
    if (this.gl) return true;
    if (this.failed) return false;
    const canvas = document.createElement('canvas');
    canvas.className = 'glass-lens-gl';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    const program = gl?.createProgram();
    if (!gl || !program) { this.failed = true; return false; }
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, CONTROL_FRAG]] as const) {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(program, sh);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { this.failed = true; return false; }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    for (const n of UNIFORMS) this.loc[n] = gl.getUniformLocation(program, n);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    // アプリを離れると破棄されることがある。次に使う時に作り直す
    canvas.addEventListener('webglcontextlost', () => { this.gl = null; canvas.remove(); });
    this.gl = gl;
    this.canvas = canvas;
    return true;
  }

  /** 並びの絵を渡して、描ける状態にする。使えなければ false */
  prepare(row: HTMLCanvasElement, w: number, h: number, radius: number, dpr: number, page: RGBA): boolean {
    if (!this.init()) return false;
    const gl = this.gl!, c = this.canvas!;
    const cw = w + MARGIN_X * 2, ch = h + MARGIN_Y * 2;
    c.width = Math.round(cw * dpr);
    c.height = Math.round(ch * dpr);
    c.style.cssText = `left:${-MARGIN_X}px;top:${-MARGIN_Y}px;width:${cw}px;height:${ch}px`;
    gl.viewport(0, 0, c.width, c.height);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, row); }
    catch { return false; }     // 外のサイトの画像が混ざっていると渡せない
    gl.uniform2f(this.loc.uSize, cw, ch);
    gl.uniform2f(this.loc.uMargin, MARGIN_X, MARGIN_Y);
    gl.uniform2f(this.loc.uBar, w, h);
    gl.uniform1f(this.loc.uRadius, Math.min(radius, w / 2, h / 2));
    gl.uniform1f(this.loc.uDpr, dpr);
    gl.uniform1i(this.loc.uRow, 0);
    gl.uniform3f(this.loc.uPage, page[0], page[1], page[2]);
    return true;
  }

  draw(f: Frame): void {
    const gl = this.gl;
    if (!gl) return;
    gl.uniform2f(this.loc.uCenter, f.cx, f.cy);
    gl.uniform2f(this.loc.uHalf, f.w / 2, f.h / 2);
    gl.uniform1f(this.loc.uLift, Math.max(0, f.lift));
    gl.uniform4f(this.loc.uRest, ...f.rest);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

// ── 並びを絵にする ──────────────────────────────────────────────────────────

const icons = new Map<string, Promise<HTMLImageElement>>();
function loadIcon(svg: SVGElement, color: string): Promise<HTMLImageElement> {
  const copy = svg.cloneNode(true) as SVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('color', color);
  const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(copy.outerHTML);
  let p = icons.get(src);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
    icons.set(src, p);
  }
  return p;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

/** ボタン1つ分の中身（文字・線のアイコン・小さな絵・数の札）を、今の位置のまま描く */
async function paintItem(ctx: CanvasRenderingContext2D, item: HTMLElement, color: string, ox: number, oy: number): Promise<void> {
  const visit = async (el: Element): Promise<void> => {
    const st = getComputedStyle(el);
    if (el !== item) {
      const b = el.getBoundingClientRect(), x = b.left - ox, y = b.top - oy;
      if (st.visibility === 'hidden') return;
      if (el instanceof SVGElement) { ctx.drawImage(await loadIcon(el, color), x, y, b.width, b.height); return; }
      if (el instanceof HTMLImageElement) {
        if (el.complete && el.naturalWidth) {
          ctx.save();
          roundRect(ctx, x, y, b.width, b.height, parseFloat(st.borderTopLeftRadius) || 0);
          ctx.clip();
          ctx.drawImage(el, x, y, b.width, b.height);
          ctx.restore();
        }
        return;
      }
      if (parseColor(st.backgroundColor, [0, 0, 0, 0])[3] > 0) {
        ctx.fillStyle = st.backgroundColor;
        roundRect(ctx, x, y, b.width, b.height, parseFloat(st.borderTopLeftRadius) || 0);
        ctx.fill();
      }
    }
    for (const n of Array.from(el.childNodes)) {
      if (n instanceof Element) { await visit(n); continue; }
      const text = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (n.nodeType !== 3 || !text) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const b = Array.from(range.getClientRects()).find(r => r.width > 0);
      if (!b) continue;
      ctx.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
      ctx.fillStyle = el === item ? color : (st.color === getComputedStyle(item).color ? color : st.color);
      ctx.globalAlpha = parseFloat(st.opacity) || 1;
      const m = ctx.measureText(text);
      ctx.fillText(text, b.left - ox, b.top - oy + b.height / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2);
      ctx.globalAlpha = 1;
    }
  };
  await visit(item);
}

function parseColor(value: string, fallback: RGBA): RGBA {
  const m = /rgba?\(([^)]+)\)/.exec(value || '');
  if (m) {
    const n = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    return [n[0] / 255, n[1] / 255, n[2] / 255, n[3] ?? 1];
  }
  const h = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (h) { const v = parseInt(h[1], 16); return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, 1]; }
  return fallback;
}

// ── 1回の「押す → 動く → 着く」 ──────────────────────────────────────────────

const lens = new ControlLens();
let current: Move | null = null;
/** こちらから本来のボタンを押している間 */
let committing = false;

class Move {
  readonly items: HTMLElement[];
  private slots: Slot[];
  private w: number;
  private h: number;
  private dom = document.createElement('div');
  private s = { L: 0, R: 0, vL: 0, vR: 0, tL: 0, tR: 0, y: 0, vy: 0, h: 0, lift: 0, vLift: 0, press: 1 };
  private from: number;
  private index: number;
  private raf = 0;
  private last = performance.now();
  private gl = false;
  private held = true;
  private moved = false;
  private commitTo: number | null = null;
  /** 縦のメニュー: レンズは押した行に浮き、上下になぞれる */
  readonly isMenu: boolean;
  private rest: RGBA;
  private done = false;

  constructor(readonly root: HTMLElement, readonly isSwitch: boolean, private downX: number, target: Element) {
    this.isMenu = root.matches('.glass-menu-list');
    const box = root.getBoundingClientRect();
    this.w = root.scrollWidth > root.clientWidth + 1 ? root.scrollWidth : box.width;
    this.h = box.height;
    if (isSwitch) {
      const on = root.querySelector('input')!.checked;
      const b = root.querySelector('i')!.getBoundingClientRect();
      const pad = b.top - box.top, y = pad + b.height / 2;
      this.items = [];
      this.slots = [{ l: pad, r: pad + b.width, y, h: b.height }, { l: box.width - pad - b.width, r: box.width - pad, y, h: b.height }];
      this.from = this.index = on ? 1 : 0;
      root.dataset.on = String(this.from);
    } else {
      this.items = Array.from(root.querySelectorAll<HTMLElement>(GROUPS[Object.keys(GROUPS).find(k => root.matches(k))!]));
      this.slots = this.items.map(el => {
        const b = el.getBoundingClientRect(), l = b.left - box.left + root.scrollLeft;
        return { l, r: l + b.width, y: b.top - box.top + b.height / 2, h: b.height };
      });
      this.from = this.items.findIndex(isActive);
      const hit = this.items.findIndex(el => el.contains(target));
      this.index = hit >= 0 ? hit : this.from;
      if (this.from < 0 || this.isMenu) this.from = this.index;
    }
    this.rest = isSwitch ? [1, 1, 1, 1] : parseColor(getComputedStyle(root).getPropertyValue('--lens-rest'), [0, 0, 0, 0.45]);

    const a = this.slots[this.from], s = this.s;
    s.L = a.l; s.R = a.r; s.y = a.y; s.h = a.h;
    this.dom.className = 'glass-lens';
    this.dom.setAttribute('aria-hidden', 'true');
    root.insertBefore(this.dom, root.firstChild);
    root.classList.add('is-held');
    this.aim(this.index);
    this.draw();
    void this.paint(box);
    this.raf = requestAnimationFrame(t => this.step(t));
  }

  private async paint(box: DOMRect): Promise<void> {
    if (this.w > MAX_WIDTH || this.h > MAX_WIDTH) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1, 4000 / (this.h * 2));
    const c = document.createElement('canvas');
    c.width = Math.round(this.w * dpr);
    c.height = Math.round(this.h * dpr) * 2;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    try {
      const plain = this.items.find(el => !isActive(el)), on = this.items.find(isActive);
      const ink = plain ? getComputedStyle(plain).color : '#fff';
      const lit = on ? getComputedStyle(on).color : getComputedStyle(this.root).getPropertyValue('--tabbar-accent').trim() || '#a78bfa';
      const chips = this.root.matches('.history-filter');
      ctx.textBaseline = 'alphabetic';
      for (const [level, color] of [[0, ink], [1, lit]] as const) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, level * (c.height / 2));
        // 札が1枚ずつ離れている並びは、札の下地も絵に入れる
        if (chips) for (const b of this.slots) {
          ctx.fillStyle = getComputedStyle(this.root).getPropertyValue('--control-track').trim();
          roundRect(ctx, b.l, b.y - b.h / 2, b.r - b.l, b.h, b.h / 2);
          ctx.fill();
        }
        // メニューは印の付いた行が何行もあるので、上の段は1行ずつ今の色のまま描く
        for (const el of this.items) await paintItem(ctx, el, this.isMenu && !level ? getComputedStyle(el).color : color, box.left - this.root.scrollLeft, box.top);
      }
      if (this.done) return;
      const css = getComputedStyle(this.root);
      const page = parseColor(css.getPropertyValue(this.root.closest('.modal') ? '--modal-solid' : '--tabbar-page').trim(), [0.04, 0.035, 0.11, 1]);
      if (!lens.prepare(c, this.w, this.h, chips ? 12 : this.isMenu ? 26 : this.h / 2, dpr, page)) return;
      this.root.appendChild(lens.canvas!);
      this.gl = true;
      this.draw();
      this.root.classList.add('is-lensing');
    } catch { /* 絵にできない時は簡易表示のまま動かす */ }
  }

  // ── 指 ──

  get sliding(): boolean { return this.moved; }

  move(x: number, y: number): void {
    if (!this.held) return;
    if (this.isMenu) {
      const top = y - this.root.getBoundingClientRect().top;
      let near = 0;
      this.slots.forEach((b, n) => { if (Math.abs(top - b.y) < Math.abs(top - this.slots[near].y)) near = n; });
      if (near !== this.index) this.moved = true;
      this.index = near;
      return;
    }
    if (!this.moved && Math.abs(x - this.downX) < 6) return;
    this.moved = true;
    const at = x - this.root.getBoundingClientRect().left + this.root.scrollLeft;
    const mid = (n: number) => (this.slots[n].l + this.slots[n].r) / 2;
    let best = 0;
    this.slots.forEach((_, n) => { if (Math.abs(at - mid(n)) < Math.abs(at - mid(best))) best = n; });
    this.index = best;
    const half = (this.slots[best].r - this.slots[best].l) / 2;
    const lo = Math.min(...this.slots.map(b => b.l)), hi = Math.max(...this.slots.map(b => b.r));
    const c = Math.max(lo + half, Math.min(hi - half, at));
    this.s.tL = c - half; this.s.tR = c + half;
    if (this.isSwitch) this.root.dataset.on = String(best);
  }

  up(): void {
    if (!this.held) return;
    this.held = false;
    this.s.press = 0;
    if (this.isSwitch && !this.moved) this.index = 1 - this.from;
    this.aim(this.index);
    if (this.isSwitch) this.root.dataset.on = String(this.index);
    this.commitTo = this.isMenu || this.index !== this.from || !(this.moved || this.isSwitch) ? this.index : null;
  }

  /** スクロールに取られた: 元の場所へ戻す */
  cancel(): void {
    this.held = false;
    this.s.press = 0;
    this.commitTo = null;
    this.index = this.from;
    if (this.isSwitch) this.root.dataset.on = String(this.from);
    this.aim(this.from);
  }

  /** 着く前に同じ並びの別の物が押された */
  retarget(x: number, target: Element): void {
    const hit = this.items.findIndex(el => el.contains(target));
    if (hit >= 0) this.index = hit;
    this.held = true; this.moved = false; this.downX = x;
    this.s.press = 1;
    this.commitTo = null;
    this.aim(this.index);
  }

  private aim(i: number): void { this.s.tL = this.slots[i].l; this.s.tR = this.slots[i].r; }

  // ── ばね（ボトムタブと同じ値） ──

  private step(now: number): void {
    const s = this.s, T = TUNING, to = this.slots[this.index];
    const elapsed = Math.max(0, Math.min(0.064, (now - this.last) / 1000));
    this.last = now;
    const right = s.tL + s.tR > s.L + s.R;
    const kL = right ? T.trail : T.lead, kR = right ? T.lead : T.trail;
    const n = Math.max(1, Math.ceil(elapsed / 0.004)), dt = elapsed / n;
    for (let i = 0; i < n; i++) {
      s.vL += (kL.k * (s.tL - s.L) - kL.c * s.vL) * dt; s.L += s.vL * dt;
      s.vR += (kR.k * (s.tR - s.R) - kR.c * s.vR) * dt; s.R += s.vR * dt;
      s.vy += (T.lead.k * (to.y - s.y) - 2 * Math.sqrt(T.lead.k) * s.vy) * dt; s.y += s.vy * dt;
      const speed = Math.max(Math.abs(s.vL + s.vR) / 2, Math.abs(s.vy));
      const want = Math.max(s.press, Math.min(1, speed / (T.liftSpeed * 0.5)));
      s.vLift += (T.lift.k * (want - s.lift) - T.lift.c * s.vLift) * dt; s.lift += s.vLift * dt;
    }
    s.h += (to.h - s.h) * Math.min(1, elapsed * 14);
    this.draw();
    const landed = Math.abs(s.tL - s.L) < 1.5 && Math.abs(s.tR - s.R) < 1.5 && Math.abs(to.y - s.y) < 1.5 && s.lift < 0.18;
    if (landed && !this.held) { this.finish(); return; }
    this.raf = requestAnimationFrame(t => this.step(t));
  }

  private draw(): void {
    const s = this.s, lift = Math.max(0, s.lift);
    const base = this.slots[this.index];
    const stretch = Math.min(1, Math.max(0, (s.R - s.L) - (base.r - base.l)) / 70);
    const gx = (this.isMenu ? 10 : Math.min(TUNING.liftGrowX, 8 + s.h * 0.3)) * lift;
    const h = s.h + Math.min(TUNING.liftGrowY, s.h * 0.42) * lift - s.h * 0.1 * stretch;
    const w = Math.max(h * 0.8, s.R - s.L) + gx;
    const cx = (s.L + s.R) / 2;
    const [r, g, b, a] = this.rest;
    const fade = Math.max(this.gl ? 0 : 0.5, 1 - lift / 0.6);
    if (this.gl) { lens.draw({ cx, cy: s.y, w, h, lift, rest: [r, g, b, a * fade] }); return; }
    this.dom.style.cssText = `left:${cx - w / 2}px;top:${s.y - h / 2}px;width:${w}px;height:${h}px;`
      + `background-color:rgba(${r * 255},${g * 255},${b * 255},${(a * fade).toFixed(3)});--lift:${Math.min(1, lift).toFixed(3)}`;
  }

  /** 着いた: 本来のボタンを押して、見た目を CSS に返す */
  finish(): void {
    if (this.done) return;
    this.done = true;
    cancelAnimationFrame(this.raf);
    if (current === this) current = null;
    const i = this.commitTo;
    if (i !== null) {
      this.root.dispatchEvent(new CustomEvent('glass-change', { bubbles: true }));
      committing = true;
      try {
        if (this.isSwitch) this.root.querySelector('input')!.click();
        else this.items[i].click();
      } finally { committing = false; }
    }
    // 画面が作り直されていなければ、片付ける
    this.dom.remove();
    if (lens.canvas?.parentNode === this.root) lens.canvas.remove();
    this.root.classList.remove('is-held', 'is-lensing');
    delete this.root.dataset.on;
  }
}

// ── 受け付け ────────────────────────────────────────────────────────────────

/** 押された所の部品を探す。スイッチは、隣の文字（label）を押しても動く */
function find(el: Element | null): { root: HTMLElement; isSwitch: boolean } | null {
  if (!el) return null;
  const sw = el.closest('.glass-switch') ?? el.closest('label')?.querySelector('.glass-switch');
  if (sw) return (sw.querySelector('input') as HTMLInputElement | null)?.disabled ? null : { root: sw as HTMLElement, isSwitch: true };
  const root = el.closest<HTMLElement>(ROOTS);
  if (!root) return null;
  const item = el.closest(GROUPS[Object.keys(GROUPS).find(k => root.matches(k))!]);
  return item ? { root, isSwitch: false } : null;
}

export function initGlassControls(): void {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;   // 動きを減らす設定では、ふつうのボタンのまま
  let pointer: number | null = null;
  let downX = 0, downY = 0;
  let swallow: { root: HTMLElement; until: number } | null = null;

  document.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    let el = e.target as Element | null;
    let hit = find(el);
    if (!hit) return;
    if (current && current.root === hit.root && !hit.isSwitch) {
      current.retarget(e.clientX, el!);
    } else {
      if (current) {
        current.finish();
        if (!hit.root.isConnected) { el = document.elementFromPoint(e.clientX, e.clientY); hit = find(el); }
        if (!hit) return;
      }
      current = new Move(hit.root, hit.isSwitch, e.clientX, el!);
    }
    pointer = e.pointerId;
    downX = e.clientX; downY = e.clientY;
    swallow = null;
  });
  document.addEventListener('pointermove', e => {
    if (e.pointerId !== pointer || !current) return;
    const dx = Math.abs(e.clientX - downX), dy = Math.abs(e.clientY - downY);
    // 縦に動いたら、ページのスクロールかモーダルの引き下げ。切り替えない
    const long = current.isMenu && !!current.root.closest('.is-long');
    if (!current.sliding && dy > 10 && dy > dx && (!current.isMenu || long)) { pointer = null; current.cancel(); return; }
    // 横に長い並びは、なぞるとスクロールになる
    if (!(current.root.scrollWidth > current.root.clientWidth + 1)) current.move(e.clientX, e.clientY);
  });
  document.addEventListener('pointerup', e => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    if (!current) return;
    swallow = { root: current.root, until: performance.now() + 700 };
    current.up();
  });
  document.addEventListener('pointercancel', e => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    current?.cancel();
  });
  // 指で押した分のクリックは止める（着いてから、こちらで押す）。キーボードと読み上げの操作はそのまま通す
  document.addEventListener('click', e => {
    if (committing || !e.isTrusted || !swallow || performance.now() > swallow.until) return;
    if (find(e.target as Element)?.root !== swallow.root) return;
    swallow = null;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}
