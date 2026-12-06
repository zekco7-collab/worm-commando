'use strict';
// ─────────────────────────────────────────────────────────────
//  적 웜 AI
//   idle(순찰) → alert(발견, 반응 지연) → aim(조준선 예고) → fire → 쿨다운
//   바주카/수류탄/중화기: 탄도 시뮬레이션으로 최적 각도·파워 탐색 후 오차 적용
//   샷건: 플레이어를 쫓아가 근거리 사격, 막히면 점프
//   소총/저격: 시야가 트이면 조준(끝부분은 고정 → 움직이면 피할 수 있다), 소총은 3점사
//   권총병: 한 발씩 쏘는 기본 보병 · 무당벌레: 빠르게 달라붙어 2점사 · 장수풍뎅이: 총알을 튕겨 내며 다가와 뿔로 들이받는다
// ─────────────────────────────────────────────────────────────
const ENEMY_HELD = {
  pistol: ['w_pistol', 1, 1, 3], ladybug: ['w_pistol', 1, 1, 2],
  gunner: ['w_shotgun', 3, 1, 0], heavy: ['w_mlrs', 3, 3, 0], warlord: ['w_mlrs', 3, 3, 0], grunt: ['w_bazooka', 4, 2, 0],
  rifleman: ['w_rifle', 4, 1, 0], sniper: ['w_sniper', 5, 1, 0], grenadier: ['grenade', 2, 2, 6],
  bomber: ['cluster', 2, 2, 6], foreman: ['cluster', 2, 2, 6], rocketeer: ['w_ehoming', 4, 2, 0], admiral: ['w_ehoming', 4, 2, 0], icebreaker: ['w_shotgun', 3, 1, 0],
};
class Enemy extends Worm {
  // o.mid: 중간 보스 (보스 종류지만 탈출을 막지 않는다)
  constructor(game, x, y, kind, o = {}) {
    const t = ENEMY_TYPES[kind];
    super(game, x, y, { hp: Math.round(t.hp * game.diff.hp), team: 'enemy', skin: kind, name: t.boss ? (o.mid ? 'MINI BOSS' : t.bossName) : choose(t.names || ENEMY_NAMES) });
    this.kind = kind; this.t = t;
    this.boss = !!t.boss && !o.mid; this.mid = !!o.mid; this.isAdd = false; this.enraged = false;
    this.phase = 1; this.mods = {}; this.strikeT = 0;   // 보스 페이즈와 그때까지 쌓인 강화 효과
    this.homeX = x; this.spawnX = x; this.facing = -1;
    this.state = 'idle'; this.alert = false;
    this.react = 0; this.fireCd = rand(0.6, 1.6);
    this.aimT = 0; this.aimA = Math.PI; this.aimP = 0.7;
    this.patrolT = rand(0.5, 2.5); this.patrolDir = 0;
    this.bubble = 0; this.lostT = 0; this.salvo = null; this.burst = null; this.jumpCd = 0;
    this.hitscan = ['shotgun', 'rifle', 'sniper'].includes(t.weapon);
  }

  update(dt) {
    this.tickAnim(dt);
    if (this.dead) return;
    const g = this.game, p = g.player;
    this.bubble = Math.max(0, this.bubble - dt);
    this.jumpCd = Math.max(0, this.jumpCd - dt);
    this.moveDir = 0; this.wantJump = false; this.speedMul = 1;
    const active = g.onScreen(this.x, this.y, 150);
    const dx = p.cx - this.cx, dy = p.cy - this.cy, d = Math.hypot(dx, dy);

    if (p.dead || !active) {
      if (this.state === 'aim') this.state = 'idle';
      if (p.dead) this.alert = false;
      this.patrol(dt);
    } else {
      if (!this.alert && d < (this.t.sight || this.t.range * 0.9) && Math.abs(dy) < (this.t.vrange || 170) && (d < 90 || !g.terrain.raycast(this.cx, this.cy - 3, p.cx, p.cy).hit || g.terrain.thinCover(this.cx, this.cy - 3, p.cx, p.cy)
          || (this.t.direct && this.loftAim(dx >= 0 ? 1 : -1) !== null))) this.becomeAlert();   // 유도탄병은 낮은 엄폐물 너머도 본다
      if (this.alert) this.combat(dt, dx, dy, d); else this.patrol(dt);
    }
    if (this.salvo) this.updateSalvo(dt);
    if (this.burst) this.updateBurst(dt);
    if (this.mods.strike && this.alert && !p.dead && active) {     // 공습 호출 (경고 후 폭격기가 지나간다)
      this.strikeT -= dt;
      if (this.strikeT <= 0) { this.strikeT = this.mods.strike; g.enemyAirStrike(this, p.x + p.vx * 0.4); }
    }
    this.physics(dt);
  }

