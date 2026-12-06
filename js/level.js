'use strict';
// ─────────────────────────────────────────────────────────────
//  레벨 생성: 시드 기반 지형 + 직접 설계한 구간 배치
//  각 스테이지 함수는 같은 모양의 객체를 돌려준다:
//   { name, w, h, waterY, bgRef, terrain, surf, playerStart, checkpoints, enemies, items,
//     barrels, goal, hints[{p,text}], prog(x,y) → 0~1 }
// ─────────────────────────────────────────────────────────────

// 맨 바닥 암반: 무기로 부서지지 않는 울퉁불퉁한 바위층. 중간중간 끊긴 구간이 있다.
//  topFn(x) → 이 열의 암반 윗면 기준 높이 (땅이 없는 열이면 null)
function layBedrock(T, seed, topFn, o = {}) {
  const W = T.w, H = T.h, rng = mulberry32(seed + 501);
  const nb = makeNoise1D(seed + 502), nc = makeNoise1D(seed + 503);
  const breaks = [];
  let x = (o.firstBreak || 300) + rng() * 260;
  while (x < W - (o.endMargin || 160)) {
    const bw = 50 + rng() * 90;
    breaks.push([x, x + bw]);
    x += bw + 350 + rng() * 450;
  }
  const boulders = [];
  for (let bx = rng() * 30; bx < W; bx += 16 + rng() * 34) boulders.push([bx, 4 + rng() * 9, 5 + rng() * 9]);
  for (let x = 0; x < W; x++) {
    const base = topFn(x);
    if (base === null) continue;
    let gapD = Infinity, inGap = false;
    for (const [a, b] of breaks) {
      if (x >= a && x < b) { inGap = true; break; }
      gapD = Math.min(gapD, Math.abs(x - a), Math.abs(x - b));
    }
    if (inGap) continue;
    let rise = nb(x * 0.05) * 4 + nc(x * 0.21) * 2;
    for (const [bx, bh, bw] of boulders) { const t = (x - bx) / bw; if (t * t < 1) rise += bh * (1 - t * t); }
    let top = base - Math.min(14, rise);
    if (gapD < 26) top += (1 - gapD / 26) ** 2 * 26;   // 끊긴 곳 가장자리는 둥글게 내려간다
    top = Math.round(top);
    for (let y = Math.max(0, top); y < H; y++) { const i = y * W + x; if (T.mat[i] !== 0) T.mat[i] = MAT_ROCK; }
  }
  return breaks;
}

// ═════════════════════════════════════════════════════════════
//  스테이지 1 — 전선 돌파 (가로로 긴 맵)
//   0~380     : 출발 고원 (튜토리얼)
//   380~1140  : 언덕 지대
//   1150~1530 : 물 위 협곡 — 공중 섬에 닌자로프를 걸어 건너기
//   1590~2300 : 산 + 관통 터널
//   2330~3100 : 캐니언 (구덩이, 메사, 물웅덩이)
//   3140~3900 : 적 요새 (강철 빔, 모래주머니)
//   4180~4290 : 탈출 헬기장 (도착하면 다음 스테이지)
//  길에는 부서지는 소품(나무 · 울타리 · 팻말 · 상자 …)과 부서지지 않는 바위가 놓여 있다 (js/props.js)
// ═════════════════════════════════════════════════════════════
function buildStage1(seed) {
  const W = 4400, H = 360, waterY = 334;
  const T = new Terrain(W, H);
  T.waterY = waterY;
  const n1 = makeNoise1D(seed), n2 = makeNoise1D(seed + 1), n3 = makeNoise1D(seed + 2);
  const n4 = makeNoise1D(seed + 4), n5 = makeNoise1D(seed + 5);
  const nn = makeNoise2D(seed + 3);
  const bump = (x, c, w) => { const t = (x - c) / w; return t * t < 1 ? (1 - t * t) * (1 - t * t) : 0; };
  const plateau = (x, a, b, ramp) => smoothstep(a - ramp, a, x) * (1 - smoothstep(b, b + ramp, x));

  // ── 1) 지표 높이 ─────────────────────────────────────────
  const surf = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    let h = 222 + n1(x * 0.006) * 26 + n2(x * 0.022) * 8 + n3(x * 0.09) * 1.5;
    h = lerp(218 + n3(x * 0.05) * 2, h, smoothstep(280, 380, x));       // 출발 고원
    // 초원의 기복: 구릉 + 둔덕 · 웅덩이 (절벽 · 물 · 산 같은 고정 구조물 앞에서는 0으로 잦아든다)
    h += smoothstep(96, 190, x) * (1 - smoothstep(950, 1040, x)) * (n4(x * 0.019) * 12 + n5(x * 0.052) * 4);
    h += -16 * bump(x, 232, 46) + 13 * bump(x, 398, 52) - 13 * bump(x, 516, 36) - 12 * bump(x, 952, 44);
    h -= 34 * bump(x, 820, 110);                                         // 언덕
    h += 12 * bump(x, 610, 60);
    const cliff = smoothstep(1040, 1140, x) * (1 - smoothstep(1540, 1620, x));
    h = lerp(h, 208 + n3(x * 0.08) * 2, cliff);                          // 협곡 양쪽 절벽
    h -= plateau(x, 1700, 2240, 110) * (108 + n2(x * 0.03) * 10);         // 산
    h += smoothstep(1770, 1840, x) * (1 - smoothstep(2110, 2180, x)) * n4(x * 0.03) * 6;   // 산마루의 굴곡 (수직 갱도 입구가 막히지 않을 만큼만)
    h += 66 * bump(x, 2470, 34);                                         // 구덩이
    h -= 58 * smoothstep(2530, 2585, x) * (x < 2668 ? 1 : 0);            // 메사(오른쪽은 절벽)
    h += 18 * bump(x, 2905, 50);
    h = lerp(h, 230 + n3(x * 0.05) * 1.5, smoothstep(3080, 3140, x));    // 요새/탈출 지대의 바탕은 평지
    // 요새의 흙 둔덕과 참호 (강철 빔 아래는 머리가 닿지 않게 낮게 둔다. 헬기장 앞에서 평지로 돌아온다)
    h += smoothstep(3150, 3230, x) * (1 - smoothstep(4060, 4140, x)) * (n4(x * 0.024) * 5 + n5(x * 0.06) * 2);
    h += -15 * bump(x, 3362, 58) + 11 * bump(x, 3478, 30) - 13 * bump(x, 3598, 44) + 10 * bump(x, 3748, 38) - 19 * bump(x, 3905, 72) - 9 * bump(x, 4075, 42);
    h -= 120 * smoothstep(4330, 4385, x);                                // 맵 끝 절벽
    if ((x >= 1150 && x < 1530) || (x >= 2745 && x < 2795)) h = H + 50;  // 물
    surf[x] = h;
  }
  for (let x = 0; x < W; x++) {
    const top = Math.max(0, Math.round(surf[x]));
    for (let y = top; y < H; y++) T.mat[y * W + x] = MAT_DIRT;
  }
  // 맨 바닥 암반 (지표 30px 아래, 산 밑은 터널보다 깊게)
  layBedrock(T, seed, (x) => (surf[x] > H ? null : Math.min(Math.max(surf[x] + 32, 256), waterY - 3)), { firstBreak: 420, endMargin: 260 });
  const backMask = T.mat.slice();   // 섬·터널을 넣기 전의 땅 모양 → 뒷벽

  // ── 2) 도형 추가/제거 헬퍼 ───────────────────────────────
  const island = (x0, y0, rx, ry) => {
    for (let y = Math.floor(y0 - ry); y <= y0 + ry * 1.6; y++) {
      for (let x = Math.floor(x0 - rx * 1.2); x <= x0 + rx * 1.2; x++) {
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        const nx = (x - x0) / rx, ny = (y - y0) / (y < y0 ? ry * 0.7 : ry * 1.5);
        if (nx * nx + ny * ny + nn(x * 0.09, y * 0.09) * 0.32 < 1) T.mat[y * W + x] = MAT_DIRT;
      }
    }
  };
  const disc = (cx, cy, r, m) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
          const i = y * W + x;
          if (m === 0 && isHard(T.mat[i])) continue;
          T.mat[i] = m;
        }
      }
  };
  const rect = (x0, y0, w, h, m) => {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++)
        if (x >= 0 && x < W && y >= 0 && y < H) T.mat[y * W + x] = m;
  };

  // ── 3) 공중 섬 (닌자로프 포인트) ──────────────────────────
  island(1235, 92, 34, 14);
  island(1345, 74, 30, 13);
  island(1455, 92, 34, 14);
  island(1345, 212, 24, 7);     // 협곡 중간의 작은 섬 (무전기)
  island(760, 120, 22, 8);      // 언덕 위 보너스 섬
  island(2600, 98, 20, 7);      // 메사 위 황금 상자 섬
  island(3005, 132, 18, 6);

  // ── 4) 산 터널 ───────────────────────────────────────────
  for (let x = 1630; x <= 2305; x += 2) {
    const cy = 213 + n2(x * 0.02) * 7, r = 12 + n3(x * 0.05) * 2.5;
    disc(x, cy, r, 0);
  }
  for (let y = 95; y <= 214; y += 2) disc(1962 + Math.sin(y * 0.08) * 3, y, 7, 0);   // 수직 갱도
  disc(2150, 204, 22, 0);                                                              // 지하 방

  // ── 5) 요새: 강철 빔과 모래주머니 ─────────────────────────
  const girders = [[3190, 196, 56], [3300, 168, 70], [3420, 196, 50], [3500, 142, 74], [3620, 116, 120], [3640, 190, 60]];
  for (const [gx, gy, gw] of girders) rect(gx, gy, gw, 5, MAT_STEEL);
  for (const [sx, sh] of [[3270, 18], [3560, 16], [3770, 16]]) {
    const gy = Math.round(surf[sx + 5]);
    rect(sx, gy - sh, 12, sh, MAT_SAND);
    for (let x = sx; x < sx + 12; x++) for (let y = gy; y < surf[x]; y++) T.mat[y * W + x] = MAT_SAND;   // 비탈에서는 땅에 닿을 때까지 쌓는다
  }
  rect(4180, 225, 110, 5, MAT_STEEL);   // 헬기장
  rect(3140, 226, 4, 4, MAT_STEEL);

  // ── 6) 부서지지 않는 바위 (걸어서 넘는 둔덕 · 폭발을 막아 주는 엄폐물) ──
  for (const [bx, hw, bh] of [[306, 13, 7], [596, 19, 12], [1004, 15, 8], [2066, 16, 9], [2352, 20, 13], [2990, 16, 10], [3312, 14, 8], [3668, 21, 14], [3800, 13, 7], [4030, 18, 11]])
    Props.boulder(T, bx, hw, bh, surf[bx] - 12, seed);

  // ── 7) 색칠 / 장식 / 부서지는 소품 ───────────────────────
  T.paint(seed);
  T.decorate(seed);
  T.buildBackWall(backMask, seed);
  const P = (kind, x, o) => Props.put(T, kind, x, surf[x] - 12, o);
  // 출발 고원 ~ 언덕 지대: 농장 울타리와 과수
  P('sign', 84, { sign: '>' }); P('tree', 132, { s: 1 }); P('fence', 158, { len: 32 }); P('bush', 204); P('tree', 252, { s: 3 });
  P('hay', 282); P('scarecrow', 352); P('fence', 372, { len: 38, broken: true }); P('tree', 426, { s: 2 }); P('crate', 450);
  P('bush', 560, { s: 2 }); P('pine', 640, { s: 2 }); P('log', 672, { len: 24 }); P('tree', 742, { s: 0 }); P('fence', 770, { len: 26 });
  P('tree', 852, { s: 2 }); P('stump', 934); P('pine', 968, { s: 1 }); P('bush', 1036); P('sign', 1074, { sign: '!' }); P('tree', 1104, { s: 1 });
  // 협곡 건너 ~ 산
  P('sign', 1552, { sign: '>' }); P('tree', 1590, { s: 2 }); P('bush', 1648, { berry: false }); P('pine', 1716, { s: 1 }); P('pine', 1790, { s: 0 });
  P('tree', 1868, { s: 1 }); P('stump', 1930); P('pine', 2004, { s: 2 }); P('bush', 2088); P('tree', 2138, { s: 0 }); P('pine', 2206, { s: 1 });
  // 캐니언
  P('tree', 2388, { s: 3 }); P('fence', 2408, { len: 20, broken: true }); P('bush', 2508, { s: 2 }); P('sign', 2552, { sign: 'x' }); P('tree', 2640, { s: 1 });
  P('stump', 2716); P('tree', 2826, { s: 2 }); P('bush', 2882); P('hay', 2912); P('scarecrow', 2936); P('tree', 3064, { s: 2 }); P('sign', 3116, { sign: '!' });
  // 요새: 목책 · 보급 상자 · 깃대
  P('palisade', 3150, { n: 4 }); P('barricade', 3236); P('flag', 3290); P('palisade', 3384, { n: 6 }); P('crate', 3520, { stack: 1 }); P('lamp', 3584);
  P('palisade', 3716, { n: 5 }); P('crate', 3856, { stack: 2 }); P('logpile', 3934); P('flag', 3988, { col: 1 }); P('palisade', 4096, { n: 4 }); P('tree', 4148, { s: 1 }); P('lamp', 4172);
  T.settleProps(true);
  T.commitAll();

  const goal = { x0: 4182, x1: 4288, y: 225 };
  const hx = (x, text) => ({ p: x / goal.x0, text });
  // ── 7) 엔티티 배치 ───────────────────────────────────────
  return {
    name: '전선 돌파', w: W, h: H, waterY, bgRef: 0,
    terrain: T,
    surf,
    playerStart: { x: 46, y: surf[46] - 20 },
    checkpoints: [1095, 1568, 2322, 3108].map((x) => ({ x, y: surf[x] - 30 })),
    enemies: [
      { kind: 'pistol', x: 540 },
      { kind: 'pistol', x: 705 },
      { kind: 'grunt', x: 880 },
      { kind: 'ladybug', x: 1010 },
      { kind: 'pistol', x: 1665 },
      { kind: 'grunt', x: 1820, y: 0 },
      { kind: 'grenadier', x: 2040, y: 0 },
      { kind: 'grenadier', x: 1880, y: 214 },
      { kind: 'ladybug', x: 2075, y: 214 },
      { kind: 'beetle', x: 2412 },
      { kind: 'gunner', x: 2470 },
      { kind: 'sniper', x: 2625 },
      { kind: 'grenadier', x: 2860 },
      { kind: 'pistol', x: 3010 },
      { kind: 'grunt', x: 3215, y: 180 },
      { kind: 'sniper', x: 3335, y: 150 },
      { kind: 'gunner', x: 3410 },
      { kind: 'rifleman', x: 3535, y: 128 },
      { kind: 'heavy', x: 3690, y: 100 },
      { kind: 'gunner', x: 3830 },
      { kind: 'grenadier', x: 3960 },
    ],
    items: [
      { kind: 'health', x: 330 },
      { kind: 'weapon', x: 760, y: 80 },
      { kind: 'radio', x: 1345, y: 190 },
      { kind: 'health', x: 1585 },
      { kind: 'power', x: 2150, y: 200 },
      { kind: 'weapon', x: 2250, y: 214 },
      { kind: 'gold', x: 2600, y: 70 },
      { kind: 'radio', x: 2705 },
      { kind: 'health', x: 2950 },
      { kind: 'radio', x: 3100 },
      { kind: 'weapon', x: 3160 },
      { kind: 'health', x: 3460 },
    ],
    barrels: [{ x: 470 }, { x: 905 }, { x: 1905, y: 214 }, { x: 2440 }, { x: 3245 }, { x: 3482 }, { x: 3725, y: 100 }, { x: 3880 }],
    goal,
    hints: [
      hx(0, 'A/D 이동 · 마우스 조준 · 좌클릭 발사 · Space 점프 · S+Space 백플립(높이 점프)'),
      hx(140, '나무 · 울타리 · 팻말은 총알을 막아 주지만 맞으면 부서집니다 — 밑동을 끊으면 통째로 무너집니다'),
      hx(250, '1~0 / 휠로 무기 교체 · 빨간 점선은 적이 조준 중이라는 신호! 피하세요'),
      hx(560, '거뭇한 바위는 어떤 무기로도 부서지지 않습니다 — 폭발을 막아 주는 든든한 엄폐물'),
      hx(990, '앞은 물 협곡! 공중 섬 아래를 우클릭 → 닌자로프 · A/D 흔들기 · W/S 길이 · Space 놓기'),
      hx(1060, '매달린 채로 다음 섬을 우클릭하면 로프를 갈아탑니다'),
      hx(1560, '산을 넘거나 터널을 통과하세요. 터널 안쪽 방에 파워 코어가 있습니다'),
      hx(2560, '맨 바닥의 어두운 암반은 무기로 부서지지 않습니다 · 끊긴 곳은 조심!'),
      hx(3040, '적 요새! 무전기가 있으면 [F]로 공습을 요청하세요'),
      hx(3400, 'BIG BOSS를 처치해야 헬기가 내려옵니다'),
      hx(4000, '헬기장에 착지하면 스테이지 클리어!'),
    ],
    prog: (x) => clamp(x / goal.x0, 0, 1),
  };
}

