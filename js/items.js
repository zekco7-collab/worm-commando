'use strict';
// ─────────────────────────────────────────────────────────────
//  떨어지는 오브젝트 공통: 아이템 상자, 드럼통, 묘비
// ─────────────────────────────────────────────────────────────
class Faller {
  constructor(game, x, y, halfW) {
    this.game = game; this.x = x; this.y = y; this.vy = 0; this.vx = 0; this.hw = halfW;
    this.chute = false; this.dead = false; this.t = rand(0, 6);
  }
  onGround() {
    const T = this.game.terrain;
    return T.blocks(this.x - this.hw, this.y) || T.blocks(this.x, this.y) || T.blocks(this.x + this.hw, this.y);
  }
  fall(dt) {
    const T = this.game.terrain;
    this.t += dt;
    for (let k = 0; k < 12 && (T.blocks(this.x, this.y - 1)); k++) this.y--;   // 땅에 파묻히면 밀어올림
    if (this.onGround() && this.vy >= 0) { this.vy = 0; this.vx = 0; if (this.chute) this.chute = false; return; }
    const maxV = this.chute ? 32 : 420;
    this.vy = Math.min(this.vy + (this.chute ? 180 : CFG.GRAVITY) * dt, maxV);
    this.x = clamp(this.x + this.vx * dt, 4, CFG.WORLD_W - 4);
    const steps = Math.max(1, Math.ceil(Math.abs(this.vy * dt)));
    for (let i = 0; i < steps; i++) {
      if (this.vy < 0 && T.blocks(this.x, this.y - 9 + (this.vy * dt) / steps)) { this.vy = 0; break; }   // 천장에 닿으면 멈춘다 (뚫고 올라가지 않게)
      this.y += (this.vy * dt) / steps;
      if (this.vy > 0 && this.onGround()) {
        this.y = Math.floor(this.y);
        if (this.vy > 90) SFX.play('bounce', { vol: 0.25 * this.game.volAt(this.x, this.y), pan: this.game.panAt(this.x) });
        this.vy = 0; this.vx = 0; this.chute = false;
        break;
      }
    }
    if (this.y > CFG.WATER_Y + 6) {
      this.dead = true;
      this.game.fx.splash(this.x, CFG.WATER_Y, 8);
    }
  }
}

// 무기 탄약 지급 + 안내 (key 표시는 1~9, 0)
function giveAmmo(g, p, id, n, label) {
  const i = WEAPONS.findIndex((w) => w.id === id), w = WEAPONS[i];
  p.ammo[id] += n;
  g.toast(`${label} — ${w.name} +${n}  [${(i + 1) % 10}]`);
}

class Item extends Faller {
  // o.w / o.n: 탄약 아이템의 무기 id와 수량 (없으면 무작위 · 한 묶음)
  constructor(game, kind, x, y, chute, o) {
    super(game, x, y, kind === 'radio' || kind === 'power' ? 3 : kind === 'ammo' ? 4 : 5);
    this.kind = kind; this.chute = !!chute;
    this.w = (o && o.w) || null; this.n = (o && o.n) || 0;
  }

  update(dt) {
    this.fall(dt);
    const p = this.game.player;
    if (this.dead || p.dead || Math.abs(p.x - this.x) >= 10 || Math.abs(p.cy - (this.y - 6)) >= 13) return;
    if (this.kind === 'health' && p.hp >= p.maxHp) return;   // 체력이 가득하면 남겨 둔다
    this.pickup(p);
  }

