// ============================================
// tabLensGL — 動いている間のタブの中身（並び・縁の線・レンズ）を WebGL で描く
//
//   iOS の Safari は backdrop-filter に SVG の屈折フィルタを使えない。
//   そこで、タブの並び（アイコンと文字）を一度テクスチャに描いておき、
//   レンズの中だけ「拡大・縁の屈折・虹色のにじみ」を付けて描き直す。
//   レンズの外の並びもここで描くので、動いている間は DOM を書き換えずに済む
//   （clip-path や位置を毎フレーム変えると、iPhone で描き直しが重くなる）。
//   ページ本体の中身は屈折させられないので、バーの外の部分は page 色の帯で表す。
//
//   座標はすべてタブバー左上を原点にした CSS px。
// ============================================

export const FRAG = `
precision highp float;
uniform vec2 uSize;      // canvas の大きさ
uniform vec2 uMargin;    // canvas がバーからはみ出す量
uniform vec2 uBar;       // バーの大きさ
uniform vec2 uCenter;    // レンズの中心
uniform vec2 uHalf;      // レンズの半分の大きさ
uniform float uDpr;
uniform float uLift;     // 0: 収まっている / 1: 浮いている
uniform float uMagnify;
uniform float uBarScale; // 浮いている間、バーが大きくなる率
uniform float uDark;     // 収まっている時の暗い形の濃さ
uniform vec4 uInk;       // レンズの外の文字の色
uniform vec3 uAccent;
uniform vec3 uPage;
uniform sampler2D uRow;

// 角がなめらかなカプセル。n = 2 で普通の円弧、大きいほど iOS の連続曲線に近い
float pill(vec2 p, vec2 h, float n, out vec2 normal) {
  float r = min(h.x, h.y);
  vec2 q = abs(p) - h + r;
  vec2 m = max(q, 0.0001);
  vec2 g = pow(m / r, vec2(n - 1.0));
  normal = normalize(g) * sign(p + 0.0001);
  return r * pow(pow(m.x / r, n) + pow(m.y / r, n), 1.0 / n) + min(max(q.x, q.y), 0.0) - r;
}

float row(vec2 p) {                       // タブの並びの濃さ
  vec2 uv = (uCenter + p) / uBar;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
  return texture2D(uRow, uv).a;
}

float cover(float d, float px) { return smoothstep(-0.5 * px, 0.5 * px, d); }
float over(float under, float a) { return a + under * (1.0 - a); }

float line(float d, float at, float w) {  // d = at に引く細い線
  return smoothstep(w, 0.0, abs(d - at));
}

void main() {
  vec2 pos = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr - uMargin;
  pos = (pos - uBar * 0.5) / uBarScale + uBar * 0.5;
  vec2 p = pos - uCenter;
  vec2 n, bn;
  float px = 1.0 / uDpr;
  float depth = -pill(p, uHalf, mix(2.0, 2.5, uLift), n);
  float inside = smoothstep(-0.5 * px, 0.5 * px, depth);

  // ── レンズの外: 縁の細い線と、いつもの色の並び（index.css の .bottom-nav-rim と同じ形）
  vec4 base = vec4(0.0);
  if (inside < 1.0) {
    vec2 bh = uBar * 0.5, bp = pos - bh;
    float bar  = cover(-pill(bp, bh, 2.0, bn), px);
    float ring = bar - cover(-pill(bp, bh, 2.0, bn) - 0.5, px);
    float topL = bar - bar * cover(-pill(bp - vec2(0.0, 0.7), bh, 2.0, bn), px);
    float botL = bar - bar * cover(-pill(bp + vec2(0.0, 0.7), bh, 2.0, bn), px);
    base = vec4(over(over(ring * 0.14, topL * 0.20), botL * 0.12));
    float c = texture2D(uRow, pos / uBar).a * uInk.a * step(0.0, pos.x) * step(pos.x, uBar.x) * step(0.0, pos.y) * step(pos.y, uBar.y);
    base = vec4(uInk.rgb * c, c) + base * (1.0 - c);
  }
  if (inside <= 0.0) { gl_FragColor = base; return; }

  float L = clamp(uLift, 0.0, 1.2);

  // ── バーの縁: レンズの端ほど外側が映り、縁の線が内側へ押し込まれて見える
  float o = clamp(1.0 - depth / 19.0, 0.0, 1.0);
  vec2 barHalf = uBar * 0.5;
  vec3 edge;
  for (int i = 0; i < 3; i++) {
    float k = 10.0 + (float(i) - 1.0) * 0.7;
    vec2 q = pos + n * k * o * sqrt(o) * L - barHalf;
    edge[i] = pill(q, barHalf, 2.0, bn);
  }
  float outBar = smoothstep(-0.5, 0.5, edge.g);
  vec3 rgb = vec3(0.0);
  float a = uDark;                        // 収まりかけの暗い形
  float band = outBar * 0.72 * L;
  rgb = uPage * band; a = band + a * (1.0 - band);
  vec3 rim = vec3(line(edge.r, 0.0, 0.8), line(edge.g, 0.0, 0.8), line(edge.b, 0.0, 0.8));
  rgb += rim * 0.26 * L;

  // ── アイコンと文字: 中央は拡大、縁は内側を折り返して映す。色ごとに少しずらしてにじませる
  float t = clamp(1.0 - depth / 15.0, 0.0, 1.0);
  float bend = t * t * 18.0 * L;
  float mag = 1.0 + uMagnify * L;
  vec3 ink = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float f = float(i) / 6.0;             // 0: 赤 → 1: 青
    float c = row((p - n * bend * (0.90 + 0.20 * f)) / mag);
    ink += c * max(vec3(0.0), 1.0 - abs(vec3(f) - vec3(0.0, 0.5, 1.0)) * 2.0) * vec3(0.5, 0.3333, 0.5);
  }
  ink *= 1.0 - outBar * L;                // 帯の上にはアイコンを出さない
  float ia = max(ink.r, max(ink.g, ink.b));
  rgb = rgb * (1.0 - ia) + uAccent * ink;
  a = a + ia * (1.0 - a);

  // ── レンズの縁: 外側に細い影、そのすぐ内側に虹色の光
  float corner = 4.0 * n.x * n.x * n.y * n.y;     // 斜めの所ほど強く光る
  float glow = (0.07 + 0.17 * abs(n.y) + 0.20 * corner) * L;
  vec3 spec = vec3(line(depth, 1.0, 0.7), line(depth, 1.25, 0.7), line(depth, 1.5, 0.8));
  rgb += spec * glow;
  float dark = line(depth, 0.25, 0.6) * 0.6 * L;
  rgb *= 1.0 - dark; a = a + dark * (1.0 - a);

  gl_FragColor = mix(base, vec4(min(rgb, vec3(1.0)), min(a, 1.0)), inside);
}`;