  becomeAlert() {
    if (this.alert) return;
    this.alert = true;
    this.react = rand(0.5, 0.9) * this.game.diff.react;
    this.bubble = 1.2;
    SFX.play('alert', { vol: 0.35 * this.game.volAt(this.x, this.y), pan: this.game.panAt(this.x) });
  }
  onHurt(src) {
    if (src && src.isPlayer) this.becomeAlert();
    if (!this.boss || this.hp <= 0) return;
    const t = this.t, f = this.hp / this.maxHp;
    if (this.phase < 2 && t.phase2 && f <= t.phase2) this.enrage(2, t.rage);
    if (this.phase < 3 && t.phase3 && f <= t.phase3) this.enrage(3, t.rage3);
  }

  // 보스 다음 페이즈: 더 많이, 더 빨리 쏘고 증원군이나 공습을 부른다 (r = 이 페이즈에서 더해지는 효과)
  enrage(n, r) {
    const g = this.game;
    this.phase = n; Object.assign(this.mods, r);
    if (r.strike) this.strikeT = 2.5;
    this.enraged = true; this.alert = true;
    this.fireCd = Math.min(this.fireCd, 1.2); this.bubble = 1.5;
    g.shake = Math.min(8, g.shake + 5);
    g.fx.sparks(this.cx, this.cy, 16, ['#ff3a6a', '#ffd23a', '#ffffff'], 140);
    SFX.play('alert', { vol: 0.8, pitch: 0.6 });
    g.toast(this.name + ' ' + (r.msg || '분노! 로켓이 더 많이, 더 빨리 날아옵니다'), 4);
    if (r.adds) g.spawnAdds(this, r.adds);
  }

  safeAhead(dir) {
    const T = this.game.terrain, x = this.x + dir * 6;
    for (let y = this.y - 4; y < this.y + 45; y++) if (T.blocks(x, y)) return y < CFG.WATER_Y - 3;
    return false;
  }

  walk(dir, canJump, leash) {
    if (!dir) return;
    if (Math.abs(this.x + dir * 3 - this.homeX) > leash) return;
    if (!this.safeAhead(dir)) return;
    this.moveDir = dir;
    if (canJump && this.blocked && this.grounded && this.jumpCd <= 0) { this.wantJump = true; this.jumpCd = 1.2; }
  }

  patrol(dt) {
    this.patrolT -= dt;
    if (this.patrolT <= 0) { this.patrolDir = choose([-1, 0, 0, 1]); this.patrolT = rand(1, 2.6); }
    if (this.patrolDir) {
      if (Math.abs(this.x + this.patrolDir * 4 - this.homeX) > 38 || !this.safeAhead(this.patrolDir)) { this.patrolDir = 0; return; }
      this.moveDir = this.patrolDir; this.facing = this.patrolDir; this.speedMul = 0.55;
    }
  }

  combat(dt, dx, dy, d) {
    this.facing = dx >= 0 ? 1 : -1;
    if (d > this.t.range * 1.8) { this.lostT += dt; if (this.lostT > 3) { this.alert = false; this.lostT = 0; this.state = 'idle'; return; } }
    else this.lostT = 0;

    if (this.state === 'aim') {
      if (!this.grounded) { this.state = 'idle'; this.fireCd = 0.5; return; }
      this.aimT -= dt;
      // 총기병은 조준하는 동안 따라오다가 마지막 순간엔 고정
      if (this.hitscan) {
        if (this.aimT > this.t.aim * (1 - (this.t.lock || 1))) this.aimA = Math.atan2(dy, dx);
        else if (!this.locked) {
          this.locked = true;   // 조준 고정 — 저격수는 경고음으로 알려 준다 (지금 피해야 한다)
          if (this.t.weapon === 'sniper') SFX.play('lockon', { vol: Math.max(0.3, 0.7 * this.game.volAt(this.x, this.y)), pan: this.game.panAt(this.x) });
        }
      }
      if (this.aimT <= 0) this.fire();
      return;
    }
    this.react -= dt; this.fireCd -= dt;

    if (this.t.chase) {
      if (Math.abs(dx) > (this.t.near || 34) && Math.abs(dy) < 120) {
        this.walk(Math.sign(dx), true, this.t.leash || 320); this.speedMul = 1.15 * (this.t.fast || 1) * (this.mods.speed || 1);
        // 분노한 추격 보스는 가까워지면 뛰어서 덮친다
        if (this.mods.leap && this.moveDir && this.grounded && this.jumpCd <= 0 && Math.abs(dx) > 55 && Math.abs(dx) < 140) { this.wantJump = true; this.jumpCd = 2.4; }
      }
    } else if (!this.t.boss) {
      if (d < 70) this.walk(-Math.sign(dx), false, 120);
      else if (d > this.t.range * 0.95) this.walk(Math.sign(dx), false, 120);
    }
    if (this.t.ram) { this.ram(dx, dy); return; }
    if (this.react <= 0 && this.fireCd <= 0 && this.grounded && !this.salvo && !this.burst) this.startAim(dx, dy, d);
  }