  pickup(p) {
    const g = this.game;
    this.dead = true;
    g.fx.sparkle(this.x, this.y - 6, this.kind === 'power' ? '#e07aff' : this.kind === 'gold' || this.kind === 'ammo' ? '#ffe27a' : '#9affa0');
    switch (this.kind) {
      case 'health': {
        const add = Math.min(g.perk.med, p.maxHp - p.hp);
        p.hp += add;
        g.fx.text(p.x, p.y - 22, '+' + add, '#7aff8a');
        SFX.play('heal');
        g.toast(`구급상자 — 체력 +${add}`);
        break;
      }
      case 'weapon': {
        const id = pickWeighted(CRATE_POOL);
        giveAmmo(g, p, id, WEAPON_BY_ID[id].pack, '무기 상자');
        SFX.play('pickup');
        break;
      }
      case 'gold': {
        const id = pickWeighted(GOLD_POOL);
        giveAmmo(g, p, id, WEAPON_BY_ID[id].pack * 2, '황금 상자');
        SFX.play('powerup');
        break;
      }
      case 'ammo': {
        const id = this.w || pickWeighted(CRATE_POOL);
        giveAmmo(g, p, id, this.n || WEAPON_BY_ID[id].pack, '탄약');
        SFX.play('pickup');
        break;
      }
      case 'radio':
        p.radios++;
        g.toast('무전기 획득! [F] 키로 공습을 요청할 수 있습니다');
        SFX.play('radio');
        break;
      case 'power':
        p.overcharge = g.perk.oc;
        g.toast('파워 코어 — 15초 동안 폭발력↑ 쿨타임↓ 오버차지!');
        SFX.play('powerup');
        break;
    }
  }

  render(ctx, cam) {
    const x = Math.round(this.x - cam.x), y = Math.round(this.y - cam.y);
    const spr = SPR[ITEM_TYPES[this.kind].spr].r;
    if (this.chute) ctx.drawImage(SPR.parachute.r, x - 7, y - spr.height - 8);
    if (this.kind === 'power') {
      const bob = Math.round(Math.sin(this.t * 3) * 2) - 4;
      ctx.globalAlpha = 0.25 + Math.sin(this.t * 6) * 0.1;
      ctx.fillStyle = '#e07aff'; fillCircle(ctx, x, y - 8 + bob, 7);
      ctx.globalAlpha = 1;
      ctx.drawImage(spr, x - 3, y - 12 + bob);
      return;
    }
    if (this.kind === 'gold' && Math.floor(this.t * 3) % 3 === 0) {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x + 3 - Math.floor(this.t * 5) % 8, y - spr.height - 2, 1, 1);
    }
    ctx.drawImage(spr, x - Math.floor(spr.width / 2), y - spr.height);
    if (this.kind === 'radio' && Math.floor(this.t * 4) % 2) { ctx.fillStyle = '#ff4a3a'; ctx.fillRect(x - 2, y - spr.height, 1, 1); }
  }
}

class Barrel extends Faller {
  constructor(game, x, y) { super(game, x, y, 3); this.fuse = -1; this.igniter = null; }
  ignite(src) {
    if (this.dead || this.fuse >= 0) return;
    this.fuse = rand(0.1, 0.3);
    this.igniter = src || null;
  }
  update(dt) {
    this.fall(dt);
    if (this.fuse >= 0 && !this.dead) {
      this.fuse -= dt;
      this.game.fx.fuseSpark(this.x + rand(-3, 3), this.y - 10);
      if (this.fuse < 0) this.explode();
    }
  }
  explode() {
    this.dead = true;
    const g = this.game;
    g.explode(this.x, this.y - 5, 28, 48, this.igniter, 300);
    for (let i = 0; i < 24; i++) {
      g.fx.add({ kind: 'fire', x: this.x + rand(-8, 8), y: this.y - rand(0, 12), vx: rand(-60, 60), vy: rand(-140, -40),
        grav: 0.3, drag: 1.2, life: rand(0.5, 1.1), color: choose(FIRE_COLORS), size: choose([1, 2]) });
    }
  }
  render(ctx, cam) {
    const x = Math.round(this.x - cam.x), y = Math.round(this.y - cam.y);
    ctx.drawImage(SPR.barrel.r, x - 4, y - 10);
  }
}

class Grave extends Faller {
  constructor(game, x, y, name) { super(game, x, y, 2); this.vy = -90; this.name = name; }
  update(dt) { this.fall(dt); }
  render(ctx, cam) {
    ctx.drawImage(SPR.grave.r, Math.round(this.x - cam.x) - 3, Math.round(this.y - cam.y) - 9);
  }
}

