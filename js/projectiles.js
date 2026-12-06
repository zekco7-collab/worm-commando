'use strict';
// ─────────────────────────────────────────────────────────────
//  투사체
// ─────────────────────────────────────────────────────────────
class Projectile {
  constructor(game, type, x, y, vx, vy, owner, mult) {
    this.game = game; this.type = type; this.def = PROJ[type];
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.ox = x; this.oy = y;        // 쏜 자리: 발사 직후에는 이 근처의 가벼운 소품을 지나간다
    this.owner = owner; this.mult = mult || { r: 1, dmg: 1 };
    this.age = 0; this.fuse = this.def.fuse || 0; this.dead = false;
    this.angle = Math.atan2(vy, vx); this.rest = false; this.trailT = 0;
    this.fuseSnd = this.def.fuseFx ? SFX.loop('fuse', { vol: 0.45 }) : null;
    this.ghost = type === 'bomb' && game.terrain.solid(x, y);   // 폭격기가 나무 속을 지날 때 떨군 폭탄: 빈 곳에 나올 때까지 통과
    this.fuel = this.def.homing ? (this.def.fuel || 3.5) : 0;   // 유도 미사일: 연료가 있는 동안 중력 무시 + 목표 추적
    this.target = null;
  }

  // 유도: 목표 방향으로 초당 5rad까지 회전, 330까지 가속
  steer(dt) {
    this.fuel -= dt;
    if (this.fuel <= 0 || this.age < 0.15) return;
    let tg = this.target;
    if (tg && !tg.point && tg.dead) {         // 목표가 죽으면 근처의 다른 적으로 (적이 쏜 유도탄은 그냥 날아간다)
      tg = null;
      let bd = this.owner && this.owner.team === 'enemy' ? 0 : 160;
      for (const e of this.game.enemies) if (!e.dead && dist(e.cx, e.cy, this.x, this.y) < bd) { bd = dist(e.cx, e.cy, this.x, this.y); tg = e; }
      this.target = tg;
    }
    if (!tg) return;
    const tx = tg.point ? tg.x : tg.cx, ty = tg.point ? tg.y : tg.cy;
    const cur = Math.atan2(this.vy, this.vx), want = Math.atan2(ty - this.y, tx - this.x);
    let da = want - cur;
    da = ((da + Math.PI) % TAU + TAU) % TAU - Math.PI;
    const turn = (this.def.turn || 5) * dt;
    const na = cur + clamp(da, -turn, turn);
    const sp = Math.min(this.def.maxSpd || 330, Math.hypot(this.vx, this.vy) + 300 * dt);
    this.vx = Math.cos(na) * sp; this.vy = Math.sin(na) * sp;
    if (tg.point && dist(tx, ty, this.x, this.y) < 4) this.target = null;
  }

  get charged() { return this.mult.r > 1; }

  update(dt) {
    const d = this.def, g = this.game, T = g.terrain;
    this.age += dt;
    if (d.fuse) {
      this.fuse -= dt;
      if (this.fuse <= 0) return this.explode();
    }
    if (d.fuseFx && Math.random() < 0.6) g.fx.fuseSpark(this.x + 1, this.y - 7);
    this.trailT -= dt;
    if ((d.trail || this.charged) && this.trailT <= 0) {
      this.trailT = d.trail === 'fire' ? 0.012 : 0.022;
      g.fx.trail(this.x, this.y, d.trail, this.charged);
    }

    if (this.rest) {
      if (T.blocks(this.x, this.y + 2) || T.blocks(this.x - 1, this.y + 2) || T.blocks(this.x + 1, this.y + 2)) return;
      this.rest = false;
    }

    if (d.homing) this.steer(dt);
    const grav = d.homing && this.fuel > 0 ? 0 : d.grav;
    const speed = Math.hypot(this.vx, this.vy);
    const steps = Math.max(1, Math.ceil((speed * dt) / 1.5));
    const sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      this.vy += CFG.GRAVITY * grav * sdt;
      this.vx += g.wind * d.wind * sdt;
      const nx = this.x + this.vx * sdt, ny = this.y + this.vy * sdt;

      if (d.impact) {
        const armed = this.age > (d.armDelay || 0);
        for (const w of g.worms) {
          if (w.dead || !armed) continue;
          if (w === this.owner && this.age < 0.3) continue;
          if (Math.abs(nx - w.x) < w.hw + 1 && ny > w.y - w.hh && ny < w.y + 1) { this.x = nx; this.y = ny; return this.explode(); }
        }
        for (const b of g.barrels) {
          if (!b.dead && armed && this.age > 0.06 && Math.abs(nx - b.x) < 5 && ny > b.y - 10 && ny < b.y + 1) { this.x = nx; this.y = ny; return this.explode(); }
        }
      }

      if (this.ghost) {
        if (T.solid(nx, ny) && this.age < 2) { this.x = nx; this.y = ny; continue; }
        this.ghost = false;
      }
      // 직격탄은 가벼운 소품(나무 · 울타리)에도 터진다. 튕기는 신관탄은 웜처럼 그런 것을 지나 땅까지 굴러간다
      if (d.impact ? (this.age < 0.3 ? T.shotHits(nx, ny, this.ox, this.oy) : T.solid(nx, ny)) : T.blocks(nx, ny)) {
        if (d.impact) { this.x = nx; this.y = ny; return this.explode(); }
        const n = T.normal(nx, ny, 2, true);
        const vn = this.vx * n.x + this.vy * n.y;
        if (vn < 0) {
          this.vx -= (1 + d.bounce) * vn * n.x;
          this.vy -= (1 + d.bounce) * vn * n.y;
          this.vx *= 0.8; this.vy *= 0.8;
          if (-vn > 45) SFX.play('bounce', { vol: clamp(-vn / 260, 0.08, 0.55) * g.volAt(this.x, this.y), pan: g.panAt(this.x) });
        }
        if (T.blocks(this.x, this.y)) { this.x += n.x; this.y += n.y; }
        if (Math.hypot(this.vx, this.vy) < 16 && T.blocks(this.x, this.y + 2)) {
          this.vx = 0; this.vy = 0; this.rest = true; break;
        }
        continue;
      }
      this.x = nx; this.y = ny;
    }