// ═════════════════════════════════════════════════════════════
//  스테이지 2 — 거대 나무 (세로로 긴 맵, 위로 올라간다)
//   줄기 속에 지그재그 비탈 통로가 있고, 통로가 꺾이는 곳마다 바깥 가지로 나온다.
//   가지에서 점프해 바로 위의 구멍으로 들어가면 다음 비탈. 바깥은 닌자로프로 지름길.
//   꼭대기의 나무 갑판 위 헬기장에 착지하면 승리.
// ═════════════════════════════════════════════════════════════
function buildStage2(seed) {
  const W = 960, H = 1920, waterY = H - 14;
  const T = new Terrain(W, H);
  T.waterY = waterY;
  const rng = mulberry32(seed + 77);
  const n1 = makeNoise1D(seed + 40), n2 = makeNoise1D(seed + 41), n3 = makeNoise1D(seed + 42), n4 = makeNoise1D(seed + 44);
  const bump = (x, c, w) => { const t = (x - c) / w; return t * t < 1 ? (1 - t * t) * (1 - t * t) : 0; };
  const nn = makeNoise2D(seed + 43);
  const groundY = 1850, RISE = 108, N = 15, topY = groundY - N * RISE;   // topY = 230
  const STEP = 17;   // 가지에서 위쪽 구멍까지 점프 높이
  const CP_K = [4, 8, 11, 14];   // 체크포인트가 있는 꺾임 지점
  const DECK_K = 9;              // 중간 보스가 지키는 넓은 갑판 가지
  const rng2 = mulberry32(seed + 991);   // 잎 섬 전용 난수 (기존 지형 배치를 흔들지 않는다)
  const set = (x, y, m) => { if (x >= 0 && x < W && y >= 0 && y < H) T.mat[y * W + x] = m; };
  const get = (x, y) => (x >= 0 && x < W && y >= 0 && y < H ? T.mat[y * W + x] : 0);

  // ── 1) 땅 ────────────────────────────────────────────────
  const surf = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const far = smoothstep(150, 260, Math.abs(x - 480));
    surf[x] = groundY + (n1(x * 0.018) * 6 + n2(x * 0.07) * 1.5) * far;
    // 숲 바닥의 굴곡: 밑동(통로 입구)에서 떨어진 양쪽 끝에만 둔덕과 웅덩이
    surf[x] += smoothstep(200, 300, Math.abs(x - 480)) * (n4(x * 0.022) * 8 - 14 * bump(x, 150, 50) + 9 * bump(x, 246, 34) - 13 * bump(x, 802, 52) + 8 * bump(x, 900, 30));
    for (let y = Math.round(surf[x]); y < H; y++) T.mat[y * W + x] = MAT_DIRT;
  }

  // ── 2) 줄기 ──────────────────────────────────────────────
  const tcx = (y) => 480 + Math.sin(y * 0.0034 + 0.6) * 24 + n3(y * 0.012) * 5;
  const thw = (y) => {
    const t = clamp((y - topY) / (groundY - topY), 0, 1);
    const r = clamp((y - (groundY - 80)) / 80, 0, 1.25);   // 밑동은 뿌리처럼 퍼진다
    return lerp(44, 70, t) + n2(y * 0.06) * 2 + 64 * r * r * r;
  };
  for (let y = topY; y <= groundY + 16; y++) {
    const c = tcx(y), h = thw(y);
    for (let x = Math.round(c - h); x <= Math.round(c + h); x++) set(x, y, MAT_WOOD);
  }
  const backMask = T.mat.slice();   // 땅 + 줄기 → 뒷벽 (줄기 속 통로에는 어두운 나무 속이 보인다)

  // ── 3) 꼭대기 갑판 ───────────────────────────────────────
  const tc = Math.round(tcx(topY));
  for (let x = tc - 210; x <= tc + 210; x++) {
    const t = Math.abs(x - tc) / 210;
    const th = 9 + 18 * (1 - t) ** 2 + n2(x * 0.1) * 1.5;
    for (let y = topY; y < topY + th; y++) set(x, y, MAT_WOOD);
  }

  // ── 4) 가지 · 잔가지 · 잎 덩어리 ─────────────────────────
  const leafBlob = (cx, cy, rx, ry) => {
    for (let y = Math.floor(cy - ry - 3); y <= cy + ry + 3; y++)
      for (let x = Math.floor(cx - rx - 3); x <= cx + rx + 3; x++) {
        const nx = (x - cx) / rx, ny = (y - cy) / ry;
        if (nx * nx + ny * ny + nn(x * 0.16, y * 0.16) * 0.38 < 1 && get(x, y) === 0) set(x, y, MAT_LEAF);
      }
  };
  // x0: 줄기 쪽 시작점, s: 방향(-1 왼쪽, 1 오른쪽), 윗면이 바깥으로 갈수록 살짝 올라간다
  const branch = (x0, y0, s, L, rise, th0, th1) => {
    const topAt = (t) => y0 - rise * Math.pow(t, 1.6);
    for (let i = -6; i <= L; i++) {
      const t = clamp(i / L, 0, 1), x = x0 + s * i, top = Math.round(topAt(t));
      let th = lerp(th0, th1, t) + n1(x * 0.2 + y0) * 1.2;
      if (t < 0.18) th += 12 * (1 - t / 0.18) ** 2;   // 줄기와 만나는 곳은 두껍게
      for (let y = top; y < top + th; y++) set(x, y, MAT_WOOD);
    }
    return { x0, y0, s, L, rise, topAt, tipX: x0 + s * L, tipY: Math.round(topAt(1)) };
  };

  // 통로가 꺾이는 지점 (짝수 = 왼쪽, 홀수 = 오른쪽)
  const J = [];
  for (let k = 0; k <= N; k++) {
    const y = groundY - k * RISE, s = k % 2 === 0 ? -1 : 1;
    J.push({ k, y, s, xe: Math.round(tcx(y) + s * thw(y)) });
  }
  const branches = [];
  for (let k = 1; k < N; k++) {
    const j = J[k];
    const room = j.s < 0 ? j.xe - 70 : W - 70 - j.xe;
    const L = Math.round(Math.min(room, 160 + rng() * 120 - (k / N) * 40)), rise = 10 + rng() * 16;
    const b = k === DECK_K
      ? branch(j.xe - j.s * 2, j.y, j.s, Math.round(Math.min(room, 230)), 3, 22, 13)   // 넓고 평평한 갑판
      : branch(j.xe - j.s * 2, j.y, j.s, L, rise, 15, 6);
    b.leaf = { rx: 22 + rng() * 9, ry: 12 + rng() * 4 };
    leafBlob(b.tipX + j.s * 5, b.tipY - 3, b.leaf.rx, b.leaf.ry);
    branches[k] = b;
  }
  // 잔가지: 반대편 가지와 같은 높이, 짧고 끝에 작은 잎 덩어리
  const twigs = [];
  for (let k = 0; k < N - 1; k++) {
    const s = J[k].s, y = J[k + 1].y;
    const xe = Math.round(tcx(y) + s * thw(y));
    const L = Math.round(42 + rng() * 40);
    const b = branch(xe - s * 2, y, s, L, 4 + rng() * 4, 9, 4);
    b.leaf = { rx: 14 + rng() * 5, ry: 9 + rng() * 3 };
    leafBlob(b.tipX + s * 3, b.tipY - 2, b.leaf.rx, b.leaf.ry);
    twigs[k + 1] = b;    // 높이 J[k+1].y 에 있는 잔가지
  }
  // 바깥쪽 잎 섬: 가지 끝 위쪽(다음 층 높이)에 떠 있는 잎 뭉치.
  //  닌자로프로 가지 끝 → 잎 섬 → 두 층 위 가지로 이어지는 줄기 밖 지름길. 위에 보급품이 있다.
  const islands = [];
  for (let k = 1; k <= N - 2; k++) {
    const b = branches[k];
    const x = clamp(b.tipX + b.s * (rng2() * 30 - 10), 46, W - 46), y = J[k].y - RISE + 4 + rng2() * 10;
    const rx = 22 + rng2() * 8, ry = 9 + rng2() * 3;
    leafBlob(x, y, rx, ry);
    islands[k] = { x: Math.round(x), y: Math.round(y), rx, ry };
  }
  // 중간 보스 갑판 위의 넓은 잎 지붕 (로프를 걸 수 있다)
  const dj = J[DECK_K], canopy = { x: dj.xe + dj.s * 118, y: dj.y - 80, rx: 52, ry: 9 };
  leafBlob(canopy.x, canopy.y, canopy.rx, canopy.ry);

  // 갑판 양 끝의 잎 덩어리 (엄폐물)
  leafBlob(tc - 214, topY - 8, 30, 20);
  leafBlob(tc + 218, topY - 8, 26, 18);

  // ── 5) 줄기 속 지그재그 통로 ─────────────────────────────
  //  바닥선(폴리라인)을 따라 바닥 위쪽을 clear(x) 높이만큼 파낸다.
  const carveFloor = (pts, clearFn) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const dx = Math.sign(bx - ax) || 1, n = Math.abs(bx - ax);
      for (let st = 0; st <= n; st++) {
        const x = ax + dx * st, fy = Math.round(ay + (by - ay) * (n ? st / n : 0));
        const c = Math.round(clearFn(i, x, st, n) + n1(x * 0.3 + i * 7) * 1.2);
        for (let y = fy - c; y < fy; y++) if (!isHard(get(x, y))) set(x, y, 0);
      }
    }
  };
  const segs = [];
  for (let k = 0; k < N; k++) {
    const A = J[k], B = J[k + 1], s = A.s;              // s: 출발 쪽, 안쪽 방향은 -s
    const ya = k === 0 ? A.y : A.y - STEP;              // 위쪽 구멍 바닥 (첫 구간은 땅 높이)
    const pts = [
      [A.xe + s * 6, ya], [A.xe - s * 8, ya],           // 입구 (바깥 → 안쪽)
      [B.xe + s * 6, B.y], [B.xe - s * 6, B.y],         // 출구 (가지 위로 나온다)
    ];
    carveFloor(pts, (i, x, st, n) => {
      if (i === 0) return k === 0 ? 24 : 30;            // 입구는 넉넉하게 (점프해서 들어온다)
      if (i === 2) return 14;                           // 출구: 위쪽 구멍과의 사이에 턱을 남긴다
      return Math.min(20, 14 + (n - st) * 1.5);         // 비탈: 출구 쪽으로 갈수록 낮아짐
    });
    segs.push({ pts, floorAt: (x) => { const [p, q] = [pts[1], pts[2]]; return Math.round(lerp(p[1], q[1], clamp((x - p[0]) / (q[0] - p[0]), 0, 1))); } });
  }

  // ── 6) 암반 / 헬기장 / 색칠 ──────────────────────────────
  layBedrock(T, seed + 9, (x) => surf[x] + 30, { firstBreak: 120, endMargin: 100 });
  for (let x = tc + 80; x < tc + 184; x++) for (let y = topY - 5; y < topY; y++) set(x, y, MAT_STEEL);
  // 체크포인트 발판: 가지가 부서져도 재출격 지점은 남는다
  for (const k of CP_K) for (let i = 3; i <= 15; i++) for (let y = J[k].y; y < J[k].y + 3; y++) set(J[k].xe + J[k].s * i, y, MAT_STEEL);

  // 뒷벽에 어두운 잎 무리 (가지 뒤쪽의 풍성한 수관 느낌, 충돌 없음)
  const backLeaf = (cx, cy, rx, ry) => {
    for (let y = Math.floor(cy - ry - 3); y <= cy + ry + 3; y++)
      for (let x = Math.floor(cx - rx - 3); x <= cx + rx + 3; x++) {
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        const nx = (x - cx) / rx, ny = (y - cy) / ry;
        if (nx * nx + ny * ny + nn(x * 0.12 + 50, y * 0.12) * 0.45 < 1 && !backMask[y * W + x]) backMask[y * W + x] = MAT_LEAF;
      }
  };
  for (let k = 1; k < N; k++) {
    const b = branches[k];
    backLeaf(b.tipX - b.s * 20, b.tipY - 26, 40 + rng() * 20, 22 + rng() * 10);
    backLeaf(b.x0 + b.s * b.L * 0.45, b.y0 - 50, 30 + rng() * 16, 18 + rng() * 8);
  }
  backLeaf(tc, topY - 30, 150, 34);

  for (const [bx, hw, bh] of [[214, 15, 8], [712, 18, 11]]) Props.boulder(T, bx, hw, bh, surf[bx] - 12, seed);   // 숲 바닥의 바위 (부서지지 않는다)

  // 굵은 줄기는 원통처럼: 왼쪽이 밝고 오른쪽이 어둡다
  const woodShade = (x, y) => {
    if (y < topY || y > groundY + 16) return null;
    const f = (x - tcx(y)) / thw(y);
    if (f < -1.03 || f > 1.03) return null;
    return 1.13 - 0.42 * smoothstep(-0.55, 1, f) - 0.14 * smoothstep(-0.78, -1, f);
  };
  T.paint(seed, { woodShade });
  T.decorate(seed);
  T.buildBackWall(backMask, seed);
  // 부서지는 소품: 숲 바닥의 나무 · 버섯 · 통나무, 가지 위의 버섯과 덤불, 꼭대기 갑판의 깃대
  const P = (kind, x, o) => Props.put(T, kind, x, surf[x] - 12, o);
  P('pine', 30, { s: 2 }); P('sign', 96, { sign: '>' }); P('mushroom', 120, { big: true }); P('tree', 148, { s: 2 }); P('bush', 190);
  P('mushroom', 244); P('log', 266, { len: 22 }); P('pine', 314, { s: 1 }); P('mushroom', 640, { big: true }); P('pine', 668, { s: 2 });
  P('stump', 762); P('tree', 794, { s: 3 }); P('bush', 828, { s: 2 }); P('mushroom', 850); P('fence', 872, { len: 26, broken: true }); P('pine', 922, { s: 2 });
  const onBr = (b, t, kind, o) => {
    t = Math.min(t, (b.L - b.leaf.rx - 3) / b.L);          // 가지 끝의 잎 덩어리 안쪽까지만
    const x = Math.round(b.x0 + b.s * b.L * t); return Props.put(T, kind, x, b.topAt(t) - 5, o);
  };
  for (let k = 1; k < N; k++) {
    const b = branches[k];
    if (k === DECK_K) { onBr(b, 0.2, 'lamp'); onBr(b, 0.93, 'sign', { sign: '!' }); continue; }
    if (k % 2) onBr(b, 0.22, 'mushroom', { big: k % 4 === 1 }); else onBr(b, 0.3, 'bush', { berry: k % 4 === 0 });
    if (k % 3 === 0) onBr(b, 0.78, 'mushroom'); else if (k % 3 === 1) onBr(b, 0.84, 'stump');
  }
  Props.put(T, 'flag', tc - 176, topY - 6, { col: 2 }); Props.put(T, 'lamp', tc - 40, topY - 6); Props.put(T, 'lamp', tc + 66, topY - 6);
  T.settleProps(true);
  T.commitAll();

  // ── 7) 엔티티 배치 ───────────────────────────────────────
  const onB = (b, t, kind, extra) => ({ kind, x: Math.round(b.x0 + b.s * b.L * t), y: Math.round(b.topAt(t)) - 24, ...extra });
  const onLeaf = (b, kind, extra) => ({ kind, x: Math.round(b.tipX + b.s * 5), y: Math.round(b.tipY - 3 - b.leaf.ry) - 24, ...extra });
  const inSeg = (k, kind, f = 0.5, extra) => {
    const sg = segs[k], x = Math.round(lerp(sg.pts[1][0], sg.pts[2][0], f));
    return { kind, x, y: sg.floorAt(x) - 8, ...extra };
  };
  const onIsl = (k, kind, extra) => ({ kind, x: islands[k].x, y: Math.round(islands[k].y - islands[k].ry) - 24, ...extra });
  const B = branches;
  const enemies = [
    { kind: 'pistol', x: 740, y: groundY - 40 },
    { kind: 'ladybug', x: 860, y: groundY - 40 },
    onB(B[1], 0.55, 'pistol'),
    inSeg(2, 'gunner'),
    onB(B[3], 0.7, 'sniper'),
    onB(B[4], 0.5, 'pistol'),
    inSeg(5, 'grenadier'),
    onB(B[5], 0.5, 'grenadier'),
    onB(B[6], 0.65, 'sniper'),
    onB(B[7], 0.5, 'beetle'),
    inSeg(8, 'ladybug'),
    onB(B[8], 0.5, 'rifleman'),
    onB(B[9], 0.58, 'heavy', { mid: true }),
    onB(B[10], 0.5, 'grenadier'),
    inSeg(11, 'grenadier'),
    onB(B[11], 0.55, 'rifleman'),
    onB(B[13], 0.7, 'sniper'),
    inSeg(13, 'gunner'),
    onB(B[14], 0.5, 'rifleman'),
    { kind: 'warlord', x: tc + 104, y: topY - 30 },
    { kind: 'rifleman', x: tc - 214, y: topY - 60 },
    { kind: 'grunt', x: tc - 120, y: topY - 30 },
  ];
  const items = [
    { kind: 'health', x: 170, y: groundY - 40 },
    { kind: 'weapon', x: 290, y: groundY - 40 },
    onLeaf(B[1], 'weapon'),
    onLeaf(twigs[2], 'ammo', { w: 'rifle' }),
    onLeaf(B[3], 'radio'),
    inSeg(4, 'health', 0.4),
    onLeaf(B[5], 'health'),
    onLeaf(B[6], 'power'),
    inSeg(7, 'weapon', 0.45),
    onLeaf(B[7], 'weapon'),
    onLeaf(twigs[8], 'ammo', { w: 'sniper' }),
    onLeaf(B[9], 'health'),
    { kind: 'weapon', x: canopy.x, y: canopy.y - canopy.ry - 24 },
    onIsl(1, 'ammo', { w: 'bazooka' }),
    onIsl(3, 'health'),
    onIsl(5, 'ammo', { w: 'mg' }),
    onIsl(7, 'weapon'),
    onIsl(10, 'ammo', { w: 'homing' }),
    onIsl(12, 'health'),
    onIsl(13, 'ammo', { w: 'sniper' }),
    inSeg(10, 'health', 0.45),
    onLeaf(B[10], 'health'),
    onLeaf(B[12], 'radio'),
    onLeaf(B[13], 'weapon'),
    onLeaf(twigs[13], 'health'),
    { kind: 'health', x: tc - 160, y: topY - 30 },
  ];
  const barrels = [onB(B[4], 0.32), onB(B[8], 0.33), onB(B[9], 0.82), onB(B[11], 0.35), { x: tc - 60, y: topY - 30 }];
  const checkpoints = CP_K.map((k) => ({ x: J[k].xe + J[k].s * 9, y: J[k].y - 8 }));

  return {
    name: '거대 나무', w: W, h: H, waterY, bgRef: groundY - 230, theme: 'forest',
    terrain: T, surf,
    playerStart: { x: 60, y: groundY - 30 },
    checkpoints, enemies, items, barrels,
    goal: { x0: tc + 82, x1: tc + 182, y: topY - 5 },
    hints: [
      { p: 0, text: '스테이지 2 — 거대 나무! 꼭대기의 탈출 헬기장까지 올라가세요' },
      { p: 0, text: '밑동의 구멍으로 들어가면 줄기 속 비탈길 · 바깥 가지는 닌자로프로 지름길' },
      { p: 0.05, text: '통로 출구(가지)에서 점프하면 바로 위 구멍으로 들어갈 수 있습니다' },
      { p: 0.12, text: '잎사귀 위로 떨어지면 낙하 피해가 없습니다 · 바깥쪽 잎 뭉치는 로프 지름길(보급품)' },
      { p: 0.35, text: '저격수(SNIPER)의 빨간 레이저를 조심! 삑 소리가 나면 조준 고정 — 움직이세요' },
      { p: 0.585, text: 'MINI BOSS! 쓰러뜨리면 황금 상자 · 싸우지 않고 위 구멍으로 지나가도 됩니다' },
      { p: 0.9, text: '꼭대기! WARLORD를 처치해야 헬기가 내려옵니다 · 체력이 절반이 되면 분노합니다' },
    ],
    prog: (x, y) => clamp((groundY - y) / (groundY - topY + 5), 0, 1),
    debug: { J, segs, branches, twigs, islands, canopy, topY, groundY, tc },
  };
}

