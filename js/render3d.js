'use strict';
// ─────────────────────────────────────────────────────────────
//  게임 화면 WebGL 렌더러 — '깔끔한 2D' 와 '3D' 그래픽 모드
//   · 지형: 도트 비트맵을 부드러운 윤곽선으로 다시 그린다. 3D 모드에서는 윤곽을 따라 옆면을 세워 두께를 준다
//   · 원근: 게임 평면(z = 0)은 2D 화면과 정확히 겹친다 → 조준 · 충돌 · 조작감은 도트 모드와 같다
//   · 웜 · 무기 · 상자 · 헬기 등은 Models 의 3D 모델, 이펙트는 인스턴스 사각형으로 그린다
//  월드 좌표: x 오른쪽, y 아래, z 화면 앞쪽
// ─────────────────────────────────────────────────────────────
const R3 = { ZF: 7, ZB: -22, ZDECO: -8, TH: 102, CH: 64, PMAX: 6000, D: 430 };

// 지형이 바뀔 때마다 알려 받는다 (바뀐 사각형만 다시 계산)
(() => {
  const c0 = Terrain.prototype.commit, c1 = Terrain.prototype.commitAll;
  Terrain.prototype.commit = function (x, y, w, h) { c0.call(this, x, y, w, h); if (this._r3) Render3D.markDirty(this, x, y, w, h); };
  Terrain.prototype.commitAll = function () { c1.call(this); if (this._r3) Render3D.markDirty(this, 0, 0, this.w, this.h); };
})();

const R3_MS = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]], [[2, 3]], [[0, 2]], [[0, 1], [2, 3]], [[1, 2]], [[1, 3]], [[0, 1]], [[3, 0]], []];
const R3_THEME = { front: 0, forest: 1, cave: 2, glacier: 3, sky: 4 };
const R3_LIGHT = {
  front: { amb: [0.5, 0.52, 0.6], sun: [0.78, 0.74, 0.64] },
  forest: { amb: [0.48, 0.55, 0.56], sun: [0.76, 0.76, 0.6] },
  cave: { amb: [0.5, 0.46, 0.52], sun: [0.7, 0.62, 0.56] },
  glacier: { amb: [0.5, 0.54, 0.7], sun: [0.7, 0.72, 0.82] },
  sky: { amb: [0.56, 0.48, 0.56], sun: [0.84, 0.68, 0.5] },
};

