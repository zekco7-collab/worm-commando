'use strict';
// ─────────────────────────────────────────────────────────────
//  WebGL2 기반: 행렬 · 도형 생성 · 셰이더 · 공용 메시 셰이더
//   (깔끔한 2D / 3D 그래픽 모드와 월드맵이 함께 쓴다. 외부 라이브러리 없음)
// ─────────────────────────────────────────────────────────────
const M4 = {
  ident() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  mulAll(...ms) { let o = ms[0]; for (let i = 1; i < ms.length; i++) o = M4.mul(o, ms[i]); return o; },
  trans(x, y, z) { const m = M4.ident(); m[12] = x; m[13] = y; m[14] = z; return m; },
  scale(x, y = x, z = x) { const m = M4.ident(); m[0] = x; m[5] = y; m[10] = z; return m; },
  rotX(a) { const m = M4.ident(), c = Math.cos(a), s = Math.sin(a); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; },
  rotY(a) { const m = M4.ident(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; },
  rotZ(a) { const m = M4.ident(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; },
  // 이동 · 회전(Z→Y→X 순) · 크기를 한 번에
  trs(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    let m = M4.trans(x, y, z);
    if (ry) m = M4.mul(m, M4.rotY(ry));
    if (rx) m = M4.mul(m, M4.rotX(rx));
    if (rz) m = M4.mul(m, M4.rotZ(rz));
    if (sx !== 1 || sy !== 1 || sz !== 1) m = M4.mul(m, M4.scale(sx, sy, sz));
    return m;
  },
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1; m[14] = (2 * far * near) / (near - far);
    return m;
  },
  ortho(l, r, b, t, n, f) {
    const m = M4.ident();
    m[0] = 2 / (r - l); m[5] = 2 / (t - b); m[10] = -2 / (f - n);
    m[12] = -(r + l) / (r - l); m[13] = -(t + b) / (t - b); m[14] = -(f + n) / (f - n);
    return m;
  },
  lookAt(ex, ey, ez, tx, ty, tz) {
    let fx = tx - ex, fy = ty - ey, fz = tz - ez;
    let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
    let sx = fy * 0 - fz * 1, sy = fz * 0 - fx * 0, sz = fx * 1 - fy * 0;       // f × up(0,1,0)
    l = Math.hypot(sx, sy, sz); sx /= l; sy /= l; sz /= l;
    const ux = sy * fz - sz * fy, uy = sz * fx - sx * fz, uz = sx * fy - sy * fx;
    const m = M4.ident();
    m[0] = sx; m[4] = sy; m[8] = sz; m[1] = ux; m[5] = uy; m[9] = uz; m[2] = -fx; m[6] = -fy; m[10] = -fz;
    m[12] = -(sx * ex + sy * ey + sz * ez); m[13] = -(ux * ex + uy * ey + uz * ez); m[14] = fx * ex + fy * ey + fz * ez;
    return m;
  },
  // 점 변환 (w 나눗셈 포함) → [x, y, z, w]
  apply(m, x, y, z) {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w, w];
  },
};