// ═════════════════════════════════════════════════════════════
//  스테이지 3 — 폐광 수직갱 (세로로 긴 맵, 아래로 내려간다)
//   부서지지 않는 암반 속에 갱도 10층이 86px 간격으로 놓여 있다 (86px 낙하 = 피해 없음).
//   층마다 내려가는 구멍이 하나씩 있고(3층부터는 나무 덮개), 흙으로 메워진 구간에는
//   폭발 광석이 박혀 있어 한 발로 바닥을 뚫는 지름길이 된다.
//   어둡다: 작업등과 플레이어 주변만 밝다. 맨 아래 용암 동굴에서 FOREMAN을 쓰러뜨리고 승강기로 탈출.
// ═════════════════════════════════════════════════════════════
function buildStage3(seed) {
  const W = 840, H = 1250, waterY = 1222;
  const T = new Terrain(W, H);
  T.waterY = waterY;
  const n1 = makeNoise1D(seed + 60), n2 = makeNoise1D(seed + 61);
  const set = (x, y, m) => { if (x >= 0 && x < W && y >= 0 && y < H) T.mat[y * W + x] = m; };
  const get = (x, y) => (x >= 0 && x < W && y >= 0 && y < H ? T.mat[y * W + x] : MAT_ROCK);
  const rect = (x0, y0, w, h, m) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, m); };
  const disc = (cx, cy, r, m, only) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r && (only === undefined || get(x, y) === only)) set(x, y, m);
  };

  T.mat.fill(MAT_ROCK);
  const backMask = T.mat.slice();                         // 전부 암반 → 갱도 속은 어두운 바위벽

  const N = 10, Y0 = 130, RISE = 86, GH = 36;             // 갱도 수 · 첫 바닥 높이 · 층 간격 · 갱도 높이
  const XL = 60, XR = 780;
  const fy = (k) => Y0 + k * RISE;
  const HATCH = [600, 250, 560, 200, 640, 300, 620, 180, 520, 150];           // k층 바닥의 내려가는 구멍 (마지막은 보스 동굴로)
  const SOFT = [null, [420, 86], [300, 80], [430, 90], [340, 84], [470, 86], [350, 80], [440, 90], [320, 84], null];   // 흙+광석 구간 [x0, 폭]
  const cavTop = 952, cavFloor = 1168;

  // ── 1) 갱도 ──────────────────────────────────────────────
  for (let k = 0; k < N; k++) {
    const f = fy(k);
    for (let x = XL; x <= XR; x++) {
      const c = Math.round(GH + n1(x * 0.05 + k * 9) * 3 + n2(x * 0.21 + k) * 1.2);
      for (let y = f - c; y < f; y++) set(x, y, 0);
      for (let y = f; y < f + 3; y++) set(x, y, MAT_DIRT);   // 바닥에 얇게 깔린 흙
    }
  }
  // ── 2) 흙 구간 + 폭발 광맥 (층 사이를 뚫는 지름길) ────────
  for (let k = 1; k < N - 1; k++) {
    const [x0, w] = SOFT[k], f = fy(k), bot = fy(k + 1) - 33;
    for (let x = x0; x < x0 + w; x++) for (let y = f; y < bot; y++) if (get(x, y) === MAT_ROCK) set(x, y, MAT_DIRT);
    for (let x = x0 + 9; x < x0 + w - 8; x += 7) {
      disc(x, f + 15 + Math.sin(x * 0.3 + k) * 3, 4, MAT_ORE, MAT_DIRT);
      disc(x + 3, f + 33 + Math.cos(x * 0.25 + k) * 3, 4, MAT_ORE, MAT_DIRT);
    }
  }
  // ── 3) 내려가는 구멍 (3층부터는 나무 덮개) ────────────────
  for (let k = 0; k < N; k++) {
    const hx = HATCH[k], f = fy(k), bot = k < N - 1 ? fy(k + 1) - 30 : cavTop + 6;
    rect(hx - 14, f, 28, bot - f, 0);
    if (k >= 2) rect(hx - 17, f, 34, 6, MAT_WOOD);
  }
  // 바닥의 광석 더미 (엄폐물이자 폭발물)
  const mound = (x, k) => {
    const f = fy(k);
    for (let dx = -12; dx <= 12; dx++) { const h = Math.round(8 * Math.sqrt(1 - (dx / 12) ** 2)); for (let y = f - h; y < f; y++) if (get(x + dx, y) === 0) set(x + dx, y, MAT_DIRT); }
    disc(x, f - 3, 3.6, MAT_ORE);
  };
  for (const [x, k] of [[330, 1], [480, 2], [480, 3], [300, 4], [540, 5], [200, 6], [330, 7], [450, 8], [330, 9]]) mound(x, k);
  // 옆방 (흙벽 뒤의 보급품)
  rect(16, fy(3) - 28, 42, 28, 0); rect(54, fy(3) - 34, 8, 34, MAT_DIRT);
  rect(784, fy(6) - 28, 40, 28, 0); rect(778, fy(6) - 34, 8, 34, MAT_DIRT);

  // ── 4) 보스 동굴: 암반 선반 2단 → 바닥(용암 구덩이 2곳) → 승강기 ──
  for (let x = XL; x <= XR; x++) {
    const top = Math.round(cavTop + n1(x * 0.03 + 50) * 7 + n2(x * 0.13) * 2);
    for (let y = top; y < cavFloor; y++) set(x, y, 0);
  }
  for (const [sx, len] of [[215, 26], [345, 32], [455, 24], [575, 30], [690, 22]])              // 종유석 (로프를 걸 수 있다)
    for (let i = 0; i < len; i++) { const hw = Math.round(9 * (1 - i / len) + 1); for (let x = sx - hw; x <= sx + hw; x++) set(x, cavTop - 4 + i, MAT_ROCK); }
  rect(60, 992, 182, 12, MAT_ROCK);          // 선반 1 (구멍 바로 아래)
  rect(172, 1080, 170, 12, MAT_ROCK);        // 선반 2
  rect(726, 1072, 56, 10, MAT_ROCK);         // 오른쪽 높은 선반 (저격수)
  rect(380, cavFloor, 40, H - cavFloor, 0);  // 용암 구덩이
  rect(540, cavFloor, 38, H - cavFloor, 0);
  rect(612, 1150, 92, 18, MAT_ROCK);         // 보스 단상
  rect(716, cavFloor, 62, 4, MAT_STEEL);     // 승강기 발판
  rect(266, 1152, 16, 16, MAT_WOOD);         // 나무 상자 (엄폐) — 뛰어넘은 뒤 용암에 떨어지지 않게 구덩이에서 멀리 둔다
  rect(590, 1154, 12, 14, MAT_SAND);
  disc(632, 1150, 6, MAT_ORE, 0); disc(684, 1150, 6, MAT_ORE, 0);            // 보스 옆 광석: 쏘면 보스가 다친다
  // 동굴 안쪽은 뒷벽을 걷어 내 멀리 용암빛이 비치게 한다
  for (let y = cavTop - 12; y < H; y++) for (let x = XL; x <= XR; x++) if (T.mat[y * W + x] === 0) backMask[y * W + x] = 0;

  // ── 5) 체크포인트 발판 · 버팀목(뒷벽 장식) · 작업등 ───────
  const CPK = [2, 4, 6, 8];
  const cps = CPK.map((k) => ({ x: HATCH[k - 1] + 34, y: fy(k) - 8 }));
  for (const c of cps) rect(c.x - 8, c.y + 8, 16, 3, MAT_STEEL);
  cps.push({ x: 108, y: 984 });
  const ceilAt = (x, f, lim = 60) => { let y = f - 6; while (y > f - lim && get(x, y) === 0) y--; return y + 1; };
  const lamps = [];
  for (let k = 0; k < N; k++) {
    const f = fy(k);
    for (let px = XL + 46 + (k % 2) * 38; px < XR - 20; px += 116) {
      if (Math.abs(px - HATCH[k]) < 26 || (k > 0 && Math.abs(px - HATCH[k - 1]) < 26)) continue;
      const top = ceilAt(px, f);
      for (let y = top; y < f; y++) for (let x = px; x < px + 3; x++) if (get(x, y) === 0) backMask[y * W + x] = 21;
      for (let y = top; y < top + 4; y++) for (let x = px - 13; x < px + 16; x++) if (get(x, y) === 0) backMask[y * W + x] = 21;
    }
    for (const lx of [XL + 120 + (k % 2) * 70, XL + 350 + (k % 3) * 30, XL + 590 - (k % 2) * 50]) {
      if (Math.abs(lx - HATCH[k]) < 20 || (k > 0 && Math.abs(lx - HATCH[k - 1]) < 20)) continue;
      lamps.push({ x: lx, y: ceilAt(lx, f) + 5 });
    }
  }
  for (const lx of [120, 300, 455, 610, 745]) lamps.push({ x: lx, y: ceilAt(lx, 985, 90) + 5 });
  const postCol = [rgb32('#7a5632'), rgb32('#624426'), rgb32('#4a321c')];
  const extra = { 21: (x, y) => shade32(postCol[(x + (y >> 4)) % 3], 0.9 + hash2(x, y, seed + 7) * 0.2) };

  // ── 6) 엔티티 배치 ───────────────────────────────────────
  const at = (k, x, kind, extra2) => ({ kind, x, y: fy(k) - 12, ...extra2 });
  const enemies = [
    at(1, 380, 'pistol'),
    at(2, 140, 'grenadier'), at(2, 440, 'ladybug'),
    at(3, 400, 'bomber'), at(3, 690, 'rifleman'),
    at(4, 380, 'beetle'), at(4, 500, 'grenadier'),
    at(5, 500, 'rifleman'), at(5, 420, 'bomber'), at(5, 110, 'sniper'),
    at(6, 450, 'ladybug'), at(6, 540, 'gunner'), at(6, 130, 'grenadier'),
    at(7, 420, 'pistol'), at(7, 290, 'bomber'),
    at(8, 700, 'sniper'), at(8, 360, 'gunner'), at(8, 430, 'grenadier'),
    at(9, 420, 'rifleman'), at(9, 290, 'bomber'), at(9, 230, 'ladybug'),
    { kind: 'grenadier', x: 480, y: cavFloor - 12 },
    { kind: 'sniper', x: 752, y: 1060 },
    { kind: 'foreman', x: 656, y: 1138 },
  ];
  const items = [
    at(0, 320, 'weapon'), at(0, 720, 'ammo', { w: 'grenade' }),
    at(1, 130, 'ammo', { w: 'dynamite', n: 1 }), at(1, 700, 'health'),
    at(2, 660, 'health'), at(2, 120, 'ammo', { w: 'rifle' }),
    at(3, 34, 'gold'), at(3, 720, 'weapon'),
    at(4, 120, 'weapon'), at(4, 720, 'health'),
    at(5, 130, 'health'), at(5, 400, 'ammo', { w: 'bazooka' }),
    at(6, 804, 'power'), at(6, 700, 'ammo', { w: 'mg' }),
    at(7, 600, 'health'), at(7, 120, 'weapon'),
    at(8, 150, 'weapon'), at(8, 600, 'ammo', { w: 'mlrs' }),
    at(9, 560, 'health'), at(9, 700, 'ammo', { w: 'sniper' }),
    { kind: 'health', x: 80, y: 980 }, { kind: 'ammo', x: 200, y: 1068, w: 'grenade' }, { kind: 'weapon', x: 320, y: 1068 },
  ];
  const barrels = [at(2, 470), at(4, 420), at(6, 360), at(8, 390), { x: 440, y: cavFloor - 12 }, { x: 596, y: 1140 }];
  const surf = new Float32Array(W).fill(Y0);

  // ── 7) 갱도의 소품: 낙반 더미(부서지지 않는 바위 둔덕) · 광차 · 상자 · 바리케이드 · 팻말 ──
  //  구멍 · 재출격 발판 · 무른 흙 구간 · 광석 더미 · 적과 보급품 자리는 피해서 놓는다
  const prng = mulberry32(seed + 303), MOUNDS = [[330, 1], [480, 2], [480, 3], [300, 4], [540, 5], [200, 6], [330, 7], [450, 8], [330, 9]];
  const plan = [];
  for (let k = 0; k < N; k++) {
    const busy = [[HATCH[k] - 34, HATCH[k] + 34]];                                     // [x0, x1] 비워 둘 구간
    if (k === 0) busy.push([84, 136]);                                                 // 출발 지점
    if (k > 0) busy.push([HATCH[k - 1] - 22, HATCH[k - 1] + 48]);                      // 위층 구멍에서 내려서는 자리 + 재출격 발판
    if (SOFT[k]) busy.push([SOFT[k][0] - 8, SOFT[k][0] + SOFT[k][1] + 8]);
    for (const [mx, mk] of MOUNDS) if (mk === k) busy.push([mx - 20, mx + 20]);
    for (const e of [...enemies, ...items, ...barrels]) if (e.y === fy(k) - 12) busy.push([e.x - 15, e.x + 15]);
    const free = (a, b) => a > XL + 8 && b < XR - 8 && !busy.some(([p, q]) => b > p && a < q);
    let x = XL + 26 + prng() * 40;
    while (x < XR - 30) {
      const r = prng(), xi = Math.round(x);
      const [kind, hw, o] = r < 0.26 ? ['rubble', 11 + Math.round(prng() * 4)] : r < 0.4 ? ['crate', 8, { stack: prng() < 0.35 ? 1 : 0 }] : r < 0.52 ? ['cart', 9]
        : r < 0.72 ? ['barricade', 9] : r < 0.88 ? ['sign', 6, { sign: prng() < 0.5 ? '!' : 'x' }] : ['fence', 12, { len: 20, broken: true }];
      const pad = kind === 'rubble' || kind === 'crate' || kind === 'cart' ? 4 : -4;   // 가벼운 소품은 조금 겹쳐도 된다
      if (free(xi - hw - pad, xi + hw + pad)) { plan.push({ k, x: xi, kind, hw, o }); busy.push([xi - hw - 12, xi + hw + 12]); }
      x += 44 + prng() * 62;
    }
  }
  for (const q of plan) if (q.kind === 'rubble') Props.boulder(T, q.x, q.hw, 4 + (q.hw - 10), fy(q.k) - 10, seed + q.k);

  T.paint(seed, { noGrass: true });
  T.buildBackWall(backMask, seed, extra);
  for (const q of plan) if (q.kind !== 'rubble') Props.put(T, q.kind, q.kind === 'fence' ? q.x - 10 : q.x, fy(q.k) - 10, q.o);
  Props.put(T, 'sign', 366, cavFloor - 10, { sign: '!' }); Props.put(T, 'sign', 528, cavFloor - 10, { sign: '!' });   // 용암 구덩이 경고
  Props.put(T, 'barricade', 130, 982); Props.put(T, 'crate', 300, 1070);
  T.settleProps(true);
  T.commitAll();

  return {
    name: '폐광 수직갱', w: W, h: H, waterY, bgRef: 960, theme: 'cave',
    liquid: 'lava', noWind: true, noAir: true, camY: 0.44,
    dark: { color: 'rgba(6,4,14,0.8)' }, lamps,
    terrain: T, surf,
    playerStart: { x: 110, y: Y0 - 12 },
    checkpoints: cps, enemies, items, barrels,
    goal: { x0: 718, x1: 776, y: cavFloor, kind: 'lift' },
    hints: [
      { p: 0, text: '스테이지 3 — 폐광 수직갱! 맨 아래 용암 동굴의 승강기까지 내려가세요' },
      { p: 0, text: '바닥의 구멍으로 내려갑니다 · 마우스를 아래로 내리면 아래층이 보입니다 · 한 층 낙하는 피해가 없습니다' },
      { p: 0.07, text: '노란 광석은 쏘면 연쇄 폭발! 흙 바닥을 통째로 뚫는 지름길 — 가까이 있으면 다칩니다' },
      { p: 0.16, text: '나무 덮개는 아무 무기로나 부숩니다 · 어둠 속에서 불빛이 켜진 적은 당신을 발견한 적입니다' },
      { p: 0.3, text: '지하에서는 바람도, 공습도, 보급 투하도 없습니다 · 옆방의 흙벽을 부수면 보급품이 있습니다' },
      { p: 0.48, text: 'CLUSTER 병사의 붉은 집속탄은 터지면서 자탄 6개를 뿌립니다 — 멀리 떨어지세요' },
      { p: 0.74, text: '맨 아래는 용암! FOREMAN을 처치해야 승강기가 내려옵니다 · 보스 옆의 광석을 노려 보세요' },
    ],
    prog: (x, y) => clamp((y - Y0) / (cavFloor - Y0), 0, 1),
    debug: { fy, HATCH, SOFT, N, RISE, cavTop, cavFloor, XL, XR },
  };
}