const Render3D = {
  ready: false, T: null,

  supports(T) { return GLX.ok && Models.ready && Math.max(T.w, T.h) <= GLX.maxTex; },

  init() {
    const gl = GLX.gl;
    this.pBg = GLX.program(QUAD_VS, R3_BG_FS);
    this.pPlane = GLX.program(R3_PLANE_VS, R3_PLANE_FS);
    this.pLiq = GLX.program(R3_LIQ_VS, R3_LIQ_FS);
    this.pDark = GLX.program(QUAD_VS, R3_DARK_FS);
    this.pPart = GLX.program(R3_PART_VS, R3_PART_FS);
    // 인스턴스 사각형 (파티클 · 선 · 빛무리)
    this.inst = new Float32Array(R3.PMAX * 12); this.nInst = 0;
    this.pVao = gl.createVertexArray();
    gl.bindVertexArray(this.pVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, GLX.quad.buf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.pBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(3 + k); gl.vertexAttribPointer(3 + k, 4, gl.FLOAT, false, 48, k * 16); gl.vertexAttribDivisor(3 + k, 1); }
    gl.bindVertexArray(null);
    this.colCache = new Map();
    this.IDENT = M4.ident();
    this.ready = true;
  },

  col(s) {
    let c = this.colCache.get(s);
    if (c) return c;
    if (s[0] === '#') { const h = hex3(s); c = [h[0], h[1], h[2], 1]; }
    else { const m = s.match(/[\d.]+/g).map(Number); c = [m[0] / 255, m[1] / 255, m[2] / 255, m.length > 3 ? m[3] : 1]; }
    if (this.colCache.size > 5000) this.colCache.clear();
    this.colCache.set(s, c);
    return c;
  },

  // ── 지형 데이터 ───────────────────────────────────────────
  attach(T) {
    const gl = GLX.gl, w = T.w, h = T.h;
    const R = T._r3 = { w, h, field: new Uint8Array(w * h), col: new Uint8Array(w * h * 4), dec: new Uint8Array(w * h * 4), pend: [],
      ncx: Math.ceil((w + 1) / R3.CH), ncy: Math.ceil((h + 1) / R3.CH) };
    R.mesh = new Array(R.ncx * R.ncy).fill(null);
    R.mdirty = new Uint8Array(R.ncx * R.ncy).fill(1);
    this.compute(T, 0, 0, w, h);
    R.tex = GLX.texture(w, h, { data: R.col });
    R.deco = GLX.texture(w, h, { data: R.dec });
    R.back = null;
    if (T.back) {
      let src = T.back;
      try {      // 뒷벽은 살짝 흐리게 (멀리 있는 느낌)
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const g = c.getContext('2d');
        if ('filter' in g) { g.filter = 'blur(1.1px)'; g.drawImage(T.back, 0, 0); src = c; }
      } catch (e) { src = T.back; }
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      R.back = GLX.texture(w, h, { src });
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    this.T = T;
  },
  detach() {
    const T = this.T, gl = GLX.gl;
    if (!T || !T._r3) { this.T = null; return; }
    const R = T._r3;
    for (const t of [R.tex, R.deco, R.back]) if (t) gl.deleteTexture(t.t);
    for (const m of R.mesh) if (m) { gl.deleteBuffer(m.buf); gl.deleteVertexArray(m.vao); }
    T._r3 = null; this.T = null;
  },
  markDirty(T, x, y, w, h) {
    const P = T._r3.pend;
    if (P.length > 80) { P.length = 0; P.push([0, 0, T.w, T.h]); P.full = true; return; }
    if (P.full) return;
    P.push([Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h)]);
  },
  flush(T) {
    const R = T._r3, P = R.pend;
    if (!P.length) return;
    R.pend = [];
    for (const [x, y, w, h] of P) this.region(T, x - 3, y - 3, x + w + 3, y + h + 3);
  },
  region(T, x0, y0, x1, y1) {
    const R = T._r3, gl = GLX.gl, w = T.w, h = T.h;
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
    if (x1 <= x0 || y1 <= y0) return;
    this.compute(T, x0, y0, x1, y1);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, w); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
    gl.bindTexture(gl.TEXTURE_2D, R.tex.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0, y1 - y0, gl.RGBA, gl.UNSIGNED_BYTE, R.col);
    gl.bindTexture(gl.TEXTURE_2D, R.deco.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0, y1 - y0, gl.RGBA, gl.UNSIGNED_BYTE, R.dec);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    const C = R3.CH, a0 = Math.max(0, Math.floor((x0 - 1) / C)), a1 = Math.min(R.ncx - 1, Math.floor((x1 + 2) / C));
    const b0 = Math.max(0, Math.floor((y0 - 1) / C)), b1 = Math.min(R.ncy - 1, Math.floor((y1 + 2) / C));
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) R.mdirty[b * R.ncx + a] = 1;
  },

  // [x0,x1) × [y0,y1) 범위의 '부드러운 지형' 데이터를 다시 만든다.
  //  알파 = 3×3 가중 평균한 채움 정도 → 이 값의 등고선이 매끄러운 윤곽이 된다
  //  색   = 경계 보존 스무딩: 3×3 평균색을 기준으로, 5×5 이웃 중 색이 비슷한 것끼리만 섞는다
  //         (도트의 점묘 노이즈는 사라지고 풀 · 흙 · 바위의 경계는 또렷하게 남는다)
  //  dec  = 웜이 지나가는 장식(풀 · 꽃)과 가벼운 소품(나무 · 팻말 · 울타리)
  compute(T, x0, y0, x1, y1) {
    const mat = T.mat, pix = T.pix, w = T.w, h = T.h, R = T._r3;
    const gx0 = Math.max(0, x0 - 2), gx1 = Math.min(w, x1 + 2), gy0 = Math.max(0, y0 - 2), gy1 = Math.min(h, y1 + 2), gw = gx1 - gx0, gh = gy1 - gy0;
    if (!this.tmp || this.tmp.length < gw * gh * 4) this.tmp = new Float32Array(gw * gh * 4);
    if (!this.lut) { this.lut = new Float32Array(256); for (let i = 0; i < 256; i++) this.lut[i] = Math.exp(-(i * 64 + 32) / 968); }
    const G = this.tmp, LUT = this.lut, F = R.field, CO = R.col, DE = R.dec;
    // 1) 3×3: 기준색(G) · 채움 정도 · 장식
    for (let y = gy0; y < gy1; y++) {
      const inY = y >= y0 && y < y1, ya = y > 0 ? y - 1 : 0, yb = y < h - 1 ? y + 1 : h - 1;
      for (let x = gx0; x < gx1; x++) {
        let s = 0, c = 0, r = 0, g = 0, b = 0, ds = 0, dc = 0, dr = 0, dg = 0, db = 0;
        const xa = x > 0 ? x - 1 : 0, xb = x < w - 1 ? x + 1 : w - 1;
        for (let yy = ya; yy <= yb; yy++) {
          const row = yy * w, ky = yy === y ? 2 : 1;
          for (let xx = xa; xx <= xb; xx++) {
            const i = row + xx, p = pix[i];
            if (mat[i] && mat[i] < MAT_PROP) { c++; r += p & 255; g += (p >> 8) & 255; b += (p >> 16) & 255; s += xx === x ? ky * 2 : ky; }
            else if (p) { dc++; dr += p & 255; dg += (p >> 8) & 255; db += (p >> 16) & 255; ds += xx === x ? ky * 2 : ky; }
          }
        }
        const o = ((y - gy0) * gw + (x - gx0)) * 4;
        if (c) { G[o] = r / c; G[o + 1] = g / c; G[o + 2] = b / c; G[o + 3] = 1; } else G[o + 3] = 0;
        if (inY && x >= x0 && x < x1) {
          const i = y * w + x, j = i * 4, f = Math.round((s / 16) * 255);
          F[i] = f; CO[j + 3] = f;
          if (dc) { DE[j] = dr / dc; DE[j + 1] = dg / dc; DE[j + 2] = db / dc; } else { DE[j] = DE[j + 1] = DE[j + 2] = 0; }
          DE[j + 3] = Math.round((ds / 16) * 255);
        }
      }
    }
    // 2) 5×5: 비슷한 색끼리만 섞기
    for (let y = y0; y < y1; y++) {
      const ya = Math.max(gy0, y - 2), yb = Math.min(gy1 - 1, y + 2);
      for (let x = x0; x < x1; x++) {
        const o = ((y - gy0) * gw + (x - gx0)) * 4, j = (y * w + x) * 4, has = G[o + 3] > 0;
        const cr = G[o], cg = G[o + 1], cb = G[o + 2];
        let sw = 0, r = 0, g = 0, b = 0;
        const xa = Math.max(gx0, x - 2), xb = Math.min(gx1 - 1, x + 2);
        for (let yy = ya; yy <= yb; yy++) {
          let q = ((yy - gy0) * gw + (xa - gx0)) * 4;
          for (let xx = xa; xx <= xb; xx++, q += 4) {
            if (G[q + 3] === 0) continue;
            let k = 1;
            if (has) {
              const d0 = G[q] - cr, d1 = G[q + 1] - cg, d2 = G[q + 2] - cb, dd = (d0 * d0 + d1 * d1 + d2 * d2) >> 6;
              if (dd > 255) continue;
              k = LUT[dd];
            }
            sw += k; r += G[q] * k; g += G[q + 1] * k; b += G[q + 2] * k;
          }
        }
        if (sw > 0) { CO[j] = r / sw; CO[j + 1] = g / sw; CO[j + 2] = b / sw; } else { CO[j] = CO[j + 1] = CO[j + 2] = 0; }
      }
    }
  },

  // 3D 모드의 지형 옆면: 윤곽선(등고선)을 따라 세운 벽. 64×64 칸씩 나눠 바뀐 곳만 다시 만든다
  buildChunk(T, cx, cy) {
    const R = T._r3, F = R.field, CO = R.col, w = T.w, h = T.h, TH = R3.TH, C = R3.CH, gl = GLX.gl;
    const f = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : F[j * w + i]);
    const fb = (x, y) => {
      const u = x - 0.5, v = y - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
      return (f(i, j) * (1 - a) + f(i + 1, j) * a) * (1 - b) + (f(i, j + 1) * (1 - a) + f(i + 1, j + 1) * a) * b;
    };
    const out = [], zf = R3.ZF, zb = R3.ZB;
    const vert = (p, z, k) => out.push(p[0], p[1], z, p[2], p[3], 0, p[4] * k, p[5] * k, p[6] * k);
    for (let j = cy * C - 1; j < cy * C + C - 1; j++) {
      for (let i = cx * C - 1; i < cx * C + C - 1; i++) {
        const v0 = f(i, j), v1 = f(i + 1, j), v2 = f(i + 1, j + 1), v3 = f(i, j + 1);
        const code = (v0 >= TH ? 1 : 0) | (v1 >= TH ? 2 : 0) | (v2 >= TH ? 4 : 0) | (v3 >= TH ? 8 : 0);
        if (code === 0 || code === 15) continue;
        const pt = (e) => {
          let x, y;
          if (e === 0) { x = i + 0.5 + (TH - v0) / (v1 - v0); y = j + 0.5; }
          else if (e === 1) { x = i + 1.5; y = j + 0.5 + (TH - v1) / (v2 - v1); }
          else if (e === 2) { x = i + 0.5 + (TH - v3) / (v2 - v3); y = j + 1.5; }
          else { x = i + 0.5; y = j + 0.5 + (TH - v0) / (v3 - v0); }
          let gx = fb(x + 0.7, y) - fb(x - 0.7, y), gy = fb(x, y + 0.7) - fb(x, y - 0.7);
          const l = Math.hypot(gx, gy) || 1;
          gx /= -l; gy /= -l;                                      // 바깥쪽(빈 곳)을 향하는 법선
          const sx = clamp(Math.floor(x - gx * 1.3), 0, w - 1), sy = clamp(Math.floor(y - gy * 1.3), 0, h - 1), q = (sy * w + sx) * 4;
          let r = CO[q], g = CO[q + 1], b = CO[q + 2];
          if (r + g + b === 0) { const q2 = (clamp(Math.floor(y), 0, h - 1) * w + clamp(Math.floor(x), 0, w - 1)) * 4; r = CO[q2] || 90; g = CO[q2 + 1] || 80; b = CO[q2 + 2] || 80; }
          return [x, y, gx, gy, r / 255, g / 255, b / 255];
        };
        for (const [ea, eb] of R3_MS[code]) {
          const p = pt(ea), q = pt(eb);
          vert(p, zf, 1); vert(q, zf, 1); vert(q, zb, 0.6);
          vert(p, zf, 1); vert(q, zb, 0.6); vert(p, zb, 0.6);
        }
      }
    }
    const k = cy * R.ncx + cx, old = R.mesh[k];
    if (old) { gl.deleteBuffer(old.buf); gl.deleteVertexArray(old.vao); }
    R.mesh[k] = out.length ? GLX.mesh(new Float32Array(out)) : null;
    R.mdirty[k] = 0;
  },

  // ── 인스턴스 사각형 쌓기 ──────────────────────────────────
  //  shape: 0 부드러운 원 · 1 또렷한 원 · 2 사각형 · 3 고리 / add: 1 이면 빛처럼 더해진다
  put(x, y, z, hw, hh, ang, c, a, shape, add) {
    if (this.nInst >= R3.PMAX) return;
    const I = this.inst, o = this.nInst++ * 12;
    I[o] = x; I[o + 1] = y; I[o + 2] = z; I[o + 3] = shape;
    I[o + 4] = hw; I[o + 5] = hh; I[o + 6] = ang; I[o + 7] = add || 0;
    I[o + 8] = c[0]; I[o + 9] = c[1]; I[o + 10] = c[2]; I[o + 11] = a * (c.length > 3 ? c[3] : 1);
  },
  line(x0, y0, x1, y1, z, hw, c, a, add) {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy);
    if (l < 0.01) return;
    this.put((x0 + x1) / 2, (y0 + y1) / 2, z, l / 2 + hw * 0.5, hw, Math.atan2(dy, dx), c, a, 2, add);
  },
  drawInst(vp) {
    const gl = GLX.gl, P = this.pPart;
    if (!this.nInst) return;
    gl.useProgram(P.p);
    gl.uniformMatrix4fv(P.u.uVP, false, vp);
    gl.bindVertexArray(this.pVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst.subarray(0, this.nInst * 12));
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.nInst);
    gl.bindVertexArray(null);
    this.nInst = 0;
  },

  // 모델 → 월드 변환 (모델은 y 가 위, 월드는 y 가 아래)
  base(x, y, z, yaw = 0, s = 1, rx = 0, rz = 0) {
    let m = M4.mul(M4.trans(x, y, z), M4.scale(s, -s, s));
    if (rz) m = M4.mul(m, M4.rotZ(rz));
    if (rx) m = M4.mul(m, M4.rotX(rx));
    if (yaw) m = M4.mul(m, M4.rotY(yaw));
    return m;
  },

  // ── 한 프레임 ─────────────────────────────────────────────
  render(g, dt) {
    if (!this.ready) this.init();
    const gl = GLX.gl, T = g.terrain;
    if (this.T !== T) { this.detach(); this.attach(T); }
    this.flush(T);
    const R = T._r3, is3d = g.gfx === '3d', vw = g.viewW, vh = g.viewH, L = g.level, t = g.time;
    let shx = 0, shy = 0;
    if (g.shake > 0.4 && Save.data.shake) { shx = rand(-1, 1) * g.shake; shy = rand(-1, 1) * g.shake; }
    const cam = this.cam = { x: g.cam.x + shx, y: g.cam.y + shy };
    const theme = L.theme || 'front', LT = R3_LIGHT[theme];
    const light = [-0.35, -0.75, 0.56];

    // 투영: z = 0 평면이 화면에 그대로 놓인다. 3D 는 눈이 화면 가운데보다 조금 위에 있어 땅 윗면이 보인다
    const D = R3.D, ex = cam.x + vw / 2, ey = cam.y + vh * 0.24;
    const vp = new Float32Array(16);
    vp[0] = 2 / vw; vp[5] = -2 / vh; vp[15] = 1;
    if (is3d) {
      const A = (2 * (ex - cam.x)) / vw - 1, B = 1 - (2 * (ey - cam.y)) / vh;
      vp[8] = -A / D; vp[12] = A - (2 * ex) / vw;
      vp[9] = -B / D; vp[13] = B + (2 * ey) / vh;
      vp[10] = -(2 + 320 / D) / 480; vp[14] = 1 + 400 / D + 400 * vp[10];
      vp[11] = -1 / D;
    } else {
      vp[12] = -(2 * cam.x) / vw - 1; vp[13] = (2 * cam.y) / vh + 1;
      vp[10] = -1 / 240; vp[14] = -160 / 240;
    }
    this.vp = vp;
    const zF = is3d ? R3.ZF : -5, px = g.pxScale || 1;

    GLX.target(null);
    gl.disable(gl.CULL_FACE); gl.frontFace(gl.CCW); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1) 배경
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    let P = this.pBg;
    gl.useProgram(P.p);
    gl.uniform2f(P.u.uRes, vw, vh); gl.uniform2f(P.u.uCam, cam.x, cam.y - L.bgRef);
    gl.uniform1f(P.u.uT, t); gl.uniform1i(P.u.uTheme, R3_THEME[theme] || 0);
    gl.uniform1f(P.u.uWind, g.wind || 0);
    GLX.fullQuad();

    // 2) 뒷벽 · 장식 · 지형 앞면 (같은 셰이더, 종류만 다르게)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    P = this.pPlane;
    const plane = (kind, tex, z, th) => {
      gl.useProgram(P.p);
      gl.uniformMatrix4fv(P.u.uVP, false, vp);
      gl.uniform4f(P.u.uRect, 0, 0, T.w, T.h); gl.uniform1f(P.u.uZ, z);
      gl.uniform2f(P.u.uSize, T.w, T.h); gl.uniform1i(P.u.uKind, kind);
      gl.uniform1f(P.u.uTH, th); gl.uniform1f(P.u.uPx, px); gl.uniform1f(P.u.u3d, is3d ? 1 : 0);
      gl.uniform3fv(P.u.uLight, light); gl.uniform3fv(P.u.uAmb, LT.amb); gl.uniform3fv(P.u.uSun, LT.sun);
      gl.uniform3f(P.u.uLine, 0.13, 0.09, 0.16);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.t); gl.uniform1i(P.u.uTex, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, R.tex.t); gl.uniform1i(P.u.uFld, 1);
      gl.activeTexture(gl.TEXTURE0);
      GLX.fullQuad();
    };
    if (R.back) plane(0, R.back, is3d ? R3.ZB : -22, 0);
    gl.enable(gl.DEPTH_TEST);
    plane(2, R.deco, is3d ? R3.ZDECO : -8, 0.2);

    // 3) 지형 옆면 (3D)
    const S = { vp, light, amb: LT.amb, sun: LT.sun, toon: is3d ? 0 : 1, eye: [ex, ey, D] };
    if (is3d) {
      gl.disable(gl.BLEND);
      GLX.beginMeshes(S);
      const C = R3.CH, m = 30;
      const a0 = Math.max(0, Math.floor((cam.x - m + 1) / C)), a1 = Math.min(R.ncx - 1, Math.floor((cam.x + vw + m + 1) / C));
      const b0 = Math.max(0, Math.floor((cam.y - m + 1) / C)), b1 = Math.min(R.ncy - 1, Math.floor((cam.y + vh + m + 1) / C));
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
        const k = b * R.ncx + a;
        if (R.mdirty[k]) { this.buildChunk(T, a, b); gl.useProgram(GLX.meshProg.p); }
        if (R.mesh[k]) GLX.drawMesh(R.mesh[k], this.IDENT, null);
      }
      gl.enable(gl.BLEND);
    }
    plane(1, R.tex, zF, R3.TH / 255);

    // 4) 모델
    gl.disable(gl.BLEND);
    GLX.beginMeshes(S);
    this.entities(g, dt, is3d);

    // 5) 이펙트
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    this.effects(g, is3d);
    this.drawInst(vp);

    // 6) 물 · 용암 · 구름바다
    this.liquid(g, is3d, vp);
    gl.depthMask(true);

    // 7) 어둠 (빛이 닿는 곳만 보인다)
    gl.disable(gl.DEPTH_TEST);
    if (L.dark) this.darkness(g, cam);
    gl.disable(gl.BLEND);
  },

  // ── 2.5D 모드 ─────────────────────────────────────────────
  //  캐릭터 · 지형 · HUD 는 도트 그대로 (저해상도 캔버스를 텍스처로 올려 정수배 확대),
  //  그 사이에 폭발 · 연기 · 파편 · 투사체를 3D로 그려 넣는다. 폭발과 총구 화염은 도트 화면도 실시간으로 비춘다
  render25(g, dt) {
    if (!this.ready) this.init();
    const gl = GLX.gl, vw = g.viewW, vh = g.viewH, L = g.level, fx = g.fx, M = Models.misc;
    if (!this.pFrame) {
      this.pFrame = GLX.program(QUAD_VS, R3_FRAME_FS); this.pUI = GLX.program(QUAD_VS, R3_UI_FS);
      this.bgTex = GLX.texture(4, 4, { nearest: true }); this.frameTex = GLX.texture(4, 4, { nearest: true }); this.uiTex = GLX.texture(4, 4, { nearest: true });
      this.ball = GLX.mesh(new Geo().sphere(M4.ident(), '#ffffff', 1, 24));
    }
    const cam = this.cam = g.renderPixel(true);          // 도트 화면과 같은 (정수) 카메라를 쓴다
    for (const w of g.worms) w._rx = undefined;
    const C = (c) => { const v = this.col(c); return [v[0], v[1], v[2]]; }, WHITE = [1, 1, 1];

    // 도트 화면 → 텍스처
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, g.bgCanvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, this.frameTex.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, g.canvas);
    gl.bindTexture(gl.TEXTURE_2D, this.uiTex.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, g.uiCanvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    // 빛: 폭발 · 총구 화염 · 불붙은 투사체  (화면 좌표, 반지름, 세기) + 색
    const Ls = [], Cs = [], ML = [];
    const light = (x, y, r, i, c) => {
      const sx = x - cam.x, sy = y - cam.y;
      if (i <= 0.01 || Ls.length >= 64 || sx < -r || sx > vw + r || sy < -r || sy > vh + r) return;
      Ls.push(sx, sy, r, i); Cs.push(c[0], c[1], c[2]);
      if (ML.length < 12) ML.push([x, y, 14, r * 1.2, c[0] * i * 0.45, c[1] * i * 0.45, c[2] * i * 0.45]);
    };
    for (const b of fx.blasts) {
      const k = b.t / b.max;
      if (b.muzzle) light(b.x, b.y, 36, 0.9 * (1 - k * 0.5), [1, 0.8, 0.45]);
      else light(b.x, b.y, b.r * 3.4 + 16, Math.pow(1 - k, 1.4) * 1.15, k < 0.12 ? [1, 0.95, 0.82] : [1, 0.6, 0.26]);
    }
    for (const q of g.projs) {
      if (q.charged || q.type === 'mega') light(q.x, q.y, 34, 0.6, [0.75, 0.44, 1]);
      else if (q.def.trail || q.def.fuseFx) light(q.x, q.y, 24, 0.4, [1, 0.7, 0.35]);
    }

    GLX.target(null);
    gl.disable(gl.CULL_FACE); gl.frontFace(gl.CCW); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1) 먼 배경 (빛을 받지 않는다) → 지형 · 캐릭터 (빛을 받는다)
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    let P = this.pUI;
    gl.useProgram(P.p);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex.t); gl.uniform1i(P.u.uTex, 0);
    GLX.fullQuad();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    P = this.pFrame;
    gl.useProgram(P.p);
    gl.bindTexture(gl.TEXTURE_2D, this.frameTex.t); gl.uniform1i(P.u.uTex, 0);
    gl.uniform2f(P.u.uRes, vw * HD.K, vh * HD.K); gl.uniform1f(P.u.uK, HD.K);
    const nL = Ls.length / 4, la = new Float32Array(64), lc = new Float32Array(48);
    la.set(Ls); lc.set(Cs);
    gl.uniform1i(P.u.uN, nL); gl.uniform4fv(P.u.uL, la); gl.uniform3fv(P.u.uC, lc);
    GLX.fullQuad();
    gl.disable(gl.BLEND);

    // 투영: 도트 화면과 똑같이 겹치는 평행 투영
    const vp = new Float32Array(16);
    vp[0] = 2 / vw; vp[5] = -2 / vh; vp[15] = 1;
    vp[12] = -(2 * cam.x) / vw - 1; vp[13] = (2 * cam.y) / vh + 1;
    vp[10] = -1 / 240; vp[14] = -160 / 240;
    this.vp = vp;
    const LT = R3_LIGHT[L.theme || 'front'];
    const S = { vp, light: [-0.35, -0.75, 0.56], amb: LT.amb, sun: LT.sun, toon: 0, eye: [cam.x + vw / 2, cam.y + vh / 2, R3.D], lights: ML };

    // 2) 입체로 그리는 것: 투사체 · 불덩이 · 파편
    gl.enable(gl.DEPTH_TEST);
    GLX.beginMeshes(S);
    for (const q of g.projs) {
      const mesh = Models.proj[q.type] || M.sphere;
      const m = q.def.fuseFx ? this.base(q.x, q.y, 0, 0.4, 0.95, 0.3)
        : M4.mulAll(M4.trans(q.x, q.y, 0), M4.rotZ(q.angle), M4.scale(1, -1, 1), M4.rotX(q.def.spin ? 0 : q.age * 9));
      GLX.drawMesh(mesh, m, { outline: 0.5, flash: q.def.fuse && q.fuse < 1 && Math.floor(q.age * 10) % 2 ? 0.5 : 0 });
    }
    const ball = (x, y, z, r, c, emis, a) => GLX.drawMesh(this.ball, M4.mul(M4.trans(x, y, z), M4.scale(r, r, r * 0.5)), { tint: c, emis, alpha: a });
    const lump = (b, k, rr, c, emis, a) => {              // 폭발 한 덩이: 가운데 공 + 둘레의 혹들
      const r = b.r, spread = 0.7 + k * 0.9;
      ball(b.x, b.y, 0, r * rr, c, emis, a);
      for (let i = 0; i < b.lobes.length; i++) {
        const l = b.lobes[i];
        ball(b.x + l[0] * r * l[2] * spread, b.y + l[1] * r * l[2] * spread - k * r * 0.25, ((i * 7) % 5 - 2) * r * 0.12, r * l[3] * rr, c, emis, a);
      }
    };
    const mixc = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    for (const b of fx.blasts) {
      if (b.muzzle) continue;
      const k = b.t / b.max;
      if (k < 0.1) lump(b, k, 1.05, WHITE, 1, 1);
      else if (k < 0.5) { const kk = (k - 0.1) / 0.4; lump(b, k, 1 - kk * 0.15, mixc(C('#ffb23a'), C('#c8421a'), kk), 0.82 - kk * 0.3, 1); }
    }
    for (const q of fx.parts) {
      if (q.kind !== 'debris' || q.x < cam.x - 10 || q.x > cam.x + vw + 10 || q.y < cam.y - 10 || q.y > cam.y + vh + 10) continue;
      const sz = (q.size || 1) * 1.3 + 0.5, a = q.x * 0.3 + q.life * 7;
      GLX.drawMesh(M.box, M4.mulAll(M4.trans(q.x, q.y, 2), M4.rotZ(a), M4.rotX(a * 1.3), M4.scale(sz, sz, sz)), { tint: C(q.color), alpha: q.stuck ? Math.min(1, q.life * 2) : 1 });
    }
    // 반투명: 식어 가는 폭발 연기 · 연기 파티클 (빛을 받아 둥글게 보인다) · 영혼
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    for (const b of fx.blasts) {
      if (b.muzzle) continue;
      const k = b.t / b.max;
      if (k >= 0.5) { const kk = (k - 0.5) / 0.5; lump(b, k, 0.85 - kk * 0.25, mixc(C('#5e3a2c'), C('#3e3a40'), Math.min(1, kk * 2)), 0.2 * (1 - kk), 0.9 * (1 - kk)); }
    }
    for (const q of fx.parts) {
      if (q.kind !== 'smoke' || q.x < cam.x - 20 || q.x > cam.x + vw + 20 || q.y < cam.y - 30 || q.y > cam.y + vh + 30) continue;
      const k = 1 - q.life / q.max, a = Math.min(1, (q.life / q.max) * 1.4) * 0.8, rr = q.size * (1 + k * 1.4) + 0.5;
      ball(q.x, q.y, 3, rr, q.col ? C(q.col) : q.shade ? [0.36, 0.36, 0.41] : [0.66, 0.66, 0.71], q.col ? 0.35 : 0, a);
    }
    for (const gh of fx.ghosts) {
      const k = gh.t / gh.max, a = 0.8 * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
      GLX.drawMesh(M.ghost, this.base(gh.x + Math.sin(gh.t * 5 + gh.p) * 2.5, gh.y - gh.t * 24, 1, -0.3, 1.1), { emis: 0.8, alpha: a });
    }

    // 3) 빛나는 것: 총구 화염 · 불티 · 폭발의 뜨거운 속 · 충격파 · 총알 궤적 (항상 맨 위에)
    gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.hd2d = true;
    try { this.effects(g, false); } finally { this.hd2d = false; }
    this.drawInst(vp);
    gl.depthMask(true);

    // 4) 어둠 → 5) 도트 UI
    if (L.dark) this.darkness(g, cam);
    P = this.pUI;
    gl.useProgram(P.p);
    gl.bindTexture(gl.TEXTURE_2D, this.uiTex.t); gl.uniform1i(P.u.uTex, 0);
    GLX.fullQuad();
    gl.disable(gl.BLEND);
  },

  // ── 모델로 그리는 것들 ────────────────────────────────────
  entities(g, dt, is3d) {
    const gl = GLX.gl, t = g.time, M = Models.misc, OL = is3d ? 0 : 0.45, cam = this.cam, vw = g.viewW;
    const vis = (x, m = 60) => x > cam.x - m && x < cam.x + vw + m;
    const tilt = is3d ? 0.12 : 0.3;
    const dr = (mesh, m, o) => GLX.drawMesh(mesh, m, o || (OL ? { outline: OL } : null));

    // 탈출 지점
    const gl0 = g.level.goal, gcx = (gl0.x0 + gl0.x1) / 2, gy = gl0.y, locked = !!g.bossAlive();
    if (vis(gcx, 140)) {
      const blink = Math.floor(t * 3) % 2;
      for (const x of [gl0.x0 + 2, gl0.x1 - 2]) GLX.drawMesh(M.sphere, this.base(x, gy - 1, 0, 0, 1.3), { tint: blink ? [1, 0.29, 0.23] : [0.35, 0.1, 0.1], emis: blink ? 1 : 0.3 });
      if (gl0.kind === 'lift') {
        dr(M.rail, this.base(gcx, gy, 0));
        const cy = gy - (locked ? 58 : 0) + (locked ? 0 : Math.sin(t * 2) * 0.6);
        dr(M.lift, this.base(gcx, cy, 0));
        const top = gy - 120;
        GLX.drawMesh(M.box, M4.mul(M4.trans(gcx, (cy - 22 + top) / 2, 0), M4.scale(0.7, cy - 22 - top, 0.7)), { tint: [0.42, 0.35, 0.23] });
        GLX.drawMesh(M.sphere, this.base(gcx, cy - 24.5, 2, 0, 1.5), { tint: locked ? (blink ? [1, 0.29, 0.23] : [0.35, 0.1, 0.1]) : [0.37, 0.88, 0.35], emis: 1 });
      } else {
        const hx = gcx + 4, hy = gy - (locked ? 62 : 44) + Math.sin(t * 2) * 2;
        const b = this.base(hx, hy, 0, is3d ? -0.35 : -0.25, 1, tilt * 0.6, Math.sin(t * 1.3) * 0.04);
        dr(M.heli, b);
        GLX.drawMesh(M.rotor, M4.mulAll(b, M4.trans(0, 9.3, 0), M4.rotY(t * 26)), { alpha: 1 });
        GLX.drawMesh(M.tailRotor, M4.mulAll(b, M4.trans(-21.5, 4.5, 1.2), M4.rotZ(t * 30)), null);
      }
    }
    // 작업등
    if (g.level.lamps) for (const l of g.level.lamps) if (vis(l.x)) GLX.drawMesh(M.lamp, this.base(l.x, l.y, -2, 0, 1.15), { emis: 0.55 });
    // 체크포인트 깃발
    for (const c of g.checkpoints) {
      if (!vis(c.x)) continue;
      dr(M.pole, this.base(c.x, c.y, -1));
      const wv = Math.sin(t * 5 + c.x) * 0.35;
      GLX.drawMesh(M.flag, M4.mul(this.base(c.x + 0.6, c.y - 20, -1), M4.rotY(wv)), { tint: c.active ? [0.37, 0.88, 0.35] : [0.78, 0.78, 0.82], outline: OL * 0.7 });
    }
    for (const gr of g.graves) if (vis(gr.x)) dr(M.grave, this.base(gr.x, gr.y, -1.5, is3d ? -0.3 : -0.2, 1, tilt * 0.5));
    for (const b of g.barrels) {
      if (!vis(b.x)) continue;
      const hot = b.fuse >= 0 && Math.floor(t * 20) % 2;
      GLX.drawMesh(M.barrel, this.base(b.x, b.y, 0, 0.4, 1, tilt * 0.6), { outline: OL, flash: hot ? 0.6 : 0 });
    }
    for (const it of g.items) {
      if (!vis(it.x)) continue;
      const mesh = Models.item[it.kind] || Models.item.weapon;
      if (it.kind === 'power') {
        const bob = Math.sin(it.t * 3) * 2 - 4;
        GLX.drawMesh(mesh, this.base(it.x, it.y - 4 + bob, 0, it.t * 2.4, 1), { emis: 0.55, outline: OL });
        continue;
      }
      const s = it.kind === 'radio' ? 0.72 : it.kind === 'ammo' ? 0.9 : 0.95;
      const yaw = 0.5 + (is3d ? Math.sin(it.t * 0.9) * 0.35 : 0);
      dr(mesh, this.base(it.x, it.y, 0, yaw, s, tilt));
      if (it.chute) dr(M.chute, this.base(it.x, it.y - 19, 0, it.t * 0.3, 1, tilt * 0.5));
    }
    // 웜
    for (const e of g.enemies) this.worm(e, g, dt, is3d, OL);
    const p = g.player;
    if (!p.dead && !(p.invuln > 0 && Math.floor(p.invuln * 12) % 2 === 0)) this.worm(p, g, dt, is3d, OL);
    // 닌자로프 갈고리
    if (p.rope) {
      const r = p.rope, hx = r.state === 'fly' ? r.hx : r.anchors[0].x, hy = r.state === 'fly' ? r.hy : r.anchors[0].y;
      dr(M.hook, this.base(hx, hy, 0, t * (r.state === 'fly' ? 14 : 0), 0.8));
    }
    // 투사체
    for (const q of g.projs) {
      const mesh = Models.proj[q.type] || M.sphere;
      let m;
      if (q.def.fuseFx) m = this.base(q.x, q.y, 0, 0.4, 0.95, tilt);
      else m = M4.mulAll(M4.trans(q.x, q.y, 0), M4.rotZ(q.angle), M4.scale(1, -1, 1), M4.rotX(q.def.spin ? 0 : q.age * 9));
      const blinkF = q.def.fuse && q.fuse < 1 && Math.floor(q.age * 10) % 2 ? 0.5 : 0;
      GLX.drawMesh(mesh, m, { outline: OL, flash: blinkF });
    }
    // 폭격기
    for (const s of g.supports) {
      if (s.cargo) {        // 보급 수송기: 지형 뒤쪽 하늘을 난다
        if (s.gone) continue;
        const b = this.base(s.x, s.y, -14, s.dir > 0 ? 0 : Math.PI, 1.0, -0.32);
        dr(M.cargo, b);
        for (const ez of [-17, -9, 9, 17]) GLX.drawMesh(M.prop, M4.mulAll(b, M4.trans(8.6, 2.9, ez), M4.rotX(s.t * 40 + ez), M4.scale(1, 0.8, 1)), null);
        continue;
      }
      const b = this.base(s.x, s.y, 0, s.dir > 0 ? 0 : Math.PI, 1.05, -0.35);
      dr(s.hostile ? M.plane_e : M.plane, b);
      GLX.drawMesh(M.prop, M4.mulAll(b, M4.trans(13.3, 0, 0), M4.rotX(s.t * 40)), null);
    }
    // 반투명한 것: 발밑 그림자 · 영혼
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    for (const w of g.worms) {
      if (w.dead || !w.grounded || !vis(w.x)) continue;
      GLX.drawMesh(M.sphere, M4.mul(M4.trans(w._rx === undefined ? w.x : w._rx, w.y + 0.25, 0), M4.scale(5.6, 0.22, is3d ? 4.2 : 1)), { tint: [0.06, 0.04, 0.1], emis: 1, alpha: 0.3 });
    }
    for (const gh of g.fx.ghosts) {
      const k = gh.t / gh.max, a = 0.8 * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
      GLX.drawMesh(M.ghost, this.base(gh.x + Math.sin(gh.t * 5 + gh.p) * 2.5, gh.y - gh.t * 24, 1, -0.3, 1.1), { emis: 0.8, alpha: a });
    }
    gl.depthMask(true); gl.disable(gl.BLEND);
  },

  worm(w, g, dt, is3d, OL) {
    if (w.dead) return;
    const cam = this.cam;
    if (w.x < cam.x - 60 || w.x > cam.x + g.viewW + 60 || w.y < cam.y - 80 || w.y > cam.y + g.viewH + 80) { w._rx = undefined; return; }
    // 정수 좌표로 움직이는 웜을 부드럽게 따라간다
    if (w._rx === undefined || Math.abs(w._rx - w.x) > 6 || Math.abs(w._ry - w.y) > 6) { w._rx = w.x; w._ry = w.y; }
    else if (!w.grounded || w.rope) { w._rx = w.x; w._ry = w.y; }      // 공중 · 로프: 이미 스텝 보간된 좌표 그대로 (뒤처지면 끊겨 보인다)
    else {
      const k = Math.min(1, dt * 34); w._rx += (w.x - w._rx) * k; w._ry += (w.y - w._ry) * k;
      w._rx = clamp(w._rx, w.x - 1.5, w.x + 1.5); w._ry = clamp(w._ry, w.y - 1.5, w.y + 1.5);
    }
    const A = is3d ? 0.6 : 0.36, tgt = w.facing > 0 ? -A : -Math.PI + A;
    if (w._yaw === undefined) w._yaw = tgt; else w._yaw += (tgt - w._yaw) * Math.min(1, dt * 16);
    const x = w._rx, y = w._ry;
    const flash = w.flash > 0 && Math.floor(w.flash * 24) % 2 === 0 ? 0.85 : 0;
    const s = w.sp.s3, hs = w.sp.top ? s : 0.84, hy = w.sp.top ? 6 * s : w.sp.c;   // 종(種)별 모델 크기 · 무기 크기 · 무기를 드는 높이
    drawWormModel(this.base(x, y, 0, w._yaw, s), { skin: w.skin, frame: w.frameName(), t: w.animT, blink: w.blink > 0, flash, outline: OL });
    const held = (key, ang, fwd) => {
      const mesh = Models.held[key];
      if (!mesh) return;
      const back = Math.cos(ang) < 0;
      const m = M4.mulAll(M4.trans(x + w.facing, y - hy, 3.6), M4.rotZ(ang), M4.scale(hs, back ? hs : -hs, hs), M4.trans((fwd || 0) - 1, 0, 0));
      GLX.drawMesh(mesh, m, { outline: OL, flip: back, flash });
    };
    if (w.isPlayer) {
      if (w.targeting) { GLX.drawMesh(Models.held.radio, this.base(x + w.facing * 5.5, y - 3, 3, -0.4, 0.62), { outline: OL }); return; }
      const wd = w.weaponDef;
      if (wd.kind === 'place') { GLX.drawMesh(Models.held.dynamite, this.base(x + w.facing * 5.5, y - 2.5, 3, 0.3, 0.8), { outline: OL }); return; }
      const h = HELD[wd.id];
      if (h) held(h[0], w.aim, h[3]);
    } else if (w.alert) {
      const a = w.state === 'aim' || w.burst ? w.aimA : (w.facing > 0 ? -0.15 : Math.PI + 0.15);
      const h = ENEMY_HELD[w.kind];
      if (h) held(h[0], a, h[3]);
    }
  },

  // ── 이펙트 (폭발 · 연기 · 총알 궤적 · 밧줄 · 바람) ─────────
  effects(g, is3d) {
    const cam = this.cam, vw = g.viewW, vh = g.viewH, t = g.time, fx = g.fx, C = (s) => this.col(s);
    const WHITE = [1, 1, 1, 1], p = g.player;

    const H = this.hd2d;       // 2.5D: 도트 화면이 이미 그린 것(기류 · 등불 · 밧줄 · 눈발)과 입체로 그린 것(불덩이 · 연기 · 파편)은 건너뛴다
    // 상승 기류
    if (!H && g.level.updrafts) for (const u of g.level.updrafts) {
      if (u.x > cam.x + vw + 20 || u.x + u.w < cam.x - 20) continue;
      this.put(u.x + u.w / 2, u.y + u.h / 2, -3, u.w * 0.8, u.h * 0.62, 0, WHITE, 0.1, 0, 0);
      const n = Math.max(4, Math.round(u.w / 5));
      for (let i = 0; i < n; i++) {
        const hx = hash2(i, u.x, 5), len = 5 + hash2(i, u.y, 6) * 9;
        const k = ((t * (70 + hx * 60) + hash2(i, 3, u.x) * u.h) % u.h) / u.h;
        const x = u.x + 2 + hash2(i, 9, u.x) * (u.w - 4) + Math.sin(t * 3 + i) * 1.2, y = u.y + (1 - k) * u.h;
        this.put(x, y + len / 2, -2, 0.45, len / 2, 0, WHITE, 0.5 * Math.sin(k * Math.PI), 2, 0);
      }
      const ax = u.x + u.w / 2, ay = Math.min(u.y + u.h, CFG.WATER_Y) - 8, ac = C(Math.floor(t * 4) % 2 ? '#ffe46a' : '#c8a83a');
      this.put(ax, ay - 1, 1, 0.5, 3, 0, ac, 1, 2, 0);
      this.line(ax, ay - 4.4, ax - 2.6, ay - 1.8, 1, 0.5, ac, 1, 0); this.line(ax, ay - 4.4, ax + 2.6, ay - 1.8, 1, 0.5, ac, 1, 0);
    }
    // 작업등 빛무리
    if (!H && g.level.lamps) for (const l of g.level.lamps) {
      if (l.x < cam.x - 60 || l.x > cam.x + vw + 60) continue;
      this.put(l.x, l.y + 4, -1, 20, 20, 0, [1, 0.72, 0.34], 0.2 + 0.03 * Math.sin(t * 7 + l.x), 0, 1);
    }
    // 아이템 · 오버차지 · 강화탄의 빛
    if (!H) for (const it of g.items) if (it.kind === 'power') this.put(it.x, it.y - 11.6 + Math.sin(it.t * 3) * 2, -4, 9, 9, 0, [0.88, 0.48, 1], 0.4 + Math.sin(it.t * 6) * 0.12, 0, 1);
    if (!p.dead && p.overcharge > 0) this.put(p.cx, p.cy, -5, 13, 13, 0, [0.75, 0.44, 1], 0.5 + Math.sin(t * 14) * 0.15, 0, 1);
    for (const q of g.projs) if (q.charged || q.type === 'mega') this.put(q.x, q.y, -3, q.type === 'mega' ? 9 : 6, q.type === 'mega' ? 9 : 6, 0, [0.75, 0.44, 1], 0.55 + Math.sin(q.age * 30) * 0.2, 0, 1);

    // 밧줄
    if (!H && p.rope) {
      const r = p.rope, hx = p.cx, hy = p.cy, c0 = C('#8a6234'), c1 = C('#f0d8a0');
      if (r.state === 'fly') this.line(hx, hy, r.hx, r.hy, 0.5, 0.6, c1, 1, 0);
      else {
        const pts = [...r.anchors, { x: hx, y: hy }];
        for (let i = 0; i < pts.length - 1; i++) {
          this.line(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, 0.5, 0.95, c0, 1, 0);
          this.line(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, 0.6, 0.42, c1, 1, 0);
        }
      }
    }
    // 낙하산 줄
    if (!H) for (const it of g.items) if (it.chute) { const c = C('#d8d8e0'); this.line(it.x - 3.5, it.y - 8, it.x - 7.5, it.y - 19, 0, 0.25, c, 0.9, 0); this.line(it.x + 3.5, it.y - 8, it.x + 7.5, it.y - 19, 0, 0.25, c, 0.9, 0); }

    // 폭발
    for (const b of fx.blasts) {
      const k = b.t / b.max, x = b.x, y = b.y;
      if (b.muzzle) {
        const a = b.a || 0, ca = Math.cos(a), sa = Math.sin(a);
        this.put(x + ca * 2, y + sa * 2, 4, 7, 7, 0, [1, 0.72, 0.3], 0.55, 0, 1);
        this.put(x + ca * 3, y + sa * 3, 4, 4.5, 1.5, a, [1, 0.96, 0.78], 1, 1, 0.5);
        this.put(x + ca * 2, y + sa * 2, 4, 1.2, 3, a, [1, 0.85, 0.5], 0.9, 1, 0.5);
        continue;
      }
      const r = b.r, spread = 0.7 + k * 0.9;
      const blob = (rr, c, a, add) => {
        if (rr <= 0.03) return;
        this.put(x, y, 3, r * rr, r * rr, 0, c, a, 1, add || 0);
        for (const l of b.lobes) this.put(x + l[0] * r * l[2] * spread, y + l[1] * r * l[2] * spread - k * r * 0.25, 3, r * l[3] * rr, r * l[3] * rr, 0, c, a, 1, add || 0);
      };
      this.put(x, y, 3, r * 2.3, r * 2.3, 0, [1, 0.7, 0.35], 0.5 * (1 - k), 0, 1);       // 주변을 밝히는 빛
      if (H) {                    // 불덩이는 입체로 그렸다: 여기서는 뜨겁게 빛나는 속만 덧칠한다
        if (k >= 0.1 && k < 0.5) {
          const kk = (k - 0.1) / 0.4;
          this.put(x, y - k * r * 0.2, 3, r * (0.95 - kk * 0.3), r * (0.95 - kk * 0.3), 0, C('#ffb03a'), 0.75 * (1 - kk * 0.5), 0, 1);
          this.put(x, y - k * r * 0.2, 3, r * (0.55 - kk * 0.3), r * (0.55 - kk * 0.3), 0, C('#fff2b8'), 0.95 * (1 - kk * 0.4), 0, 1);
        } else if (k >= 0.5) {
          const kk = (k - 0.5) / 0.5;
          this.put(x, y - k * r * 0.25, 3, r * (0.6 - kk * 0.4), r * (0.6 - kk * 0.4), 0, C('#e0601a'), 0.6 * (1 - kk), 0, 1);
        }
      } else if (k < 0.1) blob(1.05, WHITE, 1);
      else if (k < 0.5) {
        const kk = (k - 0.1) / 0.4;
        blob(1 - kk * 0.15, C('#c8421a'), 1); blob(0.86 - kk * 0.2, C('#ff8a22'), 1); blob(0.62 - kk * 0.3, C('#ffd24a'), 1); blob(0.36 - kk * 0.3, C('#fff6c8'), 1);
      } else {
        const kk = (k - 0.5) / 0.5;
        blob(0.85 - kk * 0.25, C('#4a3c40'), 0.85 * (1 - kk)); blob(0.5 - kk * 0.5, C('#e0601a'), 1 - kk); blob(0.28 - kk * 0.3, C('#ffc03a'), 1 - kk);
      }
      if (k < 0.6) {
        const rr = r * (1 + k * 1.6);
        this.put(x, y, 3, rr, rr, 0, WHITE, 0.6 * (1 - k / 0.6), 3, 0);
      }
    }
    // 파티클
    for (const q of fx.parts) {
      if (q.x < cam.x - 20 || q.x > cam.x + vw + 20 || q.y < cam.y - 30 || q.y > cam.y + vh + 30) continue;
      if (H && (q.kind === 'smoke' || q.kind === 'debris' || q.kind === 'spr')) continue;
      if (q.kind === 'smoke') {
        const k = 1 - q.life / q.max, a = Math.min(1, (q.life / q.max) * 1.4) * 0.7, rr = q.size * (1 + k * 1.4) + 0.4;
        this.put(q.x, q.y, 2, rr, rr, 0, q.col ? this.col(q.col) : q.shade ? [0.29, 0.29, 0.33] : [0.52, 0.52, 0.56], a, 1, 0);
        if (rr >= 2) this.put(q.x - rr * 0.22, q.y - rr * 0.22, 2, rr * 0.62, rr * 0.62, 0, q.colL ? this.col(q.colL) : q.shade ? [0.42, 0.42, 0.47] : [0.69, 0.69, 0.74], a, 1, 0);
      } else if (q.kind === 'spr') {
        this.put(q.x, q.y - 2, 2, 3.4, 2.6, q.life * 5, [0.36, 0.42, 0.3], q.stuck ? Math.min(1, q.life * 2) : 1, 1, 0);
      } else if (q.kind === 'dust') {
        this.put(q.x, q.y, 2, 0.75, 0.75, 0, C(q.color), Math.min(1, (q.life / q.max) * 1.5) * 0.8, 1, 0);
      } else {
        const a = q.stuck ? Math.min(1, q.life * 2) : 1, s = (q.size || 1) * 0.62 + 0.2, hot = q.kind === 'fire' || q.kind === 'spark';
        if (hot) { this.put(q.x, q.y, 2, s * 2.6, s * 2.6, 0, C(q.color), a * 0.35, 0, 1); this.put(q.x, q.y, 2, s, s, 0, C(q.color), a, 1, 0.4); }
        else if (q.kind === 'debris') this.put(q.x, q.y, 2, s, s, q.x * 0.3 + q.life * 6, C(q.color), a, 2, 0);
        else this.put(q.x, q.y, 2, s, s, 0, C(q.color), a, 1, 0);
      }
    }
    // 총알 궤적
    for (const tr of fx.tracers) {
      const a = 1 - tr.t / tr.max, c = C(tr.color);
      this.line(tr.x0, tr.y0, tr.x1, tr.y1, 2, 1.3, c, a * 0.3, 1);
      this.line(tr.x0, tr.y0, tr.x1, tr.y1, 2, 0.42, c, a, 0.6);
    }
    // 돌풍: 화면을 가로지르는 눈발
    if (!H && g.level.gust) {
      const k = clamp(Math.abs(g.wind) / g.level.gust.force, 0, 1);
      if (k >= 0.25) {
        const dir = Math.sign(g.wind) || 1, n = Math.round(40 * k);
        for (let i = 0; i < n; i++) {
          const sp = 260 + hash2(i, 1, 7) * 240, len = 5 + hash2(i, 2, 7) * 12;
          const x = (((hash2(i, 3, 7) * (vw + 60) + dir * t * sp) % (vw + 60)) + vw + 60) % (vw + 60) - 30;
          const y = (hash2(i, 4, 7) * vh + t * (30 + hash2(i, 5, 7) * 40)) % vh;
          this.put(cam.x + x, cam.y + y, 5, len / 2, 0.4, dir * 0.12, WHITE, (0.25 + hash2(i, 6, 7) * 0.4) * k, 2, 0);
        }
      }
    }
    // 용암에서 튀는 불티
    if (!H && g.level.liquid === 'lava' && Math.random() < 0.25 && CFG.WATER_Y - cam.y < vh + 10) {
      fx.add({ kind: 'spark', x: cam.x + rand(0, vw), y: CFG.WATER_Y, vx: rand(-8, 8), vy: rand(-70, -25), grav: 0.25, drag: 0.6, life: rand(0.5, 1.1), color: choose(['#ffd84a', '#ff8a22', '#fff3a0']), size: 1 });
    }
  },

  liquid(g, is3d, vp) {
    const gl = GLX.gl, cam = this.cam, vw = g.viewW, vh = g.viewH, P = this.pLiq, Q = LIQUIDS[g.level.liquid || 'water'];
    const wy = CFG.WATER_Y;
    if (wy - cam.y > vh + 70) return;
    const kind = g.level.liquid === 'lava' ? 1 : g.level.liquid === 'cloud' ? 2 : 0;
    const a = this.col(Q.a), b = this.col(Q.b), c = this.col(Q.c), ln = this.col(Q.line), fo = this.col(Q.foam);
    gl.useProgram(P.p);
    gl.uniformMatrix4fv(P.u.uVP, false, vp);
    gl.uniform1f(P.u.uY, wy); gl.uniform1f(P.u.uT, g.time * Q.sp); gl.uniform1i(P.u.uKind, kind);
    gl.uniform1f(P.u.uAmp, is3d ? 0 : Q.amp);
    gl.uniform3f(P.u.uCa, a[0], a[1], a[2]); gl.uniform3f(P.u.uCb, b[0], b[1], b[2]); gl.uniform3f(P.u.uCc, c[0], c[1], c[2]);
    gl.uniform3f(P.u.uLine, ln[0], ln[1], ln[2]); gl.uniform3f(P.u.uFoam, fo[0], fo[1], fo[2]);
    gl.uniform2f(P.u.uAl, a[3], c[3]);
    const zf = is3d ? 26 : 40, x0 = cam.x - 120, x1 = cam.x + vw + 120;
    if (is3d) {
      // 구름 바다(5스테이지)만 지평선까지, 물 · 용암은 지형 뒤쪽에서 곧 끝난다 (뒤 배경의 산이 보이게)
      gl.uniform1i(P.u.uTop, 1); gl.uniform4f(P.u.uA, x0, x1, 0, 0); gl.uniform2f(P.u.uZ, zf, kind === 2 ? -330 : -84);
      GLX.fullQuad();
    }
    gl.uniform1i(P.u.uTop, 0); gl.uniform4f(P.u.uA, x0, x1, wy - 48, wy + vh + 120); gl.uniform2f(P.u.uZ, zf, zf);
    GLX.fullQuad();
  },

  // 어둠: 도트 모드와 같은 규칙 (빛의 위치 · 크기도 같다)
  darkness(g, cam) {
    const gl = GLX.gl, P = this.pDark, vw = g.viewW, vh = g.viewH, t = g.time, D = this.col(g.level.dark.color);
    const Ls = [], Gs = [];
    const light = (x, y, r, a = 1) => {
      const sx = x - cam.x, sy = y - cam.y;
      if (sx < -r || sx > vw + r || sy < -r || sy > vh + r || Ls.length >= 160) return;
      Ls.push(sx, sy, r, a);
    };
    const p = g.player;
    if (!p.dead) { light(p.cx, p.cy, 88 + Math.sin(t * 9) * 1.5); Gs.push(p.cx - cam.x, p.cy - cam.y, 44, 0.1); }
    if (g.level.lamps) for (const l of g.level.lamps) {
      light(l.x, l.y + 3, 62 + Math.sin(t * 7 + l.x) * 2 + Math.sin(t * 13 + l.y) * 1.5, 0.92);
      const sx = l.x - cam.x, sy = l.y + 3 - cam.y;
      if (sx > -40 && sx < vw + 40 && sy > -40 && sy < vh + 40 && Gs.length < 48) Gs.push(sx, sy, 30, 0.24 + 0.04 * Math.sin(t * 7 + l.x));
    }
    for (const b of g.fx.blasts) { const k = b.t / b.max; if (b.muzzle) light(b.x, b.y, 30, 0.85); else light(b.x, b.y, b.r * (3.4 - k), 1 - k * 0.8); }
    for (const q of g.projs) light(q.x, q.y, q.def.trail || q.def.fuseFx ? 24 : 13, 0.8);
    for (const e of g.enemies) if (!e.dead && e.alert) light(e.cx, e.cy, e.state === 'aim' ? 38 : e.t.boss ? 44 : 27, 0.8);
    for (const it of g.items) light(it.x, it.y - 5, 15, 0.55);
    for (const b of g.barrels) if (b.fuse >= 0) light(b.x, b.y - 5, 26, 0.9);
    for (const cp of g.checkpoints) light(cp.x, cp.y - 12, cp.active ? 34 : 22, 0.6);
    const gl0 = g.level.goal;
    light((gl0.x0 + gl0.x1) / 2, gl0.y - 16, 58, 0.9);
    const nL = Math.min(40, Ls.length / 4), nG = Math.min(12, Gs.length / 4);
    const la = new Float32Array(160), ga = new Float32Array(48);
    la.set(Ls.slice(0, nL * 4)); ga.set(Gs.slice(0, nG * 4));
    gl.useProgram(P.p);
    gl.uniform2f(P.u.uRes, vw, vh); gl.uniform4f(P.u.uCol, D[0], D[1], D[2], D[3]);
    gl.uniform1i(P.u.uN, nL); gl.uniform4fv(P.u.uL, la);
    gl.uniform1i(P.u.uNG, nG); gl.uniform4fv(P.u.uG, ga);
    gl.uniform1f(P.u.uLava, g.level.liquid === 'lava' ? CFG.WATER_Y - cam.y : 1e6);
    GLX.fullQuad();
  },
};

