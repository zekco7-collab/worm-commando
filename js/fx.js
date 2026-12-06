'use strict';
// ─────────────────────────────────────────────────────────────
//  파티클 / 폭발 / 데미지 숫자 / 탄도 궤적선
// ─────────────────────────────────────────────────────────────
const FIRE_COLORS = ['#fff6c8', '#ffd84a', '#ffa02a', '#ff6a1a', '#d83a14'];
const MAX_PARTS = 1100;
// 물보라 색: 스테이지의 바닥(물 · 용암 · 구름)에 따라 다르다
const SPLASH_COLORS = { water: ['#bfe6ff', '#7ab8f0', '#ffffff'], lava: ['#ffd84a', '#ff8a22', '#fff3a0', '#d83a14'], cloud: ['#ffffff', '#ffe8dc', '#f0d0d8'] };

class FX {
  constructor() { this.clear(); }
  clear() { this.parts = []; this.blasts = []; this.texts = []; this.tracers = []; this.ghosts = []; this.flash = 0; }

  add(p) {
    if (this.parts.length >= MAX_PARTS) this.parts.splice(0, 60);
    p.max = p.life;
    this.parts.push(p);
  }

  explosion(x, y, r, debris) {
    // 불덩이 모양: 가운데 원 + 둘레의 혹(lobe) 여러 개 → 울퉁불퉁한 폭발
    const nl = r > 30 ? 7 : 5, lobes = [];
    for (let i = 0; i < nl; i++) {
      const a = (i / nl) * TAU + rand(-0.4, 0.4);
      lobes.push([Math.cos(a), Math.sin(a), rand(0.28, 0.5), rand(0.42, 0.62)]);
    }
    this.blasts.push({ x, y, r, t: 0, max: 0.38 + r * 0.007, lobes });
    this.flash = Math.max(this.flash, clamp((r - 16) / 80, 0, 0.38));     // 큰 폭발은 화면이 잠깐 밝아진다
    const nE = Math.min(14, Math.round(r * 0.3));                          // 불티: 땅에 떨어져 잠시 빛난다
    for (let i = 0; i < nE; i++) {
      const a = rand(-Math.PI, 0), s = rand(40, 120 + r * 2);
      this.add({ kind: 'debris', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, grav: 0.8, drag: 0.6, life: rand(0.8, 1.6), color: choose(['#ffb03a', '#ff7a1a', '#ffd84a']), size: 1 });
    }
    const nFire = Math.min(70, Math.round(r * 1.4));
    for (let i = 0; i < nFire; i++) {
      const a = rand(0, TAU), s = rand(30, 90 + r * 3), rr = rand(0, r * 0.5);
      this.add({ kind: 'fire', x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30,
        grav: -0.08, drag: 2.6, life: rand(0.25, 0.55), color: choose(FIRE_COLORS), size: choose([1, 1, 2]) });
    }
    const nSmoke = Math.min(26, Math.round(r * 0.55));
    for (let i = 0; i < nSmoke; i++) {
      const a = rand(0, TAU), rr = rand(0, r * 0.6);
      this.add({ kind: 'smoke', x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr, vx: rand(-12, 12), vy: rand(-28, -6),
        grav: -0.02, drag: 1.2, life: rand(0.7, 1.5), size: rand(2, 3 + r * 0.12), shade: Math.random() < 0.5 });
    }
    for (const c of debris) {
      const a = rand(-Math.PI, 0), s = rand(60, 190 + r * 2);
      this.add({ kind: 'debris', x: x + rand(-r, r) * 0.6, y: y + rand(-r, r) * 0.6, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        grav: 1, drag: 0.4, life: rand(0.6, 1.3), color: css32(c), size: choose([1, 1, 2]) });
    }
    for (let i = 0; i < 10; i++) {
      const a = rand(0, TAU), s = rand(120, 260);
      this.add({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, grav: 0.7, drag: 1.5, life: rand(0.2, 0.45), color: '#fff3a0', size: 1 });
    }
  }

  muzzle(x, y, a) {
    this.blasts.push({ x, y, r: 3, t: 0, max: 0.07, muzzle: true, a });
    for (let i = 0; i < 5; i++) {
      const aa = a + rand(-0.4, 0.4), s = rand(60, 140);
      this.add({ kind: 'spark', x, y, vx: Math.cos(aa) * s, vy: Math.sin(aa) * s, grav: 0.2, drag: 4, life: rand(0.08, 0.18), color: choose(FIRE_COLORS), size: 1 });
    }
  }

  trail(x, y, kind, charged) {
    if (kind === 'smoke') {
      this.add({ kind: 'smoke', x: x + rand(-1, 1), y: y + rand(-1, 1), vx: rand(-6, 6), vy: rand(-10, -2), grav: 0, drag: 1, life: rand(0.35, 0.7), size: rand(1, 2), shade: false });
    } else if (kind === 'spark') {
      this.add({ kind: 'spark', x, y, vx: rand(-10, 10), vy: rand(-10, 10), grav: 0, drag: 3, life: rand(0.12, 0.25), color: choose(['#ffd84a', '#ff9a2a']), size: 1 });
    } else if (kind === 'fire') {
      for (let i = 0; i < 2; i++)
        this.add({ kind: 'fire', x: x + rand(-2, 2), y: y + rand(-2, 2), vx: rand(-15, 15), vy: rand(-15, 15), grav: -0.05, drag: 2, life: rand(0.2, 0.4), color: choose(['#ffffff', '#e0b0ff', '#b070ff', '#ffd23a']), size: choose([1, 2]) });
    }
    if (charged) this.add({ kind: 'spark', x, y, vx: rand(-20, 20), vy: rand(-20, 20), grav: 0, drag: 2, life: rand(0.2, 0.4), color: choose(['#e07aff', '#ffffff', '#b06aff']), size: 1 });
  }