function hex3(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ── 도형 묶음: 여러 기본 도형을 색·변환과 함께 하나의 메시로 굽는다 ──
//   정점 = 위치3 + 법선3 + 색3 (삼각형 나열, 인덱스 없음)
class Geo {
  constructor() { this.v = []; }
  _push(P, N, mat, col) {
    const c = typeof col === 'string' ? hex3(col) : col;
    // 법선은 역전치 행렬로 (비균등 크기에도 맞게)
    const a = mat[0], b = mat[4], cc = mat[8], d = mat[1], e = mat[5], f = mat[9], g = mat[2], h = mat[6], i = mat[10];
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + cc * C || 1;
    const n00 = A / det, n01 = B / det, n02 = C / det;
    const n10 = (cc * h - b * i) / det, n11 = (a * i - cc * g) / det, n12 = (b * g - a * h) / det;
    const n20 = (b * f - cc * e) / det, n21 = (cc * d - a * f) / det, n22 = (a * e - b * d) / det;
    for (let k = 0; k < P.length; k += 3) {
      const x = P[k], y = P[k + 1], z = P[k + 2], nx = N[k], ny = N[k + 1], nz = N[k + 2];
      let ox = n00 * nx + n01 * ny + n02 * nz, oy = n10 * nx + n11 * ny + n12 * nz, oz = n20 * nx + n21 * ny + n22 * nz;
      const l = Math.hypot(ox, oy, oz) || 1;
      this.v.push(mat[0] * x + mat[4] * y + mat[8] * z + mat[12], mat[1] * x + mat[5] * y + mat[9] * z + mat[13], mat[2] * x + mat[6] * y + mat[10] * z + mat[14],
        ox / l, oy / l, oz / l, c[0], c[1], c[2]);
    }
    return this;
  }
  box(mat, col, sx = 1, sy = 1, sz = 1) {
    const P = [], N = [], hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const F = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (const n of F) {
      const u = n[0] ? [0, 1, 0] : [1, 0, 0], w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      const q = (su, sw) => [(n[0] + u[0] * su + w[0] * sw) * hx, (n[1] + u[1] * su + w[1] * sw) * hy, (n[2] + u[2] * su + w[2] * sw) * hz];
      const a = q(-1, -1), b = q(1, -1), c = q(1, 1), d = q(-1, 1);
      for (const p of [a, b, c, a, c, d]) { P.push(...p); N.push(...n); }
    }
    return this._push(P, N, mat, col);
  }
  // 구 (seg: 둘레 분할). top/bot 으로 일부만 (반구 등): 위도 범위 0(위)~1(아래)
  sphere(mat, col, r = 1, seg = 12, top = 0, bot = 1) {
    const P = [], N = [], rings = Math.max(3, Math.round(seg * 0.6 * (bot - top)) + 1);
    const pt = (u, v) => { const th = u * TAU, ph = v * Math.PI; return [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)]; };
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
      const v0 = top + (bot - top) * (j / rings), v1 = top + (bot - top) * ((j + 1) / rings), u0 = i / seg, u1 = (i + 1) / seg;
      const a = pt(u0, v0), b = pt(u1, v0), c = pt(u1, v1), d = pt(u0, v1);
      for (const p of [a, b, c, a, c, d]) { P.push(p[0] * r, p[1] * r, p[2] * r); N.push(...p); }
    }
    return this._push(P, N, mat, col);
  }
  // 원기둥/원뿔: y축 방향, 아래 반지름 r0 (y=0) → 위 반지름 r1 (y=h)
  cyl(mat, col, r0 = 1, r1 = 1, h = 1, seg = 10, caps = true) {
    const P = [], N = [], sl = (r0 - r1) / h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const q = [[c0 * r0, 0, s0 * r0, c0, s0], [c1 * r0, 0, s1 * r0, c1, s1], [c1 * r1, h, s1 * r1, c1, s1], [c0 * r1, h, s0 * r1, c0, s0]];
      for (const k of [0, 2, 1, 0, 3, 2]) { P.push(q[k][0], q[k][1], q[k][2]); N.push(q[k][3], sl, q[k][4]); }
      if (caps) {
        if (r0 > 0) { P.push(0, 0, 0, c0 * r0, 0, s0 * r0, c1 * r0, 0, s1 * r0); N.push(0, -1, 0, 0, -1, 0, 0, -1, 0); }
        if (r1 > 0) { P.push(0, h, 0, c1 * r1, h, s1 * r1, c0 * r1, h, s0 * r1); N.push(0, 1, 0, 0, 1, 0, 0, 1, 0); }
      }
    }
    return this._push(P, N, mat, col);
  }
  // 임의 삼각형 나열 (면 법선 자동)
  tris(P, mat, col) {
    const N = [];
    for (let k = 0; k < P.length; k += 9) {
      const ux = P[k + 3] - P[k], uy = P[k + 4] - P[k + 1], uz = P[k + 5] - P[k + 2], vx = P[k + 6] - P[k], vy = P[k + 7] - P[k + 1], vz = P[k + 8] - P[k + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      N.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    }
    return this._push(P, N, mat, col);
  }
  // 정점마다 색이 다른 삼각형 (지형용): P 9개 + 색 9개씩
  rawTri(p, n, c) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2]); return this; }
  data() { return new Float32Array(this.v); }
}