// ═════════════════════════════════════════════════════════════
//  스테이지 4 — 빙하 협곡 (오른쪽 위 산마루에서 왼쪽 아래 얼어붙은 부두로)
//   2200~1900 : 산마루 (출발)
//   1900~1650 : 얼음 비탈 — 미끄러지는 법 익히기
//   1650~1150 : 크레바스 3곳 — 깨지는 얼음 다리. 빠지면 눈 위에 떨어져 왼쪽 비탈로 올라온다
//   1150~730  : 빙벽 계단 3단 (한 단 75px = 낙하 피해 없음)
//   730~600   : 마지막 얼음 미끄럼틀
//   600~236   : 얼어붙은 부두 — 얼음판 아래에 강철 뼈대가 있어 얼음이 다 깨져도 길은 남는다 (보스)
//   236~56    : 강철 잔교 · 헬기장
//   눈보라 돌풍이 예고 후 몰아친다: 로켓이 크게 휘고 공중의 웜이 밀린다.
// ═════════════════════════════════════════════════════════════
function buildStage4(seed) {
  const W = 2200, H = 720, waterY = 672;
  const T = new Terrain(W, H);
  T.waterY = waterY;
  const n1 = makeNoise1D(seed + 70), n2 = makeNoise1D(seed + 71), n3 = makeNoise1D(seed + 72);
  const bump = (x, c, w) => { const t = (x - c) / w; return t * t < 1 ? (1 - t * t) * (1 - t * t) : 0; };
  // 산마루와 빙벽 계단 위의 눈 둔덕 (계단 끝 · 크레바스 · 부두 쪽에서는 0)
  const terr = (x, a, b) => smoothstep(a + 22, a + 50, x) * (1 - smoothstep(b - 50, b - 22, x));
  const relief = (x) => smoothstep(1925, 1985, x) * (1 - smoothstep(2140, 2185, x)) * (n2(x * 0.03) * 6 - 10 * bump(x, 2036, 40))
    + terr(x, 1010, 1150) * (n2(x * 0.06) * 3 - 6 * bump(x, 1092, 26)) + terr(x, 870, 1010) * (n2(x * 0.06) * 3 - 6 * bump(x, 944, 26)) + terr(x, 730, 870) * (n2(x * 0.06) * 3 - 5 * bump(x, 806, 24));
  const set = (x, y, m) => { if (x >= 0 && x < W && y >= 0 && y < H) T.mat[y * W + x] = m; };
  const get = (x, y) => (x >= 0 && x < W && y >= 0 && y < H ? T.mat[y * W + x] : 0);
  const rect = (x0, y0, w, h, m) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, m); };
  const DECK = 650;

  // ── 1) 지표 ──────────────────────────────────────────────
  const base = (x) => {
    if (x >= 1900) return 170;
    if (x >= 1650) return lerp(250, 170, smoothstep(1650, 1900, x));
    if (x >= 1150) return lerp(330, 250, (x - 1150) / 500);
    if (x >= 1010) return 405;
    if (x >= 870) return 480;
    if (x >= 730) return 555;
    if (x >= 600) return lerp(DECK, 555, smoothstep(600, 730, x));
    return x >= 560 ? DECK : H + 60;
  };
  const icy = (x) => (x >= 1650 && x < 1900) || (x >= 596 && x < 734);     // 얼음으로 덮인 비탈
  const surf = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const flat = x < 740 || (x >= 1900);
    surf[x] = base(x) + (flat ? n3(x * 0.07) * 0.8 : n1(x * 0.02) * 2.5 + n3(x * 0.08) * 1) + relief(x);
    if (x < 600 && x >= 560) surf[x] = DECK;
    const top = Math.round(surf[x]);
    if (top >= H) continue;
    const sd = icy(x) ? 7 : Math.round(11 + n2(x * 0.05) * 4);
    const dd = Math.round(26 + n1(x * 0.04 + 9) * 6);
    for (let y = top; y < H; y++) set(x, y, y < top + sd ? (icy(x) ? MAT_ICE : MAT_SNOW) : y < top + sd + dd ? MAT_DIRT : MAT_ROCK);
  }
  // 빙벽: 계단의 수직면은 얼음으로 덮여 있다
  for (const [ex, y0, y1] of [[1150, 330, 405], [1010, 405, 480], [870, 480, 555]])
    for (let x = ex; x < ex + 6; x++) for (let y = y0 + 4; y < y1 + 6; y++) if (get(x, y) !== 0) set(x, y, MAT_ICE);
  const backMask = T.mat.slice();
  for (let i = 0; i < backMask.length; i++) if (backMask[i] === MAT_DIRT) backMask[i] = MAT_ROCK;     // 파인 자리는 차가운 바위빛

  // ── 2) 크레바스 + 얼음 다리 ──────────────────────────────
  const CREV = [1565, 1405, 1245], crev = [], CD = 78;
  for (const cx of CREV) {
    const fl = Math.round(base(cx)) + CD, xr = cx + 52, xl = cx + 18 - CD;
    const rampF = (x) => (x >= cx + 18 ? fl : Math.round(fl - (cx + 18 - x)));   // 오른쪽은 평평한 바닥, 왼쪽은 올라가는 비탈
    let xm = xr;
    for (let x = xl; x <= xr; x++) {
      const f = rampF(x);
      if (f <= Math.round(surf[x]) + 1) continue;                                 // 비탈이 지표에 닿았다
      xm = Math.min(xm, x);
      for (let y = 0; y < f; y++) set(x, y, 0);
      for (let y = f; y < f + 8; y++) set(x, y, MAT_SNOW);                        // 바닥과 비탈에 쌓인 눈
    }
    for (let x = xr + 1; x <= xr + 5; x++) for (let y = Math.round(surf[x]) + 4; y < fl + 6; y++) if (get(x, y) !== 0) set(x, y, MAT_ICE);
    // 얼음 다리: 양쪽 가장자리를 잇는 선을 따라 놓되, 눈비탈 출구를 막지 않도록 왼쪽 끝은 비탈 위 23px 높이에서 끊는다
    const xa = xm - 2, b = xr + 8, ya = Math.round(surf[xa]), yb = Math.round(surf[b]);
    const lineY = (x) => Math.round(lerp(ya, yb, (x - xa) / (b - xa)));
    let a = xa;
    while (a < cx && rampF(a) - lineY(a) < 23) a++;
    for (let x = a; x <= b; x++) { const top = lineY(x); for (let y = top; y < top + 7; y++) set(x, y, MAT_ICE); }
    crev.push({ cx, fl, xl, xr });
  }
  // ── 3) 떠 있는 얼음 선반 (로프 포인트 · 보급품) ───────────
  const shelf = (x0, y, w) => {
    for (let x = x0; x < x0 + w; x++) {
      const e = Math.min(x - x0, x0 + w - 1 - x), th = Math.min(9, 4 + e);
      for (let yy = y; yy < y + th; yy++) set(x, yy, MAT_ICE);
      if ((x * 7 + y) % 11 < 3 && e > 2) for (let k = 0; k < 4 + ((x * 13) % 7); k++) set(x, y + th + k, MAT_ICE);    // 고드름
    }
    return { x: x0 + (w >> 1), y };
  };
  const SH = [shelf(1700, 150, 56), shelf(1450, 196, 64), shelf(1320, 214, 50), shelf(1085, 318, 54), shelf(930, 392, 58), shelf(790, 468, 52), shelf(640, 540, 46)];

  // ── 4) 얼어붙은 부두 ─────────────────────────────────────
  rect(236, DECK, 324, 14, MAT_ICE);                 // 얼음판
  rect(236, DECK + 14, 324, 3, MAT_STEEL);           // 그 아래 강철 뼈대 (얼음이 깨져도 남는다)
  for (const px of [250, 330, 410, 490, 552]) rect(px, DECK + 17, 4, H - DECK - 17, MAT_STEEL);
  // 얼음이 깨져 뼈대로 내려앉았을 때 다시 올라오는 강철 경사로 (양 끝)
  for (let i = 0; i < 28; i++) { const top = DECK + Math.round(i / 2); for (let y = top; y < DECK + 14; y++) { set(236 + i, y, MAT_STEEL); set(559 - i, y, MAT_STEEL); } }
  rect(56, DECK, 180, 5, MAT_STEEL);                 // 잔교 · 헬기장
  for (const px of [66, 146, 226]) rect(px, DECK + 5, 4, H - DECK - 5, MAT_STEEL);
  rect(300, DECK - 20, 36, 20, MAT_STEEL);           // 컨테이너 (엄폐)
  rect(452, DECK - 20, 36, 20, MAT_STEEL);
  rect(290, DECK - 78, 232, 3, MAT_STEEL);           // 크레인 팔 (로프를 걸 수 있다)
  for (let y = DECK - 75; y < DECK; y++) for (let x = 520; x < 523; x++) backMask[y * W + x] = 21;       // 크레인 기둥은 뒷배경
  for (let y = DECK - 90; y < DECK - 78; y++) for (let x = 516; x < 527; x++) backMask[y * W + x] = 21;

  // ── 5) 체크포인트 발판 ───────────────────────────────────
  const CPX = [1668, 1168, 748, 584];
  for (const cx of CPX) { const gy = T.groundBelow(cx, 0); rect(cx - 8, gy, 16, 3, MAT_STEEL); }

  // 눈 위로 솟은 바위 (부서지지 않는다)
  for (const [bx, hw, bh] of [[2012, 15, 9], [1878, 12, 6], [938, 12, 6], [812, 12, 6]]) Props.boulder(T, bx, hw, bh, surf[bx] - 12, seed);

  const craneCol = [rgb32('#5a6478'), rgb32('#465064'), rgb32('#343c4e')];
  T.paint(seed, { noGrass: true, dirt: ['#9a9cb0', '#888aa0', '#767890', '#666880', '#575870', '#494a60', '#3c3d50'], dirtB: ['#8e96b0', '#7c84a0', '#6b7390', '#5c6380', '#4e5470', '#414660', '#353950'] });
  T.buildBackWall(backMask, seed, { 21: (x, y) => craneCol[(x + (y >> 3)) % 3] });
  // 부서지는 소품: 눈 덮인 침엽수 · 팻말 · 울타리 · 눈사람 · 얼음 기둥 · 부두의 등불
  const P = (kind, x, o) => Props.put(T, kind, x, surf[x] < H ? surf[x] - 12 : DECK - 12, { snow: true, ...o });
  P('pine', 2178, { s: 2 }); P('sign', 2112, { sign: '<' }); P('pine', 2090, { s: 1 }); P('fence', 2038, { len: 26 }); P('pine', 1984, { s: 2 }); P('snowman', 1930); P('pine', 1912, { s: 0 });
  P('sign', 1894, { sign: '!' }); P('pine', 1640, { s: 1 }); P('sign', 1626, { sign: 'x' }); P('pine', 1474, { s: 1 }); P('sign', 1462, { sign: 'x' }); P('pine', 1312, { s: 0 }); P('sign', 1302, { sign: 'x' });
  P('pine', 1128, { s: 1 }); P('icespike', 1076, { h: 18 }); P('fence', 1016, { len: 20 }); P('pine', 992, { s: 2 }); P('icespike', 916, { h: 14 }); P('fence', 876, { len: 20 });
  P('pine', 858, { s: 1 }); P('snowman', 836); P('sign', 768, { sign: '<' }); P('fence', 736, { len: 20 });
  P('lamp', 548); P('sign', 574, { sign: '!' }); P('lamp', 262); P('flag', 198, { col: 1 });
  T.settleProps(true);
  T.commitAll();

  // ── 6) 엔티티 배치 ───────────────────────────────────────
  const on = (x, kind, extra) => ({ kind, x, y: Math.round(base(x)) - 40, ...extra });
  const onS = (i, kind, extra) => ({ kind, x: SH[i].x, y: SH[i].y - 14, ...extra });
  const enemies = [
    on(1960, 'grunt'), on(1840, 'pistol'), on(1690, 'ladybug'),
    onS(1, 'sniper'), on(1636, 'rifleman'), on(1480, 'grenadier'), on(1320, 'beetle'), on(1240, 'rifleman'),
    on(1100, 'gunner'), on(1040, 'grenadier'), on(960, 'sniper'), on(900, 'pistol'), on(790, 'grunt'), on(840, 'ladybug'),
    { kind: 'rifleman', x: 470, y: DECK - 40 }, { kind: 'grunt', x: 318, y: DECK - 40 },
    { kind: 'icebreaker', x: 400, y: DECK - 14 },
    { kind: 'sniper', x: 120, y: DECK - 14 },
  ];
  const items = [
    on(2060, 'ammo', { w: 'grenade' }), onS(0, 'weapon'), on(1760, 'health'),
    { kind: 'health', x: CREV[0] + 36, y: crev[0].fl - 12 }, onS(2, 'ammo', { w: 'homing' }),
    { kind: 'weapon', x: CREV[2] + 36, y: crev[2].fl - 12 },
    on(1180, 'radio'), onS(3, 'ammo', { w: 'sniper' }), on(1060, 'health'), onS(4, 'power'), on(890, 'weapon'),
    onS(5, 'ammo', { w: 'mlrs' }), on(770, 'health'), onS(6, 'radio'), on(590, 'health'),
    { kind: 'weapon', x: 318, y: DECK - 34 }, { kind: 'ammo', x: 470, y: DECK - 34, w: 'grenade' },
  ];
  const barrels = [on(1640, null), on(1325, null), on(980, null), { x: 530, y: DECK - 14 }, { x: 360, y: DECK - 14 }].map((b) => ({ x: b.x, y: b.y }));
  const X0 = 2140, X1 = 170;

  return {
    name: '빙하 협곡', w: W, h: H, waterY, bgRef: 225, theme: 'glacier',
    gust: { first: [8, 11], every: [9, 13], warn: 2.2, dur: [4.5, 6], force: 95, push: 0.5, bias: 0.6 },
    terrain: T, surf,
    playerStart: { x: X0, y: 140 },
    checkpoints: CPX.map((x) => ({ x, y: Math.round(base(x)) - 40 })),
    enemies, items, barrels,
    goal: { x0: 70, x1: 170, y: DECK },
    hints: [
      { p: 0, text: '스테이지 4 — 빙하 협곡! 왼쪽 아래의 얼어붙은 부두까지 내려가세요' },
      { p: 0, text: '얼음 위에서는 미끄러집니다 — 멈추려면 미리 반대쪽을 누르세요 · 눈 위에 떨어지면 낙하 피해가 없습니다' },
      { p: 0.06, text: '눈보라 돌풍 예고가 뜨면 방향을 확인! 돌풍 중에는 로켓이 크게 휘고 점프도 밀립니다 · 수류탄과 총은 바람을 타지 않습니다' },
      { p: 0.22, text: '얼음 다리는 폭발에 넓게 깨집니다 — 적이 선 얼음을 깨뜨려 보세요 · 크레바스에 빠지면 왼쪽 눈비탈로 올라옵니다' },
      { p: 0.47, text: '빙벽 계단 — 한 단씩 내려가면 낙하 피해가 없습니다 · 떠 있는 얼음 선반에는 보급품이 있습니다' },
      { p: 0.7, text: '마지막 얼음 미끄럼틀 아래는 얼어붙은 부두 — 속도를 줄이고 내려가세요' },
      { p: 0.77, text: 'ICEBREAKER는 끝까지 쫓아옵니다! 거리를 벌리며 싸우세요 · 얼음이 깨져도 아래의 강철 뼈대는 남습니다' },
    ],
    prog: (x) => clamp((X0 - x) / (X0 - X1), 0, 1),
    debug: { CREV, crev, SH, CPX, DECK, base },
  };
}

