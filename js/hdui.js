'use strict';
// ─────────────────────────────────────────────────────────────
//  고해상도 HUD · 화면 표시 ('깔끔한 2D' / '3D' 모드)
//   기기 해상도의 2D 캔버스(#hd)에 벡터와 글꼴로 그린다. 좌표 단위는 게임 픽셀 그대로
//   (배치는 도트 HUD 와 같다 → 조작감 · 정보 위치가 모드마다 달라지지 않는다)
// ─────────────────────────────────────────────────────────────
const HDUI = {
  ctx: null, cv: null, icons: null,
  F: "system-ui,'Segoe UI','Malgun Gothic',sans-serif",

  init(g) {
    this.cv = g.ui.hd; this.ctx = this.cv.getContext('2d');
    this.makeIcons();
  },

  // 무기 아이콘: 3D 모델을 작은 그림판에 한 번 그려 두고 쓴다
  makeIcons() {
    const gl = GLX.gl, N = 128, f = GLX.fbo(N, N, false), px = new Uint8Array(N * N * 4);
    const shot = (mesh, cx, cy, half, rx = 0.25, ry = -0.5, rz = 0.3) => {
      GLX.target(f);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      const ax = (cx * Math.cos(rz) - cy * Math.sin(rz)) * Math.cos(ry), ay = cx * Math.sin(rz) + cy * Math.cos(rz);
      GLX.beginMeshes({ vp: M4.ortho(ax - half, ax + half, ay - half, ay + half, -80, 80), light: [-0.35, 0.75, 0.56], amb: [0.64, 0.64, 0.7], sun: [0.62, 0.58, 0.52], toon: 1, eye: [0, 0, 100] });
      GLX.drawMesh(mesh, M4.trs(0, 0, 0, rx, ry, rz), { outline: half * 0.06 });
      gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const c = document.createElement('canvas');
      c.width = c.height = N;
      const g2 = c.getContext('2d'), im = g2.createImageData(N, N);
      for (let y = 0; y < N; y++) im.data.set(px.subarray((N - 1 - y) * N * 4, (N - y) * N * 4), y * N * 4);
      g2.putImageData(im, 0, 0);
      return c;
    };
    const H = Models.held;
    this.icons = {
      pistol: shot(H.w_pistol, 1.8, -0.2, 3.7), rifle: shot(H.w_rifle, 3, 0, 7.6), mg: shot(H.w_mg, 3.6, -0.2, 8.6), sniper: shot(H.w_sniper, 4, 0.2, 9),
      grenade: shot(H.grenade, 0, 0.9, 3.5, 0.2, -0.4, 0), bazooka: shot(H.w_bazooka, 1.6, 0, 7.6), mlrs: shot(H.w_mlrs, 2.2, 0.2, 5.8), homing: shot(H.w_homing, 1.7, 0, 7.8),
      dynamite: shot(H.dynamite, 0, 3.8, 4.8, 0.2, -0.4, -0.25), mega: shot(H.w_mega, 1.7, 0, 8.6), radio: shot(H.radio, 0, 5.6, 7, 0.15, -0.5, 0),
      head: shot(Models.worm.player.head, 0.3, 0.5, 4.9, 0.1, -0.55, 0),
    };
    GLX.target(null);
    gl.deleteFramebuffer(f.fb); gl.deleteRenderbuffer(f.rb); gl.deleteTexture(f.tex.t);
  },

  text(str, x, y, size, color, align = 'left', stroke = true, weight = 700) {
    const c = this.ctx;
    c.font = `${weight} ${size}px ${this.F}`; c.textAlign = align; c.textBaseline = 'middle';
    if (stroke) { c.lineJoin = 'round'; c.lineWidth = size * 0.3; c.strokeStyle = 'rgba(20,12,32,0.9)'; c.strokeText(str, x, y); }
    c.fillStyle = color; c.fillText(str, x, y);
  },
  rr(x, y, w, h, r) {
    const c = this.ctx;
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r);
    c.closePath();
  },
  panel(x, y, w, h) {
    const c = this.ctx;
    this.rr(x, y, w, h, 2.5);
    c.fillStyle = 'rgba(20,16,38,0.74)'; c.fill();
    c.lineWidth = 0.5; c.strokeStyle = 'rgba(190,180,240,0.28)'; c.stroke();
  },
  bar(x, y, w, h, f, color, back = 'rgba(12,10,24,0.85)') {
    const c = this.ctx;
    this.rr(x, y, w, h, h / 2); c.fillStyle = back; c.fill();
    if (f > 0.001) {
      c.save(); this.rr(x, y, w, h, h / 2); c.clip();
      c.fillStyle = color; c.fillRect(x, y, w * f, h);
      c.fillStyle = 'rgba(255,255,255,0.3)'; c.fillRect(x, y, w * f, h * 0.35);
      c.restore();
    }
  },
  dot(x, y, r, color) { const c = this.ctx; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = color; c.fill(); },
  seg(x0, y0, x1, y1, w, color, dash) {
    const c = this.ctx;
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1);
    c.lineWidth = w; c.strokeStyle = color; c.lineCap = 'round';
    c.setLineDash(dash || []); c.stroke(); c.setLineDash([]);
  },

  render(g) {
    if (!this.ctx) this.init(g);
    const cv = this.cv, c = this.ctx, s = g.pxScale || 1, vw = g.viewW, vh = g.viewH, t = g.time;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    c.setTransform(s, 0, 0, s, 0, 0);
    c.globalAlpha = 1;
    const cam = Render3D.cam || g.cam, p = g.player;

    // 폭발 섬광 · 화면 모서리 어둡게
    if (g.fx.flash > 0.01) { c.fillStyle = `rgba(255,244,214,${g.fx.flash.toFixed(3)})`; c.fillRect(0, 0, vw, vh); }
    let vg = c.createRadialGradient(vw / 2, vh / 2, vh * 0.55, vw / 2, vh / 2, Math.hypot(vw, vh) * 0.56);
    vg.addColorStop(0, 'rgba(10,8,24,0)'); vg.addColorStop(1, 'rgba(10,8,24,0.3)');
    c.fillStyle = vg; c.fillRect(0, 0, vw, vh);

    this.world(g, cam);

    // 피격 · 체력 경고 (가장자리가 붉게)
    let a = g.hitFlash * 0.6;
    if (g.state === 'play' && !p.dead && p.hp <= 25) a = Math.max(a, 0.14 + 0.08 * Math.sin(t * 6));
    if (a > 0.01) {
      vg = c.createRadialGradient(vw / 2, vh / 2, vh * 0.42, vw / 2, vh / 2, Math.hypot(vw, vh) * 0.56);
      vg.addColorStop(0, 'rgba(255,40,30,0)'); vg.addColorStop(1, `rgba(255,40,30,${Math.min(1, a * 1.5).toFixed(3)})`);
      c.fillStyle = vg; c.fillRect(0, 0, vw, vh);
    }
    if (p.targeting) { c.fillStyle = 'rgba(120,20,20,0.12)'; c.fillRect(0, 0, vw, vh); }
    if (g.state !== 'menu' && g.state !== 'map') {
      this.hud(g);
      if (g.state === 'play') this.crosshair(g);
    }
  },

  // ── 월드에 붙는 표시 ──────────────────────────────────────
  world(g, cam) {
    const c = this.ctx, t = g.time, p = g.player, vw = g.viewW, vh = g.viewH;
    const X = (x) => x - cam.x, Y = (y) => y - cam.y;

    // 탈출 지점
    const gl = g.level.goal, gx = X((gl.x0 + gl.x1) / 2), gy = Y(gl.y);
    if (gx > -80 && gx < vw + 80) {
      const lift = gl.kind === 'lift';
      if (g.bossAlive()) { if (Math.floor(t * 2) % 2) this.text('LOCKED', gx, gy - (lift ? 9 : 15), 6.5, '#ff5a4a', 'center'); }
      else this.text('EXIT', gx, gy - (lift ? 33 : 15) + Math.sin(t * 4), 7, '#ffd23a', 'center');
    }
    // 신관 숫자
    for (const q of g.projs) {
      if (!q.def.fuse || q.type === 'cluster') continue;
      const n = Math.ceil(q.fuse);
      this.text(String(n), X(q.x), Y(q.y) - (q.def.fuseFx ? 13 : 8), 6.5, n <= 1 ? '#ff6a5a' : '#ffffff', 'center');
    }
    // 공습 표적
    for (const s of g.supports) {
      if (s.cargo || s.di >= s.drops.length || !(Math.floor(s.t * 6) % 2)) continue;
      const mx = X(s.tx), my = Y(s.markerY) - 2;
      this.seg(mx - 3.5, my - 3.5, mx + 3.5, my + 3.5, 1.1, '#ff3a3a'); this.seg(mx - 3.5, my + 3.5, mx + 3.5, my - 3.5, 1.1, '#ff3a3a');
      if (s.hostile) {
        const hw = (s.drops.length - 1) * 8.5 + 14;
        this.seg(mx - hw, my - 60, mx - hw, my, 0.8, '#ff3a3a', [2, 2.5]); this.seg(mx + hw, my - 60, mx + hw, my, 0.8, '#ff3a3a', [2, 2.5]);
        this.text('AIR RAID', mx, my - 68, 6.5, '#ff5a4a', 'center');
      }
    }
    // 적: 체력 · 이름 · 발견 표시 · 조준선
    for (const e of g.enemies) {
      if (e.dead) continue;
      const ex = e._rx === undefined ? e.x : e._rx, ey = e._ry === undefined ? e.y : e._ry;
      const sx = X(ex), sy = Y(ey);
      if (sx < -60 || sx > vw + 60 || sy < -40 || sy > vh + 60) continue;
      const boss = e.t.boss, f = clamp(e.hp / e.maxHp, 0, 1), w = boss ? 18 : 14, up = boss ? 2 : 0;
      this.bar(sx - w / 2, sy - e.hh - 8 - up, w, 2.6, f, f > 0.5 ? (boss ? (e.enraged ? '#ff3a6a' : '#ff6a4a') : '#c8a0ff') : f > 0.25 ? '#ffb43a' : '#ff4a3a');
      this.text(e.name, sx, sy - e.hh - 13 - up, boss ? 5.6 : 5, boss ? '#ffa890' : '#e0d4ff', 'center');
      if (e.bubble > 0) {
        const by = sy - e.hh - 23 - up - Math.sin((1.2 - e.bubble) * 12) * 1.5;
        this.dot(sx, by, 4.2, '#1a1020'); this.dot(sx, by, 3.5, '#ffffff');
        this.text('!', sx, by + 0.3, 6.4, '#e83a3a', 'center', false, 900);
      }
      const cx = X(e.cx), cy = Y(e.cy);
      if (e.state === 'aim' && e.kind === 'sniper') {
        const ca = Math.cos(e.aimA), sa = Math.sin(e.aimA), R = e.t.range * 1.25;
        const hit = g.terrain.raycast(e.cx + ca * 8, e.cy + sa * 8, e.cx + ca * R, e.cy + sa * R);
        const locked = e.aimT <= e.t.aim * (1 - e.t.lock);
        c.globalAlpha = locked ? (Math.floor(t * 20) % 2 ? 1 : 0.45) : 0.75;
        this.seg(cx + ca * 8, cy + sa * 8, X(hit.fx), Y(hit.fy), 1.5, 'rgba(60,10,24,0.5)');
        this.seg(cx + ca * 8, cy + sa * 8, X(hit.fx), Y(hit.fy), 0.7, locked ? '#ffd0c8' : '#ff2a3a');
        c.globalAlpha = 1;
        this.dot(X(hit.fx), Y(hit.fy), 1.6, '#ff2a3a');
      } else if (e.state === 'aim') {
        const k = 1 - e.aimT / e.t.aim, len = 12 + k * 30, ca = Math.cos(e.aimA), sa = Math.sin(e.aimA);
        this.seg(cx + ca * 8, cy + sa * 8, cx + ca * len, cy + sa * len, 0.9, Math.floor(t * 16) % 2 ? '#ff3a3a' : '#ffb0a0', [0.1, 2.8]);
      }
    }
    this.aim(g, cam);
    // 데미지 숫자 등
    for (const q of g.fx.texts) {
      const k = q.t / q.max;
      c.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      this.text(q.str, X(q.x), Y(q.y) - k * 16, 6.8, q.color, 'center', true, 800);
    }
    c.globalAlpha = 1;
  },

  aim(g, cam) {
    const p = g.player, c = this.ctx, t = g.time;
    if (p.dead || p.targeting) return;
    const cx = p.cx - cam.x, cy = p.cy - cam.y, ca = Math.cos(p.aim), sa = Math.sin(p.aim), w = p.weaponDef, T = g.terrain;
    if (w.laser && p.ammo[w.id] > 0) {
      const hit = T.raycast(p.cx + ca * 8, p.cy + sa * 8, p.cx + ca * w.range, p.cy + sa * w.range);
      c.globalAlpha = p.cool[w.id] <= 0 ? 0.6 : 0.22;
      this.seg(cx + ca * 8, cy + sa * 8, hit.fx - cam.x, hit.fy - cam.y, 0.6, '#ff3a3a', [2, 2]);
      c.globalAlpha = 1;
      if (hit.hit) this.dot(hit.fx - cam.x, hit.fy - cam.y, 1.2, '#ff5a4a');
    } else {
      for (let i = 14; i <= 30; i += 4) this.dot(cx + ca * i, cy + sa * i, 0.62, 'rgba(255,255,255,0.6)');
    }
    if (p.lock && !p.lock.dead) {
      const lx = p.lock.cx - cam.x, ly = p.lock.cy - cam.y, r = 9, col = Math.floor(t * 10) % 2 ? '#ff3a3a' : '#ffffff';
      c.lineWidth = 0.9; c.strokeStyle = col; c.lineCap = 'round'; c.lineJoin = 'round';
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        c.beginPath(); c.moveTo(lx + sx * r, ly + sy * (r - 3.5)); c.lineTo(lx + sx * r, ly + sy * r); c.lineTo(lx + sx * (r - 3.5), ly + sy * r); c.stroke();
      }
      this.text('LOCK', lx, ly - r - 4.5, 5.6, '#ff5a4a', 'center');
    }
    if (p.ropeCool <= 0 && (!p.rope || p.rope.state === 'attached')) {
      const R = CFG.ROPE_MAX, hit = T.raycast(p.cx, p.cy, p.cx + ca * R, p.cy + sa * R, true);
      if (hit.hit && hit.x >= 0 && hit.x < T.w && hit.fy < p.cy - 6) {
        const hx = hit.fx - cam.x, hy = hit.fy - cam.y;
        this.dot(hx, hy, 2.3, 'rgba(20,10,30,0.7)'); this.dot(hx, hy, 1.6, '#ffe9a8'); this.dot(hx, hy, 0.6, '#6a4a1a');
      }
    }
    if (p.charging && w.proj) {
      const d = PROJ[w.proj], dt = 1 / 60, spd = lerp(w.speed[0], w.speed[1], Math.max(0.1, p.power));
      let x = p.cx + ca * 8, y = p.cy + sa * 8, vx = ca * spd, vy = sa * spd;
      const ox = x, oy = y;
      for (let i = 1; i <= 54; i++) {
        vy += CFG.GRAVITY * d.grav * dt; vx += g.wind * d.wind * dt;
        x += vx * dt; y += vy * dt;
        if (d.impact ? T.shotHits(x, y, ox, oy) : T.blocks(x, y)) break;
        if (i % 3 === 0) this.dot(x - cam.x, y - cam.y, 0.7, `rgba(255,255,255,${(0.9 * (1 - i / 75)).toFixed(2)})`);
      }
    }
    if (p.charging) {      // 차지 파워: 쏘는 방향으로 넓어지는 쐐기
      const L = 10 + p.power * 32, nx = -sa, ny = ca, w1 = 0.6 + p.power * 3.2;
      const gr = c.createLinearGradient(cx + ca * 10, cy + sa * 10, cx + ca * 42, cy + sa * 42);
      gr.addColorStop(0, '#ffe14a'); gr.addColorStop(0.55, '#ff9a2a'); gr.addColorStop(1, '#ff3a2a');
      c.beginPath();
      c.moveTo(cx + ca * 10 + nx * 0.5, cy + sa * 10 + ny * 0.5); c.lineTo(cx + ca * L + nx * w1, cy + sa * L + ny * w1);
      c.lineTo(cx + ca * L - nx * w1, cy + sa * L - ny * w1); c.lineTo(cx + ca * 10 - nx * 0.5, cy + sa * 10 - ny * 0.5);
      c.closePath();
      c.fillStyle = gr; c.fill();
      c.lineWidth = 0.5; c.strokeStyle = 'rgba(40,16,20,0.8)'; c.lineJoin = 'round'; c.stroke();
    }
  },

  // ── HUD ───────────────────────────────────────────────────
  hud(g) {
    const c = this.ctx, vw = g.viewW, vh = g.viewH, p = g.player, t = g.time, I = this.icons;
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';

    // 체력 · 목숨
    this.panel(3, 3, 92, 24);
    c.fillStyle = '#ff5a6a';
    c.beginPath(); c.moveTo(9.5, 13); c.bezierCurveTo(4, 9.5, 6, 5, 9.5, 7.6); c.bezierCurveTo(13, 5, 15, 9.5, 9.5, 13); c.fill();
    const f = clamp(p.hp / p.maxHp, 0, 1);
    this.bar(16, 6.5, 52, 6, f, f > 0.5 ? '#6ee06a' : f > 0.25 ? '#ffc43a' : '#ff4a3a');
    c.fillStyle = 'rgba(12,10,24,0.5)'; for (const q of [13, 26, 39]) c.fillRect(16 + q - 0.25, 7, 0.5, 5);
    this.text(String(Math.ceil(p.hp)), 71, 9.7, 6.4, '#ffffff');
    for (let i = 0; i < p.lives; i++) c.drawImage(I.head, 5.5 + i * 10, 14.6, 10, 10);
    if (p.overcharge > 0) {
      this.panel(3, 28.5, 92, 8);
      this.bar(6, 31, 86, 3, p.overcharge / g.perk.oc, Math.floor(t * 8) % 2 ? '#e07aff' : '#c050f0', '#3a1a4a');
    }

    // 진행도
    const bw = Math.min(170, vw - 220), bx = Math.round((vw - bw) / 2), by = 6;
    this.panel(bx - 17, 3, bw + 21, 11);
    this.seg(bx, by + 3.5, bx + bw, by + 3.5, 1, '#4a4a5e');
    const L = g.level, X = (wx, wy) => bx + L.prog(wx, wy) * bw;
    for (const q of g.checkpoints) this.seg(X(q.x, q.y), by + 1, X(q.x, q.y), by + 6, 0.9, q.active ? '#6ee06a' : '#8a8aa0');
    for (const e of g.enemies) if (!e.dead) this.dot(X(e.x, e.y), by + 3.5, e.t.boss ? 1.5 : 0.9, e.t.boss ? '#ff6a4a' : '#b9a6ee');
    c.fillStyle = '#ffd23a'; c.fillRect(bx + bw - 1, by, 2, 7);
    this.dot(X(p.x, p.y), by + 3.5, 2.2, '#f7a1b5'); this.dot(X(p.x, p.y), by + 3.5, 1, '#ffffff');
    this.text(`S${g.stageIdx + 1}`, bx - 14.5, by + 3.7, 6, '#ffd23a');

    // 바람 · 처치 수
    this.panel(vw - 71, 3, 68, 31);
    const gusty = g.gustState === 'warn' || g.gustOn;
    if (gusty && Math.floor(t * 5) % 2) this.text('GUST', vw - 67, 8.6, 5.4, '#ff9a4a');
    else this.text('WIND', vw - 67, 8.6, 5.4, L.noWind ? '#5a6480' : '#a8c8ff');
    const wk = clamp(g.wind / CFG.WIND_MAX, -1, 1), cxw = vw - 30, len = Math.abs(wk) * 18;
    this.rr(cxw - 18.5, 7, 37, 3.2, 1.6); c.fillStyle = '#2a2a3e'; c.fill();
    c.fillStyle = Math.abs(wk) > 0.6 ? '#ff8a4a' : '#7ac8ff';
    if (wk >= 0) c.fillRect(cxw, 7, len, 3.2); else c.fillRect(cxw - len, 7, len, 3.2);
    if (len > 2) {      // 화살촉
      const tip = cxw + Math.sign(wk) * (len + 2.4), sgn = Math.sign(wk);
      c.beginPath(); c.moveTo(tip, 8.6); c.lineTo(tip - sgn * 3, 6); c.lineTo(tip - sgn * 3, 11.2); c.closePath(); c.fill();
    }
    c.fillStyle = '#ffffff'; c.fillRect(cxw - 0.35, 6, 0.7, 5.2);
    this.text(`KILL ${g.stats.kills}/${g.stats.total}`, vw - 67, 18.2, 5.6, '#ffe46a');
    this.text('$' + g.stats.money, vw - 67, 27.2, 5.6, '#8af07a');
    this.text(g.diff.tag, vw - 7, 27.2, 5.2, g.diff.col, 'right');

    // 무기 슬롯
    const r = HUD.slotsRect(vw, vh);
    this.bossBar(g, vw, r.y - 9);
    this.panel(r.x - 3, r.y - 3, r.w + 10, SLOT + 6);
    WEAPONS.forEach((w, i) => {
      const sx = r.x + i * (SLOT + SLOT_GAP), sy = r.y;
      const sel = i === p.weapon, ammo = p.ammo[w.id], empty = ammo <= 0;
      this.rr(sx, sy, SLOT, SLOT, 2.4); c.fillStyle = sel ? '#463a66' : '#272038'; c.fill();
      c.globalAlpha = empty ? 0.3 : 1;
      c.drawImage(I[w.id], sx + 1.5, sy + 2.5, 17, 17);
      c.globalAlpha = 1;
      const cd = p.cool[w.id];
      if (cd > 0) {
        const total = w.cooldown * p.cdMult(w), h = SLOT * Math.min(1, cd / total);
        c.save(); this.rr(sx, sy, SLOT, SLOT, 2.4); c.clip();
        c.fillStyle = 'rgba(10,6,20,0.7)'; c.fillRect(sx, sy + SLOT - h, SLOT, h);
        c.fillStyle = '#ff9a4a'; c.fillRect(sx, sy + SLOT - h, SLOT, 0.7);
        c.restore();
      }
      this.text(String((i + 1) % 10), sx + 1.8, sy + 3.9, 5, sel ? '#ffe46a' : '#9a94b0', 'left', true, 700);
      if (Number.isFinite(ammo)) this.text(String(ammo), sx + SLOT - 1.6, sy + SLOT - 3.6, 5.4, empty ? '#ff6a5a' : '#ffffff', 'right');
      if (sel) {
        this.rr(sx - 0.6, sy - 0.6, SLOT + 1.2, SLOT + 1.2, 2.8);
        c.lineWidth = 1.1; c.strokeStyle = p.overcharge > 0 && Math.floor(t * 8) % 2 ? '#e07aff' : '#ffe46a'; c.stroke();
      }
    });
    {      // 로프
      const sx = r.x + WEAPONS.length * (SLOT + SLOT_GAP) + 4, sy = r.y;
      this.rr(sx, sy, SLOT, SLOT, 2.4); c.fillStyle = '#1e2836'; c.fill();
      this.seg(sx + 4.5, sy + 16, sx + 14.5, sy + 6.5, 1.3, p.rope ? '#ffe46a' : '#d8b47a');
      this.dot(sx + 15, sy + 6, 2, '#2a2a34'); this.dot(sx + 15, sy + 6, 1.3, '#e8e8f0');
      this.text('RMB', sx + 1.8, sy + 3.9, 4.4, '#9aaac0');
    }
    {      // 공습
      const sx = r.x + (WEAPONS.length + 1) * (SLOT + SLOT_GAP) + 4, sy = r.y;
      this.rr(sx, sy, SLOT, SLOT, 2.4); c.fillStyle = p.targeting ? '#562424' : '#1e2e1e'; c.fill();
      c.globalAlpha = p.radios > 0 ? 1 : 0.3;
      c.drawImage(I.radio, sx + 2.5, sy + 3, 15, 15);
      c.globalAlpha = 1;
      this.text('F', sx + 1.8, sy + 3.9, 5, p.radios > 0 ? '#c4f27a' : '#6a7a6a');
      this.text(String(p.radios), sx + SLOT - 1.6, sy + SLOT - 3.6, 5.4, '#ffffff', 'right');
    }
  },

  bossBar(g, vw, y) {
    const b = g.bossAlive(), c = this.ctx;
    if (!b || !(b.alert || g.onScreen(b.x, b.y))) return;
    const w = 132, x = Math.round((vw - w) / 2), f = clamp(b.hp / b.maxHp, 0, 1);
    this.panel(x - 3, y - 9.5, w + 6, 16.5);
    this.text(b.name, vw / 2, y - 4.4, 5.8, '#ff9a7a', 'center');
    this.bar(x, y, w, 4, f, b.flash > 0 ? '#ffffff' : (b.enraged ? '#ff3a6a' : '#ff5a3a'), '#2a1a2a');
    c.fillStyle = '#1a1020';
    for (const ph of [b.t.phase2, b.t.phase3]) if (ph) c.fillRect(x + w * ph - 0.4, y, 0.8, 4);
  },

  crosshair(g) {
    if (!Input.mouse.inside) return;
    const c = this.ctx, x = Input.mouse.x, y = Input.mouse.y, p = g.player, t = g.time;
    c.lineCap = 'round';
    if (p.targeting) {
      const col = Math.floor(t * 10) % 2 ? '#ff3a3a' : '#ffd0c8';
      c.lineWidth = 1; c.strokeStyle = col; c.lineJoin = 'round';
      for (const sg of [-1, 1]) { c.beginPath(); c.moveTo(x + sg * 46, y - 6); c.lineTo(x + sg * 50.5, y - 6); c.lineTo(x + sg * 50.5, y + 6); c.lineTo(x + sg * 46, y + 6); c.stroke(); }
      this.seg(x, y + 8, x, g.viewH, 0.8, col, [2, 2.5]);
      c.beginPath(); c.arc(x, y, 5, 0, TAU); c.lineWidth = 1; c.strokeStyle = col; c.stroke();
      this.dot(x, y, 0.8, col);
      return;
    }
    const col = p.overcharge > 0 ? '#f0a0ff' : '#ffffff';
    for (const [lw, cc] of [[2.1, 'rgba(20,10,30,0.8)'], [0.95, col]]) {
      c.lineWidth = lw; c.strokeStyle = cc;
      c.beginPath();
      c.moveTo(x - 5.5, y); c.lineTo(x - 2.5, y); c.moveTo(x + 2.5, y); c.lineTo(x + 5.5, y);
      c.moveTo(x, y - 5.5); c.lineTo(x, y - 2.5); c.moveTo(x, y + 2.5); c.lineTo(x, y + 5.5);
      c.stroke();
    }
    this.dot(x, y, 0.9, 'rgba(20,10,30,0.8)'); this.dot(x, y, 0.55, col);
  },
};