// ─────────────────────────────────────────────────────────────
//  공습: 폭격기가 화면을 가로지르며 목표 지점에 폭탄 6발 투하
// ─────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────
//  보급 수송기: 하늘을 가로질러 날아가다 낙하산 상자를 떨어뜨린다.
//  떨어질 자리에는 붉은 신호 연막이 피어오른다
// ─────────────────────────────────────────────────────────────
class SupplyPlane {
  constructor(game, tx, landY, kind, alt) {
    this.game = game; this.cargo = true; this.kind = kind;
    this.tx = tx; this.markerY = landY;
    const cam = game.cam, vw = game.viewW;
    this.dir = Math.random() < 0.5 ? 1 : -1;
    this.speed = 135;
    this.y = alt;
    this.x = this.dir > 0 ? Math.min(cam.x - 48, tx - 170) : Math.max(cam.x + vw + 48, tx + 170);
    this.crate = null; this.gone = false; this.done = false; this.t = 0; this.puff = 0; this.landT = 0;
    this.snd = SFX.loop('plane', { vol: 0.05, pitch: 0.8, pan: game.panAt(this.x) });
  }
  update(dt) {
    const g = this.game;
    this.t += dt;
    if (!this.gone) {
      this.x += this.dir * this.speed * dt;
      // 엔진 소리: 가까울수록 크게, 지나가면 음이 낮아진다 (도플러)
      const rel = ((this.x - (g.cam.x + g.viewW / 2)) / g.viewW) * this.dir;
      this.snd.set({ vol: 0.5 * g.volAt(this.x, this.y), pan: g.panAt(this.x), pitch: 1 - 0.07 * clamp(rel * 2.5, -1, 1) });
      if (!this.crate && (this.dir > 0 ? this.x >= this.tx : this.x <= this.tx)) {
        this.crate = new Item(g, this.kind, this.tx, Math.round(this.y + 9), true);
        g.items.push(this.crate);
        g.toast('보급품이 투하되었습니다!', 2.5);
        SFX.play('throw', { vol: 0.5 * g.volAt(this.tx, this.y), pan: g.panAt(this.tx) });
      }
      if ((this.crate && (this.x < g.cam.x - 90 || this.x > g.cam.x + g.viewW + 90)) || this.t > 16) { this.gone = true; this.snd.stop(); }
    }
    // 신호 연막: 상자가 땅에 닿고 잠시 뒤까지
    const falling = !this.crate || (this.crate.chute && !this.crate.dead);
    if (!falling) this.landT += dt;
    if (falling || this.landT < 1.5) {
      this.puff -= dt;
      if (this.puff <= 0) {
        this.puff = 0.08;
        g.fx.add({ kind: 'smoke', x: this.tx + rand(-1.5, 1.5), y: this.markerY - 2, vx: rand(-5, 5) + g.wind * 0.18, vy: rand(-34, -18), grav: 0, drag: 0.7,
          life: rand(0.9, 1.5), size: rand(1.2, 2.3), shade: false, col: '#d8463a', colL: '#ff8f72' });
      }
    }
    if (this.gone && (!falling || this.t > 40)) this.done = true;
  }
  // 수송기는 먼 하늘을 난다: 지형보다 먼저 그려서 산 · 섬 뒤로 지나간다
  renderBack(ctx, cam) {
    if (this.gone) return;
    const spr = this.dir > 0 ? SPR.cargo.r : SPR.cargo.l;
    const x = Math.round(this.x - cam.x), y = Math.round(this.y - cam.y);
    ctx.drawImage(spr, x - 21, y - 6);
    // 프로펠러 깜빡임 (날개의 엔진 앞)
    const f = Math.floor(this.t * 30) % 2;
    ctx.fillStyle = f ? '#ffffff' : '#a8a8a8';
    ctx.fillRect(this.dir > 0 ? x + 9 : x - 10, y - 4 + (f ? 0 : 1), 1, 4);
  }
  render() {}
}

