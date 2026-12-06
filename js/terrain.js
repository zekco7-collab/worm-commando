'use strict';
// ─────────────────────────────────────────────────────────────
//  픽셀 단위 파괴 가능 지형
//  mat: 0=공기, 1=흙, 2=강철(파괴 불가), 3=모래주머니, 4=암반(파괴 불가), 5=나무, 6=나뭇잎,
//       7=얼음(미끄럽고 잘 깨진다), 8=눈(푹신하다), 9=폭발 광석(깎이면 연쇄 폭발), 10=장갑판(총알은 튕기고 폭발에만 부서진다)
//       11=가벼운 소품(나무 줄기 · 팻말 · 울타리), 12=가벼운 소품의 잎
//  가벼운 소품은 총알 · 폭발 · 투사체 · 로프에는 지형이지만(solid), 웜과 상자는 그냥 지나간다(blocks 가 아니다).
//  소품(js/props.js)은 저마다 제 픽셀 목록을 들고 있어서, 밑동이 끊겨 땅과 떨어진 조각은 무너져 내린다(settleProps).
// ─────────────────────────────────────────────────────────────
const MAT_AIR = 0, MAT_DIRT = 1, MAT_STEEL = 2, MAT_SAND = 3, MAT_ROCK = 4, MAT_WOOD = 5, MAT_LEAF = 6;
const MAT_ICE = 7, MAT_SNOW = 8, MAT_ORE = 9, MAT_HULL = 10, MAT_PROP = 11, MAT_PROPLEAF = 12;
const isLight = (m) => m >= MAT_PROP;                       // 웜이 지나갈 수 있는 가벼운 소품
const isHard = (m) => m === MAT_STEEL || m === MAT_ROCK;   // 무기로 부서지지 않는 재질
const isBulletproof = (m) => m === MAT_STEEL || m === MAT_ROCK || m === MAT_HULL;   // 총알이 튕기는 재질

// 풀잎·꽃 장식 색 (지형이 파이면 같이 사라져야 하므로 색으로 구분한다)
const DECO_GRASS = [rgb32('#8ee05c'), rgb32('#62c043'), rgb32('#a6ee70')];
const DECO_FLOWER = [rgb32('#ff6a7a'), rgb32('#ffe066'), rgb32('#ffffff'), rgb32('#b48cff')];