  // 장수풍뎅이: 총을 쏘지 않고, 붙으면 뿔로 들이받아 멀리 날려 버린다
  ram(dx, dy) {
    const g = this.game, p = g.player, r = this.t.ram;
    if (this.fireCd > 0 || this.react > 0 || p.dead || p.invuln > 0 || Math.abs(dx) > 13 || Math.abs(dy) > 12) return;
    this.fireCd = rand(this.t.cool[0], this.t.cool[1]) * g.diff.cool;
    const dir = dx >= 0 ? 1 : -1;
    p.hurt(r.dmg, this);
    if (!p.rope) p.knock(dir * r.kb, -r.kb * 0.55);
    this.landT = 0.13;                                   // 들이받는 순간 몸을 움츠린다
    g.shake = Math.min(8, g.shake + 3);
    g.fx.sparks(p.cx, p.cy, 9, ['#ffffff', '#ffd23a', '#c8a070'], 120);
    SFX.play('land', { vol: 0.9 * g.volAt(this.x, this.y), pitch: 0.55, pan: g.panAt(this.x) });
  }

  startAim(dx, dy, d) {
    const g = this.game, p = g.player;
    if (this.hitscan) {
      // 울타리 · 나무 같은 얇은 소품 뒤에 숨은 플레이어는 그대로 쏜다 (엄폐물이 부서져 나간다)
      if (d > this.t.range || (g.terrain.raycast(this.cx, this.cy, p.cx, p.cy).hit && !g.terrain.thinCover(this.cx, this.cy, p.cx, p.cy))) { this.fireCd = 0.25; return; }
      this.aimA = Math.atan2(dy, dx); this.state = 'aim'; this.aimT = this.t.aim; this.locked = false;
      return;
    }
    if (this.t.direct) {
      // 유도탄: 시야가 트이면 위쪽으로 비스듬히 쏘아 올린다
      if (d > this.t.range) { this.fireCd = 0.4; return; }
      const dir = dx >= 0 ? 1 : -1, T = g.terrain;
      if (!T.raycast(this.cx, this.cy - 3, p.cx, p.cy).hit) this.aimA = Math.atan2(dy, dx) - dir * 0.45;
      else {
        // 엄폐물 너머: 머리 위가 트여 있으면 높이 쏘아 올려 벽을 넘긴다 (지붕 아래에 있으면 쏘지 못한다)
        const la = this.loftAim(dir);
        if (la === null) { this.fireCd = 0.4; return; }
        this.aimA = la;
      }
      this.aimP = 1; this.state = 'aim'; this.aimT = this.t.aim;
      return;
    }
    const sol = this.solve();
    const tol = PROJ[this.t.weapon].fuse ? 30 : 24;
    if (!sol || sol.score > tol) {
      this.fireCd = rand(0.8, 1.4);
      // 사격각이 안 나오면 플레이어 쪽으로 조금 이동
      if (!this.t.boss) this.homeX = clamp(this.homeX + Math.sign(dx) * 30, this.spawnX - 200, this.spawnX + 200);
      return;
    }
    this.aimA = sol.a; this.aimP = sol.p; this.state = 'aim'; this.aimT = this.t.aim;
  }

  // 유도탄 곡사: 머리 위의 한 점을 거쳐 플레이어까지 트여 있으면 그 점을 향한 발사각, 없으면 null
  loftAim(dir) {
    const T = this.game.terrain, p = this.game.player;
    for (const [ox, oy] of [[16, 56], [34, 80], [4, 96]]) {
      const ux = this.cx + dir * ox, uy = this.cy - oy;
      if (!T.raycast(this.cx, this.cy - 4, ux, uy).hit && !T.raycast(ux, uy, p.cx, p.cy - 4).hit) return Math.atan2(-oy, dir * ox);
    }
    return null;
  }