// ── 셰이더 ────────────────────────────────────────────────────
const R3_PLANE_VS = `#version 300 es
layout(location=0) in vec2 aPos;
uniform mat4 uVP; uniform vec4 uRect; uniform float uZ;
out vec2 vW;
void main() { vec2 t = aPos * 0.5 + 0.5; vW = mix(uRect.xy, uRect.zw, t); gl_Position = uVP * vec4(vW, uZ, 1.0); }`;

// uKind 0 = 뒷벽, 1 = 지형 앞면, 2 = 장식.  지형은 '채움 정도'(알파)의 등고선 uTH 에서 잘라 매끄러운 윤곽을 만든다
const R3_PLANE_FS = `#version 300 es
precision highp float;
in vec2 vW; out vec4 o;
uniform sampler2D uTex, uFld; uniform vec2 uSize; uniform int uKind; uniform float uTH, uPx, u3d;
uniform vec3 uLight, uAmb, uSun, uLine;
// 흐릿한 색을 몇 단계의 또렷한 색면으로 나눈다 (경계는 매끄러운 곡선이 된다)
vec3 poster(vec3 c, float n) {
  vec3 x = c * n, w = max(fwidth(x), 0.0005) * 0.9;
  return (floor(x) + smoothstep(0.5 - w, 0.5 + w, fract(x))) / n;
}
void main() {
  vec2 uv = vW / uSize;
  vec4 t = texture(uTex, uv);
  if (uKind == 0) {
    if (t.a < 0.01) discard;
    float sh = texture(uFld, (vW + vec2(-4.0, -6.5)) / uSize).a;       // 앞쪽 지형이 드리우는 그림자
    float k = 1.0 - (0.22 + 0.2 * u3d) * smoothstep(0.1, 0.8, sh);
    o = vec4(t.rgb * k * mix(1.0, 0.92, u3d), t.a);
    return;
  }
  float f = t.a, aa = max(fwidth(f), 0.004) * 0.75;
  float m = smoothstep(uTH - aa, uTH + aa, f);
  if (m < 0.02) discard;
  vec3 c = t.rgb;
  if (uKind == 1) {
    if (u3d < 0.5) {
      c = mix(c, c * 1.08 + 0.02, smoothstep(0.75, 1.0, f));
      c = mix(uLine, c, smoothstep(uTH + 0.03, uTH + 0.3, f));        // 윤곽선
    } else {
      vec2 g = vec2(dFdx(f), -dFdy(f)) * uPx;
      float edge = 1.0 - smoothstep(uTH, 0.97, f);
      vec3 n = normalize(vec3(-g * 3.2 * edge, 1.0));                  // 가장자리를 둥글게 깎은 것처럼
      float d = clamp(dot(n, uLight) * 0.5 + 0.5, 0.0, 1.0);
      c *= uAmb + uSun * d * d * 1.15;
    }
  } else {
    c = mix(c * (u3d > 0.5 ? 0.7 : 0.55), c, smoothstep(uTH, uTH + 0.25, f));
    if (u3d > 0.5) c *= uAmb + uSun * 0.62;
  }
  o = vec4(c * m, m);
}`;