const GLX = {
  ok: false, gl: null,
  init(canvas) {
    let gl = null;
    try { gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
    this.gl = gl; this.ok = !!gl; this.canvas = canvas;
    if (!gl) return false;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.meshProg = this.program(MESH_VS, MESH_FS);
    this.quad = this.rawBuffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]), [[0, 2]]);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    return true;
  },
  program(vs, fs) {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n'));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.bindAttribLocation(p, 1, 'aNor'); gl.bindAttribLocation(p, 2, 'aCol');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i), name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  },
  // attrs: [[location, size], ...] 순서대로 끼워 넣은 버퍼
  rawBuffer(data, attrs, dynamic = false) {
    const gl = this.gl, vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    const stride = attrs.reduce((s, a) => s + a[1], 0) * 4;
    let off = 0;
    for (const [loc, size] of attrs) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); off += size * 4; }
    gl.bindVertexArray(null);
    return { vao, buf, n: data.length / (stride / 4), stride: stride / 4 };
  },
  mesh(geo) { return this.rawBuffer(geo instanceof Geo ? geo.data() : geo, [[0, 3], [1, 3], [2, 3]]); },
  texture(w, h, o = {}) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const f = o.nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    if (o.src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, o.src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, o.data || null);
    return { t, w, h };
  },
  // 화면 밖 그림판 (색 + 깊이). 도트 모드의 저해상도 렌더링, 3D 모드의 후처리에 쓴다
  fbo(w, h, nearest = true) {
    const gl = this.gl, fb = gl.createFramebuffer(), tex = this.texture(w, h, { nearest });
    const rb = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.t, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, tex, rb, w, h };
  },
  target(f) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f ? f.fb : null);
    gl.viewport(0, 0, f ? f.w : this.canvas.width, f ? f.h : this.canvas.height);
  },
  // 전체 화면 사각형을 prog 로 그린다 (uniform 은 호출 전에 설정)
  fullQuad() { const gl = this.gl; gl.bindVertexArray(this.quad.vao); gl.drawArrays(gl.TRIANGLES, 0, 6); },
  // 저해상도 그림을 화면에 확대 (도트 모드): 색 단계를 줄이고 격자 디더를 넣어 도트 느낌을 낸다
  blitPixel(f) {
    const gl = this.gl;
    if (!this.blitProg) this.blitProg = this.program(QUAD_VS, BLIT_FS);
    const u = this.blitProg.u;
    this.target(null);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(this.blitProg.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, f.tex.t);
    gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uRes, f.w, f.h);
    this.fullQuad();
  },
  // 메시 그리기 공통 상태. S = { vp, light:[x,y,z], amb:[r,g,b], sun:[r,g,b], toon, fog:[r,g,b,start,end], lights:[[x,y,z,r, cr,cg,cb]...], eye:[x,y,z] }
  beginMeshes(S) {
    const gl = this.gl, P = this.meshProg, u = P.u;
    gl.useProgram(P.p);
    gl.uniformMatrix4fv(u.uVP, false, S.vp);
    gl.uniform3fv(u.uLight, S.light); gl.uniform3fv(u.uAmb, S.amb); gl.uniform3fv(u.uSun, S.sun);
    gl.uniform1f(u.uToon, S.toon || 0);
    gl.uniform4fv(u.uFog, S.fog ? [S.fog[0], S.fog[1], S.fog[2], S.fog[4] > 0 ? 1 : 0] : [0, 0, 0, 0]);
    gl.uniform2fv(u.uFogR, S.fog ? [S.fog[3], S.fog[4]] : [0, 1]);
    gl.uniform3fv(u.uEye, S.eye || [0, 0, 1000]);
    const L = S.lights || [], n = Math.min(12, L.length), lp = new Float32Array(48), lc = new Float32Array(36);
    for (let i = 0; i < n; i++) { lp.set(L[i].slice(0, 4), i * 4); lc.set(L[i].slice(4, 7), i * 3); }
    gl.uniform1i(u.uNL, n); gl.uniform4fv(u.uLP, lp); gl.uniform3fv(u.uLC, lc);
    this._S = S;
  },
  // o: { tint:[r,g,b], flash, emis, alpha, outline(px), outlineCol, flip }
  drawMesh(mesh, model, o) {
    const gl = this.gl, u = this.meshProg.u;
    gl.uniformMatrix4fv(u.uM, false, model);
    gl.bindVertexArray(mesh.vao);
    if (o && o.outline) {
      gl.uniform1f(u.uPush, o.outline); gl.uniform4fv(u.uFlat, o.outlineCol || [0.09, 0.06, 0.13, 1]);
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
      if (o.flip) gl.frontFace(gl.CW);          // 거울상으로 뒤집힌 모델
      gl.drawArrays(gl.TRIANGLES, 0, mesh.n);
      if (o.flip) gl.frontFace(gl.CCW);
      gl.disable(gl.CULL_FACE);
    }
    gl.uniform1f(u.uPush, 0); gl.uniform4fv(u.uFlat, [0, 0, 0, 0]);
    gl.uniform3fv(u.uTint, (o && o.tint) || [1, 1, 1]);
    gl.uniform1f(u.uFlash, (o && o.flash) || 0); gl.uniform1f(u.uEmis, (o && o.emis) || 0); gl.uniform1f(u.uAlpha, o && o.alpha !== undefined ? o.alpha : 1);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.n);
  },
};