    if (d.spin) this.angle += this.vx * dt * 0.12;
    else if (!d.fuseFx) this.angle = Math.atan2(this.vy, this.vx);

    if (this.y > CFG.WATER_Y + 2) {
      g.fx.splash(this.x, CFG.WATER_Y, 10);
      SFX.play('splash', { vol: 0.5 * g.volAt(this.x, this.y), pan: g.panAt(this.x) });
      this.kill();
    }
    if (this.x < -40 || this.x > CFG.WORLD_W + 40 || this.y < -400) this.kill();
  }

  kill() {
    this.dead = true;
    if (this.fuseSnd) { this.fuseSnd.stop(); this.fuseSnd = null; }
  }

  explode() {
    if (this.dead) return;
    this.kill();
    const d = this.def, m = this.mult, g = this.game;
    g.explode(this.x, this.y, d.expR * m.r, d.dmg * m.dmg, this.owner, d.kb * (m.r > 1 ? 1.15 : 1));
    if (d.sub) {
      for (let i = 0; i < d.sub; i++) {
        const a = -Math.PI / 2 + rand(-1.15, 1.15), s = rand(100, 190);
        g.addProj('bomblet', this.x, this.y - 3, Math.cos(a) * s, Math.sin(a) * s, this.owner, m);
      }
    }
  }

  render(ctx, cam) {
    const d = this.def, spr = SPR[d.spr].r;
    const x = Math.round(this.x - cam.x), y = Math.round(this.y - cam.y);
    if (this.charged || this.type === 'mega') {
      ctx.globalAlpha = 0.35 + Math.sin(this.age * 30) * 0.15;
      ctx.fillStyle = '#c070ff';
      fillCircle(ctx, x, y, this.type === 'mega' ? 6 : 4);
      ctx.globalAlpha = 1;
    }
    if (d.fuseFx) {
      ctx.drawImage(spr, x - 2, y - 7);
    } else {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(this.angle);
      ctx.drawImage(spr, -Math.floor(spr.width / 2), -Math.floor(spr.height / 2));
      ctx.restore();
    }
    if (d.fuse && this.type !== 'cluster') {
      const n = Math.ceil(this.fuse);
      PixelFont.draw(ctx, String(n), x, y - (d.fuseFx ? 15 : 10), n <= 1 ? '#ff6a5a' : '#ffffff', { align: 'center', shadow: '#1a1020' });
    }
  }
}

// AI용 탄도 시뮬레이션: 실제 투사체와 같은 규칙을 단순화해서 계산한다
function simulateShot(game, type, x, y, vx, vy, target, maxT) {
  const d = PROJ[type], T = game.terrain, wind = game.wind;
  const dt = 1 / 60, G = CFG.GRAVITY;
  const limit = d.fuse ? Math.min(d.fuse, maxT) : maxT;
  let t = 0, rest = false;
  const ox = x, oy = y;
  while (t < limit) {
    if (!rest) {
      vy += G * d.grav * dt; vx += wind * d.wind * dt;
      const steps = Math.max(1, Math.ceil((Math.hypot(vx, vy) * dt) / 2.5));
      for (let s = 0; s < steps; s++) {
        const nx = x + (vx * dt) / steps, ny = y + (vy * dt) / steps;
        if (d.impact && Math.abs(nx - target.x) < 5 && Math.abs(ny - target.y) < 7) return { dist: 0, x: nx, y: ny, t };
        if (d.impact ? (t < 0.3 ? T.shotHits(nx, ny, ox, oy) : T.solid(nx, ny)) : T.blocks(nx, ny)) {
          if (d.impact) return { dist: Math.hypot(nx - target.x, ny - target.y), x: nx, y: ny, t };
          const n = T.normal(nx, ny, 2, true), vn = vx * n.x + vy * n.y;
          if (vn < 0) { vx -= (1 + d.bounce) * vn * n.x; vy -= (1 + d.bounce) * vn * n.y; vx *= 0.8; vy *= 0.8; }
          if (Math.hypot(vx, vy) < 16) { rest = true; break; }
          continue;
        }
        x = nx; y = ny;
        if (y > CFG.WATER_Y) return { dist: 9999, x, y, t, water: true };
        if (x < 0 || x > CFG.WORLD_W) return { dist: 9999, x, y, t };
      }
    }
    t += dt;
  }
  return { dist: Math.hypot(x - target.x, y - target.y), x, y, t };
}