  fuseSpark(x, y) {
    this.add({ kind: 'spark', x, y, vx: rand(-40, 40), vy: rand(-60, -10), grav: 0.5, drag: 2, life: rand(0.1, 0.25), color: choose(['#fff6b0', '#ffd84a', '#ff8a2a']), size: 1 });
  }

  sparks(x, y, n, colors, speed = 100) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), s = rand(speed * 0.3, speed);
      this.add({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, grav: 0.5, drag: 2, life: rand(0.2, 0.5), color: choose(colors), size: 1 });
    }
  }

  splash(x, y, n = 18) {
    for (let i = 0; i < n; i++) {
      const cl = this.liquid === 'cloud';
      this.add({ kind: 'drop', x: x + rand(-4, 4), y, vx: rand(-50, 50) * (cl ? 0.6 : 1), vy: rand(-160, -50) * (cl ? 0.35 : 1), grav: cl ? 0.1 : 1, drag: cl ? 1.6 : 0.5, life: rand(0.4, 0.8) * (cl ? 1.6 : 1), color: choose(SPLASH_COLORS[this.liquid] || SPLASH_COLORS.water), size: cl ? 2 : 1 });
    }
  }

  // 발밑 먼지 (걷기 · 착지). color = 밟고 있는 지형 색
  dust(x, y, n, color, dir) {
    for (let i = 0; i < n; i++) {
      this.add({ kind: 'dust', x: x + rand(-3, 3), y: y - rand(0, 1.5), vx: dir * rand(8, 22) + rand(-16, 16) * (dir ? 0.3 : 1), vy: rand(-24, -6),
        grav: 0.12, drag: 2.5, life: rand(0.25, 0.5), color, size: 1 });
    }
  }
  // 쓰러진 웜의 영혼이 흔들리며 올라간다
  ghost(x, y) { this.ghosts.push({ x, y, t: 0, max: 1.7, p: rand(0, TAU) }); }

  sparkle(x, y, color) {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU, s = rand(30, 70);
      this.add({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 20, grav: 0.1, drag: 2.5, life: rand(0.4, 0.7), color: choose([color, '#ffffff']), size: 1 });
    }
  }

  text(x, y, str, color) { this.texts.push({ x, y, str, color, t: 0, max: 1.1 }); }
  // 총알 궤적. color/max/dash 로 총기마다 다르게
  tracer(x0, y0, x1, y1, color = '#fff6c0', max = 0.08, dash = [3, 2]) { this.tracers.push({ x0, y0, x1, y1, t: 0, max, color, dash }); }
  // 탄피: 총 옆으로 튀어 떨어진다
  shell(x, y, dir) {
    this.add({ kind: 'debris', x, y, vx: -dir * rand(25, 60), vy: rand(-95, -55), grav: 1, drag: 0.6, life: rand(0.7, 1.1), color: choose(['#e8c050', '#c89a30']), size: 1 });
  }

  update(dt, terrain) {
    const G = CFG.GRAVITY;
    for (const p of this.parts) {
      p.life -= dt;
      if (p.stuck) continue;
      p.vy += p.grav * G * dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vy *= d;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if ((p.kind === 'debris' || p.kind === 'drop' || p.kind === 'spr') && terrain.solid(p.x, p.y)) {
        p.stuck = true; p.life = Math.min(p.life, 0.5);
      }
      if (p.kind === 'drop' && p.y > CFG.WATER_Y + 2 && p.vy > 0) p.life = 0;
    }
    this.parts = this.parts.filter((p) => p.life > 0);
    for (const b of this.blasts) b.t += dt;
    this.blasts = this.blasts.filter((b) => b.t < b.max);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter((t) => t.t < t.max);
    for (const t of this.tracers) t.t += dt;
    this.tracers = this.tracers.filter((t) => t.t < t.max);
    for (const gh of this.ghosts) gh.t += dt;
    this.ghosts = this.ghosts.filter((gh) => gh.t < gh.max);
    this.flash = Math.max(0, this.flash - dt * 2.2);
  }

  // sprOnly (2.5D 모드): 폭발 · 연기 · 불꽃은 WebGL이 그리고, 여기서는 날아가는 헬멧 같은 도트 조각만 그린다
  render(ctx, cam, sprOnly) {
    if (sprOnly) {
      for (const p of this.parts) {
        if (p.kind !== 'spr') continue;
        if (p.stuck) ctx.globalAlpha = Math.min(1, p.life * 2);
        ctx.drawImage(p.img, Math.round(p.x - cam.x) - (p.img.width >> 1), Math.round(p.y - cam.y) - p.img.height + 1);
        ctx.globalAlpha = 1;
      }
      return;
    }
    // 폭발 섬광
    for (const b of this.blasts) {
      const k = b.t / b.max, x = b.x - cam.x, y = b.y - cam.y;
      if (b.muzzle) {
        // 총구 화염: 쏘는 방향으로 길쭉한 별 모양
        const ca = Math.cos(b.a || 0), sa = Math.sin(b.a || 0);
        ctx.fillStyle = '#ffb03a'; fillCircle(ctx, x + ca * 2, y + sa * 2, 2);
        ctx.fillStyle = '#fff6c8';
        for (let i = 0; i < 6; i++) ctx.fillRect(Math.round(x + ca * i), Math.round(y + sa * i), 1, 1);
        ctx.fillRect(Math.round(x + ca * 2 - sa * 2), Math.round(y + sa * 2 + ca * 2), 1, 1);
        ctx.fillRect(Math.round(x + ca * 2 + sa * 2), Math.round(y + sa * 2 - ca * 2), 1, 1);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x + ca), Math.round(y + sa), 2, 2);
        continue;
      }
      const r = b.r, spread = 0.7 + k * 0.9;
      const blob = (rr) => {
        if (rr <= 0.03) return;
        fillCircle(ctx, x, y, r * rr);
        for (const l of b.lobes) fillCircle(ctx, x + l[0] * r * l[2] * spread, y + l[1] * r * l[2] * spread - k * r * 0.25, r * l[3] * rr);
      };
      if (k < 0.1) { ctx.fillStyle = '#ffffff'; blob(1.05); }
      else if (k < 0.5) {
        const kk = (k - 0.1) / 0.4;
        ctx.fillStyle = '#c8421a'; blob(1 - kk * 0.15);
        ctx.fillStyle = '#ff8a22'; blob(0.86 - kk * 0.2);
        ctx.fillStyle = '#ffd24a'; blob(0.62 - kk * 0.3);
        ctx.fillStyle = '#fff6c8'; blob(0.36 - kk * 0.3);
      } else {
        const kk = (k - 0.5) / 0.5;
        ctx.globalAlpha = 0.85 * (1 - kk);
        ctx.fillStyle = '#4a3c40'; blob(0.85 - kk * 0.25);
        ctx.globalAlpha = 1 - kk;
        ctx.fillStyle = '#e0601a'; blob(0.5 - kk * 0.5);
        ctx.fillStyle = '#ffc03a'; blob(0.28 - kk * 0.3);
        ctx.globalAlpha = 1;
      }
      if (k < 0.6) {
        ctx.globalAlpha = 0.6 * (1 - k / 0.6);
        ctx.fillStyle = '#ffffff';
        strokeCircle(ctx, x, y, r * (1 + k * 1.6));
        if (r > 30) { ctx.globalAlpha *= 0.6; strokeCircle(ctx, x, y, r * (0.8 + k * 1.2)); }
        ctx.globalAlpha = 1;
      }
    }
    // 파티클
    for (const p of this.parts) {
      const x = Math.round(p.x - cam.x), y = Math.round(p.y - cam.y);
      if (p.kind === 'smoke') {
        const k = 1 - p.life / p.max;
        ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.4) * 0.75;
        const rr = p.size * (1 + k * 1.4);
        ctx.fillStyle = p.col || (p.shade ? '#4a4a54' : '#84848f');
        fillCircle(ctx, x, y, rr);
        if (rr >= 2) { ctx.fillStyle = p.colL || (p.shade ? '#6c6c78' : '#b0b0bc'); fillCircle(ctx, x - 1, y - 1, rr - 1.3); }   // 왼쪽 위가 밝은 연기
        ctx.globalAlpha = 1;
      } else if (p.kind === 'spr') {
        if (p.stuck) ctx.globalAlpha = Math.min(1, p.life * 2);
        ctx.drawImage(p.img, x - (p.img.width >> 1), y - p.img.height + 1);
        ctx.globalAlpha = 1;
      } else if (p.kind === 'dust') {
        ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.5) * 0.8;
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, 1, 1);
        ctx.globalAlpha = 1;
      } else {
        if (p.stuck) ctx.globalAlpha = Math.min(1, p.life * 2);
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, p.size, p.size);
        ctx.globalAlpha = 1;
      }
    }
    // 총알 궤적
    for (const t of this.tracers) {
      ctx.globalAlpha = 1 - t.t / t.max;
      ctx.fillStyle = t.color;
      drawLinePx(ctx, t.x0 - cam.x, t.y0 - cam.y, t.x1 - cam.x, t.y1 - cam.y, t.dash);
    }
    ctx.globalAlpha = 1;
    // 영혼
    for (const gh of this.ghosts) {
      const k = gh.t / gh.max;
      ctx.globalAlpha = 0.8 * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
      ctx.drawImage(SPR.ghost.r, Math.round(gh.x - cam.x + Math.sin(gh.t * 5 + gh.p) * 2.5) - 3, Math.round(gh.y - cam.y - gh.t * 24) - 9);
    }
    ctx.globalAlpha = 1;
  }

  renderTexts(ctx, cam) {
    for (const t of this.texts) {
      const k = t.t / t.max;
      ctx.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      PixelFont.draw(ctx, t.str, t.x - cam.x, t.y - cam.y - k * 16, t.color, { align: 'center', shadow: '#1a1020' });
    }
    ctx.globalAlpha = 1;
  }
}

