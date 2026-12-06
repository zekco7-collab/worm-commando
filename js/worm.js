'use strict';
// ─────────────────────────────────────────────────────────────
//  웜 공통 물리 (플레이어와 적이 공유)
//  좌표 (x, y) = 발바닥 중앙. 몸은 그 위로 종(SPECIES)별 크기만큼, 땅은 y 행.
// ─────────────────────────────────────────────────────────────
const MAX_STEP_UP = 3, MAX_STEP_DOWN = 5;
const WALK_CYCLE = ['idle', 'walk1', 'walk2', 'walk1'];

class Worm {
  constructor(game, x, y, o) {
    this.game = game;
    this.x = Math.round(x); this.y = Math.round(y);
    this.vx = 0; this.vy = 0;
    this.grounded = false; this.facing = 1;
    this.maxHp = this.hp = o.hp;
    this.dead = false; this.team = o.team; this.skin = o.skin; this.name = o.name || '';
    // 종(種)에 따른 몸 크기: 충돌 판정 점 · 총알이 맞는 범위 · 몸 중심 높이
    this.sp = SPECIES[(SKINS[o.skin] || {}).sp || 'worm'];
    this.pts = this.sp.pts; this.hw = this.sp.hw; this.hh = this.sp.hh;
    this.moveDir = 0; this.wantJump = false; this.wantBackflip = false;
    this.walkAcc = 0; this.walkAnim = 0; this.speedMul = 1; this.blocked = false;
    this.animT = rand(0, 3); this.landT = 0; this.dustT = 0;
    this.flash = 0; this.blinkT = rand(1, 4); this.blink = 0;
    this.airControl = false; this.invuln = 0; this.isPlayer = false;
    this.slideV = 0;   // 얼음 위에서의 미끄럼 속도 (px/s)
  }

  get cx() { return this.x; }
  get cy() { return this.y - this.sp.c; }

  hits(x, y) {
    const T = this.game.terrain;
    for (const p of this.pts) if (T.blocks(x + p[0], y + p[1])) return true;
    return false;
  }
  supported(x, y) {
    const T = this.game.terrain;
    return T.blocks(x - 2, y) || T.blocks(x - 1, y) || T.blocks(x, y) || T.blocks(x + 1, y) || T.blocks(x + 2, y);
  }
  wedgedHard(x, y) {
    const T = this.game.terrain;
    for (const p of this.pts) if (T.blocks(x + p[0], y + p[1]) && isBulletproof(T.matAt(x + p[0], y + p[1]))) return true;
    return false;
  }
  unstick() {
    for (let k = 0; k < 24 && this.hits(this.x, this.y); k++) this.y--;
  }

  // 진행 방향 반대쪽 모서리에만 걸린 흙 부스러기는 긁어내고 지나간다.
  // (충돌 판정 점 사이에 낀 1px 돌기 때문에 구덩이에서 못 나오는 일을 막는다)
  scrape(x, y, dir) {
    const T = this.game.terrain, hit = [];
    for (const p of this.pts) {
      const px = x + p[0], py = y + p[1];
      if (!T.blocks(px, py)) continue;
      if (p[0] * dir >= 0 || isHard(T.matAt(px, py)) || px < 0 || px >= T.w) return false;
      hit.push(p);
    }
    for (const p of hit) T.erase(x + p[0], y + p[1]);
    return hit.length > 0;
  }

  tryStep(dir) {
    const nx = this.x + dir;
    for (let up = 0; up <= MAX_STEP_UP; up++) {
      if (this.hits(nx, this.y - up) && !this.scrape(nx, this.y - up, dir)) continue;
      let ny = this.y - up;
      for (let d = 0; d < MAX_STEP_DOWN && !this.supported(nx, ny) && !this.hits(nx, ny + 1); d++) ny++;
      // 발 디딜 곳은 없는데 옆구리가 단단한 턱(강철·바위·장갑판)에 걸리는 자리로는 올라서지 않는다 (공중에서 덜덜 떨며 끼던 문제)
      if (!this.supported(nx, ny) && this.wedgedHard(nx, ny + 1)) continue;
      this.x = nx; this.y = ny;
      if (!this.supported(nx, ny)) {
        this.grounded = false; this.vx = dir * Math.max(CFG.WALK_SPEED * 0.8, Math.abs(this.slideV)); this.vy = 0;
      }
      return true;
    }
    return false;
  }

