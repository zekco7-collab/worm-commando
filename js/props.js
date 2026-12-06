'use strict';
// ─────────────────────────────────────────────────────────────
//  지형에 붙은 소품: 나무 · 덤불 · 울타리 · 팻말 · 상자 · 통나무 · 바위 …
//   - 스테이지를 만들 때 지형의 mat / pix 에 직접 찍는다 → 지형과 똑같이 총알에 깎이고 폭발에 날아간다
//   - 가벼운 소품(나무 · 덤불 · 울타리 · 팻말 …)은 MAT_PROP / MAT_PROPLEAF:
//       총알 · 포탄 · 로프는 걸리지만 웜은 그냥 지나간다 (길을 막지 않는 엄폐물)
//   - 묵직한 소품(상자 · 건초 · 통나무 · 눈사람 · 얼음 기둥 …)은 보통 재질: 올라서거나 뛰어넘는다
//   - 바위(boulder)는 MAT_ROCK: 부서지지 않는다. 걸어서 넘을 수 있게 비탈을 완만하게 깎는다
//   - 밑동이 끊겨 땅과 떨어진 조각은 무너진다 (Terrain.settleProps)
//  그림은 Terrain.paint 가 칠한 뒤에 제 색으로 찍는다 (바위만 paint 전에 놓아 암반과 같은 결로 칠해진다)
// ─────────────────────────────────────────────────────────────
const PROP_PAL = (() => {
  const P = (a) => a.map((c) => rgb32(c));
  return {
    bark: P(['#9a6a3c', '#7a5030', '#5c3a22', '#412716']),                         // 밝음 → 어두움
    leaf: P(['#b4f27c', '#8ed85a', '#6cc048', '#4ea43c', '#398832', '#2a6e2a', '#1f5a24']),
    pine: P(['#8fd88a', '#5fb86a', '#3c9454', '#2a7444', '#1d5836', '#14402a']),
    bush: P(['#a4e66c', '#7cc850', '#58aa40', '#3e8a34', '#2c6c2c', '#205424']),
    plank: P(['#e8c890', '#d0a868', '#b48a4c', '#8e6a36', '#684a24', '#483216']),
    hay: P(['#f6e088', '#e8c858', '#d0a83c', '#b08828', '#86661c']),
    snow: P(['#ffffff', '#eaf2fb', '#cfdcf0', '#aebfdc']),
    ice: P(['#f4fbff', '#cfeafb', '#a4d4f2', '#7cb8e4', '#5a98cc']),
    iron: P(['#b8c0cc', '#8a92a2', '#5e6676', '#3c4250']),
    red: rgb32('#e04a3c'), redD: rgb32('#a82e2a'), white: rgb32('#f4f0e6'), ink: rgb32('#3a2616'),
    yellow: rgb32('#ffd84a'), orange: rgb32('#ff9a2a'), coal: rgb32('#26222c'), rope: rgb32('#c8a060'),
    cap: P(['#f2685a', '#d8433a', '#a82e2e']), stem: P(['#f4ecd8', '#d2c4a6']),
    cloth: P(['#5a86d8', '#3e62b0', '#d8b04a', '#b88a2c']),
    autumn: P(['#ffe07a', '#f6b44a', '#e88a30', '#cc6424', '#a4481c', '#7c3418']),
  };
})();