// ─────────────────────────────────────────────────────────────
//  패럴랙스 배경
//   front  : 하늘 · 해 · 구름 · 먼 산(3겹) · 언덕 · 새
//   forest : 하늘 · 구름 · 멀리 선 거대한 나무들(2겹, 위아래로도 이어진다) · 빛줄기 · 흩날리는 잎
//   cave   : 캄캄한 동굴 · 멀리 선 돌기둥(2겹) · 바닥의 붉은 용암빛 · 떠오르는 불티
//   glacier: 해 질 녘 남보라 하늘 · 별 · 오로라 · 달 · 눈 덮인 산(3겹) · 바람에 날리는 눈
//   sky    : 노을 · 낮게 걸린 큰 해 · 구름 띠(3겹) · 멀리 떠 있는 비행선 · 먼 번개
// ─────────────────────────────────────────────────────────────
class Background {
  constructor(seed, theme = 'front') {
    this.theme = theme;
    // 하늘: 디더링된 띠 그라디언트
    const sky = document.createElement('canvas');
    sky.width = 2; sky.height = 600;
    const sg = sky.getContext('2d');
    const bands = {
      forest: ['#2f6fc8', '#3a7bd0', '#4687d7', '#5393dd', '#619fe2', '#70abe6', '#80b7ea', '#92c3ec', '#a6cfee', '#bbdaee', '#cfe4ec', '#dcebe6'],
      cave: ['#0c0a16', '#0e0b18', '#100c1a', '#130d1c', '#170e1e', '#1c0f1f', '#221020', '#2a1120', '#34131f', '#40161e', '#4e1a1c', '#5c1e1a'],
      glacier: ['#141a44', '#1c2254', '#283066', '#384078', '#4c528a', '#64649a', '#7e78a8', '#9a8eb4', '#b6a6c0', '#d0bccc', '#e4d0d6', '#f0e0e0'],
      sky: ['#2a2458', '#3a2a66', '#4e3074', '#66367e', '#823e84', '#a04884', '#be567e', '#d86a74', '#ec8468', '#f8a25e', '#fcc060', '#fedc7c'],
    }[theme] || ['#3f7fd4', '#4a8ad9', '#5696de', '#63a2e3', '#71aee8', '#80baec', '#90c6f0', '#a2d1f3', '#b5dcf6', '#c8e7f9', '#dcecf2', '#efeede'];
    const bh = 34;
    for (let y = 0; y < 600; y++) {
      const bi = Math.min(bands.length - 1, Math.floor(y / bh));
      const inBand = y % bh;
      for (let x = 0; x < 2; x++) {
        let c = bands[bi];
        if (inBand >= bh - 4 && bi < bands.length - 1 && ((x + y) % 2 === 0)) c = bands[bi + 1];
        sg.fillStyle = c; sg.fillRect(x, y, 1, 1);
      }
    }
    this.sky = sky;
    this.skyPat = null;

    const r = mulberry32(seed + 5);
    this.clouds = []; this.layers = []; this.sun = null;
    if (theme === 'cave') return this.initCave(seed, r);
    if (theme === 'glacier') return this.initGlacier(seed, r);
    if (theme === 'sky') return this.initSky(seed, r);

    // 산 3겹: [그림, 패럴랙스 배율, 기준 높이, 아래를 채우는 색]
    this.layers = [
      [this.makeRidge(seed + 3, 800, 150, { base: 70, amp: 30, freq: 0.006, detail: 8, color: '#c2d8ee', shade: '#b6cfe9' }), 0.07, 78, '#c2d8ee'],
      [this.makeRidge(seed, 720, 150, { base: 62, amp: 38, freq: 0.009, detail: 12, color: '#a6c4e6', shade: '#93b4dc', snow: '#eef6ff', snowLine: 104 }), 0.12, 86, '#a6c4e6'],
      [this.makeRidge(seed + 9, 640, 140, { base: 44, amp: 26, freq: 0.016, detail: 6, color: '#7cb79c', shade: '#68a58a', trees: '#5a967c', light: '#8cc4a8' }), 0.32, 98, '#7cb79c'],
    ];
    for (let i = 0; i < 9; i++) {
      this.clouds.push({ x: r() * 1400, y: 8 + r() * 70, spr: this.makeCloud(r), speed: 3 + r() * 5 });
    }
    // 높은 하늘의 구름 (세로로 긴 스테이지에서 올라가면 보인다)
    for (let i = 0; i < 14; i++) {
      this.clouds.push({ x: r() * 1400, y: -30 - r() * 230, spr: this.makeCloud(r), speed: 2 + r() * 6 });
    }
    this.sun = this.makeSun();
    this.sunAt = [0.76, 12];
    if (theme === 'forest') {
      this.treesFar = this.makeTrunks(seed + 31, 420, 330, 3, 9, 15,
        { trunk: '#a3bfd0', light: '#b9d0dc', dark: '#8faec2', leaf: '#9cc6b8', leafL: '#b2d6c6', leafD: '#86b3a6' });
      this.treesMid = this.makeTrunks(seed + 32, 560, 420, 3, 15, 24,
        { trunk: '#6f958f', light: '#88aba2', dark: '#59807b', leaf: '#62a078', leafL: '#80b98c', leafD: '#4d8a66' });
      this.motes = [];
      for (let i = 0; i < 30; i++) this.motes.push({ x: r() * 600, y: r() * 400, vy: 5 + r() * 9, f: 0.6 + r() * 1.2, p: r() * TAU, c: ['#a6ee70', '#6cc048', '#e8d860', '#8ed85a'][i % 4], w: i % 3 === 0 ? 2 : 1 });
    } else {
      this.birds = [];
      for (let i = 0; i < 5; i++) this.birds.push({ x: r() * 900, y: 22 + r() * 46, sp: 9 + r() * 7, p: r() * TAU });
    }
  }

