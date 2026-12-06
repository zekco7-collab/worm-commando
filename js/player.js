'use strict';
// ─────────────────────────────────────────────────────────────
//  플레이어 웜: 조작 / 무기 / 닌자로프 / 공습 지정
// ─────────────────────────────────────────────────────────────
// 손에 든 무기: [스프라이트, 회전중심x, 회전중심y, 앞으로 내미는 거리]
const HELD = {
  pistol: ['w_pistol', 1, 1, 3], rifle: ['w_rifle', 4, 1, 0], mg: ['w_mg', 5, 1, 0], sniper: ['w_sniper', 5, 1, 0],
  grenade: ['grenade', 2, 2, 6], bazooka: ['w_bazooka', 4, 2, 0], mlrs: ['w_mlrs', 3, 3, 0], homing: ['w_homing', 4, 2, 0],
  mega: ['w_mega', 4, 2, 0],
};
const HOMING_LOCK_R = 110;   // 커서에서 이 거리 안의 적을 유도 미사일이 노린다

class Player extends Worm {
  constructor(game, x, y) {
    super(game, x, y, { hp: game.perk.hp, team: 'player', skin: 'player', name: 'YOU' });
    this.isPlayer = true;
    this.walkK = game.perk.walk;
    this.airControl = true;
    this.lives = CFG.LIVES;
    this.weapon = 0;
    this.cool = {}; this.ammo = {};
    for (const w of WEAPONS) { this.cool[w.id] = 0; this.ammo[w.id] = w.ammo; }
    this.radios = 0;
    this.resetState();
  }

  resetState() {
    this.charging = false; this.power = 0;
    if (this.chargeSnd) this.chargeSnd.stop();
    this.chargeSnd = null;
    this.rope = null; this.ropeCool = 0;
    this.salvo = null; this.targeting = false; this.lock = null;
    this.overcharge = 0; this.aim = 0;
    this.game.timeScale = 1;
  }

  get weaponDef() { return WEAPONS[this.weapon]; }
  onHurt(src, n) { this.game.hitFlash = Math.min(1, this.game.hitFlash + 0.3 + n / 50); }
  // 업그레이드(game.perk)와 오버차지를 곱한 배율.  mult(): r 폭발 반경 · dmg 폭발 피해 · gun 총기 피해
  cdMult(w) { return (this.overcharge > 0 ? (w.kind === 'gun' ? CFG.OVERCHARGE.gunCd : CFG.OVERCHARGE.cd) : 1) * this.game.perk.cd; }
  mult() { const P = this.game.perk, oc = this.overcharge > 0; return { r: oc ? CFG.OVERCHARGE.r : 1, dmg: (oc ? CFG.OVERCHARGE.dmg : 1) * P.exp, gun: (oc ? CFG.OVERCHARGE.dmg : 1) * P.gun }; }