  physics(dt) {
    this.blocked = false;
    if (this.grounded && !this.supported(this.x, this.y)) { this.grounded = false; this.vx = 0; this.vy = 0; }
    if (this.grounded) {
      if (this.wantJump || this.wantBackflip) {
        const dir = this.moveDir || this.facing;
        this.grounded = false;
        if (this.wantBackflip) { this.vx = dir * CFG.BACKFLIP_VX; this.vy = CFG.BACKFLIP_VY; }   // 뒤로 높이 점프
        else { this.vx = this.moveDir * CFG.JUMP_VX + this.slideV * 0.5; this.vy = CFG.JUMP_VY; }   // 얼음 위에서는 미끄러지던 속도가 실린다
        this.slideV = 0;
        if (!this.hits(this.x, this.y - 1)) this.y -= 1;
        this.jumping = true;
        if (this.isPlayer || this.game.onScreen(this.x, this.y)) SFX.play('jump', { vol: this.isPlayer ? 0.5 : 0.25, pan: this.game.panAt(this.x) });
      } else {
        // 걷는 속도. 얼음 위(플레이어만)에서는 관성이 붙는다: 천천히 가속 · 천천히 멈춤 · 비탈에서는 저절로 미끄러진다
        let v = this.moveDir * CFG.WALK_SPEED * this.speedMul * (this.walkK || 1);
        if (this.isPlayer && this.onIce()) {
          const tgt = v * 1.5, acc = (this.moveDir ? 105 : 34) * dt;
          this.slideV += clamp(tgt - this.slideV, -acc, acc) + this.iceSlope() * 90 * dt;
          this.slideV = clamp(this.slideV, -105, 105);
          v = Math.abs(this.slideV) < 1.5 && !this.moveDir ? 0 : this.slideV;
        } else this.slideV = 0;
        if (v) {
          const dir = v > 0 ? 1 : -1;
          this.walkAcc += Math.abs(v) * dt;
          if (this.moveDir) this.walkAnim += dt;
          this.dustT -= dt;
          if (this.dustT <= 0 && this.game.onScreen(this.x, this.y)) { this.dustT = 0.16; this.game.fx.dust(this.x - dir * 3, this.y, 1, this.groundColor(), -dir); }
          while (this.walkAcc >= 1) {
            this.walkAcc -= 1;
            if (!this.tryStep(dir)) { this.walkAcc = 0; this.slideV = 0; this.blocked = !!this.moveDir; break; }
            if (!this.grounded) break;
          }
        } else this.walkAcc = 0;
      }
      if (this.grounded) { this.vx = 0; this.vy = 0; }
    }
    if (!this.grounded) this.airPhysics(dt);
    if (this.y > CFG.WATER_Y + 7 && !this.dead) this.drown();
  }

  // 발밑이 얼음인가
  onIce() {
    const T = this.game.terrain;
    return T.matAt(this.x, this.y) === MAT_ICE || T.matAt(this.x - 2, this.y) === MAT_ICE || T.matAt(this.x + 2, this.y) === MAT_ICE;
  }
  // 발밑 비탈의 기울기: 오른쪽이 낮으면 +, 왼쪽이 낮으면 −  (대략 −1 ~ 1)
  iceSlope() {
    const T = this.game.terrain, top = (x) => { let y = this.y - 4; while (y < this.y + 5 && !T.blocks(x, y)) y++; return y; };
    return clamp((top(this.x + 4) - top(this.x - 4)) / 8, -1, 1);
  }

  airPhysics(dt) {
    this.vy = Math.min(this.vy + CFG.GRAVITY * dt, 650);
    const L = this.game.level;
    // 상승 기류: 구역 안에서는 위로 떠오르는 속도(force)에 수렴한다 → 떨어지다가도 금방 받쳐 올려진다
    if (L.updrafts) {
      for (const u of L.updrafts) {
        if (this.x < u.x || this.x > u.x + u.w || this.y < u.y || this.y > u.y + u.h) continue;
        this.vy += (-u.force - this.vy) * Math.min(1, 5.5 * dt);
        this.lifted = 0.3;
        break;
      }
    }
    // 돌풍: 공중에 뜬 웜을 옆으로 민다 (로프에 매달려 있을 때는 Player.updateRope가 처리)
    if (L.gust && this.game.gustOn) this.vx += this.game.wind * L.gust.push * dt;
    if (this.airControl && this.moveDir) {
      if (Math.sign(this.vx) !== this.moveDir || Math.abs(this.vx) < CFG.AIR_MAX) this.vx += this.moveDir * CFG.AIR_ACCEL * dt;
    }
    const steps = Math.max(1, Math.ceil(Math.hypot(this.vx, this.vy) * dt));
    const sx = (this.vx * dt) / steps, sy = (this.vy * dt) / steps;
    for (let i = 0; i < steps; i++) {
      const nx = this.x + sx, ny = this.y + sy;
      if (!this.hits(nx, ny)) { this.x = nx; this.y = ny; continue; }
      const hitX = this.hits(nx, this.y), hitY = this.hits(this.x, ny);
      if (!hitX && hitY) {
        this.x = nx;
        if (this.vy > 0) { if (this.land()) return; }
        else this.vy = Math.abs(this.vy) * 0.15;
      } else if (hitX && !hitY) {
        // 완만한 경사면이면 살짝 올라타기
        if (!this.hits(nx, ny - 2) && this.vy >= 0) { this.x = nx; this.y = ny - 2; continue; }
        this.y = ny;
        if (this.jumping && this.vy < 0) continue;   // 스스로 뛴 점프는 벽에 붙어 올라가다가 턱을 넘는다
        this.vx = -this.vx * 0.3;
      } else {
        if (this.vy > 0 && this.land()) return;
        this.vx *= -0.3; this.vy *= -0.2;
      }
      break;
    }
  }