// ═════════════════════════════════════════════════════════════
//  스테이지 5 — 공중 함대 (바닥이 없다: 아래는 구름바다)
//   비행선 7척을 왼쪽에서 오른쪽으로 건넌다. 배 사이에는 상승 기류(뛰어들면 떠오른다)나
//   점프로 건널 틈이 있다. 선체는 총알이 튕기는 장갑판 — 폭발 무기로만 뚫린다.
//   D(보급 도크)의 격납고에는 중간 보스, 맨 끝 기함에는 최종 보스 ADMIRAL.
//   갑판 아래 선실의 강철 지붕은 ADMIRAL이 부르는 공습을 막아 준다.
// ═════════════════════════════════════════════════════════════
function buildStage5(seed) {
  const W = 3000, H = 540, waterY = 520;
  const T = new Terrain(W, H);
  T.waterY = waterY;
  const set = (x, y, m) => { if (x >= 0 && x < W && y >= 0 && y < H) T.mat[y * W + x] = m; };
  const get = (x, y) => (x >= 0 && x < W && y >= 0 && y < H ? T.mat[y * W + x] : 0);
  const rect = (x0, y0, w, h, m) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, m); };
  const backMask = new Uint8Array(W * H);
  const bset = (x, y, m) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && x < W && y >= 0 && y < H && !backMask[y * W + x]) backMask[y * W + x] = m; };

  // ── 1) 비행선: 나무 갑판(3px) + 장갑 선체 + 강철 용골(2px). 기구와 밧줄은 뒷배경 ──
  const ships = [];
  const ship = (x0, x1, deck, depth, o = {}) => {
    const L = x1 - x0, pw = o.pw || 3.2;
    for (let x = x0; x <= x1; x++) {
      const t = ((x - x0) / L) * 2 - 1;
      const d = Math.max(7, Math.round(depth * (1 - Math.pow(Math.abs(t), pw))));
      for (let y = deck; y < deck + d; y++) set(x, y, y < deck + 3 ? MAT_WOOD : y >= deck + d - 2 ? MAT_STEEL : MAT_HULL);
    }
    const s = { x0, x1, deck, depth, cx: (x0 + x1) / 2, by: deck - (o.lift || 100), rx: L * (o.brx || 0.43), ry: o.bry || 30, pal: o.pal === undefined ? 1 : o.pal, hooks: [] };
    // 기구
    for (let y = Math.floor(s.by - s.ry); y <= s.by + s.ry; y++) for (let x = Math.floor(s.cx - s.rx); x <= s.cx + s.rx; x++)
      if (((x - s.cx) / s.rx) ** 2 + ((y - s.by) / s.ry) ** 2 <= 1) bset(x, y, 20);
    // 밧줄 + 로프를 걸 수 있는 강철 고리
    for (const f of o.hooks || [-0.5, 0, 0.5]) {
      const hx = Math.round(s.cx + s.rx * f), top = Math.round(s.by + s.ry * Math.sqrt(1 - f * f)) - 2, hy = deck - (o.hookH || 56);
      for (let y = top; y < hy; y++) bset(hx, y, 22);
      rect(hx - 3, hy, 7, 3, MAT_STEEL);
      s.hooks.push({ x: hx, y: hy });
    }
    for (const f of [-0.85, 0.85]) {                       // 양끝 밧줄은 갑판까지
      const hx = Math.round(s.cx + s.rx * f), top = Math.round(s.by + s.ry * Math.sqrt(1 - f * f)) - 2;
      for (let y = top; y < deck; y++) bset(hx + (y - top) * (f < 0 ? -0.12 : 0.12), y, 22);
    }
    ships.push(s);
    return s;
  };
  const S0 = ship(16, 300, 300, 40, { pal: 0 });
  const SA = ship(380, 640, 320, 44);
  const SB = ship(684, 980, 344, 44);
  const SC = ship(1070, 1330, 240, 40);
  const SD = ship(1400, 1900, 310, 92, { pw: 6, bry: 36, hooks: [-0.6, -0.2, 0.2, 0.6] });
  const SE = ship(2000, 2180, 250, 36, { hooks: [0] });
  const SF = ship(2260, 2960, 270, 96, { pw: 6, bry: 40, lift: 112, pal: 2, hooks: [-0.62, -0.3, 0.02, 0.34] });
  for (let i = 0; i < backMask.length; i++) if (!backMask[i] && T.mat[i] && T.mat[i] !== MAT_STEEL) backMask[i] = MAT_HULL;   // 선체 속 (방을 파면 보인다)

  // ── 2) 선실: 왼쪽 구멍으로 떨어져 들어가고, 오른쪽 상승 기류로 나온다 ──
  const updrafts = [];
  const cabin = (s, x0, x1, slab, floor, roof) => {
    rect(x0, s.deck + slab, x1 - x0, floor - s.deck - slab, 0);
    rect(x0 + 10, s.deck, 26, slab, 0);                    // 들어가는 구멍
    rect(x1 - 36, s.deck, 26, slab, 0);                    // 나오는 구멍 (상승 기류)
    updrafts.push({ x: x1 - 35, y: s.deck - 14, w: 24, h: floor - s.deck + 14, force: 190 });
    if (roof) rect(roof[0], s.deck + slab - 6, roof[1] - roof[0], 6, MAT_STEEL);    // 공습을 막는 강철 지붕
    return { x0, x1, floor, inX: x0 + 23, outX: x1 - 23 };
  };
  const hangar = cabin(SD, 1470, 1836, 16, 380);
  const bunker = cabin(SF, 2380, 2690, 30, 346, [2440, 2620]);

  // ── 3) 배 사이의 상승 기류 ───────────────────────────────
  const gap = (a, b) => updrafts.push({ x: a.x1 + 4, y: Math.min(a.deck, b.deck) - 44, w: b.x0 - a.x1 - 8, h: waterY + 14 - (Math.min(a.deck, b.deck) - 44), force: 210 });
  gap(S0, SA); gap(SB, SC); gap(SD, SE); gap(SE, SF);

  // ── 4) 갑판 위 구조물 ────────────────────────────────────
  const wall = (x, s, h = 18) => rect(x, s.deck - h, 6, h, MAT_HULL);            // 장갑판 벽 (총알이 튕긴다 · 점프로 넘는다)
  const crate = (x, s, w = 14, h = 12) => rect(x, s.deck - h, w, h, MAT_WOOD);
  const bags = (x, s, h = 14) => rect(x, s.deck - h, 12, h, MAT_SAND);
  wall(520, SA); crate(455, SA); bags(498, SA);
  wall(800, SB); crate(880, SB); crate(894, SB, 14, 22); bags(740, SB);
  wall(1200, SC); bags(1130, SC); crate(1214, SC);
  wall(1560, SD); wall(1720, SD); crate(1620, SD); bags(1770, SD); crate(1880, SD, 12, 10);
  crate(1560, { deck: hangar.floor }, 16, 14); crate(1700, { deck: hangar.floor }, 16, 14); bags(1610, { deck: hangar.floor });
  wall(2090, SE);
  wall(2470, SF); wall(2590, SF); bags(2330, SF); crate(2520, SF); bags(2700, SF); crate(2800, SF, 16, 14);
  crate(2470, { deck: bunker.floor }, 16, 14); crate(2560, { deck: bunker.floor }, 14, 12);
  rect(2852, SF.deck, 102, 3, MAT_STEEL);                   // 헬기장
  // 기함의 함교탑 (뒷배경)
  for (let y = SF.deck - 74; y < SF.deck; y++) for (let x = 2796; x < 2846; x++) if (y > SF.deck - 60 || (x > 2806 && x < 2836)) backMask[y * W + x] = 23;
  // 체크포인트 발판
  const CP = [[700, SB], [1086, SC], [1416, SD], [2016, SE], [2280, SF]];
  for (const [x, s] of CP) rect(x - 8, s.deck, 16, 3, MAT_STEEL);

  // ── 5) 색칠 ──────────────────────────────────────────────
  const BAL = [[rgb32('#8a9a62'), rgb32('#d8d4a8')], [rgb32('#8e3440'), rgb32('#5c2836')], [rgb32('#2c2a3c'), rgb32('#c8a03a')]];
  const cable = rgb32('#3c2e40'), tw = [rgb32('#3a3c54'), rgb32('#2c2e44'), rgb32('#ffd880')];
  const extra = {
    20: (x, y) => {
      for (const s of ships) {
        const nx = (x - s.cx) / s.rx, ny = (y - s.by) / s.ry;
        if (nx * nx + ny * ny > 1.001) continue;
        const band = Math.floor((Math.asin(clamp(nx, -1, 1)) / Math.PI + 0.5) * 9);       // 둥근 기구의 세로 줄무늬
        const sh = 1.14 - 0.34 * smoothstep(-0.3, 1, ny) - 0.1 * smoothstep(0.3, 1, nx) + (ny < -0.55 ? 0.1 : 0);
        return shade32(BAL[s.pal][band % 2], sh);
      }
      return cable;
    },
    22: () => cable,
    23: (x, y) => ((x % 10 === 3 || x % 10 === 4) && (y % 14 === 5 || y % 14 === 6) ? tw[2] : tw[(x >> 3) % 2]),
  };
  T.paint(seed, { noGrass: true });
  T.buildBackWall(backMask, seed, extra);
  // 갑판 위의 부서지는 소품: 뱃전 난간 · 등불 · 깃대 (웜은 지나가고 총알만 막는다)
  const D = (s, kind, x, o) => Props.put(T, kind, x, s.deck - 8, o);
  D(S0, 'fence', 22, { len: 20, rail: true }); D(S0, 'lamp', 118); D(S0, 'flag', 204, { col: 1 }); D(S0, 'fence', 268, { len: 26, rail: true });
  D(SA, 'fence', 388, { len: 20, rail: true }); D(SA, 'lamp', 604); D(SB, 'lamp', 726); D(SB, 'flag', 772); D(SB, 'fence', 950, { len: 20, rail: true });
  D(SC, 'flag', 1112, { col: 2 }); D(SC, 'fence', 1296, { len: 26, rail: true }); D(SD, 'fence', 1408, { len: 20, rail: true }); D(SD, 'lamp', 1444); D(SD, 'flag', 1536);
  D(SD, 'lamp', 1690); D(SE, 'lamp', 2044); D(SE, 'fence', 2150, { len: 20, rail: true }); D(SF, 'fence', 2268, { len: 20, rail: true }); D(SF, 'flag', 2296);
  D(SF, 'lamp', 2362); D(SF, 'lamp', 2632); D(SF, 'flag', 2838, { col: 2 });
  T.settleProps(true);
  T.commitAll();

  // ── 6) 엔티티 배치 ───────────────────────────────────────
  const on = (s, x, kind, extra2) => ({ kind, x, y: s.deck - 30, ...extra2 });
  const inC = (c, x, kind, extra2) => ({ kind, x, y: c.floor - 20, ...extra2 });
  const enemies = [
    on(SA, 480, 'pistol'), on(SA, 575, 'grunt'),
    on(SB, 770, 'ladybug'), on(SB, 850, 'grenadier'), on(SB, 940, 'rocketeer'),
    on(SC, 1160, 'rocketeer'), on(SC, 1240, 'sniper'), on(SC, 1295, 'rifleman'),
    on(SD, 1530, 'beetle'), on(SD, 1650, 'rocketeer'), on(SD, 1750, 'sniper'), on(SD, 1860, 'rifleman'),
    inC(hangar, 1660, 'heavy', { mid: true }), inC(hangar, 1590, 'ladybug'),
    on(SE, 2065, 'grunt'), on(SE, 2140, 'rocketeer'),
    on(SF, 2350, 'rifleman'), on(SF, 2430, 'beetle'), on(SF, 2545, 'rocketeer'), on(SF, 2640, 'sniper'),
    inC(bunker, 2520, 'gunner'),
    on(SF, 2750, 'admiral'),
  ];
  const items = [
    on(S0, 150, 'weapon'), on(S0, 240, 'health'),
    on(SA, 430, 'ammo', { w: 'bazooka' }), on(SA, 620, 'health'),
    on(SB, 715, 'weapon'), on(SB, 900, 'radio', { y: SB.deck - 40 }), on(SB, 960, 'health'),
    on(SC, 1100, 'ammo', { w: 'sniper' }), on(SC, 1310, 'health'),
    on(SD, 1440, 'weapon'), on(SD, 1890, 'health'),
    inC(hangar, 1500, 'power'), inC(hangar, 1740, 'ammo', { w: 'mega', n: 1 }), inC(hangar, 1780, 'health'),
    on(SE, 2030, 'ammo', { w: 'homing' }), on(SE, 2160, 'radio'),
    on(SF, 2300, 'health'), on(SF, 2400, 'weapon'),
    inC(bunker, 2420, 'health'), inC(bunker, 2600, 'ammo', { w: 'mlrs' }), inC(bunker, 2640, 'gold'),
    on(SF, 2720, 'health'),
  ];
  const barrels = [on(SA, 545), on(SB, 830), on(SC, 1220), on(SD, 1600), on(SD, 1800), inC(hangar, 1640), inC(hangar, 1720), on(SE, 2110), on(SF, 2500), on(SF, 2680)].map((b) => ({ x: b.x, y: b.y }));
  const surf = new Float32Array(W).fill(300);
  const goal = { x0: 2854, x1: 2952, y: SF.deck };

  return {
    name: '공중 함대', w: W, h: H, waterY, bgRef: 0, theme: 'sky',
    liquid: 'cloud', updrafts,
    terrain: T, surf,
    playerStart: { x: 70, y: S0.deck - 30 },
    checkpoints: CP.map(([x, s]) => ({ x, y: s.deck - 20 })),
    enemies, items, barrels, goal,
    hints: [
      { p: 0, text: '스테이지 5 — 공중 함대! 비행선을 건너 기함의 ADMIRAL을 쓰러뜨리세요 · 아래는 구름뿐입니다' },
      { p: 0, text: '배 사이의 상승 기류(흰 바람줄기)에 뛰어들면 위로 떠오릅니다 — A/D로 다음 배 위에 내리세요' },
      { p: 0.13, text: '남색 장갑판은 총알이 튕깁니다 — 폭발 무기로만 뚫립니다 · 낮은 벽은 점프로 넘으세요' },
      { p: 0.22, text: '기류가 없는 틈은 점프나 닌자로프로 · 기구 아래의 강철 고리에 로프를 걸 수 있습니다' },
      { p: 0.31, text: 'HOMING 병사의 붉은 유도탄은 총으로 격추하세요 — 낮은 벽은 넘어오지만 지붕 아래로는 쏘지 못합니다' },
      { p: 0.48, text: '보급 도크! 갑판의 왼쪽 구멍 아래 격납고에 MINI BOSS와 보급품 — 나올 때는 오른쪽 상승 기류' },
      { p: 0.79, text: '기함! ADMIRAL은 체력이 줄면 공습을 부릅니다 — 갑판 아래 선실의 강철 지붕 밑으로 피하세요' },
      { p: 0.86, text: 'ADMIRAL의 장갑은 총알 피해를 절반으로 줄입니다 — 폭발 무기가 잘 듣습니다 · 유도탄은 총으로 격추!' },
    ],
    prog: (x) => clamp((x - 70) / (goal.x0 - 70), 0, 1),
    debug: { ships, updrafts, hangar, bunker, CP: CP.map(([x, s]) => [x, s.deck]) },
  };
}

const STAGES = [
  { title: 'STAGE 1 · 전선 돌파', build: buildStage1 },
  { title: 'STAGE 2 · 거대 나무', build: buildStage2 },
  { title: 'STAGE 3 · 폐광 수직갱', build: buildStage3 },
  { title: 'STAGE 4 · 빙하 협곡', build: buildStage4 },
  { title: 'STAGE 5 · 공중 함대', build: buildStage5 },
];