  solve() {
    const g = this.game, p = g.player, T = g.terrain, type = this.t.weapon, def = PROJ[type];
    const target = { x: p.cx + p.vx * 0.15, y: p.cy + 2 };
    const dir = Math.sign(target.x - this.cx) || 1;
    let best = null;
    for (let e = -25; e <= 80; e += 7.5) {
      const a = dir > 0 ? -e * DEG : Math.PI + e * DEG, ca = Math.cos(a), sa = Math.sin(a);
      const sx = this.cx + ca * 8, sy = this.cy + sa * 8;
      if (T.blocks(sx, sy)) continue;
      for (const pw of [0.3, 0.45, 0.6, 0.72, 0.84, 0.94, 1]) {
        const spd = lerp(this.t.speed[0], this.t.speed[1], pw);
        const res = simulateShot(g, type, sx, sy, ca * spd, sa * spd, target, 3.4);
        if (dist(res.x, res.y, this.cx, this.cy) < def.expR * 1.6) continue;   // 자폭 방지
        const score = res.dist;
        if (!best || score < best.score) best = { a, p: pw, score };
      }
    }
    return best;
  }

  fire() {
    const g = this.game, t = this.t;
    this.state = 'idle';
    this.fireCd = rand(t.cool[0], t.cool[1]) * (this.mods.cool || 1) * g.diff.cool;
    const a = this.aimA + rand(-t.err, t.err) * DEG * g.diff.err;
    const ca = Math.cos(a), sa = Math.sin(a);
    const vol = 0.55 * g.volAt(this.x, this.y), pan = g.panAt(this.x);
    if (t.weapon === 'shotgun') { g.shotgun(this, this.cx, this.cy, a, { r: 1, dmg: 1, n: t.pellets }); return; }
    if (t.weapon === 'rifle') { this.burst = { n: this.mods.burst || t.burst || 3, t: 0, a: this.aimA }; return; }
    if (t.weapon === 'sniper') {
      g.bullet(this, this.cx, this.cy, a, { dmg: t.gun.dmg, range: t.range * 1.25, chip: t.gun.chip, kb: t.gun.kb, start: 6, style: 'e_sniper' });
      g.fx.muzzle(this.cx + ca * 10, this.cy + sa * 10, a);
      SFX.play('sniper', { vol: Math.max(0.35, vol), pan });
      return;
    }
    const spd = t.direct || lerp(t.speed[0], t.speed[1], clamp(this.aimP * rand(0.965, 1.035), 0.05, 1));
    if (t.salvo) { this.salvo = { n: this.mods.salvo || t.salvo, t: 0, a, spd }; return; }
    this.launch(a, spd);
  }

  // 투사체 한 발 (유도탄은 플레이어를 쫓는다)
  launch(a, spd) {
    const g = this.game, w = this.t.weapon, ca = Math.cos(a), sa = Math.sin(a);
    const sx = this.cx + ca * 8, sy = this.cy + sa * 8;
    const vol = 0.55 * g.volAt(this.x, this.y), pan = g.panAt(this.x);
    const pr = g.addProj(w, sx, sy, ca * spd, sa * spd, this, { r: 1, dmg: 1 });
    if (PROJ[w].homing) pr.target = g.player;
    if (PROJ[w].fuse) SFX.play('throw', { vol, pan });
    else { SFX.play(w === 'minirocket' ? 'mlrs' : 'bazooka', { vol: w === 'minirocket' ? vol * 0.9 : vol, pan }); g.fx.muzzle(sx, sy, a); }
  }

  updateSalvo(dt) {
    const s = this.salvo;
    s.t -= dt;
    if (s.t > 0) return;
    const fuse = !!PROJ[this.t.weapon].fuse;
    this.launch(s.a + rand(-0.05, 0.05) * (fuse ? 1.6 : 1), s.spd * (fuse ? rand(0.86, 1.08) : 1));
    s.t = this.t.salvoGap || 0.14;
    if (--s.n <= 0) this.salvo = null;
  }

