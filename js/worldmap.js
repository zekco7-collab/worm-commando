'use strict';
// ─────────────────────────────────────────────────────────────
//  월드맵: 다섯 스테이지가 놓인 섬을 3D 디오라마로 그리고, 웜이 길을 따라 스테이지 사이를 오간다
//   서쪽 평원(전선) → 숲의 거목 → 화산 폐광 → 북동쪽 빙하와 언 항구 → 그 위 하늘의 비행선 함대
//   그래픽 모드에 따라 화풍만 바뀐다: 도트(저해상도 + 색 단계) / 깔끔한 2D(툰 + 외곽선) / 3D(부드러운 음영 + 안개)
// ─────────────────────────────────────────────────────────────
const MAP_NODES = [
  { x: 50, z: 100, name: '전선 돌파', desc: '참호와 모래주머니가 늘어선 평원 — 오른쪽으로 진격해 헬기장까지', boss: 'BIG BOSS' },
  { x: 108, z: 74, name: '거대 나무', desc: '숲 한가운데의 거목을 타고 꼭대기까지 — 닌자로프가 지름길', boss: 'WARLORD' },
  { x: 166, z: 96, name: '폐광 수직갱', desc: '어두운 갱도의 바닥을 뚫고 아래로 — 맨 밑은 용암', boss: 'FOREMAN' },
  { x: 236, z: 102, name: '빙하 협곡', desc: '미끄러운 얼음 비탈과 눈보라 돌풍을 뚫고 언 항구로', boss: 'ICEBREAKER' },
  { x: 236, z: 46, sky: 50, name: '공중 함대', desc: '구름 위의 비행선 함대 — 기함의 ADMIRAL과 최종 결전', boss: 'ADMIRAL' },
];
// 노드 사이 길의 중간 경유점
const MAP_VIA = [
  [[66, 104], [84, 92], [96, 80]],
  [[120, 84], [136, 96], [152, 100]],
  [[182, 104], [200, 108], [220, 106]],
  [[246, 92], [252, 74], [246, 56]],
];

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUV; uniform vec3 uTop, uBot; uniform float uT; out vec4 o;
void main() {
  float k = smoothstep(0.0, 1.0, vUV.y);
  vec3 c = mix(uBot, uTop, pow(k, 0.8));
  o = vec4(c, 1.0);
}`;

const WorldMap = {
  built: false, cur: 0, pos: 0, target: 0, t: 0, camX: 150, camY: 8, camZ: 80,

  // ── 지형 높이 · 구역 ──
  n1: makeNoise2D(11), n2: makeNoise2D(29),
  zone(x, z) {
    const gx = x + this.n1(x * 0.03, z * 0.03) * 9;
    const g = smoothstep(204, 224, gx), mm = smoothstep(136, 154, gx), ff = smoothstep(74, 92, gx);
    return { p: 1 - ff, f: ff * (1 - mm), m: mm * (1 - g), g };
  },
  H(x, z) {
    const u = (x - 150) / 150, v = (z - 82) / 62;
    const d = Math.sqrt(u * u + v * v) + this.n1(x * 0.021, z * 0.021) * 0.13 + this.n2(x * 0.06, z * 0.06) * 0.035;
    const land = smoothstep(1.02, 0.8, d), w = this.zone(x, z);
    let h = 1.6 + this.n2(x * 0.07, z * 0.07) * 0.6;
    h += w.f * (2.0 + this.n2(x * 0.09, z * 0.09) * 1.5);
    const mt = Math.exp(-(((x - 176) ** 2) / 700 + ((z - 56) ** 2) / 560));
    h += w.m * 2.2 + mt * (25 + this.n2(x * 0.13, z * 0.13) * 5) * (1 - w.g * 0.5);
    h -= Math.exp(-(((x - 176) ** 2) + ((z - 56) ** 2)) / 36) * 7;                       // 분화구
    const g1 = Math.exp(-(((x - 250) ** 2) / 820 + ((z - 58) ** 2) / 600)), g2 = Math.exp(-(((x - 218) ** 2) / 240 + ((z - 44) ** 2) / 280));
    h += w.g * 1.6 + g1 * (25 + Math.abs(this.n2(x * 0.17, z * 0.17)) * 10) + g2 * 15;
    return land * h - (1 - land) * 5;
  },

  build() {
    if (this.built || !GLX.ok) return;
    Models.init();
    const col = (h) => hex3(h), mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const C = {
      sand: col('#e6d49a'), sea: col('#c8b47a'), deep: col('#4a6a8a'), p1: col('#86c95a'), p2: col('#a6da6a'), f1: col('#3f8a3a'), f2: col('#2f7030'),
      rock: col('#95836f'), rock2: col('#6a5a4e'), peak: col('#55443e'), snow: col('#f4f8fc'), ice: col('#a8cfee'), shelf: col('#d6ecf8'), lava: col('#c8501e'),
    };
    const S = 3, NX = 100, NZ = 54, I = M4.ident(), T = M4.trans;
    const g = new Geo(), hs = [];
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) hs.push(this.H(i * S, j * S));
    const hv = (i, j) => hs[j * (NX + 1) + i];
    const tri = (a, b, c) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
      const w = this.zone(cx, cz), steep = 1 - smoothstep(0.62, 0.86, ny), nn = this.n2(cx * 0.2, cz * 0.2) * 0.5 + 0.5;
      let k;
      if (cy < 0.15) k = mixc(w.g > 0.5 ? C.shelf : C.sea, C.deep, clamp(-cy / 4, 0, 1));
      else if (cy < 1.0) k = w.g > 0.5 ? C.shelf : C.sand;
      else {
        const pl = mixc(C.p1, C.p2, nn), fo = mixc(C.f1, C.f2, nn);
        let mo = mixc(C.rock, C.rock2, steep);
        mo = mixc(mo, C.peak, smoothstep(17, 25, cy));
        mo = mixc(mo, C.lava, Math.exp(-(((cx - 176) ** 2) + ((cz - 56) ** 2)) / 30) * 0.9);
        const gl = mixc(C.snow, C.ice, steep * 0.85);
        k = [0, 1, 2].map((q) => pl[q] * w.p + fo[q] * w.f + mo[q] * w.m + gl[q] * w.g);
      }
      const v = 0.95 + hash2(Math.round(cx * 7), Math.round(cz * 7), 5) * 0.1;
      k = [k[0] * v, k[1] * v, k[2] * v];
      const n = [nx, ny, nz];
      g.rawTri(a, n, k).rawTri(b, n, k).rawTri(c, n, k);
    };
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const a = [i * S, hv(i, j), j * S], b = [(i + 1) * S, hv(i + 1, j), j * S], c = [(i + 1) * S, hv(i + 1, j + 1), (j + 1) * S], d = [i * S, hv(i, j + 1), (j + 1) * S];
      if ((i + j) & 1) { tri(a, d, b); tri(b, d, c); } else { tri(a, d, c); tri(a, c, b); }
    }

    // ── 노드 · 길 ──
    const H = (x, z) => this.H(x, z);
    this.nodes = MAP_NODES.map((n) => ({ ...n, y: n.sky || H(n.x, n.z) }));
    this.paths = MAP_VIA.map((via, i) => {
      const A = this.nodes[i], B = this.nodes[i + 1], ctl = [[A.x, A.z], ...via, [B.x, B.z]];
      const pts = [];
      for (let k = 0; k < ctl.length - 1; k++) {       // Catmull-Rom 으로 부드럽게
        const p0 = ctl[Math.max(0, k - 1)], p1 = ctl[k], p2 = ctl[k + 1], p3 = ctl[Math.min(ctl.length - 1, k + 2)];
        for (let s = 0; s < 12; s++) {
          const t = s / 12, t2 = t * t, t3 = t2 * t;
          pts.push([0, 1].map((q) => 0.5 * (2 * p1[q] + (-p0[q] + p2[q]) * t + (2 * p0[q] - 5 * p1[q] + 4 * p2[q] - p3[q]) * t2 + (-p0[q] + 3 * p1[q] - 3 * p2[q] + p3[q]) * t3)));
        }
      }
      pts.push([B.x, B.z]);
      let len = 0;
      const out = pts.map((p, k) => { if (k) len += Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]); return { x: p[0], z: p[1], d: len }; });
      for (const p of out) {
        const t = p.d / len, gy = Math.max(0.3, H(p.x, p.z)) + 0.5;
        p.y = B.sky ? lerp(gy, B.sky, smoothstep(0.12, 1, t)) + Math.sin(t * Math.PI) * 5 : gy;      // 하늘로 올라가는 길
      }
      return { pts: out, len };
    });
    const nearPath = (x, z, r) => {
      // 스테이지 표지 둘레는 비운다. 카메라 쪽(앞)은 더 넓게 — 나무가 웜을 가리지 않도록
      for (const n of this.nodes) if (!n.sky && Math.hypot(x - n.x, (z - n.z) * (z > n.z ? 0.5 : 1)) < r + 5) return true;
      for (const P of this.paths) for (let k = 0; k < P.pts.length; k += 2) if (Math.hypot(x - P.pts[k].x, z - P.pts[k].z) < r) return true;
      return false;
    };

    // ── 소품 ──
    const tree = (x, z, s, pine, tone) => {
      const y = H(x, z);
      g.cyl(T(x, y - 0.2, z), '#6a4428', 0.42 * s, 0.34 * s, 2.2 * s, 5, false);
      if (pine) { g.cyl(T(x, y + 1.5 * s, z), tone ? '#2f7a2e' : '#357f36', 2.0 * s, 0, 3.4 * s, 6, false).cyl(T(x, y + 3.2 * s, z), tone ? '#3f9a3a' : '#2f7030', 1.4 * s, 0, 2.8 * s, 6, false); }
      else g.sphere(T(x, y + 3.1 * s, z), tone ? '#5cb04a' : '#4a9a40', 2.1 * s, 7);
    };
    for (let z = 20; z < 150; z += 4.4) for (let x = 14; x < 290; x += 4.4) {
      const r = hash2(Math.round(x * 10), Math.round(z * 10), 3), jx = x + (hash2(Math.round(x), Math.round(z), 8) - 0.5) * 3.4, jz = z + (hash2(Math.round(z), Math.round(x), 9) - 0.5) * 3.4;
      const w = this.zone(jx, jz), h = H(jx, jz);
      if (h < 1.3) continue;
      if (w.f > 0.5 && r < 0.62 && !nearPath(jx, jz, 4.5) && Math.hypot(jx - 121, jz - 52) > 11) tree(jx, jz, 0.9 + r * 1.0, true, r < 0.3);
      else if (w.p > 0.6 && r < 0.07 && !nearPath(jx, jz, 5)) tree(jx, jz, 1.0 + r * 4, false, r < 0.035);
      else if (w.g > 0.6 && r < 0.13 && h < 16 && !nearPath(jx, jz, 5)) g.cyl(M4.trs(jx, h - 0.3, jz, (r - 0.06) * 3, 0, (r - 0.07) * 4), r < 0.06 ? '#bfe2f8' : '#e2f2fc', 0.9 + r * 6, 0, 3.4 + r * 22, 5, false);
      else if (w.m > 0.6 && r < 0.06 && h < 14 && !nearPath(jx, jz, 5)) g.sphere(M4.trs(jx, h, jz, 0, r * 40, 0, 1.6 + r * 14, 1.1 + r * 8, 1.4 + r * 10), '#7a6a5c', 1, 5);
    }
    // 거대 나무 (STAGE 2)
    {
      const x = 121, z = 52, y = H(x, z);
      g.cyl(T(x, y - 1, z), '#7a5230', 5.2, 3.3, 14, 9, false).cyl(T(x, y + 13, z), '#6f4a2a', 3.3, 2.6, 24, 9, false);
      for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU + 0.4; g.cyl(M4.trs(x + Math.cos(a) * 3.6, y - 0.6, z + Math.sin(a) * 3.6, 0, -a, 0.9), '#6a4428', 1.7, 0.5, 6.5, 5, false); }
      const blobs = [[0, 41, 0, 12.5, '#3f9a3a'], [-9, 35, 3, 9, '#2f7a2e'], [9, 36, -2, 9.5, '#357f36'], [2, 34, 9, 8.5, '#4aa844'], [-3, 37, -9, 9, '#2f7030'], [-7, 44, -3, 7.5, '#6cc048'], [7, 45, 4, 7, '#5cb04a'], [0, 50, 0, 7, '#6cc048']];
      for (const [bx, by, bz, br, bc] of blobs) g.sphere(T(x + bx, y + by, z + bz), bc, br, 9);
      for (const [a, hh, len] of [[0.6, 20, 12], [2.5, 25, 11], [4.3, 22, 12]]) g.cyl(M4.trs(x, y + hh, z, 0, -a, -1.05), '#6f4a2a', 1.3, 0.7, len, 6, false);
      g.cyl(T(x, y + 56.4, z), '#d8d8e0', 4.2, 4.2, 0.6, 10).box(T(x, y + 57.1, z), '#ffd23a', 3.2, 0.2, 0.8).box(T(x - 1.2, y + 57.1, z), '#ffd23a', 0.8, 0.2, 2.8).box(T(x + 1.2, y + 57.1, z), '#ffd23a', 0.8, 0.2, 2.8);
    }
    // 전선 (STAGE 1): 참호 · 모래주머니 · 막사 · 감시탑 · 포탄 구덩이
    {
      const trench = (x0, z0, x1, z1) => { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2.2); for (let k = 0; k <= n; k++) { const x = lerp(x0, x1, k / n), z = lerp(z0, z1, k / n); g.box(M4.trs(x, H(x, z) + 0.1, z, 0, Math.atan2(-(z1 - z0), x1 - x0), 0), '#4e3a26', 2.6, 0.5, 1.5); } };
      const bags = (x0, z0, x1, z1) => { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.5); for (let k = 0; k <= n; k++) { const x = lerp(x0, x1, k / n), z = lerp(z0, z1, k / n); g.sphere(M4.trs(x, H(x, z) + 0.5, z, 0, 0, 0, 0.9, 0.6, 0.7), k % 2 ? '#d8c088' : '#c8ae74', 1, 5); } };
      trench(30, 84, 40, 90); trench(40, 90, 38, 100); trench(38, 100, 46, 110); trench(62, 86, 72, 94); trench(72, 94, 70, 106);
      bags(33, 81, 42, 87); bags(64, 83, 74, 91); bags(42, 112, 52, 114); bags(74, 98, 73, 108);
      for (const [x, z, r] of [[36, 106, 0.3], [30, 96, 1.2], [58, 112, 2.2]]) g.cyl(M4.trs(x, H(x, z), z, 0, r, 0), '#6a7a4a', 2.6, 0, 3.4, 4, false);
      for (const [x, z, r] of [[56, 86, 2.2], [78, 110, 1.7], [46, 122, 2.6], [84, 84, 1.5], [24, 108, 1.8]]) g.cyl(T(x, H(x, z) + 0.06, z), '#4a3a2a', r, r * 0.8, 0.18, 8);
      const tx = 26, tz = 90, ty = H(tx, tz);
      for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) g.box(T(tx + dx, ty + 3.5, tz + dz), '#6a4a2a', 0.4, 7, 0.4);
      g.box(T(tx, ty + 7, tz), '#8a6a3a', 3.6, 0.5, 3.6).cyl(T(tx, ty + 8.6, tz), '#5d7f3a', 2.8, 0, 2, 4, false);
      g.cyl(T(tx + 1.5, ty + 7, tz + 1.5), '#c8c8d0', 0.12, 0.12, 5, 4).box(T(tx + 2.7, ty + 11.2, tz + 1.5), '#e8383d', 2.4, 1.4, 0.1);
    }
    // 폐광 (STAGE 3): 갱도 입구 · 선로 · 광차 · 작업등
    {
      const x = 170, z = 86, y = H(x, z + 2);
      g.box(T(x, y + 2.4, z - 1.2), '#120e18', 5, 5.2, 4.4);
      g.box(T(x - 2.9, y + 2.8, z + 1), '#7a5230', 1, 6, 1).box(T(x + 2.9, y + 2.8, z + 1), '#7a5230', 1, 6, 1).box(T(x, y + 6.1, z + 1), '#8a6238', 7.6, 1, 1.2);
      for (let k = 0; k < 6; k++) { const zz = z + 2 + k * 1.6, xx = x - k * 0.5; g.box(T(xx, H(xx, zz) + 0.14, zz), '#5a4a3a', 3.4, 0.2, 0.5); }
      for (const s of [-1, 1]) g.box(M4.trs(x - 1.4 + s * 1.1, H(x - 1.4, z + 6) + 0.3, z + 6, 0, 0.3, 0), '#8a8f9c', 0.24, 0.24, 9.6);
      const cx = x - 2.4, cz = z + 9, cy = H(cx, cz);
      g.box(T(cx, cy + 1.4, cz), '#5a5f6c', 2.6, 1.6, 2).sphere(T(cx - 0.4, cy + 2.4, cz), '#ffd23a', 0.8, 5).sphere(T(cx + 0.5, cy + 2.3, cz + 0.3), '#f4b02a', 0.7, 5);
      for (const [lx, lz] of [[163, 92], [176, 93]]) { const ly = H(lx, lz); g.cyl(T(lx, ly, lz), '#3a3a48', 0.2, 0.2, 4.4, 4).sphere(T(lx, ly + 4.6, lz), '#ffe6a0', 0.7, 6); }
    }
    // 빙하와 언 항구 (STAGE 4): 부두 · 크레인 · 쇄빙선 · 유빙
    {
      for (let k = 0; k < 9; k++) { const x = 250 + k * 2.4, z = 110 + k * 1.3; g.box(M4.trs(x, 1.3, z, 0, -0.5, 0), '#8a6a48', 3.0, 0.4, 3.4); if (k % 2 === 0) g.cyl(T(x - 0.6, -2, z + 1.6), '#5a4630', 0.3, 0.3, 3.4, 4); }
      g.box(T(262, 4.6, 114), '#c8a03a', 0.7, 6.4, 0.7).box(M4.trs(264.4, 7.6, 115.2, 0, -0.5, 0.12), '#c8a03a', 7, 0.6, 0.6).box(T(267, 5.6, 116.6), '#2a2a34', 0.16, 3.4, 0.16);
      g.box(M4.trs(256, 2.3, 111, 0, -0.5, 0), '#c8443a', 2.6, 1.6, 1.5).box(M4.trs(258.6, 2.3, 113.6, 0, -0.5, 0), '#3a6aa8', 2.6, 1.6, 1.5);
      const sx = 276, sz = 126;
      g.box(M4.trs(sx, 0.9, sz, 0, 0.35, 0), '#3a4a66', 12, 2.6, 4.2).cyl(M4.trs(sx + 6.2, -0.4, sz - 2.2, 0, 0.35, 0), '#3a4a66', 2.1, 2.1, 2.6, 3)
        .box(M4.trs(sx - 1.5, 3.4, sz + 0.6, 0, 0.35, 0), '#eef2f8', 4.6, 2.4, 3).cyl(T(sx - 2.6, 4.4, sz + 1), '#c8302a', 0.7, 0.7, 2.6, 6);
      for (const [x, z, r] of [[228, 132, 3.2], [246, 138, 2.4], [264, 134, 3.6], [286, 112, 2.6], [292, 92, 3.4], [286, 70, 2.2], [214, 140, 2.2], [270, 20, 3], [240, 14, 2.4]]) {
        if (H(x, z) > -1) continue;
        g.cyl(M4.trs(x, -0.25, z, 0, r, 0), '#eaf4fc', r, r * 0.9, 0.7, 6);
      }
    }
    this.scene = GLX.mesh(g);

    // 길의 점 (구간마다 한 메시 → 열린 길 / 잠긴 길로 색을 바꾼다)
    this.dots = this.paths.map((P) => {
      const d = new Geo();
      for (let s = 4; s < P.len - 3; s += 3.6) { const p = this.along(P, s); d.sphere(M4.trs(p.x, p.y + 0.2, p.z, 0, 0, 0, 0.62, 0.36, 0.62), '#ffffff', 1, 6); }
      return GLX.mesh(d);
    });
    this.pedestal = GLX.mesh(new Geo().cyl(I, '#ffffff', 3.6, 3.2, 0.9, 14).cyl(T(0, 0.9, 0), '#c8c8d8', 2.6, 2.6, 0.25, 14));
    this.arrow = GLX.mesh(new Geo().cyl(T(0, 0, 0), '#ffe46a', 0, 1.5, 2.6, 4).cyl(T(0, 2.6, 0), '#ffe46a', 0.55, 0.55, 2, 4));
    this.lock = GLX.mesh(new Geo().box(T(0, 1.1, 0), '#3a3a48', 2.2, 1.9, 1.2).cyl(M4.trs(0, 2, 0.0), '#6a6a78', 0.9, 0.9, 1.1, 8, false));
    this.star = GLX.mesh(new Geo().cyl(M4.trs(0, 0, 0, Math.PI / 2), '#ffd23a', 1.3, 1.3, 0.4, 5));
    this.water = GLX.mesh(new Geo().tris([-600, 0, -500, -600, 0, 600, 900, 0, 600, -600, 0, -500, 900, 0, 600, 900, 0, -500], I, '#3f86d0'));
    this.lava = GLX.mesh(new Geo().cyl(T(176, this.H(176, 56) + 0.5, 56), '#ffb03a', 4.4, 3.6, 0.3, 9));
    // 비행선 (기구 + 줄무늬 + 곤돌라 + 꼬리날개)
    const ship = (c1, c2, c3) => {
      const s = new Geo();
      s.sphere(M4.scale(13, 5.6, 5.6), c1, 1, 12);
      for (const x of [-7.5, -2.5, 2.5, 7.5]) { const r = 5.6 * Math.sqrt(1 - (x / 13) ** 2) + 0.06; s.cyl(M4.trs(x - 0.9, 0, 0, 0, 0, -Math.PI / 2), c2, r, r, 1.8, 12, false); }
      s.box(T(0, -8.2, 0), c3, 11, 2.2, 3.6).box(T(0, -6.9, 0), '#8a6a48', 12, 0.4, 4.4);
      for (const x of [-4, 4]) for (const z of [-1.5, 1.5]) s.box(T(x, -5.4, z), '#3c2e40', 0.16, 3, 0.16);
      s.box(M4.trs(-12.6, 2.6, 0, 0, 0, -0.5), c2, 4, 3.4, 0.4).box(M4.trs(-12.6, -2.6, 0, 0, 0, 0.5), c2, 4, 3.4, 0.4).box(T(-12.6, 0, 0), c2, 4, 0.4, 6);
      return GLX.mesh(s);
    };
    this.airship = ship('#8e3440', '#e8d8b0', '#5a4630');
    this.flagship = ship('#2c2a3c', '#c8a03a', '#3a3050');
    const cl = new Geo();
    for (const [x, y, z, r] of [[0, 0, 0, 5], [5, 0.6, 1, 4], [-5, 0.3, -1, 3.8], [1.6, 1.8, -2, 3.4], [-1.6, -0.3, 2.6, 3.4], [9, -0.4, 0, 2.6], [-9, -0.5, 0.6, 2.4]]) cl.sphere(M4.trs(x, y, z, 0, 0, 0, r, r * 0.58, r * 0.8), '#ffffff', 1, 8);
    this.cloud = GLX.mesh(cl);
    this.skyProg = GLX.program(QUAD_VS, SKY_FS);
    this.fboLow = null;
    this.built = true;
  },

  // 길 위의 거리 s 지점
  along(P, s) {
    const pts = P.pts;
    s = clamp(s, 0, P.len);
    let k = 1;
    while (k < pts.length - 1 && pts[k].d < s) k++;
    const a = pts[k - 1], b = pts[k], t = (s - a.d) / Math.max(1e-4, b.d - a.d);
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), dx: b.x - a.x, dz: b.z - a.z };
  },
  // pos (0 ~ 노드 수-1, 정수 = 노드 위) → 좌표
  at(pos) {
    const i = Math.min(this.paths.length - 1, Math.floor(pos)), f = pos - i, P = this.paths[i];
    if (pos >= this.nodes.length - 1) { const n = this.nodes[this.nodes.length - 1]; return { x: n.x, y: n.y + 0.9, z: n.z, dx: 0, dz: 1 }; }
    if (f < 1e-4) { const n = this.nodes[i]; return { x: n.x, y: n.y + 0.9, z: n.z, dx: 0, dz: 1 }; }
    const p = this.along(P, f * P.len);
    // 노드 받침 위로 자연스럽게 올라서도록
    const e = Math.min(f, 1 - f) * P.len;
    p.y += clamp(1 - e / 4, 0, 1) * 0.9;
    return p;
  },

  // 맵 화면에 들어올 때: at = 서 있을 노드, walkTo = 그 뒤 걸어갈 노드 (방금 깬 스테이지의 다음)
  open(at, walkTo) {
    this.cur = clamp(at, 0, this.nodes ? this.nodes.length - 1 : 4);
    this.pos = this.cur; this.target = walkTo !== undefined && Save.unlocked(walkTo) ? walkTo : this.cur;
    this.idleT = 0; this.zoom = false; this.zk = 0;      // zoom = 전체 보기 (섬 전체가 보이게 물러난다)
    if (this.built) { const p = this.at(this.pos); this.camX = clamp(p.x, 70, 232); this.camY = p.y; this.camZ = p.z; }
  },
  moving() { return Math.abs(this.pos - this.target) > 1e-4; },
  sel() { return Math.round(this.moving() ? this.target : this.pos); },      // 지금 고른(가고 있는) 스테이지
  go(i) {
    if (i < 0 || i >= this.nodes.length || !Save.unlocked(i)) { SFX.play('empty'); return false; }
    if (i !== this.target) SFX.play('jump', { vol: 0.35 });
    this.target = i;
    return true;
  },
  // 한 프레임 갱신. 돌려주는 값: { enter: i } | { back: true } | { diff: ±1 } | { skills: true } | null
  update(dt, active) {
    this.t += dt;
    if (!this.built) return null;
    let act = null;
    if (active) {
      const sel = Math.round(this.moving() ? this.target : this.pos);
      if (Input.hit('ArrowRight', 'KeyD')) this.go(sel + 1);
      if (Input.hit('ArrowLeft', 'KeyA')) this.go(sel - 1);
      if (Input.hit('ArrowUp', 'KeyW')) act = { diff: 1 };            // ↑↓ = 난이도
      if (Input.hit('ArrowDown', 'KeyS')) act = { diff: -1 };
      if (Input.hit('KeyZ')) { this.zoom = !this.zoom; SFX.play('empty', { vol: 0.25, pitch: 1.6 }); }
      if (Input.wheel) this.zoom = Input.wheel > 0;                    // 휠을 내리면 전체 보기, 올리면 가까이
      if (Input.hit('KeyU')) act = { skills: true };
      if (Input.hit('Enter', 'Space') && !this.moving()) act = { enter: this.cur };
      if (Input.hit('Escape')) act = { back: true };
    }
    if (this.moving()) {
      const dir = Math.sign(this.target - this.pos), seg = this.paths[clamp(dir > 0 ? Math.floor(this.pos + 1e-6) : Math.ceil(this.pos - 1e-6) - 1, 0, this.paths.length - 1)];
      const step = (dt * 62) / seg.len;
      const next = dir > 0 ? Math.min(this.target, Math.floor(this.pos + 1e-6) + 1) : Math.max(this.target, Math.ceil(this.pos - 1e-6) - 1);
      this.pos += dir * step;
      if ((dir > 0 && this.pos >= next) || (dir < 0 && this.pos <= next)) { this.pos = next; this.cur = next; SFX.play('land', { vol: 0.3 }); }
      this.moveDir = dir; this.idleT = 0;
    } else { this.cur = Math.round(this.pos); this.idleT += dt; }
    return act;
  },

  // ── 그리기 ──  view: { w, h (캔버스 픽셀), lowW, lowH (도트 모드 내부 해상도), mode, menu }
  render(view, dt) {
    if (!GLX.ok) return;
    this.build();
    const gl = GLX.gl, mode = view.mode, pixel = mode === 'pixel', toon = mode !== '3d';
    let W = view.w, Hh = view.h, fbo = null;
    if (pixel) {
      if (!this.fboLow || this.fboLow.w !== view.lowW || this.fboLow.h !== view.lowH) this.fboLow = GLX.fbo(view.lowW, view.lowH, true);
      fbo = this.fboLow; W = fbo.w; Hh = fbo.h;
    }
    GLX.target(fbo);
    // 카메라
    const p = this.at(this.pos), k = 1 - Math.exp(-dt * 3.2);
    let eye, tgt;
    if (view.menu) {
      const a = this.t * 0.06;
      tgt = [150 + Math.sin(a) * 22, 10, 74]; eye = [tgt[0] + Math.sin(a * 0.7) * 34, 128, 74 + 236];
    } else {
      this.camX += (clamp(p.x, 70, 232) - this.camX) * k; this.camY += (p.y - this.camY) * k; this.camZ += (p.z - this.camZ) * k;
      tgt = [this.camX, this.camY * 0.62 + 5, this.camZ - 12];
      eye = [this.camX, tgt[1] + 78, this.camZ + 112];
      // 전체 보기: 섬 전체와 하늘의 함대까지 한 화면에 들어오는 자리로 부드럽게 물러난다
      this.zk = (this.zk || 0) + ((this.zoom ? 1 : 0) - (this.zk || 0)) * (1 - Math.exp(-dt * 6));
      if (this.zk > 0.001) {
        const z = this.zk * this.zk * (3 - 2 * this.zk), far = [[150, 14, 74], [150, 142, 318]];
        tgt = tgt.map((v, i) => lerp(v, far[0][i], z)); eye = eye.map((v, i) => lerp(v, far[1][i], z));
      }
    }
    const proj = M4.perspective((view.menu ? 34 : 31 + 3 * (this.zk || 0)) * DEG, W / Hh, 10, 1400), vp = M4.mul(proj, M4.lookAt(eye[0], eye[1], eye[2], tgt[0], tgt[1], tgt[2]));
    this.vp = vp;
    const skyTop = toon ? [0.36, 0.62, 0.92] : [0.30, 0.56, 0.90], skyBot = toon ? [0.80, 0.92, 1.0] : [0.84, 0.92, 0.98];

    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.useProgram(this.skyProg.p);
    gl.uniform3fv(this.skyProg.u.uTop, skyTop); gl.uniform3fv(this.skyProg.u.uBot, skyBot);
    GLX.fullQuad();
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.frontFace(gl.CCW);

    GLX.beginMeshes({ vp, light: [-0.42, 0.78, 0.46], amb: toon ? [0.5, 0.52, 0.58] : [0.34, 0.38, 0.48], sun: toon ? [0.62, 0.6, 0.55] : [0.95, 0.9, 0.8], toon: toon ? 1 : 0,
      fog: [skyBot[0], skyBot[1], skyBot[2], 330, 900], eye });
    const ol = mode === 'clean' ? 0.22 : 0, I = M4.ident(), t = this.t;
    GLX.drawMesh(this.scene, I, null);
    GLX.drawMesh(this.lava, I, { emis: 1, tint: [1, 0.72 + Math.sin(t * 3) * 0.14, 0.5] });
    // 길
    this.paths.forEach((P, i) => {
      const open = Save.unlocked(i + 1);
      GLX.drawMesh(this.dots[i], I, { tint: open ? [1, 0.96, 0.7] : [0.36, 0.36, 0.44], emis: open ? 0.6 : 0 });
    });
    // 노드
    const sel = Math.round(this.moving() ? this.target : this.pos);
    this.nodes.forEach((n, i) => {
      const cleared = Save.data.cleared[i], open = Save.unlocked(i);
      const tint = cleared ? [1, 0.82, 0.24] : open ? [0.96, 0.98, 1] : [0.36, 0.36, 0.42];
      if (n.sky) GLX.drawMesh(this.pedestal, M4.trs(n.x, n.y - 0.6, n.z, 0, 0, 0, 1.5, 0.6, 1.1), { tint: [0.54, 0.42, 0.3], outline: ol });      // 기함 갑판
      GLX.drawMesh(this.pedestal, M4.trans(n.x, n.y, n.z), { tint, outline: ol, emis: open && !cleared ? 0.25 + Math.sin(t * 4 + i) * 0.12 : 0 });
      if (!open) GLX.drawMesh(this.lock, M4.trs(n.x, n.y + 1.3, n.z, 0, 0.4, 0), { outline: ol });
      if (cleared) GLX.drawMesh(this.star, M4.trs(n.x + 3.4, n.y + 5.6 + Math.sin(t * 2 + i) * 0.4, n.z, 0, t * 1.5 + i, 0), { emis: 0.7, outline: ol });
      if (i === sel && !view.menu) GLX.drawMesh(this.arrow, M4.trs(n.x, n.y + 13.5 + Math.sin(t * 5) * 0.9, n.z, 0, t * 2, 0), { emis: 0.85, outline: ol });
    });
    // 비행선 함대와 구름
    const F = this.nodes[4];
    GLX.drawMesh(this.flagship, M4.trs(F.x, F.y + 10.4 + Math.sin(t * 0.8) * 0.5, F.z, 0, 0.25, 0, 1.25), { outline: ol });
    for (const [dx, dy, dz, s, ph] of [[-34, -4, 10, 0.8, 1], [30, 4, -14, 0.9, 2.2], [-12, 8, -24, 0.7, 3.7], [44, -8, 16, 0.6, 5]])
      GLX.drawMesh(this.airship, M4.trs(F.x + dx + Math.sin(t * 0.3 + ph) * 3, F.y + 8 + dy + Math.sin(t * 0.7 + ph) * 0.8, F.z + dz, 0, 0.3 + ph * 0.2, 0, s), { outline: ol });
    for (let i = 0; i < 11; i++) {
      const cx = 150 + ((hash2(i, 1, 4) * 340 + t * (1.5 + hash2(i, 2, 4) * 2.5)) % 340) - 110, cz = 20 + hash2(i, 3, 4) * 70, cy = 36 + hash2(i, 4, 4) * 12, s = 0.8 + hash2(i, 5, 4) * 1.1;
      GLX.drawMesh(this.cloud, M4.trs(cx, cy, cz, 0, 0, 0, s), { emis: 0.45 });
    }
    // 플레이어 웜
    if (!view.menu) {
      const mv = this.moving(), hop = mv ? Math.abs(Math.sin(t * 11)) * 1.5 : 0;
      let yaw = Math.atan2(-0.42, 0.9);          // 서 있을 때: 옆모습에 가깝게 (뒤로 뻗은 꼬리가 보인다)
      if (mv) { const dx = p.dx * this.moveDir, dz = p.dz * this.moveDir; if (Math.abs(dx) + Math.abs(dz) > 1e-4) yaw = Math.atan2(-dz, dx); }
      this.yaw = this.yaw === undefined ? yaw : this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) * Math.min(1, dt * 12);
      const base = M4.trs(p.x, p.y + hop, p.z, 0, this.yaw, 0, 0.9);
      drawWormModel(base, { skin: 'player', frame: mv ? (Math.sin(t * 11) > 0 ? 'jump' : 'walk2') : 'idle', t, blink: this.idleT % 3.4 > 3.25, outline: mode === 'clean' ? 0.24 : 0 });
    }
    // 바다 (반투명 → 얕은 바닥이 비친다)
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    GLX.drawMesh(this.water, I, { alpha: 0.72, tint: toon ? [1.05, 1.08, 1.05] : [1, 1, 1] });
    gl.depthMask(true); gl.disable(gl.BLEND);
    if (pixel) GLX.blitPixel(fbo);
  },

  // 노드의 화면 좌표 (0~1). 맵 이름표(DOM)를 올려놓는 데 쓴다
  screenOf(i) {
    if (!this.vp) return null;
    const n = this.nodes[i], q = M4.apply(this.vp, n.x, n.y - 1, n.z + 4.5);
    return q[3] <= 0 ? null : { x: q[0] * 0.5 + 0.5, y: 0.5 - q[1] * 0.5 };
  },
};