// 공용 메시 셰이더: 방향광 + 주변광 + 점광원(어두운 스테이지) + 툰 음영(단계) + 안개 + 외곽선(법선 방향으로 밀기)
const MESH_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec3 aCol;
uniform mat4 uVP, uM; uniform float uPush;
out vec3 vN, vC, vW;
void main() {
  vec3 n = normalize(mat3(uM) * aNor);
  vec4 w = uM * vec4(aPos, 1.0);
  w.xyz += n * uPush;
  vN = n; vC = aCol; vW = w.xyz;
  gl_Position = uVP * w;
}`;
const MESH_FS = `#version 300 es
precision highp float;
in vec3 vN, vC, vW;
uniform vec3 uLight, uAmb, uSun, uTint, uEye; uniform float uToon, uFlash, uEmis, uAlpha;
uniform vec4 uFlat, uFog; uniform vec2 uFogR;
uniform int uNL; uniform vec4 uLP[12]; uniform vec3 uLC[12];
out vec4 o;
void main() {
  if (uFlat.a > 0.0) { o = vec4(uFlat.rgb, 1.0); return; }
  vec3 n = normalize(vN);
  float d = dot(n, uLight);
  float dif = uToon > 0.5 ? (d > 0.45 ? 1.0 : d > -0.05 ? 0.62 : 0.3) : clamp(d * 0.5 + 0.5, 0.0, 1.0);
  if (uToon < 0.5) dif = dif * dif * 1.15;
  vec3 lit = uAmb + uSun * dif;
  for (int i = 0; i < 12; i++) {
    if (i >= uNL) break;
    vec3 dl = uLP[i].xyz - vW; float r = uLP[i].w, dd = length(dl);
    float a = clamp(1.0 - dd / r, 0.0, 1.0);
    lit += uLC[i] * a * a * (0.55 + 0.45 * max(dot(n, dl / max(dd, 0.001)), 0.0));
  }
  vec3 c = vC * uTint;
  vec3 col = c * lit;
  if (uToon < 0.5) {            // 3D: 가장자리 빛(림) + 하이라이트
    vec3 v = normalize(uEye - vW);
    float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    col += uSun * rim * 0.16;
    col += uSun * pow(max(dot(n, normalize(uLight + v)), 0.0), 26.0) * 0.22;
  }
  col = mix(col, c, uEmis);
  col = mix(col, vec3(1.0), uFlash);
  if (uFog.a > 0.5) { float f = clamp((length(uEye - vW) - uFogR.x) / (uFogR.y - uFogR.x), 0.0, 1.0); col = mix(col, uFog.rgb, f * f); }
  o = vec4(col, uAlpha);
}`;

const QUAD_VS = `#version 300 es
layout(location=0) in vec2 aPos; out vec2 vUV;
void main() { vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const BLIT_FS = `#version 300 es
precision highp float;
in vec2 vUV; uniform sampler2D uTex; uniform vec2 uRes; out vec4 o;
void main() {
  ivec2 p = ivec2(floor(vUV * uRes));
  vec3 c = texelFetch(uTex, p, 0).rgb;
  int b = (p.x & 1) + ((p.y & 1) << 1);
  float d = (b == 0 ? 0.0 : b == 1 ? 0.5 : b == 2 ? 0.75 : 0.25) - 0.375;
  o = vec4(floor(c * 14.0 + 0.5 + d * 0.9) / 14.0, 1.0);
}`;