  // 소총 3점사: 한 발마다 오차
  updateBurst(dt) {
    const b = this.burst, g = this.game, t = this.t;
    b.t -= dt;
    if (b.t > 0) return;
    const a = b.a + rand(-t.err, t.err) * DEG * g.diff.err, ca = Math.cos(a), sa = Math.sin(a);
    g.bullet(this, this.cx, this.cy, a, { dmg: t.gun.dmg, range: t.range * 1.15, chip: t.gun.chip, kb: t.gun.kb, start: 6, style: t.sfx || 'rifle' });
    g.fx.muzzle(this.cx + ca * 10, this.cy + sa * 10, a);
    g.fx.shell(this.cx, this.cy - 1, ca >= 0 ? 1 : -1);
    SFX.play(t.sfx || 'rifle', { vol: 0.5 * g.volAt(this.x, this.y), pan: g.panAt(this.x) });
    b.t = 0.1;
    if (--b.n <= 0) this.burst = null;
  }

  die(cause, src) {
    if (this.dead) return;
    this.dead = true;
    this.state = 'dead';
    this.game.onEnemyDeath(this, cause, src);
  }

  render(ctx, cam) {
    if (this.dead) return;
    this.drawBody(ctx, cam);
    if (this.alert) {
      const a = this.state === 'aim' || this.burst ? this.aimA : (this.facing > 0 ? -0.15 : Math.PI + 0.15);
      const h = ENEMY_HELD[this.kind];
      if (h) this.drawHeld(ctx, cam, h[0], a, h[1], h[2], h[3]);
    }
  }

  renderUI(ctx, cam) {
    if (this.dead) return;
    const sx = Math.round(this.x - cam.x), sy = Math.round(this.y - cam.y);
    this.drawHpBar(ctx, cam, this.t.boss ? (this.enraged ? '#ff3a6a' : '#ff6a4a') : '#c8a0ff');
    PixelFont.draw(ctx, this.name, sx, sy - this.hh - 15, this.t.boss ? '#ff9a7a' : '#d8c8ff', { align: 'center', shadow: '#1a1020' });
    if (this.bubble > 0) {
      const by = sy - this.hh - 24 - Math.round(Math.sin((1.2 - this.bubble) * 12) * 1.5);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(sx - 3, by - 1, 7, 8);
      ctx.fillStyle = '#1a1020'; ctx.fillRect(sx - 2, by - 2, 5, 1); ctx.fillRect(sx - 2, by + 7, 5, 1);
      PixelFont.draw(ctx, '!', sx, by + 1, '#e83a3a', { align: 'center' });
    }
    if (this.state === 'aim' && this.kind === 'sniper') {
      // 저격수: 빨간 레이저 (어두운 그림자를 깔아 하늘·잎 위에서도 잘 보이게). 고정되면 빠르게 깜빡인다
      const g = this.game, ca = Math.cos(this.aimA), sa = Math.sin(this.aimA), R = this.t.range * 1.25;
      const hit = g.terrain.raycast(this.cx + ca * 8, this.cy + sa * 8, this.cx + ca * R, this.cy + sa * R);
      const locked = this.aimT <= this.t.aim * (1 - this.t.lock);
      const x0 = this.cx + ca * 8 - cam.x, y0 = this.cy + sa * 8 - cam.y, x1 = hit.fx - cam.x, y1 = hit.fy - cam.y;
      ctx.globalAlpha = 0.35; ctx.fillStyle = '#2a0a14';
      drawLinePx(ctx, x0, y0 + 1, x1, y1 + 1);
      ctx.globalAlpha = locked ? (Math.floor(g.time * 20) % 2 ? 1 : 0.45) : 0.75;
      ctx.fillStyle = locked ? '#ffd0c8' : '#ff2a3a';
      drawLinePx(ctx, x0, y0, x1, y1);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ff2a3a'; ctx.fillRect(Math.round(x1) - 1, Math.round(y1) - 1, 3, 3);
    } else if (this.state === 'aim') {
      // 조준 예고선: 남은 시간만큼 점점 길어진다
      const k = 1 - this.aimT / this.t.aim;
      const len = 12 + k * 30, ca = Math.cos(this.aimA), sa = Math.sin(this.aimA);
      const cx = this.cx - cam.x, cy = this.cy - cam.y;
      ctx.fillStyle = Math.floor(this.game.time * 16) % 2 ? '#ff3a3a' : '#ffb0a0';
      for (let i = 8; i < len; i += 3) ctx.fillRect(Math.round(cx + ca * i), Math.round(cy + sa * i), 1, 1);
    }
  }
}