class Terrain {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.mat = new Uint8Array(w * h);
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.canvas._hd = false;        // 고해상도 그림은 조각으로 따로 둔다 (this.hd)
    this.ctx = this.canvas.getContext('2d');
    this.img = this.ctx.createImageData(w, h);
    this.pix = new Uint32Array(this.img.data.buffer);
    this.props = []; this.propDirty = [];     // 부서지는 소품과, 다음 settleProps 때 연결을 다시 볼 소품
    this.waterY = h;                          // 수면 높이 (스테이지 생성 함수가 넣는다: 소품을 물가에 놓지 않으려고)
  }

  solid(x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || x >= this.w) return true;      // 월드 좌우 끝은 벽
    if (y < 0 || y >= this.h) return false;     // 위는 하늘, 아래는 물
    return this.mat[y * this.w + x] !== 0;
  }
  // 웜 · 상자가 딛거나 부딪히는 지형인가 (가벼운 소품은 지나간다)
  blocks(x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || x >= this.w) return true;
    if (y < 0 || y >= this.h) return false;
    const m = this.mat[y * this.w + x];
    return m !== 0 && m < MAT_PROP;
  }
  // 발사체가 (x, y)에서 지형에 부딪히나. 쏜 자리 (ox, oy) 코앞의 가벼운 소품은 지나간다
  //  (웜은 덤불 · 울타리 속에 서 있을 수 있다 → 거기서 쏜 포탄이 제자리에서 터지면 안 된다)
  shotHits(x, y, ox, oy) {
    if (!this.solid(x, y)) return false;
    return !(Math.abs(x - ox) < 12 && Math.abs(y - oy) < 12 && isLight(this.matAt(x, y)));
  }
  matAt(x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || x >= this.w || y < 0 || y >= this.h) return 0;
    return this.mat[y * this.w + x];
  }

  commit(x0, y0, w, h) {
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    w = Math.min(this.w - x0, Math.ceil(w)); h = Math.min(this.h - y0, Math.ceil(h));
    if (w > 0 && h > 0) this.ctx.putImageData(this.img, 0, 0, x0, y0, w, h);
    if (w > 0 && h > 0 && this.hd) this.commitHD(x0 - 1, y0 - 1, w + 2, h + 2);   // 이웃 칸의 모서리 모양도 바뀐다
  }
  // ── 고해상도 도트용 2배 지형 그림 (HD.terrain). 처음 필요할 때 만들고, 이후로는 바뀐 곳만 다시 그린다 ──
  ensureHD() {
    if (!this.hd) {
      this.hd = HD.tiles(this.w, this.h);
      for (const t of this.hd.list) this.commitHD(t.x, t.y, t.w, t.h);
    }
    if (this.back && this.hdBackOf !== this.back) {       // 뒷벽: 한 번만 만든다 (부서지지 않는다)
      const w = this.w, h = this.h;
      this.hdBack = HD.tiles(w, h);
      HD.putTiles(this.hdBack, HD.grain(HD.scale2x(this.backPix, w, h), w * 2, 0.06), 0, 0, w, h);
      this.hdBackOf = this.back;
    }
  }
  commitHD(x0, y0, w, h) {
    if (x0 < 0) { w += x0; x0 = 0; }
    if (y0 < 0) { h += y0; y0 = 0; }
    w = Math.min(this.w - x0, w); h = Math.min(this.h - y0, h);
    if (w <= 0 || h <= 0) return;
    HD.putTiles(this.hd, HD.terrain(this.pix, this.w, this.h, x0, y0, w, h), x0, y0, w, h);
  }
  // 픽셀 하나 지우기 (단단한 재질은 그대로). 지웠으면 true
  erase(x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || x >= this.w || y < 0 || y >= this.h) return false;
    const i = y * this.w + x;
    if (this.mat[i] === 0 || isBulletproof(this.mat[i])) return false;
    this.mat[i] = 0; this.pix[i] = 0;
    this.commit(x, y, 1, 1);
    this.touchProps(x, y, x, y);
    return true;
  }
  commitAll() {
    this.ctx.putImageData(this.img, 0, 0);
    if (this.hd) for (const t of this.hd.list) this.commitHD(t.x, t.y, t.w, t.h);
  }

  // 원형으로 지형 파괴. 파편 색상 샘플을 돌려준다.
  carve(cx, cy, r) {
    const { w, h, mat, pix } = this;
    // 얼음은 잘 깨진다: 폭발 반경의 1.4배(+2px)까지 함께 부서진다
    const rI = r * 1.4 + 2, rI2 = rI * rI;
    const R = Math.max(r + 3, Math.ceil(rI)), r2 = r * r, R2 = R * R, S2 = (r + 3) * (r + 3);
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(w - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(h - 1, Math.ceil(cy + R));
    const debris = [];
    let oreN = 0, oreX = 0, oreY = 0;
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx, d2 = dx * dx + dy * dy;
        if (d2 > R2) continue;
        const i = y * w + x;
        const m = mat[i];
        if (d2 <= r2 || (m === MAT_ICE && d2 <= rI2)) {
          if (isHard(m)) continue;
          if (m !== 0 && debris.length < 48 && Math.random() < 0.12) debris.push(pix[i]);
          if (m === MAT_ORE) { oreN++; oreX += x; oreY += y; }
          mat[i] = 0; pix[i] = 0;
        } else if (d2 <= S2 && m !== 0 && !isHard(m) && m !== MAT_ICE && m !== MAT_SNOW) {
          pix[i] = mix32(pix[i], '#2a1d16', 0.42);   // 그을린 테두리
        }
      }
    }
    // 받침이 사라진 풀잎·꽃(충돌 없는 장식)도 함께 지운다 — 아래에서 위로 훑어 연쇄 제거
    const deco = Terrain.DECO, yTop = Math.max(0, y0 - 6);
    for (let x = x0; x <= x1; x++) {
      for (let y = y1; y >= yTop; y--) {
        const i = y * w + x;
        if (mat[i] !== 0 || !deco.has(pix[i])) continue;
        const j = i + w;
        if (y + 1 >= h || (mat[j] === 0 && !deco.has(pix[j]))) pix[i] = 0;
      }
    }
    if (x1 >= x0 && y1 >= yTop) this.commit(x0, yTop, x1 - x0 + 1, y1 - yTop + 1);
    this.touchProps(x0, y0, x1, y1);
    // 깎여 나간 폭발 광석의 무게중심 (Game이 읽어 연쇄 폭발을 예약한다)
    this.oreHit = oreN >= 1 ? { x: oreX / oreN, y: oreY / oreN, n: oreN } : null;
    return debris;
  }

  // (x,y) 주변 고체 분포로 표면 법선 추정
  //  hard = true 면 가벼운 소품은 없는 셈 친다 (로프)
  normal(x, y, rad = 3, hard = false) {
    let nx = 0, ny = 0;
    for (let dy = -rad; dy <= rad; dy++)
      for (let dx = -rad; dx <= rad; dx++)
        if (hard ? this.blocks(x + dx, y + dy) : this.solid(x + dx, y + dy)) { nx -= dx; ny -= dy; }
    const l = Math.hypot(nx, ny);
    if (l < 1e-4) return { x: 0, y: -1 };
    return { x: nx / l, y: ny / l };
  }

  // 1px 간격 레이캐스트. 첫 고체 지점과 그 직전의 빈 지점을 돌려준다.
  //  hard = true 면 가벼운 소품을 지나간다 (로프: 웜이 지나가는 것에는 걸리지도 감기지도 않는다)
  raycast(x0, y0, x1, y1, hard = false) {
    const dx = x1 - x0, dy = y1 - y0, n = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    let px = x0, py = y0;
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = x0 + dx * t, y = y0 + dy * t;
      if (hard ? this.blocks(x, y) : this.solid(x, y)) return { hit: true, x, y, fx: px, fy: py };
      px = x; py = y;
    }
    return { hit: false, x: x1, y: y1, fx: x1, fy: y1 };
  }

  // x열에서 yStart부터 아래로 내려가며 첫 고체 지점(=발 디딜 y)을 찾는다
  groundBelow(x, yStart) {
    let y = Math.floor(yStart);
    while (y > 0 && this.blocks(x, y - 1)) y--;         // 시작점이 땅 속이면 위로 탈출
    while (y < this.h && !this.blocks(x, y)) y++;
    return y;
  }

  // 시야를 가리는 것이 가벼운 소품(울타리 · 나무)뿐인가: 그 사이의 소품 픽셀이 max 개 이하면 true
  //  (적 총잡이가 얇은 엄폐물 너머로는 그대로 쏜다 → 엄폐물이 부서져 나간다)
  thinCover(x0, y0, x1, y1, max = 12) {
    const dx = x1 - x0, dy = y1 - y0, n = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    let c = 0;
    for (let i = 1; i <= n; i++) {
      const m = this.matAt(x0 + (dx * i) / n, y0 + (dy * i) / n);
      if (m === 0) continue;
      if (!isLight(m) || ++c > max) return false;
    }
    return true;
  }

  // ── 소품 ──────────────────────────────────────────────────
  //  idx = 소품이 차지한 픽셀 번호들. 땅(또는 다른 고체)에 닿은 픽셀에서 이어진 것만 남는다
  addProp(kind, idx) {
    if (!idx.length) return null;
    const w = this.w;
    let x0 = w, x1 = 0, y0 = this.h, y1 = 0;
    for (const i of idx) { const x = i % w, y = (i - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const p = { kind, idx: Int32Array.from(idx), x0, y0, x1, y1, dirty: true, gone: false };
    this.props.push(p); this.propDirty.push(p);
    return p;
  }
  // 깎인 구역(가장자리 2px 여유)에 걸친 소품을 다시 살펴볼 목록에 올린다
  touchProps(x0, y0, x1, y1) {
    for (const p of this.props) {
      if (p.dirty || p.gone || p.x1 < x0 - 2 || p.x0 > x1 + 2 || p.y1 < y0 - 2 || p.y0 > y1 + 2) continue;
      p.dirty = true; this.propDirty.push(p);
    }
  }
  // 받침을 잃은 소품 조각을 지운다. 반환 = 무너진 덩어리들 [{ kind, x, y, n, bits: [[x, y, 색, 잎인가], ...] }]
  //  quiet: 스테이지를 만들 때 (그림을 다시 올리지 않는다 — 뒤에 commitAll 이 온다)
  settleProps(quiet) {
    const out = [], { w, h, mat, pix } = this;
    for (const p of this.propDirty) {
      p.dirty = false;
      const bw = p.x1 - p.x0 + 3, bh = p.y1 - p.y0 + 3, ox = p.x0 - 1, oy = p.y0 - 1;
      if (!this._ps || this._ps.length < bw * bh) this._ps = new Uint8Array(bw * bh);
      const S = this._ps.fill(0, 0, bw * bh), st = [];
      let alive = 0;
      for (const i of p.idx) {
        if (mat[i] === 0) continue;
        const x = i % w, y = (i - x) / w;
        S[(y - oy) * bw + (x - ox)] = 1; alive++;
      }
      if (!alive) { p.gone = true; continue; }
      // 뿌리: 제 것이 아닌 고체(땅 · 다른 고체 소품)가 바로 아래에서 받쳐 주는 픽셀 (옆 벽 · 천장에 닿은 것은 치지 않는다)
      const own = (x, y) => S[(y - oy) * bw + (x - ox)] !== 0;
      const held = (x, y) => x >= 0 && x < w && y >= 0 && y < h && mat[y * w + x] !== 0 && mat[y * w + x] < MAT_PROP && !own(x, y);
      for (const i of p.idx) {
        if (mat[i] === 0) continue;
        const x = i % w, y = (i - x) / w;
        if (held(x, y + 1)) { S[(y - oy) * bw + (x - ox)] = 2; st.push(x, y); }
      }
      while (st.length) {
        const y = st.pop(), x = st.pop();
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const k = (y + dy - oy) * bw + (x + dx - ox);
          if (S[k] === 1) { S[k] = 2; st.push(x + dx, y + dy); }
        }
      }
      const bits = [];
      let n = 0, sx = 0, sy = 0, heavy = false;
      for (const i of p.idx) {
        if (mat[i] === 0) continue;
        const x = i % w, y = (i - x) / w;
        if (S[(y - oy) * bw + (x - ox)] === 2) continue;
        if (mat[i] < MAT_PROP) heavy = true;
        if (!quiet && (bits.length < 90 || Math.random() < 0.15)) bits.push([x, y, pix[i], mat[i] === MAT_PROPLEAF || mat[i] === MAT_LEAF]);
        mat[i] = 0; pix[i] = 0; n++; sx += x; sy += y;
      }
      if (n === alive) p.gone = true;
      if (!n) continue;
      if (heavy) { p.dirty = true; this.touchProps(p.x0, p.y0, p.x1, p.y1); p.dirty = false; }   // 받침이던 상자가 무너졌다 → 기대고 있던 것들도 (이 반복문이 이어서 살핀다)
      if (!quiet) { this.commit(p.x0, p.y0, p.x1 - p.x0 + 1, p.y1 - p.y0 + 1); out.push({ kind: p.kind, x: sx / n, y: sy / n, n, bits }); }
    }
    this.propDirty.length = 0;
    return out;
  }

  // ── 색칠 ──────────────────────────────────────────────────
  //  빛은 왼쪽 위에서 온다: 노이즈 높이맵의 기울기로 밝고 어두운 면을 만들고(엠보싱),
  //  마지막에 가장자리(윗면 하이라이트 · 아랫면/오른쪽 그늘)를 덧칠한다.
  //  o.woodShade(x, y) → 밝기 배율 또는 null : 굵은 줄기처럼 원통 음영이 필요한 나무에 쓴다.
  paint(seed, o = {}) {
    const { w, h, mat, pix } = this;
    const nA = makeNoise2D(seed + 11), nB = makeNoise2D(seed + 12), nR = makeNoise2D(seed + 13), nS = makeNoise1D(seed + 14);
    const P = (arr) => arr.map((c) => rgb32(c));
    const pick = (pal, t) => pal[t < 0 ? 0 : t >= pal.length ? pal.length - 1 : t | 0];
    const C = {
      g0: rgb32('#8ee05c'), g1: rgb32('#62c043'), g2: rgb32('#43a038'), g3: rgb32('#2f7a2c'), g4: rgb32('#255e28'),
      peb: rgb32('#c09462'), dark: rgb32('#4c2f1f'), root: rgb32('#5a3a26'),
      t0: rgb32('#e4e9f0'), t1: rgb32('#aab3c1'), t2: rgb32('#949eae'), t3: rgb32('#7a8494'), t4: rgb32('#4c5464'), riv: rgb32('#3e4552'),
      b0: rgb32('#d4bc84'), b1: rgb32('#bfa56c'), bk: rgb32('#7e6a42'),
      rk: rgb32('#26283a'), moss: rgb32('#7ab84a'), moss2: rgb32('#5a9a3c'),
      dirt: P(['#b07c50', '#a06e44', '#8f5f3c', '#7c5034', '#69422b', '#573523', '#472a1c']),   // 밝음 → 어두움
      dirtB: P(['#b48452', '#a47646', '#93673c', '#805834', '#6d4a2c', '#5a3c24', '#4a301d']),  // 누런 지층
      stone: P(['#d0d0da', '#b4b4c0', '#9696a2', '#7a7a88', '#5e5e6c', '#484854']),
      rock: P(['#8e94ac', '#727890', '#5f647c', '#50546a', '#43465a', '#373a4c', '#2c2e3e']),
      wood: P(['#bc8e54', '#a67a48', '#8e663c', '#765230', '#5e4026', '#48301c']),
      leaf: P(['#b4f27c', '#8ed85a', '#6cc048', '#4ea43c', '#398832', '#2a6e2a', '#1f5a24']),
      ice: P(['#f4fbff', '#d6eefc', '#b6def6', '#98ccee', '#7eb8e4', '#68a2d6', '#568cc4']),
      iceCrack: rgb32('#4a7cb4'),
      snow: P(['#ffffff', '#f2f7fd', '#e2ecf8', '#d0def2', '#bccde8', '#a8bbdc']),
      oreBase: P(['#6a5a48', '#58493a', '#473a2e', '#382d24']),
      oreGem: P(['#fff6b0', '#ffd83a', '#ffae2a', '#f07a1c']),
      hull: P(['#7c90b6', '#56688e', '#44557a', '#394868', '#2f3c58']),
      hullLine: rgb32('#1e2738'), rivet: rgb32('#a4b4d4'), rust: rgb32('#6a4a40'),
    };
    if (o.dirt) { C.dirt = P(o.dirt); C.dirtB = P(o.dirtB || o.dirt); C.peb = C.dirt[0]; C.dark = C.dirt[6]; C.root = C.dirt[5]; }
    for (let x = 0; x < w; x++) {
      let depth = -1, grassy = true, run = 0;
      for (let y = 0; y < h; y++) {
        const i = y * w + x, m = mat[i];
        if (m === 0) { depth = -1; continue; }
        depth++;
        if (depth === 0) {
          grassy = !o.noGrass && this.skyOpen(x, y);
          if (m === MAT_WOOD) { run = 1; while (y + run < h && mat[i + run * w] === MAT_WOOD) run++; }
        }
        if (m === MAT_STEEL) {
          pix[i] = depth === 0 ? C.t0 : depth === 1 ? C.t1 : depth === 2 ? ((x % 7) === 3 ? C.riv : C.t2) : depth === 3 ? C.t3 : C.t4;
          continue;
        }
        if (m === MAT_SAND) {
          const row = Math.floor(depth / 4), bx = (x + (row % 2) * 3) % 6;
          pix[i] = (depth % 4 === 3 || bx === 0) ? C.bk : (depth % 4 === 0 ? C.b0 : C.b1);
          continue;
        }
        if (m === MAT_ROCK) {
          // 암반: 어두운 청회색 덩어리 + 갈라진 틈
          const v = nR(x * 0.09, y * 0.11) + nR(x * 0.3, y * 0.3) * 0.25;
          const lit = v - (nR((x - 1.5) * 0.09, (y - 1.5) * 0.11) + nR((x - 1.5) * 0.3, (y - 1.5) * 0.3) * 0.25);
          const up1 = y > 0 ? mat[i - w] : 0;
          if (up1 !== MAT_ROCK) { pix[i] = C.rock[up1 === 0 ? 0 : 1]; continue; }   // 윗면 테두리
          if (Math.abs(v) < 0.055 || hash2(x, y, seed + 21) < 0.025) { pix[i] = C.rk; continue; }
          pix[i] = pick(C.rock, 3.9 - v * 1.5 - lit * 7.5);
          continue;
        }
        if (m === MAT_WOOD) {
          // 나무껍질: 세로로 늘인 노이즈 → 결무늬, 옹이, 윗면은 이끼
          if (depth === 0) { pix[i] = grassy && hash2(x, y, seed) < 0.6 ? C.moss : C.wood[0]; continue; }
          if (depth === 1 && grassy && hash2(x, y, seed + 2) < 0.35) { pix[i] = C.moss2; continue; }
          const v = nR(x * 0.45, y * 0.05) + nR(x * 0.08, y * 0.4) * 0.5;
          let t = 2.5 - v * 1.9;
          // 옹이: 드문드문 놓인 타원 고리
          const kx = Math.floor(x / 46), ky = Math.floor(y / 70), kh = hash2(kx, ky, seed + 61);
          if (kh < 0.38) {
            const ox = (kx + 0.25 + hash2(kx, ky, seed + 62) * 0.5) * 46, oy = (ky + 0.25 + hash2(kx, ky, seed + 63) * 0.5) * 70;
            const d = Math.hypot((x - ox) / 5, (y - oy) / 8);
            if (d < 0.45) t = 5; else if (d < 1 && d > 0.72) t += 1.6; else if (d < 1.5 && d > 1.3) t += 0.8;
          }
          let f = o.woodShade ? o.woodShade(x, y) : null;
          if (f == null) { const r = depth / run; f = r < 0.22 ? 1.08 : r > 0.55 ? 1 - 0.3 * Math.min(1, (r - 0.55) / 0.45) : 1; }
          pix[i] = shade32(pick(C.wood, t), f);
          continue;
        }
        if (m === MAT_ICE) {
          // 얼음: 비스듬한 결 + 갈라진 금 + 반짝임. 윗면은 하얗게 빛난다
          const up1 = y > 0 ? mat[i - w] : 0;
          if (up1 === 0) { pix[i] = C.ice[0]; continue; }
          const v = nR((x + y) * 0.07, (x - y) * 0.22) + nR(x * 0.25, y * 0.25) * 0.3;
          const lit = v - (nR((x + y - 3) * 0.07, (x - y) * 0.22) + nR((x - 1.5) * 0.25, (y - 1.5) * 0.25) * 0.3);
          const hi = hash2(x, y, seed + 71);
          if (hi > 0.992) { pix[i] = C.ice[0]; continue; }
          if (Math.abs(nB(x * 0.05, y * 0.05) - 0.1) < 0.018) { pix[i] = C.iceCrack; continue; }
          let t = 3.4 - v * 1.6 - lit * 9;
          if (y > 1 && mat[i - 2 * w] === 0) t = Math.min(t, 1.2);
          pix[i] = pick(C.ice, t);
          continue;
        }
        if (m === MAT_SNOW) {
          const up1 = y > 0 ? mat[i - w] : 0;
          if (up1 === 0) { pix[i] = C.snow[0]; continue; }
          const v = nA(x * 0.07, y * 0.12), lit = v - nA((x - 2) * 0.07, (y - 2) * 0.12);
          let t = 1.6 - lit * 10 + v * 0.8 + Math.min(2.2, depth * 0.07);
          if (hash2(x, y, seed + 72) > 0.985) t = 0;
          pix[i] = pick(C.snow, t);
          continue;
        }
        if (m === MAT_ORE) {
          // 폭발 광석: 어두운 바탕에 노란 결정이 박혀 있다 (2px 덩어리)
          const gx = x >> 1, gy = y >> 1, hg = hash2(gx, gy, seed + 81);
          if (hg < 0.42) { pix[i] = pick(C.oreGem, hg * 9 + ((x & 1) + (y & 1)) * 0.5); continue; }
          pix[i] = pick(C.oreBase, 1.5 + nR(x * 0.3, y * 0.3) * 2);
          continue;
        }
        if (m === MAT_HULL) {
          // 장갑판: 8px 높이의 철판을 벽돌처럼 엇갈려 붙이고 모서리에 리벳
          const up1 = y > 0 ? mat[i - w] : 0;
          const row = y >> 3, py = y & 7, px = (x + (row & 1) * 7) % 14;
          if (up1 === 0) { pix[i] = C.hull[0]; continue; }
          if (py === 0 || px === 0) { pix[i] = C.hullLine; continue; }
          if ((py === 2 || py === 6) && (px === 2 || px === 12)) { pix[i] = C.rivet; continue; }
          if (hash2(x >> 1, y, seed + 91) < 0.035) { pix[i] = C.rust; continue; }
          pix[i] = C.hull[py === 1 ? 1 : py === 7 ? 4 : px === 1 ? 2 : px === 13 ? 4 : 3];
          continue;
        }
        if (m === MAT_LEAF) {
          const hl = hash2(x, y, seed + 33);
          if (depth === 0) { pix[i] = hl < 0.3 ? C.leaf[0] : C.leaf[1]; continue; }
          const v = nR(x * 0.2, y * 0.2), lit = v - nR((x - 2) * 0.2, (y - 2) * 0.2);
          let t = 3.3 - lit * 7.5 - v * 0.7 + (hl - 0.5) * 1.3;
          if (depth === 1) t = Math.min(t, 2);
          if (hl > 0.985) t = 0;     // 반짝이는 잎
          pix[i] = pick(C.leaf, t);
          continue;
        }
        const hh = hash2(x, y, seed);
        if (grassy) {
          if (depth === 0) { pix[i] = C.g0; continue; }
          if (depth === 1) { pix[i] = hh < 0.25 ? C.g0 : C.g1; continue; }
          if (depth === 2) { pix[i] = hh < 0.6 ? C.g2 : C.g1; continue; }
          if (depth === 3) { pix[i] = hh < 0.55 ? C.g3 : C.g2; continue; }
          if (depth === 4) { pix[i] = hh < 0.5 ? C.g4 : C.dirt[5]; continue; }
          // 잔디 아래로 늘어진 뿌리
          if (depth < 5 + hash2(x, 7, seed + 3) * 9 && hash2(x, 3, seed + 4) < 0.14) { pix[i] = C.root; continue; }
        } else if (depth === 0) { pix[i] = hh < 0.5 ? C.peb : C.dirt[0]; continue; }   // 동굴 바닥: 밝은 흙
        // 박힌 돌: 왼쪽 위가 밝고 오른쪽 아래가 어둡다
        const s = nB(x * 0.06, y * 0.09);
        if (s > 0.5) {
          const ds = s - nB((x - 1.5) * 0.06, (y - 1.5) * 0.09);
          let t = 2.4 - ds * 55 + (hash2(x >> 1, y >> 1, seed + 5) - 0.5) * 0.9;
          if (s < 0.545) t = Math.max(t, 3.6);
          pix[i] = pick(C.stone, t);
          continue;
        }
        if (s > 0.47) { pix[i] = C.dirt[6]; continue; }   // 돌 둘레 그림자
        if (hh < 0.02) { pix[i] = C.peb; continue; }
        if (hh < 0.036) { pix[i] = C.dark; continue; }
        const v = nA(x * 0.11, y * 0.11) + nA(x * 0.33, y * 0.33) * 0.35;
        const lit = v - (nA((x - 1.4) * 0.11, (y - 1.4) * 0.11) + nA((x - 1.4) * 0.33, (y - 1.4) * 0.33) * 0.35);
        // 지층: 물결치는 가로 띠마다 색조가 조금 다르다
        const sy = y + nS(x * 0.012) * 12 + nS(x * 0.05 + 40) * 3, band = Math.floor(sy / 19);
        let t = 2.6 - v * 1.5 - lit * 5;
        if (depth > 55) t += 0.8;
        if (sy - band * 19 < 1 && hash2(x, band, seed + 8) < 0.7) t += 1.2;      // 지층 경계선
        pix[i] = pick((band % 3 === 0) ? C.dirtB : C.dirt, t + (band % 2 ? 0.25 : 0));
      }
    }
    // 가장자리 음영: 아래가 뚫린 곳은 어둡게(3px에 걸쳐), 오른쪽 면은 그늘, 왼쪽 면은 밝게
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x, m = mat[i];
        if (m === 0 || m === MAT_STEEL || m === MAT_SAND || m === MAT_HULL) continue;
        const up = mat[i - w], dn = mat[i + w];
        let f = 1;
        if (dn === 0) f = 0.6;
        else if (y + 2 < h && mat[i + 2 * w] === 0) f = 0.78;
        else if (y + 3 < h && mat[i + 3 * w] === 0) f = 0.9;
        if (up !== 0) {
          if (mat[i + 1] === 0) f *= 0.78;
          else if (mat[i - 1] === 0 && dn !== 0) f *= 1.12;
          else if (mat[i + 2] === 0 && x + 2 < w) f *= 0.9;
        }
        if (f !== 1) pix[i] = shade32(pix[i], f);
      }
    }
  }

  // 뒷벽: 원래 땅이 있던 자리를 어두운 흙으로 칠한 정적 레이어. 파인 구멍/터널 속에 보인다.
  //  가장자리에서 멀수록(= 깊이 팔수록) 더 어둡다.
  //  mask 값 20 이상은 extra[값](x, y) → 색(rgb32) 으로 직접 칠한다 (버팀목·기구 같은 배경 구조물)
  buildBackWall(mask, seed, extra = {}) {
    const { w, h } = this;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const img = g.createImageData(w, h), px = new Uint32Array(img.data.buffer);
    const n = makeNoise2D(seed + 31);
    const dirt = [rgb32('#523828'), rgb32('#473022'), rgb32('#3c281c'), rgb32('#312017')];
    const wood = [rgb32('#523624'), rgb32('#442b1c'), rgb32('#372117'), rgb32('#2c1911')];   // 나무 속(파낸 줄기)
    const leaf = [rgb32('#2f6c33'), rgb32('#295e2d'), rgb32('#225027'), rgb32('#1c4320')];
    const rock = [rgb32('#3a3c54'), rgb32('#323448'), rgb32('#2a2c3e'), rgb32('#232434')];
    const ice = [rgb32('#5a8cc4'), rgb32('#4e7db4'), rgb32('#436ea4'), rgb32('#3a6092')];
    const hull = [rgb32('#2e3648'), rgb32('#283040'), rgb32('#222938'), rgb32('#1c2230')];
    const PAL = { [MAT_WOOD]: wood, [MAT_LEAF]: leaf, [MAT_ROCK]: rock, [MAT_ORE]: rock, [MAT_ICE]: ice, [MAT_SNOW]: ice, [MAT_HULL]: hull, [MAT_STEEL]: hull };
    // 가장자리까지의 거리 (최대 MAXD)
    const MAXD = 28, D = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const a = x > 0 ? D[i - 1] : MAXD, b = y > 0 ? D[i - w] : 0;
      D[i] = Math.min(MAXD, Math.min(a, b) + 1);
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const a = x < w - 1 ? D[i + 1] : MAXD, b = y < h - 1 ? D[i + w] : MAXD;
      D[i] = Math.min(D[i], Math.min(a, b) + 1);
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, mk = mask[i];
      if (!mk) continue;
      if (mk >= 20) { px[i] = extra[mk](x, y); continue; }
      const cols = PAL[mk] || dirt;
      const v = mk === MAT_WOOD
        ? n(x * 0.4, y * 0.05) + (hash2(x, y, seed + 9) - 0.5) * 0.3
        : n(x * 0.08, y * 0.08) + n(x * 0.3, y * 0.3) * 0.3 + (hash2(x, y, seed + 9) - 0.5) * 0.35;
      let k = v > 0.3 ? 0 : v > -0.1 ? 1 : v > -0.5 ? 2 : 3;
      const d = D[i];
      if (d <= 2) k = 0;
      px[i] = shade32(cols[k], d <= 1 ? 1.25 : 1.08 - 0.36 * Math.min(1, d / MAXD));
    }
    g.putImageData(img, 0, 0);
    c._hd = false;
    this.back = c; this.backPix = px;      // 색 배열은 고해상도 뒷벽을 만들 때 다시 쓴다
  }

  // 위로 40px 안에 지형이 없으면 하늘이 트인 곳 (잔디가 자라는 곳)
  skyOpen(x, y) {
    for (let k = 1; k <= 40 && y - k >= 0; k++) if (this.mat[(y - k) * this.w + x] !== 0) return false;
    return true;
  }

  // 지형 위 장식(풀잎, 꽃) — 충돌 없는 픽셀
  decorate(seed) {
    const { w, h, mat, pix } = this;
    const grass = DECO_GRASS, flowers = DECO_FLOWER;
    for (let x = 0; x < w; x++) {
      for (let y = 4; y < h; y++) {
        const i = y * w + x;
        if (mat[i] !== MAT_DIRT || mat[i - w] !== 0 || !this.skyOpen(x, y)) continue;
        const r = hash2(x, y, seed + 77);
        if (r < 0.42) {
          const len = 1 + Math.floor(hash2(x, y, seed + 78) * 3);
          for (let k = 1; k <= len; k++) {
            const j = (y - k) * w + x;
            if (mat[j] !== 0) break;
            pix[j] = grass[(k + x) % 3];
          }
          if (r < 0.025 && len >= 2) pix[(y - len - 1) * w + x] = flowers[Math.floor(hash2(x, y, 3) * 4)];
        }
      }
    }
  }
}

Terrain.DECO = new Set([...DECO_GRASS, ...DECO_FLOWER]);