  land() {
    let x = Math.round(this.x), y = Math.round(this.y);
    // 반올림 때문에 옆 벽에 몸이 박히면 (들어 올려도 계속 걸린다) 반대쪽 정수 칸을 쓴다 — 벽에 붙어 떨어질 때 착지를 못 하던 문제
    if (this.hits(x, y - 4)) { const alt = x > this.x ? x - 1 : x + 1; if (!this.hits(alt, y - 4)) x = alt; }
    for (let k = 0; k < 8 && this.hits(x, y); k++) y--;
    for (let k = 0; k < 3 && !this.supported(x, y) && !this.hits(x, y + 1); k++) y++;
    this.x = x; this.y = y;
    const T = this.game.terrain;
    if (!this.supported(x, y)) {
      // 발밑은 비었는데 옆구리가 지형 부스러기에 걸렸다 → 무른 것은 긁어내고, 단단하면 빈 쪽으로 비켜난다 (좁은 구멍에 끼지 않게)
      let side = 0;
      for (const p of this.pts) {
        const px = x + p[0], py = y + 1 + p[1];
        if (T.blocks(px, py) && !T.erase(px, py)) side -= Math.sign(p[0]);
      }
      if (side && !this.hits(x + Math.sign(side), y)) this.x = x + Math.sign(side);
      this.vy = -Math.abs(this.vy) * 0.15; this.vx *= 0.5; return false;
    }
    const impact = this.vy, speed = Math.hypot(this.vx, this.vy);
    // 잎사귀 위에 떨어지면 푹신해서 낙하 피해가 없다
    const soft = [0, -1, 1, -2, 2].every((d) => { const m = T.matAt(x + d, y); return m === 0 || isLight(m) || m === MAT_LEAF || m === MAT_SNOW; });
    const snowy = T.matAt(x, y) === MAT_SNOW || T.matAt(x - 2, y) === MAT_SNOW || T.matAt(x + 2, y) === MAT_SNOW;
    if (soft && impact > 200) {
      this.game.fx.sparks(x, y - 1, 8, snowy ? ['#ffffff', '#dfeaf6', '#b8cbe6'] : ['#6cc048', '#3f9a3a', '#a6ee70'], 70);
      if (this.isPlayer || this.game.onScreen(x, y)) SFX.play('land', { vol: 0.3, pitch: 0.6, pan: this.game.panAt(x) });
    }
    const safe = CFG.FALL_SAFE_SPEED + (this.isPlayer ? this.game.perk.fall : 0);
    if (impact > safe && !soft && !(this.lifted > 0)) this.hurt(Math.round((impact - safe) * CFG.FALL_DMG_FACTOR), null);
    if (speed > 170 && Math.abs(this.vx) > 70 && !this.dead) {
      // 폭발로 날아간 웜은 한 번 튕긴다
      this.vy = -impact * 0.28; this.vx *= 0.55;
      if (!this.hits(this.x, this.y - 1)) this.y -= 1;
      return true;
    }
    this.grounded = true; this.jumping = false;
    this.slideV = this.isPlayer && this.onIce() ? clamp(this.vx * 0.8, -105, 105) : 0;   // 얼음에 내려서면 그대로 미끄러진다
    this.vx = 0; this.vy = 0;
    if (impact > 110) {
      this.landT = 0.13;
      if (this.game.onScreen(x, y)) this.game.fx.dust(x, y, impact > 220 ? 7 : 4, this.groundColor(), 0);
    }
    if (impact > 120 && (this.isPlayer || this.game.onScreen(this.x, this.y))) SFX.play('land', { vol: 0.35, pan: this.game.panAt(this.x) });
    return true;
  }

  knock(vx, vy) {
    if (this.dead) return;
    this.grounded = false; this.jumping = false;
    this.vx += vx; this.vy += vy;
    if (!this.hits(this.x, this.y - 1)) this.y -= 1;
  }

