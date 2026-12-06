'use strict';
// ─────────────────────────────────────────────────────────────
//  수학 / 난수 / 노이즈 / 픽셀 드로잉 / 입력
// ─────────────────────────────────────────────────────────────
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const choose = (arr) => arr[Math.floor(Math.random() * arr.length)];

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 'rgba(r,g,b,a)' / '#rrggbb' → ImageData(Uint32, 리틀 엔디언 ABGR)에 바로 쓸 수 있는 값
function color32(css) {
  let r, g, b, a = 1;
  if (css[0] === '#') { r = parseInt(css.slice(1, 3), 16); g = parseInt(css.slice(3, 5), 16); b = parseInt(css.slice(5, 7), 16); }
  else { const m = css.match(/[\d.]+/g).map(Number); r = m[0]; g = m[1]; b = m[2]; if (m.length > 3) a = m[3]; }
  return ((Math.round(a * 255) << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

// 정수 좌표 해시 → [0,1)
function hash2(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// 1D 밸류 노이즈 [-1,1]
function makeNoise1D(seed) {
  const r = mulberry32(seed), N = 1024, v = new Float32Array(N);
  for (let i = 0; i < N; i++) v[i] = r() * 2 - 1;
  return (x) => {
    const xi = Math.floor(x), t = x - xi, s = t * t * (3 - 2 * t);
    const a = v[((xi % N) + N) % N], b = v[(((xi + 1) % N) + N) % N];
    return a + (b - a) * s;
  };
}

// 2D 밸류 노이즈 [-1,1]
function makeNoise2D(seed) {
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), tx = x - xi, ty = y - yi;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
    const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    return (lerp(lerp(a, b, sx), lerp(c, d, sx), sy)) * 2 - 1;
  };
}

// '#rrggbb' → ImageData용 Uint32 (리틀엔디언 ABGR)
function rgb32(hex, a = 255) {
  const n = parseInt(hex.slice(1), 16);
  return ((a << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | ((n >> 16) & 255)) >>> 0;
}
function mix32(c, hex, t) {
  const n = parseInt(hex.slice(1), 16);
  const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
  const r2 = (n >> 16) & 255, g2 = (n >> 8) & 255, b2 = n & 255;
  return ((255 << 24) | (Math.round(lerp(b, b2, t)) << 16) | (Math.round(lerp(g, g2, t)) << 8) | Math.round(lerp(r, r2, t))) >>> 0;
}
function shade32(c, f) {
  const r = Math.min(255, (c & 255) * f), g = Math.min(255, ((c >> 8) & 255) * f), b = Math.min(255, ((c >> 16) & 255) * f);
  return ((255 << 24) | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r)) >>> 0;
}
function css32(c) {
  return `rgb(${c & 255},${(c >> 8) & 255},${(c >> 16) & 255})`;
}

// 픽셀 원 (안티앨리어싱 없음)
function fillCircle(ctx, cx, cy, r) {
  cx = Math.round(cx); cy = Math.round(cy); r = Math.max(0, Math.round(r));
  const K = HD.K;
  if (K > 1) {                       // 고해상도 도트: 반 칸 단위로 더 둥글게
    const c = (cx + 0.5) * K, R = (r + 0.5) * K, j0 = Math.round((cy + 0.5) * K - R);
    for (let j = j0; j < j0 + 2 * R; j++) {
      const dy = j + 0.5 - (cy + 0.5) * K, hw = Math.sqrt(Math.max(0, R * R - dy * dy));
      const a = Math.round(c - hw), b = Math.round(c + hw);
      if (b > a) ctx.fillRect(a / K, j / K, (b - a) / K, 1 / K);
    }
    return;
  }
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy + r * 0.8));
    ctx.fillRect(cx - dx, cy + dy, dx * 2 + 1, 1);
  }
}
function strokeCircle(ctx, cx, cy, r) {
  cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
  const K = HD.K, n = Math.max(12, Math.ceil(r * 6.3 * K));
  let lx = null, ly = null;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, x = Math.round((cx + Math.cos(a) * r) * K) / K, y = Math.round((cy + Math.sin(a) * r) * K) / K;
    if (x !== lx || y !== ly) ctx.fillRect(x, y, 1, 1);
    lx = x; ly = y;
  }
}
// 픽셀 직선 (Bresenham). dash = [on, off]
// [[값, 가중치], ...] 에서 가중치 비율로 하나 고르기
function pickWeighted(pool) {
  let total = 0;
  for (const [, w] of pool) total += w;
  let r = Math.random() * total;
  for (const [k, w] of pool) if ((r -= w) < 0) return k;
  return pool[pool.length - 1][0];
}

function drawLinePx(ctx, x0, y0, x1, y1, dash) {
  const K = HD.K;                   // 고해상도 도트: 반 칸 단위로 걸어 비스듬한 선의 계단을 줄인다 (굵기는 그대로 한 픽셀)
  x0 = Math.round(x0) * K; y0 = Math.round(y0) * K; x1 = Math.round(x1) * K; y1 = Math.round(y1) * K;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy, i = 0;
  for (let guard = 0; guard < 4000 * K; guard++) {
    if (!dash || (Math.floor(i / K) % (dash[0] + dash[1])) < dash[0]) ctx.fillRect(x0 / K, y0 / K, 1, 1);
    i++;
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

// ─────────────────────────────────────────────────────────────
//  입력
// ─────────────────────────────────────────────────────────────
const Input = {
  keys: Object.create(null),
  pressed: Object.create(null),
  mouse: { x: 0, y: 0, down: [false, false, false], pressed: [false, false, false], released: [false, false, false], inside: false },
  wheel: 0,
  canvas: null,
  onFirstGesture: null,

  init(canvas) {
    this.canvas = canvas;
    const gesture = () => { if (this.onFirstGesture) this.onFirstGesture(); };
    window.addEventListener('keydown', (e) => {
      gesture();
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!this.keys[e.code]) this.pressed[e.code] = true;
      this.keys[e.code] = true;
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    window.addEventListener('blur', () => {
      this.keys = Object.create(null);
      this.mouse.down = [false, false, false];
    });
    const setPos = (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * canvas.width / HD.K;     // 게임 픽셀 단위
      this.mouse.y = ((e.clientY - r.top) / r.height) * canvas.height / HD.K;
    };
    window.addEventListener('mousemove', (e) => { setPos(e); this.mouse.inside = true; });
    window.addEventListener('mousedown', (e) => {
      gesture(); setPos(e);
      if (e.button <= 2) { this.mouse.down[e.button] = true; this.mouse.pressed[e.button] = true; }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button <= 2) { this.mouse.down[e.button] = false; this.mouse.released[e.button] = true; }
    });
    window.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  },
  down(...codes) { for (const c of codes) if (this.keys[c]) return true; return false; },
  hit(...codes) { for (const c of codes) if (this.pressed[c]) return true; return false; },
  // 고정 스텝 한 번이 끝날 때마다 호출 → "이번에 눌림" 이벤트는 한 번만 소비된다
  endStep() {
    this.pressed = Object.create(null);
    this.mouse.pressed = [false, false, false];
    this.mouse.released = [false, false, false];
    this.wheel = 0;
  },
};