const R3_LIQ_VS = `#version 300 es
layout(location=0) in vec2 aPos;
uniform mat4 uVP; uniform vec4 uA; uniform vec2 uZ; uniform int uTop; uniform float uY;
out vec3 vW;
void main() {
  vec2 t = aPos * 0.5 + 0.5;
  vec3 w = uTop == 1 ? vec3(mix(uA.x, uA.y, t.x), uY, mix(uZ.x, uZ.y, t.y)) : vec3(mix(uA.x, uA.y, t.x), mix(uA.z, uA.w, t.y), uZ.x);
  vW = w; gl_Position = uVP * vec4(w, 1.0);
}`;
const R3_LIQ_FS = `#version 300 es
precision highp float; precision highp int;
in vec3 vW; out vec4 o;
uniform int uTop, uKind; uniform float uY, uT, uAmp;
uniform vec3 uCa, uCb, uCc, uLine, uFoam; uniform vec2 uAl;
void main() {
  if (uTop == 1) {                                   // 3D: 수면
    float sh = sin(vW.x * 0.09 + vW.z * 0.23 + uT * 1.7) * sin(vW.x * 0.031 - vW.z * 0.11 - uT * 1.1);
    vec3 c = mix(mix(uCa, uLine, 0.55), uFoam, smoothstep(0.5, 0.9, sh) * 0.8);
    float far = smoothstep(-330.0, -60.0, vW.z);
    c = mix(uCb, c, 0.45 + 0.55 * far);
    float al = uKind == 0 ? 0.8 : 0.96;
    if (uKind != 2) al *= smoothstep(-84.0, -30.0, vW.z);          // 먼 쪽 가장자리는 스르르 사라진다
    o = vec4(c * al, al);
    return;
  }
  float wv = uKind == 2
    ? (-abs(sin(vW.x * 0.045 + uT * 0.8)) * 7.0 - abs(sin(vW.x * 0.11 - uT * 0.5)) * 3.0 + 4.0) / 3.2
    : sin(vW.x * 0.06 + uT * 2.2) * 1.2 + sin(vW.x * 0.13 - uT * 1.4) * 0.8;
  float d = vW.y - (uY + wv * uAmp);
  if (d < 0.0) {
    if (uKind != 1) discard;
    float gl = clamp(1.0 + d / 44.0, 0.0, 1.0);     // 용암의 열기
    o = vec4(vec3(1.0, 0.43, 0.12) * gl * gl * 0.3, 0.0);
    return;
  }
  float m = smoothstep(0.0, max(fwidth(d), 0.001), d);
  vec3 c = d < 7.0 ? mix(uCa, uCb, d / 7.0) : mix(uCb, uCc, clamp((d - 7.0) / 11.0, 0.0, 1.0));
  float al = mix(uAl.x, uAl.y, clamp(d / 18.0, 0.0, 1.0));
  float ln = 1.0 - smoothstep(1.3, 2.3, d);
  c = mix(c, uLine, ln); al = mix(al, 0.96, ln);
  float fo = step(0.56, fract((vW.x + uT * 6.0) / 9.0)) * (1.0 - smoothstep(0.5, 1.1, d));
  c = mix(c, uFoam, fo);
  float gl2 = fract(sin(floor(vW.x / 6.0) * 12.9898 + floor(uT * 2.5)) * 43758.5453);
  c = mix(c, uFoam, step(0.93, gl2) * smoothstep(3.0, 5.0, d) * (1.0 - smoothstep(6.0, 8.0, d)) * 0.5);
  o = vec4(c * al * m, al * m);
}`;