  hurt(n, src) {
    if (this.dead || n <= 0 || this.invuln > 0) return;
    if (this.isPlayer && src && src.team === 'enemy') n = Math.max(1, Math.round(n * this.game.diff.dmg));   // 난이도: 적이 주는 피해
    this.hp -= n;
    this.flash = 0.3;
    this.game.fx.text(this.x, this.y - this.hh - 8, String(n), this.isPlayer ? '#ff7a7a' : '#ffe46a');
    SFX.play(this.isPlayer ? 'hurt' : 'enemy_hurt', { vol: this.isPlayer ? 0.7 : 0.4 * this.game.volAt(this.x, this.y), pan: this.game.panAt(this.x) });
    this.onHurt(src, n);
    if (this.hp <= 0) { this.hp = 0; this.die('kill', src); }
  }
  onHurt() {}

  drown() {
    this.game.fx.splash(this.x, CFG.WATER_Y, 22);
    SFX.play('splash', { vol: 0.7 * this.game.volAt(this.x, this.y), pan: this.game.panAt(this.x), pitch: this.game.level.liquid === 'cloud' ? 0.5 : 1 });
    this.hp = 0;
    this.die('drown', null);
  }
  die() { this.dead = true; }

  // 발밑 지형의 색 (먼지 파티클용)
  groundColor() {
    const T = this.game.terrain, x = Math.floor(this.x), y = Math.floor(this.y);
    if (x < 0 || x >= T.w || y < 0 || y >= T.h || T.mat[y * T.w + x] === 0) return '#c8b89a';
    return css32(T.pix[y * T.w + x]);
  }

  tickAnim(dt) {
    this.animT += dt; this.landT = Math.max(0, this.landT - dt);
    if (this.lifted > 0) this.lifted -= dt;
    this.flash = Math.max(0, this.flash - dt);
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blink = 0.13; this.blinkT = rand(2, 5); }
    this.blink = Math.max(0, this.blink - dt);
  }

  frameName() {
    if (!this.grounded) return this.vy > 60 && !this.rope ? 'fall' : 'jump';
    if (this.flash > 0.08) return 'hurt';
    if (this.landT > 0) return 'land';
    if (this.moveDir && !this.blocked) return WALK_CYCLE[Math.floor(this.walkAnim * 11) % 4];
    return this.animT % 1.7 < 0.85 ? 'idle' : 'idle2';
  }

  drawBody(ctx, cam) {
    const sx = Math.round(this.x - cam.x), sy = Math.round(this.y - cam.y);
    let variant = 'normal';
    if (this.flash > 0 && Math.floor(this.flash * 24) % 2 === 0) variant = 'flash';
    else if (this.blink > 0) variant = 'blink';
    const set = SPR.worm[this.skin][variant][this.frameName()], S = this.sp;
    if (this.grounded) { ctx.fillStyle = 'rgba(16,10,24,0.28)'; ctx.fillRect(sx - S.sh, sy, S.sh * 2, 1); ctx.fillRect(sx - S.sh + 2, sy + 1, S.sh * 2 - 4, 1); }   // 발밑 그림자
    ctx.drawImage(this.facing > 0 ? set.r : set.l, this.facing > 0 ? sx - S.ax : sx - (S.W - 1 - S.ax), sy - S.H);
  }

  // 손에 든 무기 그리기. key = 스프라이트 이름, px/py = 회전 중심
  drawHeld(ctx, cam, key, angle, px, py, forward = 0) {
    const sx = Math.round(this.x - cam.x), sy = Math.round(this.y - cam.y);
    ctx.save();
    ctx.translate(sx + this.facing, sy - this.sp.c);
    ctx.rotate(angle);
    if (Math.cos(angle) < 0) ctx.scale(1, -1);
    const sp = SPR[key];
    if (sp.held) ctx.drawImage(sp.held, forward - px - 1, -py - 1); else ctx.drawImage(sp.r, forward - px, -py);
    ctx.restore();
  }

  drawHpBar(ctx, cam, color) {
    const sx = Math.round(this.x - cam.x), sy = Math.round(this.y - cam.y);
    const w = this.hh > 10 && this.maxHp >= 100 ? 18 : 14, f = this.hp / this.maxHp, by = sy - this.hh - 8;
    ctx.fillStyle = '#1a1020'; ctx.fillRect(sx - w / 2 - 1, by, w + 2, 4);
    ctx.fillStyle = '#4a3a4a'; ctx.fillRect(sx - w / 2, by + 1, w, 2);
    ctx.fillStyle = f > 0.5 ? color : f > 0.25 ? '#ffb43a' : '#ff4a3a';
    ctx.fillRect(sx - w / 2, by + 1, Math.max(1, Math.round(w * f)), 2);
  }
}