  update(dt) {
    const g = this.game;
    this.tickAnim(dt);
    if (this.dead) return;
    for (const k in this.cool) if (this.cool[k] > 0) this.cool[k] = Math.max(0, this.cool[k] - dt);
    this.ropeCool = Math.max(0, this.ropeCool - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    if (this.overcharge > 0) {
      this.overcharge -= dt;
      if (this.overcharge <= 0) { this.overcharge = 0; g.toast('오버차지 종료'); }
    }

    // 조준: 마우스 방향
    const mx = g.cam.x + Input.mouse.x, my = g.cam.y + Input.mouse.y;
    this.aim = Math.atan2(my - this.cy, mx - this.cx);
    this.facing = mx >= this.x ? 1 : -1;

    // 이동
    const L = Input.down('KeyA', 'ArrowLeft'), R = Input.down('KeyD', 'ArrowRight');
    this.moveDir = (R ? 1 : 0) - (L ? 1 : 0);
    this.wantJump = false; this.wantBackflip = false;
    const attached = this.rope && this.rope.state === 'attached';
    if (Input.hit('Space') || (!attached && Input.hit('KeyW', 'ArrowUp'))) {
      if (attached) this.releaseRope(true);
      else if (this.grounded) {
        if (Input.down('KeyS', 'ArrowDown')) this.wantBackflip = true; else this.wantJump = true;
      }
    }

    // 닌자로프: 우클릭 / E / Q — 매달린 중에 누르면 놓고 커서 방향으로 바로 새 로프 (연속 이동)
    if (Input.mouse.pressed[2] || Input.hit('KeyE', 'KeyQ')) {
      if (this.targeting) this.cancelTargeting();
      else if (this.rope && this.rope.state === 'fly') { this.rope = null; this.ropeCool = 0.1; }
      else if (this.rope) { this.releaseRope(false); this.fireRope(); }
      else if (this.ropeCool <= 0) this.fireRope();
    }

    // 무기 교체
    if (!this.charging) {
      for (let i = 0; i < WEAPONS.length; i++) if (Input.hit(WEAPONS[i].key)) this.selectWeapon(i);
      if (Input.wheel) this.cycleWeapon(Input.wheel);
    }

    // 공습 지원
    if (Input.hit('KeyF')) {
      if (this.targeting) this.cancelTargeting();
      else if (g.level.noAir) { SFX.play('empty'); g.toast('지하에서는 공습을 부를 수 없습니다 — 무전기는 다음 스테이지로 가져갑니다'); }
      else if (this.radios > 0) this.startTargeting();
      else { SFX.play('empty'); g.toast('무전기가 없습니다 — 무전기를 주우면 공습을 요청할 수 있어요'); }
    }

    // 유도 미사일 선택 중이면 커서 근처의 적을 락온
    if (this.weaponDef.kind === 'homing' && !this.targeting) {
      const lk = this.findLock(mx, my);
      if (lk && lk !== this.lock) SFX.play('lockon', { vol: 0.35 });
      this.lock = lk;
    } else this.lock = null;

    if (this.targeting) {
      if (Input.mouse.pressed[0]) this.callStrike(mx);
    } else this.handleFire(dt);

    if (this.salvo) this.updateSalvo(dt);

    if (this.rope) this.updateRope(dt);
    if (!this.rope || this.rope.state !== 'attached') this.physics(dt);
  }

  // ── 무기 ──────────────────────────────────────────────────
  selectWeapon(i) {
    if (i === this.weapon) return;
    this.weapon = i;
    SFX.play(this.ammo[WEAPONS[i].id] > 0 ? 'click' : 'empty', { vol: 0.5 });
    this.game.showWeaponLabel();
  }
  cycleWeapon(dir) {
    const n = WEAPONS.length;
    let i = this.weapon;
    for (let k = 0; k < n; k++) {
      i = (i + dir + n) % n;
      if (this.ammo[WEAPONS[i].id] > 0) { this.selectWeapon(i); return; }
    }
  }

  handleFire(dt) {
    if (this.holdFire) {                      // 시작/재개 클릭이 그대로 연사로 이어지지 않게, 한 번 뗄 때까지 대기
      if (Input.mouse.down[0]) return;
      this.holdFire = false;
    }
    const w = this.weaponDef, click = Input.mouse.pressed[0];
    if (click || (w.auto && Input.mouse.down[0] && !this.charging)) {
      if (this.ammo[w.id] <= 0) { if (click) { SFX.play('empty'); this.game.toast(`${w.name} 탄약이 없습니다`); } }
      else if (this.cool[w.id] > 0 || this.salvo) { if (click && !w.auto) SFX.play('empty', { vol: 0.4 }); }
      else if (w.charge) { if (click) { this.charging = true; this.power = 0; this.chargeSnd = SFX.loop('charge', { vol: 0.45 }); } }
      else this.fire(w, 1);
    }
    if (this.charging) {
      this.power = Math.min(1, this.power + dt / CFG.CHARGE_TIME);
      this.chargeSnd.setProgress(this.power);
      if (!Input.mouse.down[0] || this.power >= 1) {
        this.charging = false;
        this.chargeSnd.stop(); this.chargeSnd = null;
        this.fire(w, this.power);
      }
    }
  }

  fire(w, power) {
    const g = this.game, m = this.mult(), a = this.aim, ca = Math.cos(a), sa = Math.sin(a);
    let sx = this.cx + ca * 8, sy = this.cy + sa * 8;
    if (g.terrain.blocks(sx, sy)) { sx = this.cx + ca * 3; sy = this.cy + sa * 3; }
    const spd = w.speed ? lerp(w.speed[0], w.speed[1], Math.max(0.1, power)) : 0;
    switch (w.kind) {
      case 'gun': this.fireGun(w, m); break;
      case 'throw': g.addProj(w.proj, sx, sy, ca * spd, sa * spd, this, m); SFX.play('throw'); break;
      case 'launcher':
        g.addProj(w.proj, sx, sy, ca * spd, sa * spd, this, m);
        g.fx.muzzle(sx, sy, a);
        if (w.proj === 'mega') {
          SFX.play('bazooka', { vol: 1, pitch: 0.7 }); g.shake += 4;
          if (!this.grounded) { this.vx -= ca * 60; this.vy -= sa * 60; }
        } else SFX.play('bazooka', { vol: 0.8 });
        break;
      case 'homing': {
        const pr = g.addProj('homing', sx, sy, ca * 170, sa * 170, this, m);
        pr.target = this.lock || { x: g.cam.x + Input.mouse.x, y: g.cam.y + Input.mouse.y, point: true };
        SFX.play('homing', { vol: 0.8 }); g.fx.muzzle(sx, sy, a);
        break;
      }
      case 'salvo': this.salvo = { n: 6, t: 0, m }; break;
      case 'place':
        g.addProj('dynamite', this.x + this.facing * 5, this.y - 5, this.facing * 30 + this.vx * 0.4, -45, this, m);
        SFX.play('dynamite_place'); break;
    }
    this.cool[w.id] = w.cooldown * this.cdMult(w);
    if (Number.isFinite(this.ammo[w.id])) {
      this.ammo[w.id]--;
      if (this.ammo[w.id] <= 0 && w.kind !== 'salvo') this.switchToPistol();
    }
  }

  switchToPistol() {
    if (this.weapon === 0) return;
    this.weapon = 0;
    this.game.showWeaponLabel();
  }

  // 총기: 즉발 사격 (탄퍼짐 · 탄피 · 반동)
  fireGun(w, m) {
    const g = this.game;
    const spread = w.spread * DEG * (this.grounded ? 1 : 1.6) * g.perk.spread;
    const a = this.aim + rand(-spread, spread), ca = Math.cos(a), sa = Math.sin(a);
    g.bullet(this, this.cx, this.cy, a, { dmg: w.dmg * m.gun, range: w.range, chip: Math.max(1, Math.round(w.chip * m.r)), kb: w.kb, pierce: w.pierce, start: 6, style: w.id });
    g.fx.muzzle(this.cx + ca * 10, this.cy + sa * 10, a);
    g.fx.shell(this.cx, this.cy - 1, Math.cos(this.aim) >= 0 ? 1 : -1);
    SFX.play(w.sfx, { vol: w.id === 'sniper' ? 0.9 : 0.55 });
    if (w.shake) g.shake = Math.min(6, g.shake + w.shake);
    if (w.recoil && !this.grounded) { this.vx -= ca * w.recoil; this.vy -= sa * w.recoil; }
  }

  // 커서에서 가장 가까운 살아 있는 적 (HOMING_LOCK_R 이내)
  findLock(mx, my) {
    let best = null, bd = HOMING_LOCK_R;
    for (const e of this.game.enemies) {
      if (e.dead) continue;
      const d = dist(e.cx, e.cy, mx, my);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  updateSalvo(dt) {
    const s = this.salvo;
    s.t -= dt;
    if (s.t > 0) return;
    const a = this.aim + rand(-0.06, 0.06), ca = Math.cos(a), sa = Math.sin(a);
    const sx = this.cx + ca * 8, sy = this.cy + sa * 8, spd = rand(360, 400);
    this.game.addProj('minirocket', sx, sy, ca * spd, sa * spd, this, s.m);
    this.game.fx.muzzle(sx, sy, a);
    SFX.play('mlrs', { vol: 0.6 });
    s.t = 0.085;
    if (--s.n <= 0) {
      this.salvo = null;
      if (this.ammo.mlrs <= 0 && this.weaponDef.id === 'mlrs') this.switchToPistol();
    }
  }

  // ── 닌자로프 ──────────────────────────────────────────────
  fireRope() {
    const a = this.aim;
    this.rope = { state: 'fly', hx: this.cx, hy: this.cy, hvx: Math.cos(a) * CFG.ROPE_SPEED, hvy: Math.sin(a) * CFG.ROPE_SPEED, anchors: [], len: 0 };
    SFX.play('rope_shoot', { vol: 0.6 });
  }

  releaseRope(jump) {
    if (!this.rope) return;
    const attached = this.rope.state === 'attached';
    this.rope = null;
    this.ropeCool = 0.18;
    if (attached) {
      this.grounded = false;
      if (jump) this.vy -= 75;
      SFX.play('rope_release', { vol: 0.5 });
    }
  }

  updateRope(dt) {
    const r = this.rope, T = this.game.terrain;
    if (r.state === 'fly') {
      const steps = Math.ceil((CFG.ROPE_SPEED * dt) / 2);
      for (let i = 0; i < steps; i++) {
        const nx = r.hx + (r.hvx * dt) / steps, ny = r.hy + (r.hvy * dt) / steps;
        if (nx < 0 || nx >= T.w) { this.rope = null; this.ropeCool = 0.12; return; }   // 보이지 않는 월드 끝 벽에는 걸리지 않는다
        if (T.blocks(nx, ny)) {          // 가벼운 소품에는 걸리지 않는다 (웜이 지나가는 것이라 매달리면 엉킨다)
          const anchor = { x: r.hx, y: r.hy, side: 0 };
          r.state = 'attached';
          r.anchors = [anchor];
          r.len = clamp(dist(this.cx, this.cy, anchor.x, anchor.y), CFG.ROPE_MIN, CFG.ROPE_MAX);
          this.grounded = false;
          SFX.play('rope_attach', { vol: 0.6 });
          this.game.fx.sparks(nx, ny, 4, ['#ffffff', '#c8c8d0'], 50);
          return;
        }
        r.hx = nx; r.hy = ny;
        if (dist(r.hx, r.hy, this.cx, this.cy) > CFG.ROPE_MAX || r.hy < -80) { this.rope = null; this.ropeCool = 0.12; return; }
      }
      return;
    }

    // ── 매달린 상태: 진자 운동 ──
    // 갈고리가 박힌 지형이 폭발로 사라졌으면 로프가 풀린다
    {
      const a0 = r.anchors[0];
      let held = a0.x < 2 || a0.x > T.w - 3;
      for (let oy = -2; oy <= 2 && !held; oy++) for (let ox = -2; ox <= 2; ox++) if (T.blocks(a0.x + ox, a0.y + oy)) { held = true; break; }
      if (!held) { this.releaseRope(false); return; }
    }
    this.grounded = false;
    let cx = this.cx, cy = this.cy;
    const an0 = r.anchors[r.anchors.length - 1];
    const dx = cx - an0.x, dy = cy - an0.y, d = Math.hypot(dx, dy) || 1;
    if (this.moveDir) {
      let tx = -dy / d, ty = dx / d;
      if (tx * this.moveDir < 0) { tx = -tx; ty = -ty; }
      this.vx += tx * CFG.ROPE_SWING * this.game.perk.rope * dt;
      this.vy += ty * CFG.ROPE_SWING * this.game.perk.rope * dt;
    }
    this.vy += CFG.GRAVITY * dt;
    if (this.game.level.gust && this.game.gustOn) this.vx += this.game.wind * this.game.level.gust.push * dt;   // 돌풍은 로프에 매달린 웜도 민다
    if (Input.down('KeyW', 'ArrowUp')) r.len = Math.max(CFG.ROPE_MIN, r.len - CFG.ROPE_CLIMB * this.game.perk.rope * dt);
    if (Input.down('KeyS', 'ArrowDown')) r.len = Math.min(CFG.ROPE_MAX + 30, r.len + CFG.ROPE_CLIMB * this.game.perk.rope * dt);
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > CFG.ROPE_MAX_SPEED) { this.vx *= CFG.ROPE_MAX_SPEED / sp; this.vy *= CFG.ROPE_MAX_SPEED / sp; }

    const steps = Math.max(2, Math.ceil((Math.hypot(this.vx, this.vy) * dt) / 1.2));
    const sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      const an = r.anchors[r.anchors.length - 1];
      let nx = cx + this.vx * sdt, ny = cy + this.vy * sdt;
      const ddx = nx - an.x, ddy = ny - an.y, dd = Math.hypot(ddx, ddy);
      if (dd > r.len) {
        const rx = ddx / dd, ry = ddy / dd;
        nx = an.x + rx * r.len; ny = an.y + ry * r.len;
        const vr = this.vx * rx + this.vy * ry;
        if (vr > 0) { this.vx -= vr * rx; this.vy -= vr * ry; }
      }
      if (this.hits(nx, ny + 6)) {
        let moved = false;
        for (let up = 1; up <= 3 && !moved; up++) {           // 땅 위에서 작은 턱은 넘어간다
          if (!this.hits(nx, ny + 6 - up)) { cx = nx; cy = ny - up; moved = true; }
        }
        if (moved) { this.vy = Math.min(this.vy, 0); continue; }
        if (!this.hits(nx, cy + 6)) { cx = nx; this.vy *= -0.15; }
        else if (!this.hits(cx, ny + 6)) { cy = ny; this.vx *= -0.15; }
        else { this.vx *= -0.2; this.vy *= -0.2; }
        continue;
      }
      cx = nx; cy = ny;
    }
    this.x = cx; this.y = cy + 6;

    // 지형 모서리에 로프 감기 / 풀기
    for (let k = 0; k < 4 && r.anchors.length < 24; k++) {
      const an = r.anchors[r.anchors.length - 1];
      const hit = T.raycast(an.x, an.y, cx, cy, true);
      if (!hit.hit) break;
      const n = T.normal(hit.x, hit.y, 2, true);
      const na = { x: hit.fx + n.x * 0.8, y: hit.fy + n.y * 0.8 };
      const seg = dist(an.x, an.y, na.x, na.y);
      if (seg < 1.5) break;
      na.side = Math.sign((na.x - an.x) * (cy - na.y) - (na.y - an.y) * (cx - na.x)) || 1;
      r.anchors.push(na);
      r.len = Math.max(CFG.ROPE_MIN, r.len - seg);
    }
    while (r.anchors.length > 1) {
      const last = r.anchors[r.anchors.length - 1], prev = r.anchors[r.anchors.length - 2];
      const cross = (last.x - prev.x) * (cy - last.y) - (last.y - prev.y) * (cx - last.x);
      if (Math.sign(cross) === last.side) break;
      if (T.raycast(prev.x, prev.y, cx, cy, true).hit) break;
      r.len += dist(prev.x, prev.y, last.x, last.y);
      r.anchors.pop();
    }
    if (this.y > CFG.WATER_Y + 7) { this.rope = null; this.drown(); }
  }

  // ── 공습 ──────────────────────────────────────────────────
  startTargeting() {
    if (this.charging) { this.charging = false; if (this.chargeSnd) this.chargeSnd.stop(); this.chargeSnd = null; }
    this.targeting = true;
    this.game.timeScale = 0.35;
    SFX.play('radio');
    this.game.toast('공습 위치를 클릭하세요 · 우클릭/F 취소');
  }
  cancelTargeting() {
    this.targeting = false;
    this.game.timeScale = 1;
  }
  callStrike(mx) {
    this.radios--;
    this.targeting = false;
    this.game.timeScale = 1;
    this.game.callAirStrike(mx);
  }

  knock(vx, vy) {
    if (this.rope) this.releaseRope(false);
    super.knock(vx * 0.65, vy * 0.65);   // 실시간 조작감을 위해 플레이어 넉백은 약하게
  }

  die(cause, src) {
    if (this.dead) return;
    this.dead = true;
    this.resetState();
    this.game.onPlayerDeath(cause);
  }

  // ── 그리기 ────────────────────────────────────────────────
  // cam: 지형 기준(정수) 카메라 — 갈고리 쪽 / camP: 플레이어를 그릴 때 쓰는 카메라 — 손 쪽
  renderRope(ctx, cam, camP = cam) {
    const r = this.rope;
    if (!r) return;
    ctx.fillStyle = '#d8b47a';
    const hx = Math.round(this.cx - camP.x), hy = Math.round(this.cy - camP.y);
    if (r.state === 'fly') {
      drawLinePx(ctx, hx, hy, r.hx - cam.x, r.hy - cam.y);
      ctx.fillStyle = '#e8e8f0'; ctx.fillRect(Math.round(r.hx - cam.x) - 1, Math.round(r.hy - cam.y) - 1, 2, 2);
      return;
    }
    const pts = r.anchors;
    // 꼰 밧줄: 어두운 바탕 위에 밝은 점선
    for (const [col, dash] of [['#a87a44', null], ['#f0d8a0', [2, 2]]]) {
      ctx.fillStyle = col;
      for (let i = 0; i < pts.length - 1; i++) drawLinePx(ctx, pts[i].x - cam.x, pts[i].y - cam.y, pts[i + 1].x - cam.x, pts[i + 1].y - cam.y, dash);
      const last = pts[pts.length - 1];
      drawLinePx(ctx, last.x - cam.x, last.y - cam.y, hx, hy, dash);
    }
    const ax = Math.round(pts[0].x - cam.x), ay = Math.round(pts[0].y - cam.y);
    ctx.fillStyle = '#2a2a34'; ctx.fillRect(ax - 2, ay - 2, 5, 5);
    ctx.fillStyle = '#e8e8f0'; ctx.fillRect(ax - 1, ay - 1, 3, 3);
    ctx.fillStyle = '#8a8a98'; ctx.fillRect(ax, ay, 1, 1);
  }

  render(ctx, cam) {
    if (this.dead) return;
    const sx = Math.round(this.x - cam.x), sy = Math.round(this.y - cam.y);
    if (this.invuln > 0 && Math.floor(this.invuln * 12) % 2 === 0) return;
    if (this.overcharge > 0) {
      ctx.globalAlpha = 0.28 + Math.sin(this.game.time * 14) * 0.12;
      ctx.fillStyle = '#c070ff';
      fillCircle(ctx, sx, sy - this.sp.c, 9);
      ctx.globalAlpha = 1;
    }
    this.drawBody(ctx, cam);
    if (this.targeting) {
      ctx.drawImage(SPR.radio.r, sx + (this.facing > 0 ? 2 : -9), sy - 12);
      return;
    }
    const w = this.weaponDef;
    if (w.kind === 'place') { ctx.drawImage(SPR.dynamite.r, sx + this.facing * 5 - 2, sy - 8); return; }
    const h = HELD[w.id];
    if (h) this.drawHeld(ctx, cam, h[0], this.aim, h[1], h[2], h[3]);
  }

  renderAimUI(ctx, cam) {
    if (this.dead || this.targeting) return;
    const cx = this.cx - cam.x, cy = this.cy - cam.y, ca = Math.cos(this.aim), sa = Math.sin(this.aim);
    const w = this.weaponDef, g = this.game;
    if (w.laser && this.ammo[w.id] > 0) {
      // 저격총 레이저 조준선: 지형에 닿는 곳까지
      const hit = g.terrain.raycast(this.cx + ca * 8, this.cy + sa * 8, this.cx + ca * w.range, this.cy + sa * w.range);
      const ready = this.cool[w.id] <= 0;
      ctx.globalAlpha = ready ? 0.55 : 0.2;
      ctx.fillStyle = '#ff3a3a';
      drawLinePx(ctx, cx + ca * 8, cy + sa * 8, hit.fx - cam.x, hit.fy - cam.y, [2, 2]);
      ctx.globalAlpha = 1;
      if (hit.hit) { ctx.fillStyle = '#ff5a4a'; ctx.fillRect(Math.round(hit.fx - cam.x) - 1, Math.round(hit.fy - cam.y) - 1, 2, 2); }
    } else {
      // 조준 점선
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let i = 14; i <= 30; i += 4) ctx.fillRect(Math.round(cx + ca * i), Math.round(cy + sa * i), 1, 1);
    }
    // 유도 미사일 락온 표시
    if (this.lock && !this.lock.dead) {
      const lx = Math.round(this.lock.cx - cam.x), ly = Math.round(this.lock.cy - cam.y), r = 9;
      ctx.fillStyle = Math.floor(g.time * 10) % 2 ? '#ff3a3a' : '#ffffff';
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.fillRect(lx + sx * r - (sx > 0 ? 3 : 0), ly + sy * r, 4, 1);
        ctx.fillRect(lx + sx * r, ly + sy * r - (sy > 0 ? 3 : 0), 1, 4);
      }
      PixelFont.draw(ctx, 'LOCK', lx, ly - r - 7, '#ff5a4a', { align: 'center', shadow: '#1a1020' });
    }
    // 닌자로프가 닿는 지점 표시 (위쪽으로 걸 수 있을 때만)
    if (this.ropeCool <= 0 && (!this.rope || this.rope.state === 'attached')) {
      const T = g.terrain, R = CFG.ROPE_MAX;
      const hit = T.raycast(this.cx, this.cy, this.cx + ca * R, this.cy + sa * R, true);
      if (hit.hit && hit.x >= 0 && hit.x < T.w && hit.fy < this.cy - 6) {
        const hx = Math.round(hit.fx - cam.x), hy = Math.round(hit.fy - cam.y);
        ctx.fillStyle = 'rgba(20,10,30,0.7)'; ctx.fillRect(hx - 2, hy - 2, 5, 5);
        ctx.fillStyle = '#ffe9a8'; ctx.fillRect(hx - 1, hy - 1, 3, 3);
        ctx.fillStyle = '#6a4a1a'; ctx.fillRect(hx, hy, 1, 1);
      }
    }
    // 포물선 무기: 차지하는 동안 궤적 앞부분을 미리 보여 준다 (바람 포함)
    if (this.charging && w.proj) {
      const d = PROJ[w.proj], T = g.terrain, dt = 1 / 60;
      const spd = lerp(w.speed[0], w.speed[1], Math.max(0.1, this.power));
      let x = this.cx + ca * 8, y = this.cy + sa * 8, vx = ca * spd, vy = sa * spd;
      const ox = x, oy = y;
      ctx.fillStyle = '#ffffff';
      for (let i = 1; i <= 54; i++) {
        vy += CFG.GRAVITY * d.grav * dt; vx += g.wind * d.wind * dt;
        x += vx * dt; y += vy * dt;
        if (d.impact ? T.shotHits(x, y, ox, oy) : T.blocks(x, y)) break;
        if (i % 3 === 0) { ctx.globalAlpha = 0.9 * (1 - i / 75); ctx.fillRect(Math.round(x - cam.x), Math.round(y - cam.y), 1, 1); }
      }
      ctx.globalAlpha = 1;
    }
    // 차지 파워 (웜즈식 부채꼴)
    if (this.charging) {
      const n = Math.floor(this.power * 14);
      for (let i = 0; i <= n; i++) {
        const t = i / 14, dd = 10 + t * 32, s = 1 + Math.floor(t * 3);
        ctx.fillStyle = t < 0.4 ? '#ffe14a' : t < 0.75 ? '#ff9a2a' : '#ff3a2a';
        ctx.fillRect(Math.round(cx + ca * dd - s / 2), Math.round(cy + sa * dd - s / 2), s, s);
      }
    }
  }
}