const R3_DARK_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform vec2 uRes; uniform vec4 uCol; uniform int uN, uNG; uniform vec4 uL[40]; uniform vec4 uG[12]; uniform float uLava;
void main() {
  vec2 p = vec2(vUV.x * uRes.x, (1.0 - vUV.y) * uRes.y);
  float dk = 1.0;
  for (int i = 0; i < 40; i++) {
    if (i >= uN) break;
    float k = length(p - uL[i].xy) / uL[i].z;
    float a = k < 0.42 ? 1.0 : k < 1.0 ? 1.0 - pow((k - 0.42) / 0.58, 1.25) : 0.0;
    dk *= 1.0 - a * uL[i].w;
  }
  dk *= 1.0 - clamp((p.y - (uLava - 85.0)) / 81.0, 0.0, 1.0) * 0.92;
  vec3 add = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    if (i >= uNG) break;
    float k = clamp(1.0 - length(p - uG[i].xy) / uG[i].z, 0.0, 1.0);
    add += vec3(1.0, 0.66, 0.3) * uG[i].w * k * k;
  }
  float al = uCol.a * dk;
  o = vec4(uCol.rgb * al + add, al);
}`;

const R3_PART_VS = `#version 300 es
layout(location=0) in vec2 aPos; layout(location=3) in vec4 aI0; layout(location=4) in vec4 aI1; layout(location=5) in vec4 aI2;
uniform mat4 uVP;
out vec2 vQ; out vec4 vC; out vec2 vS;
void main() {
  vec2 l = aPos * aI1.xy; float c = cos(aI1.z), s = sin(aI1.z);
  vec3 w = aI0.xyz + vec3(l.x * c - l.y * s, l.x * s + l.y * c, 0.0);
  vQ = aPos; vC = aI2; vS = vec2(aI0.w, aI1.w);
  gl_Position = uVP * vec4(w, 1.0);
}`;
const R3_PART_FS = `#version 300 es
precision highp float;
in vec2 vQ; in vec4 vC; in vec2 vS; out vec4 o;
void main() {
  float d = length(vQ), a = 1.0;
  if (vS.x < 0.5) { a = clamp(1.0 - d, 0.0, 1.0); a = a * a * (3.0 - 2.0 * a); }
  else if (vS.x < 1.5) { float fw = max(fwidth(d), 0.001); a = 1.0 - smoothstep(1.0 - fw * 1.5, 1.0, d); }
  else if (vS.x > 2.5) { float fw = max(fwidth(d), 0.001); a = smoothstep(0.86 - fw, 0.86, d) * (1.0 - smoothstep(1.0 - fw * 1.5, 1.0, d)); }
  a *= vC.a;
  if (a < 0.003) discard;
  o = vec4(vC.rgb * a, a * (1.0 - vS.y));
}`;

// 배경: 테마마다 하늘 · 해/달 · 구름 · 겹겹의 산(또는 나무 줄기 · 돌기둥 · 구름 띠)을 수식으로 그린다
// 2.5D: 지형 · 캐릭터 레이어에 빛을 입힌다. 밝기 변화를 높낮이로 보고(밝은 곳 = 솟은 곳, 빈 곳 = 낮은 곳) 빛이 오는 쪽 면이 더 밝아지게 한다
const R3_FRAME_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uK; uniform int uN; uniform vec4 uL[16]; uniform vec3 uC[16];
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
void main() {
  vec2 uv = vec2(vUV.x, 1.0 - vUV.y), px = 1.0 / uRes;
  vec4 tx = texture(uTex, uv);                         // 알파가 곱해진 색 (빈 곳 = 0)
  vec3 c = tx.rgb;
  if (uN > 0 && tx.a > 0.0) {
    vec2 p = (floor(uv * uRes) + 0.5) / uK;            // 도트 한 칸은 한 가지 밝기로 (격자가 흐려지지 않게). uRes = 그림 크기, p = 게임 픽셀
    float lx = lum(texture(uTex, uv + vec2(px.x, 0.0)).rgb) - lum(texture(uTex, uv - vec2(px.x, 0.0)).rgb);
    float ly = lum(texture(uTex, uv + vec2(0.0, px.y)).rgb) - lum(texture(uTex, uv - vec2(0.0, px.y)).rgb);
    vec3 n = normalize(vec3(-lx * 2.2, -ly * 2.2, 1.0));
    vec3 add = vec3(0.0);
    for (int i = 0; i < 16; i++) {
      if (i >= uN) break;
      vec2 d = uL[i].xy - p; float r = uL[i].z;
      float f = max(0.0, 1.0 - dot(d, d) / (r * r)); f *= f;
      float nl = clamp(dot(n, normalize(vec3(d, r * 0.3))), 0.0, 1.0);
      add += uC[i] * (uL[i].w * f * (0.35 + 1.1 * nl));
    }
    c = c * (1.0 + add * 1.25) + add * 0.06 * tx.a;
  }
  o = vec4(c, tx.a);
}`;
const R3_UI_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o; uniform sampler2D uTex;
void main() { o = texture(uTex, vec2(vUV.x, 1.0 - vUV.y)); }`;
const R3_BG_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform vec2 uRes, uCam; uniform float uT, uWind; uniform int uTheme;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm1(float x) { return n1(x) * 0.5 + n1(x * 2.03 + 7.1) * 0.25 + n1(x * 4.1 + 3.3) * 0.125 + n1(x * 8.3 + 1.7) * 0.0625; }
float fbm2(vec2 p) { return n2(p) * 0.5 + n2(p * 2.02 + 5.3) * 0.25 + n2(p * 4.05 + 1.9) * 0.125; }
vec3 hx(int c) { return vec3(float((c >> 16) & 255), float((c >> 8) & 255), float(c & 255)) / 255.0; }
vec3 grad3(vec3 a, vec3 b, vec3 c, float t) { return t < 0.5 ? mix(a, b, t * 2.0) : mix(b, c, t * 2.0 - 1.0); }
// 능선: 화면 좌표 p 가 능선 아래면 1.  par = 카메라를 따라 움직이는 정도(가까울수록 큼)
float ridgeY(vec2 p, float par, float base, float amp, float freq, float seed) {
  return base - fbm1((p.x + uCam.x * par) * freq + seed) * amp - uCam.y * par;
}
float ridge(vec2 p, float par, float base, float amp, float freq, float seed) { return smoothstep(-0.5, 0.5, p.y - ridgeY(p, par, base, amp, freq, seed)); }
// 세로 기둥(나무 줄기 · 돌기둥): x = 0 가운데 … 1 가장자리 바깥, y = 칸 번호
vec2 column(vec2 p, float par, float fr, float seed, float wmin, float wvar) {
  float x = (p.x + uCam.x * par) * fr + seed, cell = floor(x), fx = fract(x);
  float wdt = wmin + wvar * h1(cell * 3.1 + seed), ctr = 0.3 + 0.4 * h1(cell * 7.7 + seed);
  float yy = p.y + uCam.y * par;
  float sway = (n1(yy * 0.008 + cell * 1.7) - 0.5) * 0.14;
  return vec2((fx - ctr - sway) / (wdt * 0.5), fr / (wdt * 0.5));
}
// 뭉게구름 한 줄: q = 구름 좌표(px).  반환 = (가림, 아랫면 그늘)
vec2 puffRow(vec2 q, float seed) {
  float cw = 150.0, ci = floor(q.x / cw), m = 0.0, sh = 0.0;
  for (int k = -1; k <= 1; k++) {
    float id = ci + float(k);
    if (h1(id * 1.37 + seed) < 0.3) continue;
    float sc = 0.75 + h1(id * 5.1 + seed) * 0.7;
    vec2 d = (q - vec2((id + 0.5 + (h1(id * 2.1 + seed) - 0.5) * 0.6) * cw, 16.0 + h1(id * 3.3 + seed) * 58.0)) / sc;
    float v = max(max(1.0 - length(d - vec2(-14.0, 2.0)) / 10.0, 1.0 - length(d - vec2(-2.0, -4.0)) / 14.0),
                  max(1.0 - length(d - vec2(12.0, -1.0)) / 11.0, 1.0 - length(d - vec2(23.0, 3.0)) / 7.0));
    float a = smoothstep(0.0, 0.07 / sc, v) * (1.0 - smoothstep(6.4, 7.4, d.y));
    if (a > m) { m = a; sh = smoothstep(-4.0, 7.0, d.y); }
  }
  return vec2(m, sh);
}
// 산 3겹: 먼 산 · 눈 덮인 산 · 나무가 선 언덕 (색 · 패럴랙스는 도트 배경과 같다)
vec3 hills(vec3 c, vec2 p) {
  for (int L = 0; L < 3; L++) {
    float par = L == 0 ? 0.07 : L == 1 ? 0.12 : 0.32;
    float base = uRes.y * (L == 0 ? 0.58 : L == 1 ? 0.66 : 0.77), amp = L == 0 ? 42.0 : L == 1 ? 67.0 : 58.0;
    float fr = L == 0 ? 0.006 : L == 1 ? 0.009 : 0.016, seed = L == 0 ? 3.0 : L == 1 ? 11.0 : 23.0;
    float wx = p.x + uCam.x * par, yo = base - uCam.y * par;
    float f = fbm1(wx * fr + seed), d = p.y - (yo - f * amp);
    if (d < -12.0) continue;
    float sl = (fbm1((wx + 2.0) * fr + seed) - f) * amp * 0.5;          // 오른쪽으로 갈 때의 기울기 (+ = 올라감)
    vec3 col = L == 0 ? hx(0xc2d8ee) : L == 1 ? hx(0xa6c4e6) : hx(0x7cb79c);
    vec3 shd = L == 0 ? hx(0xb6cfe9) : L == 1 ? hx(0x93b4dc) : hx(0x68a58a);
    // 오른쪽이 내려가는 면은 능선 가까이에 그늘
    float band = smoothstep(1.0, 3.0, d) * (1.0 - smoothstep(9.0 + 7.0 * h1(floor(wx / 5.0) + seed), 20.0, d));
    vec3 lc = mix(col, shd, smoothstep(0.02, 0.1, -sl) * band);
    if (L == 1) {                                                        // 높은 봉우리에는 눈
      float th = min(6.0, (f - 0.52) * amp * 0.5) + sin(wx * 1.9) * 0.7;
      lc = mix(lc, hx(0xeef6ff), step(0.52, f) * (1.0 - smoothstep(th - 0.6, th + 0.6, d)));
    }
    if (L == 2) lc = mix(lc, hx(0x8cc4a8), smoothstep(0.02, 0.1, sl) * (1.0 - smoothstep(1.4, 2.6, d)));
    c = mix(c, lc, smoothstep(-0.5, 0.5, d));
    if (L == 2) {                                                        // 능선 위의 작은 나무
      float cell = floor(wx / 7.0);
      if (h1(cell * 1.31 + 5.0) < 0.45) {
        float x0 = (cell + 0.5) * 7.0, hg = 6.0 + h1(cell * 2.7 + 1.0) * 3.5;
        float ty = yo - fbm1(x0 * fr + seed) * amp + 1.5 - p.y, tx = abs(wx - x0);
        float tm = (1.0 - smoothstep(-0.5, 0.5, tx - (2.6 * (1.0 - ty / hg) + 0.3))) * step(-1.0, ty) * step(ty, hg);
        c = mix(c, hx(0x5a967c), tm);
      }
    }
  }
  return c;
}
void main() {
  vec2 p = vec2(vUV.x * uRes.x, (1.0 - vUV.y) * uRes.y);
  float sy = clamp((p.y + uCam.y * 0.12 + 40.0) / (uRes.y + 80.0), 0.0, 1.0);
  float t = uT;
  vec3 c;
  if (uTheme == 0 || uTheme == 1) {
    // 초원 · 숲: 도트 배경과 같은 구성 (하늘 → 해 → 뭉게구름 → 산 3겹, 숲은 그 앞에 나무 줄기)
    float sk = clamp((p.y + clamp(uCam.y * 0.25, 0.0, 200.0)) / 408.0, 0.0, 1.0);
    c = uTheme == 0 ? grad3(hx(0x3f7fd4), hx(0x80baec), hx(0xefeede), sk) : grad3(hx(0x2f6fc8), hx(0x70abe6), hx(0xdcebe6), sk);
    vec2 sp = vec2(uRes.x * 0.78 - uCam.x * 0.012, 34.0 - clamp(uCam.y, -300.0, 300.0) * 0.05);
    float sd = length(p - sp);
    c += vec3(1.0, 0.94, 0.7) * 0.4 * exp(-sd * 0.022);
    c = mix(c, vec3(1.0, 0.98, 0.86), 1.0 - smoothstep(14.5, 15.5, sd));
    vec2 cq = vec2(p.x + uCam.x * 0.06 - t * 4.5, p.y + uCam.y * 0.12);
    for (int R = 0; R < 3; R++) {
      vec2 q = vec2(cq.x + float(R) * 61.0, cq.y + float(R) * 135.0);
      if (q.y < -16.0 || q.y > 104.0) continue;
      vec2 pf = puffRow(q, float(R) * 40.0 + 1.0);
      c = mix(c, mix(vec3(1.0), hx(0xd6e4f6), pf.y), pf.x * 0.96);
    }
    c = hills(c, p);
    if (uTheme == 1) {
      float fade = clamp((uCam.y + 1500.0) / 380.0, 0.0, 1.0);      // 꼭대기 근처에서는 숲 위로 올라온 것처럼 사라진다
      for (int L = 0; L < 2; L++) {
        float par = L == 0 ? 0.10 : 0.26;
        vec2 q = column(p, par, L == 0 ? 0.011 : 0.006, float(L) * 17.0 + 2.0, 0.16, 0.2);
        float m = 1.0 - smoothstep(1.0 - q.y, 1.0 + q.y, abs(q.x));
        vec3 tc = L == 0 ? hx(0xa3bfd0) : hx(0x6f958f);
        tc *= 0.9 + 0.2 * smoothstep(1.0, -1.0, q.x);
        float al = (L == 0 ? 0.72 : 0.92) * fade;
        c = mix(c, tc, m * al);
        float lf = fbm2(vec2(p.x + uCam.x * par, p.y + uCam.y * par) * (L == 0 ? 0.019 : 0.012) + float(L) * 9.0);
        c = mix(c, L == 0 ? hx(0x9cc6b8) : hx(0x62a078), smoothstep(0.55, 0.58, lf) * al);
        c = mix(c, L == 0 ? hx(0xb2d6c6) : hx(0x80b98c), smoothstep(0.62, 0.65, lf) * al);
      }
      float sh = n1((p.x + p.y * 0.55 + uCam.x * 0.05) * 0.021 + t * 0.04);
      c += vec3(1.0, 0.98, 0.8) * smoothstep(0.58, 0.9, sh) * 0.1 * fade;
    }
  } else if (uTheme == 2) {
    float wy = uCam.y + p.y;                                  // 스테이지 기준 높이
    c = mix(hx(0x0e0b1a), hx(0x1d1022), sy);
    float glow = smoothstep(-320.0, 262.0, wy);
    c = mix(c, hx(0x6a2218), glow * glow * 0.85);
    for (int L = 0; L < 2; L++) {
      float par = L == 0 ? 0.12 : 0.28;
      vec2 q = column(p, par, L == 0 ? 0.013 : 0.007, float(L) * 31.0 + 5.0, 0.2, 0.3);
      float m = 1.0 - smoothstep(1.0 - q.y, 1.0 + q.y, abs(q.x));
      vec3 pc = L == 0 ? hx(0x1a1530) : hx(0x241c3a);
      pc *= 0.8 + 0.4 * smoothstep(1.0, -1.0, q.x);
      pc = mix(pc, hx(0x7a2a1c), glow * glow * 0.45);
      c = mix(c, pc, m);
    }
    vec2 e = vec2(p.x + uCam.x * 0.3, wy * 0.3 + p.y * 0.7 + t * 14.0);
    vec2 ci = floor(e / 26.0), cf = fract(e / 26.0);
    float r = h2(ci), ed = length(cf - vec2(0.2 + 0.6 * h2(ci + 3.0), 0.5));
    c += vec3(1.0, 0.55, 0.18) * step(0.72, r) * smoothstep(0.06, 0.0, ed) * (0.25 + 0.6 * glow);
  } else if (uTheme == 3) {
    c = grad3(hx(0x141a44), hx(0x64649a), hx(0xf0e0e0), sy);
    vec2 sg = p + vec2(uCam.x * 0.01, uCam.y * 0.03);
    vec2 si = floor(sg / 11.0), sf = fract(sg / 11.0);
    float sr = h2(si);
    c += vec3(0.92, 0.94, 1.0) * step(0.8, sr) * smoothstep(0.1, 0.0, length(sf - vec2(h2(si + 1.0), h2(si + 2.0)) * 0.8 - 0.1))
      * (0.4 + 0.6 * abs(sin(t * (0.6 + sr) + sr * 40.0))) * (1.0 - sy);
    float wx = p.x + uCam.x * 0.03;
    float y0 = 22.0 + sin(wx * 0.021 + t * 0.25) * 12.0 + sin(wx * 0.057 - t * 0.4) * 5.0 - uCam.y * 0.04;
    float hg = 22.0 + sin(wx * 0.09 + t * 0.9) * 7.0;
    float au = smoothstep(0.0, 6.0, p.y - y0) * (1.0 - smoothstep(0.0, hg, p.y - y0));
    c += mix(vec3(0.43, 0.94, 0.67), vec3(0.35, 0.67, 0.94), clamp((p.y - y0) / hg, 0.0, 1.0)) * au * (0.26 + 0.12 * sin(wx * 0.013 + t * 0.6));
    vec2 mp = vec2(uRes.x * 0.2 - uCam.x * 0.012, 50.0 - clamp(uCam.y, -300.0, 300.0) * 0.05);
    float md = length(p - mp);
    c += vec3(0.8, 0.85, 1.0) * 0.25 * exp(-md * 0.03);
    c = mix(c, hx(0xf4f0e0), smoothstep(11.5, 10.5, md));
    float ry = ridgeY(p, 0.04, uRes.y * 0.60, 96.0, 0.007, 4.0);
    c = mix(c, mix(hx(0xe8e8f8), hx(0x7a7ab0), smoothstep(4.0, 22.0, p.y - ry + n1(p.x * 0.2) * 6.0)), smoothstep(-0.5, 0.5, p.y - ry));
    ry = ridgeY(p, 0.09, uRes.y * 0.74, 80.0, 0.01, 14.0);
    c = mix(c, mix(hx(0xf2f2ff), hx(0x5e629e), smoothstep(3.0, 16.0, p.y - ry + n1(p.x * 0.3) * 5.0)), smoothstep(-0.5, 0.5, p.y - ry));
    ry = ridgeY(p, 0.18, uRes.y * 0.92, 50.0, 0.012, 27.0);
    c = mix(c, mix(hx(0xffffff), hx(0x464c86), smoothstep(2.0, 10.0, p.y - ry + n1(p.x * 0.4) * 4.0)), smoothstep(-0.5, 0.5, p.y - ry));
    vec2 sn = vec2(p.x + uCam.x * 0.4 - t * (18.0 + uWind * 1.5), p.y + uCam.y * 0.4 - t * 26.0);
    vec2 ni = floor(sn / 17.0), nf = fract(sn / 17.0);
    c += vec3(1.0) * step(0.55, h2(ni)) * smoothstep(0.07, 0.0, length(nf - vec2(h2(ni + 5.0), h2(ni + 9.0)) * 0.8 - 0.1)) * 0.7;
  } else {
    c = grad3(hx(0x2a2458), hx(0xa04884), hx(0xfedc7c), sy);
    vec2 sp = vec2(uRes.x * 0.3 - uCam.x * 0.012, uRes.y * 0.64 - uCam.y * 0.05);
    float sd = length(p - sp);
    c += vec3(1.0, 0.75, 0.4) * 0.5 * exp(-sd * 0.014);
    c = mix(c, hx(0xfff0c0), smoothstep(35.0, 33.5, sd));
    for (int L = 0; L < 3; L++) {
      float fl = float(L), par = 0.05 + fl * 0.07;
      float x = (p.x + uCam.x * par - t * (2.0 + fl * 2.5)) * (0.008 - fl * 0.0015) + fl * 13.0;
      float top = uRes.y * (0.66 + fl * 0.13) - uCam.y * par - (fbm1(x) * 0.7 + 0.3 * abs(sin(x * 3.1))) * (34.0 + fl * 10.0);
      vec3 cc = L == 0 ? hx(0xc4607c) : L == 1 ? hx(0xea8c6c) : hx(0xfbd0a8);
      float m = smoothstep(-0.6, 0.6, p.y - top);
      cc = mix(cc * 1.12, cc * 0.86, smoothstep(0.0, 40.0, p.y - top));
      c = mix(c, cc, m);
    }
    float lt = fract(t * 0.23);
    c += vec3(1.0, 0.94, 0.86) * step(lt, 0.035) * step(h1(floor(t * 0.23) + 3.0), 0.6) * 0.14 * smoothstep(uRes.y * 0.4, uRes.y * 0.8, p.y);
  }
  o = vec4(c, 1.0);
}`;