  // ── 동굴 ──
  initCave(seed, r) {
    this.caveFar = this.makePillars(seed + 41, 380, 300, 4, 10, 22, '#1c1626', '#241b2e');
    this.caveMid = this.makePillars(seed + 42, 520, 380, 3, 18, 34, '#130f1c', '#1a1424');
    this.embers = [];
    for (let i = 0; i < 26; i++) this.embers.push({ x: r() * 600, y: r() * 400, vy: 9 + r() * 16, f: 0.7 + r() * 1.3, p: r() * TAU, c: ['#ffb03a', '#ff7a1a', '#ffd84a'][i % 3] });
  }
  // 돌기둥·종유석 실루엣 타일 (가로·세로로 이어 붙는다)
  makePillars(seed, W, H, n, wMin, wMax, col, light) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d'), r = mulberry32(seed), nz = makeNoise1D(seed + 1);
    for (let k = 0; k < n; k++) {
      const cx0 = (k + 0.2 + r() * 0.6) * (W / n), hw0 = wMin + r() * (wMax - wMin), ph = r() * TAU;
      for (let y = 0; y < H; y++) {
        const a = (y / H) * TAU;
        const hw = hw0 * (0.62 + 0.38 * Math.cos(a * 2 + ph)) + Math.sin(a * 5 + ph) * 1.5, cx = cx0 + Math.sin(a + ph) * 6;
        for (const ox of [-W, 0, W]) {
          g.fillStyle = col; g.fillRect(Math.round(cx - hw) + ox, y, Math.round(hw * 2), 1);
          g.fillStyle = light; g.fillRect(Math.round(cx - hw) + ox + 1, y, Math.max(1, Math.round(hw * 0.3)), 1);
        }
      }
      // 기둥 옆의 선반 바위와 종유석
      for (let b = 0; b < 3; b++) {
        const y0 = Math.floor(r() * H), dir = r() < 0.5 ? -1 : 1, len = 20 + r() * 40;
        for (let i = 0; i < len; i++) {
          const th = Math.max(1, Math.round((1 - i / len) * 7)), x = Math.round(cx0 + dir * (hw0 * 0.5 + i));
          for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) {
            g.fillStyle = col; g.fillRect(x + ox, y0 + oy, 1, th);
            if (i % 9 === 4) g.fillRect(x + ox, y0 + oy + th, 1, 3 + Math.floor(Math.abs(nz(x * 0.7)) * 9));
          }
        }
      }
    }
    return c;
  }

  // ── 빙하 ──
  initGlacier(seed, r) {
    this.layers = [
      [this.makeRidge(seed + 3, 800, 170, { base: 86, amp: 40, freq: 0.006, detail: 10, color: '#5a5c94', shade: '#4e5088', snow: '#b8b4d8', snowLine: 96 }), 0.06, 70, '#5a5c94'],
      [this.makeRidge(seed, 720, 160, { base: 66, amp: 44, freq: 0.01, detail: 14, color: '#454a82', shade: '#3a3e74', snow: '#d8dcf4', snowLine: 78 }), 0.11, 92, '#454a82'],
      [this.makeRidge(seed + 9, 640, 140, { base: 44, amp: 30, freq: 0.017, detail: 7, color: '#2e3464', shade: '#262b56', snow: '#eef4ff', snowLine: 50, light: '#c8d4f0' }), 0.28, 112, '#2e3464'],
    ];
    this.sun = this.makeSun(['rgba(210,226,255,0.08)', 'rgba(210,226,255,0.13)', 'rgba(220,234,255,0.22)'], '#e4ecff', '#ffffff', true);
    this.sunAt = [0.2, 22];
    this.stars = [];
    for (let i = 0; i < 70; i++) this.stars.push({ x: r() * 640, y: r() * 150 - 60, p: r() * TAU, b: r() });
    this.snow = [];
    for (let i = 0; i < 90; i++) this.snow.push({ x: r() * 700, y: r() * 400, vy: 16 + r() * 26, f: 0.5 + r() * 1.5, p: r() * TAU, k: 0.5 + r() * 0.8, w: i % 5 === 0 ? 2 : 1 });
  }

  // ── 노을 하늘 ──
  initSky(seed, r) {
    this.layers = [
      [this.makeCloudBank(seed + 3, 800, 90, 9, 17, '#f4b094', '#ffd8b0', '#e69c88'), 0.05, 160, '#f4b094'],
      [this.makeCloudBank(seed, 720, 90, 11, 20, '#dc8890', '#f8bca8', '#c87484'), 0.1, 186, '#dc8890'],
      [this.makeCloudBank(seed + 9, 640, 90, 12, 24, '#b6708e', '#e4a0a0', '#a05e84'), 0.2, 212, '#b6708e'],
    ];
    const pal = ['#a86c92', '#e8a4a0', '#ffe0c0'];
    for (let i = 0; i < 12; i++) this.clouds.push({ x: r() * 1400, y: 4 + r() * 110, spr: this.makeCloud(r, pal), speed: 3 + r() * 6 });
    this.sun = this.makeSun(['rgba(255,214,140,0.10)', 'rgba(255,214,140,0.16)', 'rgba(255,224,160,0.30)'], '#ffd880', '#fff2c0');
    this.sunAt = [0.3, 96];
    this.ships = [];
    for (let i = 0; i < 6; i++) {
      const far = i < 3;
      this.ships.push({ x: r() * 900, y: 30 + r() * 100, sp: (far ? 2 : 4) + r() * 3, f: far ? 0.04 : 0.09, spr: this.makeAirship(far ? 0.6 : 1, far ? '#8a4c7c' : '#5e3468', far ? '#9c5a86' : '#74407a', r), p: r() * TAU });
    }
  }
  // 구름 띠: 둥근 뭉게구름이 이어진 윗면 (가로로 이어 붙는다). 왼쪽 위가 밝고 오른쪽 아래가 어둡다
  makeCloudBank(seed, w, h, rMin, rMax, color, light, shade) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d'), r = mulberry32(seed + 77), puffs = [];
    for (let x = 0; x < w; x += rMin * (0.9 + r() * 0.9)) puffs.push([x, rMin + r() * (rMax - rMin), r() * 10]);
    const draw = (col, dx, dy, k) => { g.fillStyle = col; for (const [px, pr, py] of puffs) for (const ox of [-w, 0, w]) fillCircle(g, px + ox + dx, rMax + 4 + py + dy, pr * k); };
    g.fillStyle = color; g.fillRect(0, rMax + 6, w, h);
    draw(shade, 2, 3, 1); draw(color, 0, 0, 1); draw(light, -pr0(rMin), -pr0(rMin), 0.55);
    function pr0(v) { return v * 0.28; }
    return c;
  }

  // 멀리 떠 있는 비행선 실루엣
  makeAirship(sc, col, light, r) {
    const w = Math.round((44 + r() * 20) * sc), h = Math.round(22 * sc) + 6;
    const c = document.createElement('canvas');
    c.width = w + 8; c.height = h + 4;
    const g = c.getContext('2d'), cx = c.width / 2, ry = h * 0.36;
    g.fillStyle = col;
    for (let x = -w / 2; x <= w / 2; x++) { const t = x / (w / 2), hh = Math.sqrt(Math.max(0, 1 - t * t)) * ry; g.fillRect(Math.round(cx + x), Math.round(ry + 1 - hh), 1, Math.max(1, Math.round(hh * 2))); }
    g.fillRect(Math.round(cx - w / 2 - 3), Math.round(ry - 3 * sc), 5, Math.max(2, Math.round(7 * sc)));        // 꼬리 날개
    g.fillRect(Math.round(cx - w * 0.18), Math.round(ry * 2 + 1), Math.round(w * 0.36), Math.max(2, Math.round(4 * sc)));   // 곤돌라
    g.fillRect(Math.round(cx - w * 0.12), Math.round(ry * 2 - 1), 1, 3); g.fillRect(Math.round(cx + w * 0.12), Math.round(ry * 2 - 1), 1, 3);
    g.fillStyle = light;
    for (let x = -w / 2 + 3; x <= w / 2 - 6; x++) { const t = x / (w / 2), hh = Math.sqrt(Math.max(0, 1 - t * t)) * ry; g.fillRect(Math.round(cx + x), Math.round(ry + 2 - hh), 1, Math.max(1, Math.round(hh * 0.45))); }
    return c;
  }

  makeSun(halo = ['rgba(255,246,200,0.10)', 'rgba(255,246,200,0.16)', 'rgba(255,248,214,0.30)'], rim = '#fff8d8', core = '#ffffff', moon = false) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    [30, 23, 17].forEach((rr, i) => { g.fillStyle = halo[i]; fillCircle(g, 32, 32, rr); });
    g.fillStyle = rim; fillCircle(g, 32, 32, 11);
    g.fillStyle = core; fillCircle(g, 31, 31, 8);
    if (moon) { g.fillStyle = '#c4cee8'; fillCircle(g, 35, 29, 2); fillCircle(g, 28, 35, 1.5); fillCircle(g, 30, 27, 1); }
    return c;
  }

  makeRidge(seed, w, h, o) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const n1 = makeNoise1D(seed + 21), n2 = makeNoise1D(seed + 22);
    const hf = (x) => o.base + n1(x * o.freq) * o.amp + n2(x * o.freq * 4) * o.detail;
    for (let x = 0; x < w; x++) {
      const t = x / w;
      const hh = Math.round(hf(x) * (1 - t) + hf(x - w) * t + o.amp * 0.6);
      const top = h - hh;
      g.fillStyle = o.color; g.fillRect(x, top, 1, hh);
      // 오른쪽이 내려가는 면은 그늘
      const hn = hf(x + 1) * (1 - t) + hf(x + 1 - w) * t;
      const down = hn < hf(x) * (1 - t) + hf(x - w) * t;
      if (down) { g.fillStyle = o.shade; g.fillRect(x, top + 2, 1, Math.min(hh - 2, 9 + Math.floor(hash2(x, 5, seed) * 7))); }   // 그늘은 능선 가까이만
      else if (o.light) { g.fillStyle = o.light; g.fillRect(x, top, 1, 2); }
      if (o.snow && hh > o.snowLine) { g.fillStyle = o.snow; g.fillRect(x, top, 1, Math.min(5, hh - o.snowLine + 1) + (x % 3 === 0 ? 1 : 0)); }
      if (o.trees && (x % 7 === 0) && hash2(x, 1, seed) < 0.45) {
        g.fillStyle = o.trees;
        g.fillRect(x - 1, top - 3, 3, 4); g.fillRect(x, top - 5, 1, 2);
      }
    }
    return c;
  }

  // 멀리 선 나무 줄기 타일 (가로·세로 모두 이어 붙는다)
  makeTrunks(seed, W, H, n, wMin, wMax, col) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d'), r = mulberry32(seed);
    const wrap = (fn) => { for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) fn(ox, oy); };
    for (let k = 0; k < n; k++) {
      const cx0 = (k + 0.2 + r() * 0.6) * (W / n), hw0 = wMin + r() * (wMax - wMin), ph = r() * TAU, ph2 = r() * TAU;
      const cxAt = (y) => cx0 + Math.sin((y / H) * TAU + ph) * 4;
      const hwAt = (y) => hw0 + Math.sin((y / H) * TAU * 2 + ph2) * 1.3;
      const nb = 3 + Math.floor(r() * 3);
      for (let b = 0; b < nb; b++) {
        const y0 = r() * H, dir = r() < 0.5 ? -1 : 1, len = 26 + r() * 46 + hw0, rise = 6 + r() * 16, th0 = Math.max(2, hw0 * 0.32), R = 7 + r() * 6 + hw0 * 0.25;
        wrap((ox, oy) => {
          const bx = cxAt(y0) + dir * (hwAt(y0) - 2) + ox, by = y0 + oy;
          g.fillStyle = col.dark;
          for (let i = 0; i <= len; i++) {
            const t = i / len;
            g.fillRect(Math.round(bx + dir * i), Math.round(by - rise * t * t), 1, Math.max(1, Math.round(lerp(th0, 1, t))));
          }
          const ex = bx + dir * len, ey = by - rise;
          g.fillStyle = col.leafD; fillCircle(g, ex, ey + 1, R); fillCircle(g, ex - dir * R, ey + 3, R * 0.75); fillCircle(g, ex + dir * R * 0.7, ey + 2, R * 0.6);
          g.fillStyle = col.leaf; fillCircle(g, ex - 1, ey - 1, R - 2); fillCircle(g, ex - dir * R - 1, ey + 1, R * 0.75 - 2); fillCircle(g, ex + dir * R * 0.7 - 1, ey, R * 0.6 - 2);
          g.fillStyle = col.leafL; fillCircle(g, ex - 2, ey - 3, R * 0.45); fillCircle(g, ex - dir * R - 2, ey - 1, R * 0.3);
        });
      }
      for (let y = 0; y < H; y++) {
        const cx = cxAt(y), hw = hwAt(y), x0 = Math.round(cx - hw), wd = Math.round(hw * 2);
        const lw = Math.max(1, Math.round(wd * 0.2)), dw = Math.max(2, Math.round(wd * 0.32));
        for (const ox of [-W, 0, W]) {
          g.fillStyle = col.trunk; g.fillRect(x0 + ox, y, wd, 1);
          g.fillStyle = col.light; g.fillRect(x0 + ox + 1, y, lw, 1);
          g.fillStyle = col.dark; g.fillRect(x0 + ox + wd - dw, y, dw, 1);
        }
      }
      // 껍질 결
      g.fillStyle = col.dark;
      for (let i = 0; i < hw0 * 5; i++) {
        const y = Math.floor(r() * H), x = Math.round(cxAt(y) + (r() - 0.6) * hw0 * 1.2), l = 3 + Math.floor(r() * 7);
        for (const oy of [-H, 0, H]) g.fillRect(x, y + oy, 1, l);
      }
    }
    return c;
  }

  makeCloud(r, pal = ['#b4cdea', '#dfeaf8', '#ffffff']) {
    // 가운데가 높고 양끝이 낮은 뭉게구름: 겹치는 원 + 평평한 바닥
    const w = 30 + Math.floor(r() * 28), h = 22;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const n = 4 + Math.floor(r() * 3), blobs = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      blobs.push([6 + t * (w - 12) + (r() - 0.5) * 3, 3.5 + Math.sin(t * Math.PI) * 4 + r() * 1.5]);
    }
    g.fillStyle = pal[0];
    for (const [bx, br] of blobs) fillCircle(g, bx, h - 3 - br, br);
    g.fillRect(4, h - 6, w - 8, 4);
    g.fillStyle = pal[1];
    for (const [bx, br] of blobs) fillCircle(g, bx - 0.5, h - 4 - br, br - 0.4);
    g.fillRect(5, h - 7, w - 11, 3);
    g.fillStyle = pal[2];
    for (const [bx, br] of blobs) fillCircle(g, bx - 1, h - 5.5 - br, br - 1.4);
    return c;
  }

  render(ctx, cam, vw, vh, t, wind = 0) {
    if (!this.skyPat) this.skyPat = ctx.createPattern(this.sky, 'repeat');
    ctx.fillStyle = this.skyPat;
    ctx.save();
    const skyOff = Math.round(clamp(-cam.y * 0.25, -200, 0));
    ctx.translate(0, skyOff);
    ctx.fillRect(0, -skyOff, vw, vh);
    ctx.restore();

    if (this.theme === 'cave') return this.renderCave(ctx, cam, vw, vh, t);
    if (this.stars) {
      for (const s of this.stars) {
        const a = 0.35 + 0.65 * Math.abs(Math.sin(t * (0.6 + s.b) + s.p));
        ctx.fillStyle = `rgba(232,238,255,${(a * (0.4 + s.b * 0.6)).toFixed(2)})`;
        ctx.fillRect(Math.round((s.x - cam.x * 0.01 + 6400) % (vw + 40)) - 20, Math.round(s.y - cam.y * 0.03 + 40), 1, 1);
      }
      // 오로라: 물결치는 세로 빛줄기 띠
      for (let x = 0; x < vw; x += 2) {
        const wx = x + cam.x * 0.03;
        const y0 = 16 + Math.sin(wx * 0.021 + t * 0.25) * 12 + Math.sin(wx * 0.057 - t * 0.4) * 5 - cam.y * 0.04;
        const hgt = 16 + Math.sin(wx * 0.09 + t * 0.9) * 7 + Math.sin(wx * 0.31 + t * 1.7) * 3;
        const a = 0.2 + 0.14 * Math.sin(wx * 0.013 + t * 0.6);
        ctx.fillStyle = `rgba(110,240,170,${Math.max(0, a).toFixed(3)})`; ctx.fillRect(x, Math.round(y0), 2, Math.round(hgt * 0.5));
        ctx.fillStyle = `rgba(90,170,240,${Math.max(0, a * 0.6).toFixed(3)})`; ctx.fillRect(x, Math.round(y0 + hgt * 0.5), 2, Math.round(hgt * 0.5));
      }
    }
    if (this.sun) ctx.drawImage(this.sun, Math.round(vw * this.sunAt[0] - cam.x * 0.012), Math.round(this.sunAt[1] - clamp(cam.y, -300, 300) * 0.05));
    if (this.ships) {
      for (const s of this.ships) {
        const span = vw + 160, x = ((s.x - cam.x * s.f - t * s.sp) % span + span) % span - 80;
        ctx.drawImage(s.spr, Math.round(x), Math.round(s.y - cam.y * s.f * 1.4 + Math.sin(t * 0.5 + s.p) * 2));
      }
      // 먼 번개: 가끔 구름 띠가 번쩍인다
      const lt = (t * 0.23) % 1, cyc = Math.floor(t * 0.23);
      if (lt < 0.035 && hash2(cyc, 3, 11) < 0.6) { ctx.fillStyle = 'rgba(255,240,220,0.16)'; ctx.fillRect(0, Math.round(vh * 0.45), vw, vh); }
    }
    for (const cl of this.clouds) {
      const span = vw + 200;
      let x = ((cl.x - cam.x * 0.06 + t * cl.speed) % span + span) % span - 80;
      const y = Math.round(cl.y - cam.y * 0.12);
      if (y > -30 && y < vh) ctx.drawImage(cl.spr, Math.round(x), y);
    }
    if (this.birds) {
      ctx.fillStyle = '#3a4a6a';
      for (const b of this.birds) {
        const span = vw + 120, x = Math.round(((b.x + t * b.sp - cam.x * 0.08) % span + span) % span - 60);
        const y = Math.round(b.y - cam.y * 0.1 + Math.sin(t * 0.7 + b.p) * 3), up = Math.sin(t * 7 + b.p) > 0;
        ctx.fillRect(x - 2, y + (up ? -1 : 1), 1, 1); ctx.fillRect(x - 1, y, 1, 1); ctx.fillRect(x, y + (up ? 0 : -1), 1, 1); ctx.fillRect(x + 1, y, 1, 1); ctx.fillRect(x + 2, y + (up ? -1 : 1), 1, 1);
      }
    }
    for (const [img, f, baseY, fill] of this.layers) this.drawLayer(ctx, img, cam, vw, vh, f, baseY, fill);
    if (this.snow) {
      // 눈: 바람이 셀수록 옆으로 눕는다
      const slant = clamp(wind / 95, -1, 1);
      ctx.fillStyle = '#ffffff';
      for (const m of this.snow) {
        const sx = (((m.x - cam.x * 0.4 * m.k + Math.sin(t * m.f + m.p) * 6 + t * slant * 150 * m.k) % (vw + 40)) + vw + 40) % (vw + 40) - 20;
        const sy = (((m.y - cam.y * 0.4 * m.k + t * m.vy) % (vh + 40)) + vh + 40) % (vh + 40) - 20;
        ctx.globalAlpha = 0.5 + m.k * 0.4;
        ctx.fillRect(Math.round(sx), Math.round(sy), Math.abs(slant) > 0.5 ? m.w + 2 : m.w, m.w);
      }
      ctx.globalAlpha = 1;
    }

    if (this.treesFar) {
      // 꼭대기 근처에서는 숲 위로 올라온 것처럼 서서히 사라진다
      const fade = clamp((cam.y + 1500) / 380, 0, 1);
      if (fade > 0.02) {
        this.drawTile(ctx, this.treesFar, cam, vw, vh, 0.1, 0.72 * fade);
        this.drawTile(ctx, this.treesMid, cam, vw, vh, 0.26, 0.92 * fade);
        // 비스듬한 빛줄기
        ctx.save();
        ctx.transform(1, 0, -0.55, 1, 0, 0);
        ctx.fillStyle = '#fff6c8';
        for (let i = 0; i < 4; i++) {
          const x = (((i * 173 + 40 - cam.x * 0.18) % (vw + 260)) + vw + 260) % (vw + 260) - 60;
          ctx.globalAlpha = (0.05 + 0.025 * Math.sin(t * 0.5 + i * 1.7)) * fade;
          ctx.fillRect(Math.round(x + vh * 0.3), 0, 16 + (i % 2) * 14, vh);
        }
        ctx.restore();
        ctx.globalAlpha = 1;
      }
      // 흩날리는 잎
      for (const m of this.motes) {
        const sx = (((m.x - cam.x * 0.5 + Math.sin(t * m.f + m.p) * 9) % (vw + 40)) + vw + 40) % (vw + 40) - 20;
        const sy = (((m.y - cam.y * 0.5 + t * m.vy) % (vh + 40)) + vh + 40) % (vh + 40) - 20;
        ctx.fillStyle = m.c;
        ctx.fillRect(Math.round(sx), Math.round(sy), m.w, 1);
      }
    }
  }

  renderCave(ctx, cam, vw, vh, t) {
    this.drawTile(ctx, this.caveFar, cam, vw, vh, 0.08, 1);
    // 아래에서 올라오는 용암빛 (깊이 내려갈수록 강해진다)
    const k = clamp((cam.y + 60) / 260, 0, 1);
    for (let i = 0; i < 8; i++) { ctx.fillStyle = `rgba(255,96,30,${(k * (0.03 + i * 0.022)).toFixed(3)})`; ctx.fillRect(0, Math.round(vh * (0.2 + i * 0.1)), vw, Math.ceil(vh * 0.1) + 1); }
    this.drawTile(ctx, this.caveMid, cam, vw, vh, 0.2, 1);
    for (const m of this.embers) {
      const sx = (((m.x - cam.x * 0.45 + Math.sin(t * m.f + m.p) * 8) % (vw + 40)) + vw + 40) % (vw + 40) - 20;
      const sy = (((m.y - cam.y * 0.45 - t * m.vy) % (vh + 40)) + vh + 40) % (vh + 40) - 20;
      ctx.fillStyle = m.c; ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 3 + m.p);
      ctx.fillRect(Math.round(sx), Math.round(sy), 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  drawLayer(ctx, img, cam, vw, vh, f, baseY, fill) {
    const y = Math.round(baseY - cam.y * f * 1.6);
    if (y >= vh) return;
    const w = img.width;
    let x = -Math.round(((cam.x * f) % w + w) % w);
    for (; x < vw; x += w) ctx.drawImage(img, x, y);
    const bottom = y + img.height;
    if (bottom < vh) { ctx.fillStyle = fill; ctx.fillRect(0, bottom, vw, vh - bottom); }
  }

  // 가로·세로로 반복되는 타일 레이어
  drawTile(ctx, img, cam, vw, vh, f, alpha) {
    const w = img.width, h = img.height;
    const ox = Math.round(((cam.x * f) % w + w) % w), oy = Math.round(((cam.y * f) % h + h) % h);
    ctx.globalAlpha = alpha;
    for (let y = -oy; y < vh; y += h) for (let x = -ox; x < vw; x += w) ctx.drawImage(img, x, y);
    ctx.globalAlpha = 1;
  }
}