// 소품 하나의 그림: (dx, h) = 기준 열에서의 가로 거리, 땅 위로의 높이(0 = 땅 바로 윗줄)
class PropStamp {
  constructor() { this.px = new Map(); }
  set(dx, h, c, m) {
    dx = Math.round(dx); h = Math.round(h);
    if (h < 0 || h > 250 || dx < -500 || dx > 500) return;
    this.px.set((dx + 512) * 256 + h, [dx, h, c, m]);
  }
  has(dx, h) { return this.px.has((Math.round(dx) + 512) * 256 + Math.round(h)); }
  rect(dx0, h0, w, hh, c, m) {
    for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) this.set(dx0 + i, h0 + j, typeof c === 'function' ? c(i, j) : c, m);
  }
  // 굵기 2의 선 (기울어진 널빤지 · 가지)
  line(x0, h0, x1, h1, c, m, thick = 2) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, h1 - h0) * 1.5));
    for (let k = 0; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n, h = h0 + ((h1 - h0) * k) / n;
      for (let t = 0; t < thick; t++) this.set(x, h + t, typeof c === 'function' ? c(k / n, t) : c, m);
    }
  }
  // 둥근 덩어리 여러 개를 합친 잎 무더기. blobs = [[dx, h, r], ...]. 왼쪽 위가 밝고 아래 가장자리는 어둡다
  blobs(blobs, pal, seed, m, o = {}) {
    let x0 = 1e9, x1 = -1e9, h0 = 1e9, h1 = -1e9;
    for (const [bx, bh, r] of blobs) { x0 = Math.min(x0, bx - r); x1 = Math.max(x1, bx + r); h0 = Math.min(h0, bh - r); h1 = Math.max(h1, bh + r); }
    x0 = Math.floor(x0) - 1; x1 = Math.ceil(x1) + 1; h0 = Math.max(0, Math.floor(h0) - 1); h1 = Math.ceil(h1) + 1;
    const W = x1 - x0 + 1, H = h1 - h0 + 1, L = new Float32Array(W * H).fill(-9);
    for (let h = h0; h <= h1; h++) for (let x = x0; x <= x1; x++) {
      let best = -9, light = 0;
      for (const [bx, bh, r] of blobs) {
        const dx = x - bx, dh = h - bh, d = Math.hypot(dx, dh), e = 1 - d / (r + (hash2(x, h, seed) - 0.5) * 1.3);
        if (e > best) { best = e; light = (dh * 0.8 - dx * 0.45) / r; }
      }
      if (best > 0) L[(h - h0) * W + (x - x0)] = light + Math.min(0.25, best * 0.5) - 0.12;
    }
    const at = (x, h) => (x < x0 || x > x1 || h < h0 || h > h1 ? -9 : L[(h - h0) * W + (x - x0)]);
    const top = h1 - h0, n = pal.length;
    for (let h = h0; h <= h1; h++) for (let x = x0; x <= x1; x++) {
      const l = at(x, h);
      if (l === -9) continue;
      let t = n * 0.46 - l * n * 0.42 + (hash2(x, h, seed + 9) - 0.5) * 1.5 + (1 - (h - h0) / top) * 0.9;
      if (at(x, h - 1) === -9) t = n - 1;                                   // 아래 가장자리: 그늘
      else if (at(x, h - 2) === -9 || at(x + 1, h) === -9) t = Math.max(t, n - 2);
      else if (at(x, h + 1) === -9) t = Math.min(t, o.snow ? -1 : 1);        // 윗면: 햇빛 (또는 눈)
      else if (o.snow && at(x, h + 2) === -9 && hash2(x, h, seed + 3) < 0.7) t = -1;
      this.set(x, h, o.snow && t < 0 ? PROP_PAL.snow[at(x, h + 1) === -9 ? 0 : 1] : pal[clamp(t | 0, 0, n - 1)], m);
    }
  }
}