const VERT = `attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

export interface LensFrame {
  cx: number; cy: number; w: number; h: number;
  lift: number; magnify: number;
  barScale: number; dark: number;
}

export type RGBA = [number, number, number, number];
interface Colors { accent: RGBA; page: RGBA; ink: RGBA }

export default class TabLensGL {
  readonly canvas = document.createElement('canvas');
  private gl: WebGLRenderingContext | null = null;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private source: HTMLCanvasElement | null = null;
  private bar = { w: 0, h: 0 };
  private dpr = 1;
  private colors: Colors | null = null;
  /** 描ける状態か（WebGL が使え、並びのテクスチャもできている） */
  ready = false;

  constructor(private marginX: number, private marginY: number) {
    this.canvas.className = 'tab-lens-gl';
    this.canvas.setAttribute('aria-hidden', 'true');
    // iOS はアプリを離れると WebGL を破棄することがある。戻ったら作り直す
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.ready = false; this.gl = null; });
    this.canvas.addEventListener('webglcontextrestored', () => {
      if (this.source) this.setRow(this.source, this.bar.w, this.bar.h, this.dpr);
    });
  }

  private init(): boolean {
    if (this.gl) return true;
    const gl = this.canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return false;
    const program = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(program, sh);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['uSize', 'uMargin', 'uBar', 'uCenter', 'uHalf', 'uDpr', 'uLift', 'uMagnify', 'uBarScale', 'uDark', 'uInk', 'uAccent', 'uPage', 'uRow'])
      this.loc[n] = gl.getUniformLocation(program, n);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    this.gl = gl;
    return true;
  }

  /** タブの並びを描いた canvas を渡す。バーの大きさが変わったら呼び直す */
  setRow(source: HTMLCanvasElement, barW: number, barH: number, dpr: number): void {
    this.source = source; this.bar = { w: barW, h: barH }; this.dpr = dpr;
    const w = barW + this.marginX * 2, h = barH + this.marginY * 2;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.cssText = `left:${-this.marginX}px;top:${-this.marginY}px;width:${w}px;height:${h}px`;
    this.ready = this.init();
    const gl = this.gl;
    if (!gl) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.uniform2f(this.loc.uSize, w, h);
    gl.uniform2f(this.loc.uMargin, this.marginX, this.marginY);
    gl.uniform2f(this.loc.uBar, barW, barH);
    gl.uniform1f(this.loc.uDpr, dpr);
    gl.uniform1i(this.loc.uRow, 0);
    if (this.colors) this.setColors(this.colors);
  }

  setColors(c: Colors): void {
    this.colors = c;
    this.gl?.uniform3f(this.loc.uAccent, c.accent[0], c.accent[1], c.accent[2]);
    this.gl?.uniform3f(this.loc.uPage, c.page[0], c.page[1], c.page[2]);
    this.gl?.uniform4f(this.loc.uInk, ...c.ink);
  }

  draw(f: LensFrame): void {
    const gl = this.gl;
    if (!gl || !this.ready) return;
    gl.uniform2f(this.loc.uCenter, f.cx, f.cy);
    gl.uniform2f(this.loc.uHalf, f.w / 2, f.h / 2);
    gl.uniform1f(this.loc.uLift, f.lift);
    gl.uniform1f(this.loc.uMagnify, f.magnify);
    gl.uniform1f(this.loc.uBarScale, f.barScale);
    gl.uniform1f(this.loc.uDark, f.dark);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