class AirStrike {
  // owner: 폭탄의 주인 (기본 = 플레이어). 적 보스가 부르면 owner = 그 보스, n = 폭탄 수
  constructor(game, tx, owner = game.player, n = 6) {
    this.game = game; this.tx = tx; this.owner = owner; this.hostile = owner !== game.player;
    const T = game.terrain;
    this.dir = this.hostile ? (Math.random() < 0.5 ? 1 : -1) : (tx >= game.player.x ? 1 : -1);
    this.speed = 235;
    this.y = Math.round(Math.max(-50, game.cam.y + 20));
    this.x = tx - this.dir * (game.viewW * 0.5 + 90);
    // 폭탄이 앞으로 흘러가는 거리를 미리 계산해서 투하 지점을 당긴다
    const bvx = this.speed * 0.35, bvy = 30;
    // 표적 높이: 폭격기 아래로 내려가며 처음 닿는 땅 (폭격기가 지형 속이면 먼저 빠져나온 뒤부터)
    const gx = clamp(tx, 0, CFG.WORLD_W - 1);
    let gy = Math.max(0, this.y + 12);
    while (gy < T.h && T.solid(gx, gy)) gy++;
    while (gy < T.h && !T.solid(gx, gy)) gy++;
    const hgt = Math.max(10, gy - (this.y + 8));
    const ft = (-bvy + Math.sqrt(bvy * bvy + 2 * CFG.GRAVITY * hgt)) / CFG.GRAVITY;
    const drift = bvx * ft;
    this.drops = [];
    for (let i = 0; i < n; i++) this.drops.push(tx + (i - (n - 1) / 2) * 17 - this.dir * drift);
    if (this.dir < 0) this.drops.reverse();
    this.di = 0; this.done = false; this.t = 0; this.markerY = gy;
    this.snd = SFX.loop('plane', { vol: 0.55 });
    SFX.play('airstrike_incoming', { vol: 0.6 });
  }
  update(dt) {
    const g = this.game;
    this.t += dt;
    this.x += this.dir * this.speed * dt;
    this.snd.set({ pan: g.panAt(this.x), pitch: 1 - 0.06 * clamp((((this.x - (g.cam.x + g.viewW / 2)) / g.viewW) * this.dir) * 2.5, -1, 1) });
    while (this.di < this.drops.length && (this.dir > 0 ? this.x >= this.drops[this.di] : this.x <= this.drops[this.di])) {
      g.addProj('bomb', this.x, this.y + 8, this.dir * this.speed * 0.35, 30, this.owner, { r: 1, dmg: 1 });
      if (this.di === 0) SFX.play('bomb_whistle', { vol: 0.6 });
      this.di++;
    }
    if (this.di >= this.drops.length && Math.abs(this.x - this.tx) > g.viewW * 0.5 + 120) {
      this.done = true;
      this.snd.stop();
    }
  }
  render(ctx, cam) {
    const spr = SPR.plane;
    const x = Math.round(this.x - cam.x), y = Math.round(this.y - cam.y);
    const spr2 = this.hostile ? SPR.plane_e : spr;
    ctx.drawImage(this.dir > 0 ? spr2.r : spr2.l, x - 14, y - 4);
    // 프로펠러 깜빡임
    ctx.fillStyle = Math.floor(this.t * 30) % 2 ? '#ffffff' : '#9a9a9a';
    const px = this.dir > 0 ? x + 12 : x - 13;
    ctx.fillRect(px, y + (Math.floor(this.t * 30) % 2 ? -1 : 1), 1, 3);
    if (this.di < this.drops.length && Math.floor(this.t * 6) % 2) {
      const mx = Math.round(this.tx - cam.x), my = Math.round(this.markerY - cam.y) - 2;
      ctx.fillStyle = '#ff3a3a';
      for (let i = -3; i <= 3; i++) { ctx.fillRect(mx + i, my + i, 1, 1); ctx.fillRect(mx + i, my - i, 1, 1); }
      if (this.hostile) {     // 적 공습: 떨어질 범위를 세로 점선으로 알려 준다
        const hw = (this.drops.length - 1) * 8.5 + 14;
        for (let yy = my - 60; yy < my; yy += 4) { ctx.fillRect(mx - hw, yy, 1, 2); ctx.fillRect(mx + hw, yy, 1, 2); }
        PixelFont.draw(ctx, 'AIR RAID', mx, my - 70, '#ff5a4a', { align: 'center', shadow: '#1a1020' });
      }
    }
  }
}