const Props = {
  // ── 가벼운 소품 (웜은 지나가고, 총알 · 폭발 · 로프에는 지형) ──────────────
  LIGHT: {
    // 활엽수. s = 0(묘목) ~ 3(큰 나무)
    tree(st, o) {
      const s = o.s === undefined ? 1 : o.s, sd = o.seed, B = PROP_PAL.bark;
      const th = 12 + s * 5 + Math.floor(hash2(sd, 1, 5) * 4), tw = s >= 2 ? 4 : 3, R = 8 + s * 2.2, x0 = -(tw >> 1);
      for (let h = 0; h < th + 3; h++) {
        const fl = h < 2 && s > 0 ? 1 : 0;                                    // 밑동은 살짝 퍼진다
        for (let i = -fl; i < tw + fl; i++) {
          let c = i <= 0 ? B[0] : i >= tw - 1 ? B[2] : B[1];
          if (hash2(i, h, sd) < 0.14) c = B[2];
          if (h > th - 2) c = B[3];                                           // 잎 그늘
          st.set(x0 + i, h, c, MAT_PROP);
        }
      }
      if (s >= 2) { st.line(x0 + tw - 1, th - 6, x0 + tw + 4, th - 1, B[2], MAT_PROP); st.line(x0, th - 9, x0 - 4, th - 3, B[1], MAT_PROP); }   // 굵은 가지
      const cy = th + R * 0.5, lean = (hash2(sd, 2, 5) - 0.5) * 3;
      st.blobs([[lean, cy, R], [-R * 0.8 + lean, cy - R * 0.36, R * 0.68], [R * 0.82 + lean, cy - R * 0.3, R * 0.66], [R * 0.1 + lean * 1.6, cy + R * 0.66, R * 0.64], [-R * 0.3, cy + R * 0.2, R * 0.6]],
        o.autumn ? PROP_PAL.autumn : PROP_PAL.leaf, sd, MAT_PROPLEAF, o);
    },
    // 침엽수 (snow: 눈 덮인 가지)
    pine(st, o) {
      const s = o.s === undefined ? 1 : o.s, sd = o.seed, B = PROP_PAL.bark, G = PROP_PAL.pine, S = PROP_PAL.snow;
      const tiers = 3 + s, tr = 4 + s;
      for (let h = 0; h < tr + 3; h++) for (let i = -1; i <= 1; i++) st.set(i, h, i < 0 ? B[1] : i > 0 ? B[3] : B[2], MAT_PROP);
      let base = tr;
      for (let k = 0; k < tiers; k++) {
        const hw = (tiers - k) * 2.3 + 2.6, th = 7;
        for (let j = 0; j < th; j++) {
          const w2 = Math.round(hw * (1 - j / (th + 0.5)) + (j === 0 ? -1 : 0.4));
          for (let dx = -w2; dx <= w2; dx++) {
            const r = hash2(dx, base + j, sd), e = w2 - Math.abs(dx);
            let t = 2.4 + (dx / (hw + 1)) * 2.4 + (r - 0.5) * 1.4 - j * 0.12;
            if (j === 0) t = e % 3 === 0 ? 5 : 4;                             // 톱니 모양 아랫단
            else if (j === 1) t += 1;
            let c = G[clamp(t | 0, 0, G.length - 1)];
            if (o.snow && (j >= th - 2 || (e <= 1 && j > 1) || (j >= 3 && r < 0.3 && dx < 2))) c = S[dx > w2 * 0.4 ? 2 : r < 0.5 ? 0 : 1];
            st.set(dx, base + j, c, MAT_PROPLEAF);
          }
        }
        base += th - 2;
      }
      st.set(0, base + 2, o.snow ? S[0] : G[1], MAT_PROPLEAF); st.set(0, base + 3, o.snow ? S[0] : G[0], MAT_PROPLEAF);
    },
    // 덤불 (berry: 빨간 열매)
    bush(st, o) {
      const sd = o.seed, k = o.s === 2 ? 1.35 : 1;
      st.blobs([[0, 3.6 * k, 5.4 * k], [-5 * k, 2.6 * k, 4 * k], [5.2 * k, 2.8 * k, 4.2 * k]], PROP_PAL.bush, sd, MAT_PROPLEAF, o);
      if (o.berry !== false) for (let i = 0; i < 5; i++) {
        const dx = Math.round((hash2(i, 1, sd) - 0.5) * 12 * k), h = 2 + Math.round(hash2(i, 2, sd) * 5 * k);
        if (st.has(dx, h) && st.has(dx, h + 1) && st.has(dx - 1, h)) st.set(dx, h, i % 2 ? PROP_PAL.red : PROP_PAL.yellow, MAT_PROPLEAF);
      }
    },
    // 울타리. len = 길이, broken: 군데군데 부러졌다, rail: 난간(가로대 하나), snow: 기둥 위에 눈
    fence(st, o) {
      const L = o.len || 26, P = PROP_PAL.plank, ph = o.rail ? 7 : 8, sd = o.seed;
      const rails = o.rail ? [6] : [5, 2];
      for (let x = 0; x < L; x++) {
        const gone = o.broken && hash2(Math.floor(x / 6), 3, sd) < 0.3;
        for (const rh of rails) if (!gone) { st.set(x, rh, P[2], MAT_PROP); st.set(x, rh - (o.rail ? 1 : 0), o.rail ? P[3] : P[2], MAT_PROP); if (!o.rail) st.set(x, rh + 1, P[1], MAT_PROP); }
      }
      for (let x = 0; x <= L - 2; x += 6) {
        const short = o.broken && hash2(x, 7, sd) < 0.25 ? 3 : 0;
        for (let h = 0; h < ph - short; h++) { st.set(x, h, P[1], MAT_PROP); st.set(x + 1, h, P[3], MAT_PROP); }
        st.set(x, ph - short, o.snow ? PROP_PAL.snow[0] : P[0], MAT_PROP); st.set(x + 1, ph - short, o.snow ? PROP_PAL.snow[1] : P[2], MAT_PROP);
      }
    },
    // 뾰족한 말뚝을 촘촘히 박은 목책
    palisade(st, o) {
      const n = o.n || 5, P = PROP_PAL.plank, sd = o.seed;
      for (let k = 0; k < n; k++) {
        const x = k * 4, hh = 12 + Math.floor(hash2(k, 1, sd) * 4);
        for (let h = 0; h < hh; h++) { st.set(x, h, P[1], MAT_PROP); st.set(x + 1, h, P[2], MAT_PROP); st.set(x + 2, h, P[4], MAT_PROP); }
        st.set(x, hh, P[0], MAT_PROP); st.set(x + 1, hh, P[1], MAT_PROP); st.set(x + 1, hh + 1, P[0], MAT_PROP);
        st.set(x + 3, 4, P[5], MAT_PROP); st.set(x + 3, 9, P[5], MAT_PROP);                       // 엮은 밧줄
      }
      for (let x = 0; x < n * 4 - 1; x++) { st.set(x, 4, PROP_PAL.rope, MAT_PROP); st.set(x, 9, PROP_PAL.rope, MAT_PROP); }
    },
    // 팻말. sign: '>' '<' '!' 'x' 't'(글씨)
    sign(st, o) {
      const P = PROP_PAL.plank, g = Props.GLYPH[o.sign || 't'], hot = o.sign === '!' || o.sign === 'x';
      for (let h = 0; h < 9; h++) { st.set(0, h, P[2], MAT_PROP); st.set(1, h, P[4], MAT_PROP); }
      for (let j = 0; j < 7; j++) for (let i = -5; i <= 5; i++) {
        const edge = j === 0 || j === 6 || i === -5 || i === 5;
        let c = edge ? (j === 6 ? P[1] : P[4]) : (j === 5 ? P[0] : hot ? PROP_PAL.white : P[1]);
        if (!edge && i >= -3 && i <= 3 && g[5 - j][i + 3] === '#') c = hot ? PROP_PAL.red : PROP_PAL.ink;
        if (o.snow && j === 6) c = PROP_PAL.snow[0];
        st.set(i + 1, 9 + j, c, MAT_PROP);
      }
    },
    // 허수아비
    scarecrow(st, o) {
      const P = PROP_PAL.plank, C = PROP_PAL.cloth, H = PROP_PAL.hay;
      for (let h = 0; h < 17; h++) { st.set(0, h, P[2], MAT_PROP); st.set(1, h, P[4], MAT_PROP); }
      for (let i = -6; i <= 7; i++) { st.set(i, 11, P[3], MAT_PROP); st.set(i, 12, P[1], MAT_PROP); }
      for (let h = 5; h <= 12; h++) for (let i = -2; i <= 3; i++) st.set(i, h, i > 1 ? C[1] : C[0], MAT_PROP);            // 누더기 옷
      for (const i of [-6, -5, 6, 7]) st.set(i, 10, H[1], MAT_PROP);                                                      // 소매 끝의 짚
      for (let h = 13; h <= 17; h++) for (let i = -1; i <= 2; i++) st.set(i, h, i === 2 ? H[2] : H[0], MAT_PROP);        // 자루 머리
      st.set(0, 15, PROP_PAL.ink, MAT_PROP); st.set(2, 15, PROP_PAL.ink, MAT_PROP);
      for (let i = -3; i <= 4; i++) st.set(i, 18, C[3], MAT_PROP);                                                        // 밀짚모자
      for (let i = -1; i <= 2; i++) { st.set(i, 19, C[2], MAT_PROP); st.set(i, 20, C[2], MAT_PROP); }
    },
    // 그루터기
    stump(st, o) {
      const B = PROP_PAL.bark, P = PROP_PAL.plank;
      for (let h = 0; h < 5; h++) for (let i = -3 - (h === 0 ? 1 : 0); i <= 3 + (h === 0 ? 1 : 0); i++) st.set(i, h, h === 4 ? (Math.abs(i) < 2 ? P[2] : P[0]) : i < -1 ? B[0] : i > 1 ? B[2] : B[1], MAT_PROP);
    },
    // 버섯 (big: 큰 버섯)
    mushroom(st, o) {
      const C = PROP_PAL.cap, S = PROP_PAL.stem, b = o.big ? 1 : 0, hw = 3 + b * 2, sh = 3 + b * 2;
      for (let h = 0; h < sh; h++) { st.set(0, h, S[0], MAT_PROP); st.set(1, h, S[1], MAT_PROP); if (b) st.set(-1, h, S[0], MAT_PROP); }
      for (let j = 0; j < 3 + b; j++) {
        const w2 = hw - (j >= 2 + b ? 2 : j >= 1 + b ? 1 : 0);
        for (let i = -w2; i <= w2 + 1; i++) st.set(i, sh + j, j === 0 ? C[2] : i > w2 - 1 ? C[1] : C[0], MAT_PROP);
      }
      st.set(-1, sh + 1, PROP_PAL.white, MAT_PROP); st.set(2, sh + 2, PROP_PAL.white, MAT_PROP);
      if (b) { st.set(-3, sh + 1, PROP_PAL.white, MAT_PROP); st.set(4, sh + 1, PROP_PAL.white, MAT_PROP); }
    },
    // 널빤지를 엇갈려 못질한 바리케이드
    barricade(st, o) {
      const P = PROP_PAL.plank;
      st.line(-7, 0, 6, 12, (t, k) => (k ? P[1] : P[3]), MAT_PROP);
      st.line(6, 0, -7, 12, (t, k) => (k ? P[2] : P[4]), MAT_PROP);
      for (let i = -8; i <= 8; i++) { st.set(i, 6, P[3], MAT_PROP); st.set(i, 7, P[0], MAT_PROP); st.set(i, 8, P[1], MAT_PROP); }
      st.set(-6, 7, PROP_PAL.iron[2], MAT_PROP); st.set(6, 7, PROP_PAL.iron[2], MAT_PROP);
    },
    // 등불 기둥
    lamp(st, o) {
      const I = PROP_PAL.iron;
      for (let h = 0; h < 17; h++) { st.set(0, h, I[1], MAT_PROP); st.set(1, h, I[3], MAT_PROP); }
      st.set(-1, 0, I[2], MAT_PROP); st.set(2, 0, I[3], MAT_PROP);
      for (let i = -2; i <= 3; i++) { st.set(i, 17, I[2], MAT_PROP); st.set(i, 22, I[1], MAT_PROP); }
      for (let h = 18; h <= 21; h++) for (let i = -1; i <= 2; i++) st.set(i, h, (i === 0 || i === 1) && h < 21 ? PROP_PAL.yellow : PROP_PAL.orange, MAT_PROP);
      st.set(0, 23, I[2], MAT_PROP); st.set(1, 23, I[3], MAT_PROP);
    },
    // 깃대 (col: 깃발 색 번호)
    flag(st, o) {
      const I = PROP_PAL.iron, cols = [[PROP_PAL.red, PROP_PAL.redD], [PROP_PAL.cloth[0], PROP_PAL.cloth[1]], [PROP_PAL.cloth[2], PROP_PAL.cloth[3]]][o.col || 0];
      for (let h = 0; h < 26; h++) { st.set(0, h, I[0], MAT_PROP); st.set(1, h, I[2], MAT_PROP); }
      st.set(0, 26, PROP_PAL.yellow, MAT_PROP); st.set(1, 26, PROP_PAL.orange, MAT_PROP);
      for (let i = 0; i < 11; i++) {
        const wave = Math.round(Math.sin(i * 0.9) * 1.2), hh = i > 8 ? 3 : i > 6 ? 5 : 7;
        for (let j = 0; j < hh; j++) st.set(2 + i, 24 - j + wave - (7 - hh >> 1), j >= hh - 2 ? cols[1] : cols[0], MAT_PROP);
      }
    },
  },

  // ── 묵직한 소품 (고체: 딛고 올라서거나 뛰어넘는다) ─────────────────────
  SOLID: {
    // 나무 상자. stack: 위에 작은 상자를 하나 더
    crate(st, o) {
      const P = PROP_PAL.plank;
      const box = (x0, h0, w, hh) => {
        for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
          const edge = i === 0 || i === w - 1 || j === 0 || j === hh - 1;
          let c = edge ? (j === hh - 1 ? P[0] : i === w - 1 || j === 0 ? P[5] : P[4]) : (i % 4 === 0 ? P[3] : j === hh - 2 ? P[1] : P[2]);
          if (!edge && Math.abs(Math.round((i / (w - 1)) * (hh - 1)) - j) < 1) c = P[4];          // 대각 보강목
          if (o.snow && j === hh - 1) c = PROP_PAL.snow[0];
          st.set(x0 + i, h0 + j, c, MAT_WOOD);
        }
      };
      box(-6, 0, 13, 11);
      if (o.stack) box(-4 + (o.stack > 1 ? -1 : 2), 11, 10, 9);
    },
    // 건초 더미
    hay(st, o) {
      const H = PROP_PAL.hay, w = 15, hh = 10;
      for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
        if ((i === 0 || i === w - 1) && (j === 0 || j === hh - 1)) continue;
        let c = H[clamp(1 + ((hh - 1 - j) / hh) * 2.4 + (hash2(i, j, o.seed) - 0.5) * 1.6 + (i > w - 3 ? 1 : 0), 0, 4) | 0];
        if (j === hh - 1) c = H[0];
        if (i === 4 || i === 10) c = PROP_PAL.plank[4];                                            // 묶은 끈
        st.set(i - 7, j, c, MAT_WOOD);
      }
    },
    // 쓰러진 통나무 (len = 길이). 끝에 나이테가 보인다
    log(st, o) {
      const L = o.len || 26, B = PROP_PAL.bark, P = PROP_PAL.plank, hh = 7;
      for (let j = 0; j < hh; j++) for (let i = 0; i < L; i++) {
        if ((j === 0 || j === hh - 1) && (i === 0 || i === L - 1)) continue;
        let c = j === hh - 1 ? B[0] : j >= hh - 3 ? B[1] : j === 0 ? B[3] : B[2];
        if (hash2(i >> 1, j, o.seed) < 0.16) c = B[2];
        if (i >= L - 4) { const d = Math.hypot(i - (L - 2.5), (j - 3) * 0.8); c = d < 0.9 ? P[3] : d < 2.1 ? P[0] : P[2]; if (i === L - 1) c = P[3]; }
        st.set(i - (L >> 1), j, c, MAT_WOOD);
      }
      st.set(-(L >> 1) + 5, hh, B[2], MAT_WOOD); st.set(-(L >> 1) + 5, hh + 1, PROP_PAL.leaf[2], MAT_WOOD);             // 잔가지에 돋은 잎
    },
    // 통나무 더미 (아래 셋, 위 둘)
    logpile(st, o) {
      const B = PROP_PAL.bark, P = PROP_PAL.plank;
      const end = (cx, ch) => {
        for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
          const d = Math.hypot(i, j);
          if (d > 3.6) continue;
          st.set(cx + i, ch + j, d > 2.7 ? (j > 0 || i < 0 ? B[1] : B[3]) : d > 1.6 ? P[1] : d > 0.6 ? P[2] : P[3], MAT_WOOD);
        }
      };
      for (const cx of [-7, 0, 7]) end(cx, 3);
      for (const cx of [-3, 4]) end(cx, 9);
    },
    // 광차: 광석을 실은 나무 수레
    cart(st, o) {
      const P = PROP_PAL.plank, I = PROP_PAL.iron;
      for (let j = 2; j <= 10; j++) {
        const w2 = 6 + Math.floor((j - 2) / 4);
        for (let i = -w2; i <= w2; i++) st.set(i, j, j === 10 ? I[1] : Math.abs(i) === w2 ? P[5] : (i + 20) % 4 === 0 ? P[4] : j === 9 ? P[1] : P[3], MAT_WOOD);
      }
      for (const cx of [-5, 4]) for (let j = 0; j <= 3; j++) for (let i = 0; i <= 3; i++) if (!((i === 0 || i === 3) && (j === 0 || j === 3))) st.set(cx + i - 1, j, (i === 1 || i === 2) && (j === 1 || j === 2) ? I[0] : I[3], MAT_WOOD);
      for (let i = -5; i <= 5; i++) { const hh = 11 + (hash2(i, 4, o.seed) * 2.6 | 0) - (Math.abs(i) > 3 ? 1 : 0); for (let j = 11; j <= hh; j++) st.set(i, j, hash2(i, j, o.seed) < 0.4 ? PROP_PAL.yellow : hash2(i, j, o.seed) < 0.6 ? PROP_PAL.orange : I[2], MAT_WOOD); }
    },
    // 눈사람
    snowman(st, o) {
      const S = PROP_PAL.snow;
      const ball = (ch, r) => {
        for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
          const d = Math.hypot(i, j);
          if (d > r + 0.35) continue;
          st.set(i, ch + j, d > r - 0.7 ? (j < 0 || i > 0 ? S[3] : S[1]) : i - j > r * 0.6 ? S[2] : i - j < -r * 0.5 ? S[0] : S[1], MAT_SNOW);
        }
      };
      ball(4, 5); ball(12, 3);
      for (let i = -3; i <= 3; i++) st.set(i, 9, i > 1 ? PROP_PAL.redD : PROP_PAL.red, MAT_SNOW);                          // 목도리
      st.set(3, 8, PROP_PAL.red, MAT_SNOW); st.set(3, 7, PROP_PAL.redD, MAT_SNOW);
      st.set(-1, 13, PROP_PAL.coal, MAT_SNOW); st.set(1, 13, PROP_PAL.coal, MAT_SNOW);
      st.set(0, 12, PROP_PAL.orange, MAT_SNOW); st.set(-1, 12, PROP_PAL.orange, MAT_SNOW);
      st.set(0, 5, PROP_PAL.coal, MAT_SNOW); st.set(0, 3, PROP_PAL.coal, MAT_SNOW);
      for (let i = -2; i <= 2; i++) st.set(i, 16, PROP_PAL.coal, MAT_SNOW);                                                // 모자
      for (let i = -1; i <= 1; i++) { st.set(i, 17, PROP_PAL.coal, MAT_SNOW); st.set(i, 18, PROP_PAL.coal, MAT_SNOW); }
    },
    // 얼음 기둥: 폭발에 넓게 깨진다 (MAT_ICE)
    icespike(st, o) {
      const C = PROP_PAL.ice, hh = o.h || 18, sd = o.seed;
      for (let j = 0; j < hh; j++) {
        const t = j / hh, w2 = Math.max(0, Math.round(3.6 * (1 - t * t) + (j < 2 ? 1 : 0)));
        for (let i = -w2; i <= w2; i++) st.set(i, j, i === -w2 ? C[0] : i < 0 ? C[1] : i === w2 ? C[4] : hash2(i, j, sd) < 0.18 ? C[0] : i === 0 ? C[2] : C[3], MAT_ICE);
      }
      for (let j = 0; j < hh * 0.55; j++) { const w2 = Math.round(2 * (1 - j / (hh * 0.55))); for (let i = 0; i <= w2; i++) st.set(5 + i - (j >> 2), j, i === 0 ? C[1] : C[3], MAT_ICE); }   // 옆의 작은 결정
    },
  },

  GLYPH: {
    '>': ['...#...', '....#..', '######.', '....#..', '...#...'],
    '<': ['...#...', '..#....', '.######', '..#....', '...#...'],
    '!': ['...#...', '...#...', '...#...', '.......', '...#...'],
    'x': ['.#...#.', '..#.#..', '...#...', '..#.#..', '.#...#.'],
    't': ['.#####.', '.......', '.####..', '.......', '.###...'],
  },
  HUG: { fence: 1, bush: 1, palisade: 1 },     // 땅의 굴곡을 따라 눕는 소품 (나머지는 꼿꼿이 선다)

  // (x, y) 아래의 땅 위에 소품을 찍는다. y = 그 자리의 빈 공간 아무 높이 (머리 위 지형과 헷갈리지 않게 땅 가까이)
  //  o.flip: 좌우 뒤집기. 반환 = 등록된 소품 (자리가 없으면 null)
  put(T, kind, x, y, o = {}) {
    const light = this.LIGHT[kind], fn = light || this.SOLID[kind];
    if (!fn) throw new Error('모르는 소품: ' + kind);
    x = Math.round(x);
    o = { seed: (x * 31 + Math.round(y) * 17) | 0, ...o };
    const st = new PropStamp();
    fn(st, o);
    const w = T.w, hgt = T.h, gnd = new Map();
    const ground = (cx) => {
      let g = gnd.get(cx);
      if (g === undefined) { g = cx < 0 || cx >= w ? hgt : T.groundBelow(cx, y); gnd.set(cx, g); }
      return g;
    };
    const dir = o.flip ? -1 : 1;
    if (!light) {
      // 고체 소품은 밑이 파이지 않게 한다: 열마다 가장 낮은 픽셀 아래를 그늘 색으로 메운다
      //  (둥근 통나무 밑으로 발이 끼어 들어가면 웜이 올라서지도 막히지도 않고 제자리에서 튄다)
      const low = new Map();
      for (const c of st.px.values()) { const q = low.get(c[0]); if (!q || c[1] < q[1]) low.set(c[0], c); }
      for (const [dx, h, c, m] of low.values()) for (let k = 0; k < h; k++) st.set(dx, k, shade32(c, 0.55), m);
    }
    const cells = [...st.px.values()];
    // 꼿꼿이 서는 소품: 발이 닿는 열 가운데 가장 높은 땅에 맞추고, 낮은 쪽은 발을 늘여 메운다
    let ref = hgt;
    for (const [dx, h] of cells) if (h === 0) ref = Math.min(ref, ground(x + dx * dir));
    if (ref >= hgt - 1 || ref >= T.waterY - 2) return null;
    const idx = [], hug = this.HUG[kind];
    const dot = (px, py, c, m) => {
      if (px < 1 || px >= w - 1 || py < 0 || py >= hgt) return;
      const i = py * w + px;
      if (T.mat[i] !== 0) return;
      T.mat[i] = m; T.pix[i] = c; idx.push(i);
    };
    for (const [dx, h, c, m] of cells) {
      const px = x + dx * dir, g = ground(px);
      if (g >= hgt - 1) continue;
      if (hug) { if (Math.abs(g - ref) <= 9) dot(px, g - 1 - h, c, m); continue; }
      dot(px, ref - 1 - h, c, m);
      if (h === 0) for (let py = ref; py < g && py < ref + 8; py++) dot(px, py, c, m);
    }
    return T.addProp(kind, idx);
  },

  // 부서지지 않는 바위(MAT_ROCK). Terrain.paint 전에 부른다 → 암반과 같은 결로 칠해진다
  //  cx = 가운데, hw = 반폭, H = 높이. 옆면은 열마다 2px 이하로만 오르내려서 걸어서 넘을 수 있다 (MAX_STEP_UP = 3)
  boulder(T, cx, hw, H, y, seed = 0) {
    cx = Math.round(cx);
    const n = hw * 2 + 1, top = new Int32Array(n), gr = new Int32Array(n), nz = makeNoise1D(seed + cx * 13 + 7);
    for (let k = 0; k < n; k++) {
      const x = cx - hw + k;
      if (x < 2 || x >= T.w - 2) return null;
      gr[k] = T.groundBelow(x, y);
      if (gr[k] >= T.waterY - 2) return null;                                 // 물가 · 낭떠러지에는 놓지 않는다
    }
    const skew = nz(3.3) * 0.25;
    for (let k = 0; k < n; k++) {
      const t = (k - hw) / hw, u = clamp(t + skew * (1 - t * t), -1, 1);       // 꼭대기가 살짝 한쪽으로 쏠린다
      const hgt = H * Math.pow(1 - u * u, 0.8) * (0.84 + 0.16 * nz(k * 0.33)) + nz(k * 0.9 + 40) * 0.9;
      const base = lerp(gr[0], gr[n - 1], k / (n - 1));
      top[k] = Math.round(Math.min(gr[k], base) - Math.max(0, hgt));
    }
    top[0] = Math.max(top[0], gr[0] - 2); top[n - 1] = Math.max(top[n - 1], gr[n - 1] - 2);
    for (let k = 1; k < n; k++) top[k] = Math.max(top[k], top[k - 1] - 2);
    for (let k = n - 2; k >= 0; k--) top[k] = Math.max(top[k], top[k + 1] - 2);
    for (let k = 0; k < n; k++) {
      const x = cx - hw + k;
      for (let yy = top[k]; yy < Math.min(T.h, gr[k] + 5); yy++) T.mat[yy * T.w + x] = MAT_ROCK;
    }
    return { x0: cx - hw, x1: cx + hw };
  },
};
