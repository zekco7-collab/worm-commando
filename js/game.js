'use strict';
// ─────────────────────────────────────────────────────────────
//  게임 본체: 상태 관리, 갱신, 렌더링
// ─────────────────────────────────────────────────────────────
// 총알 궤적 모양: [색, 지속시간, 점선]
const TRACER = {
  pistol: ['#fff6c0', 0.06, [3, 2]], rifle: ['#ffe46a', 0.06, [4, 2]], mg: ['#ffb04a', 0.05, [4, 3]],
  sniper: ['#ffffff', 0.22, null], shotgun: ['#fff6c0', 0.08, [3, 2]], e_sniper: ['#8ad0ff', 0.25, null],
};
const CRATE_WEIGHTS = [['health', 34], ['weapon', 34], ['radio', 18], ['power', 9], ['gold', 5]];
// 스테이지 바닥을 채우는 것: 물 / 용암 / 구름바다.  a·b·c = 깊이별 색, line = 물결선, foam = 물결 위 반짝임
const LIQUIDS = {
  water: { a: 'rgba(44,104,180,0.74)', b: 'rgba(30,76,150,0.82)', c: 'rgba(18,48,108,0.90)', line: 'rgba(84,150,224,0.88)', foam: '#e4f3ff',
    g1: 'rgba(190,226,255,0.55)', g2: 'rgba(150,200,250,0.35)', amp: 1, sp: 1, death: '물에 빠졌습니다!' },
  lava: { a: 'rgba(255,150,40,0.95)', b: 'rgba(226,78,22,0.96)', c: 'rgba(120,24,14,0.98)', line: 'rgba(255,208,74,0.98)', foam: '#fff6c8',
    g1: 'rgba(255,240,170,0.75)', g2: 'rgba(255,170,60,0.55)', amp: 0.8, sp: 0.45, glow: 'rgba(255,110,30,', death: '용암에 빠졌습니다!' },
  cloud: { a: 'rgba(250,240,240,0.93)', b: 'rgba(240,214,214,0.95)', c: 'rgba(206,176,200,0.97)', line: 'rgba(255,255,255,0.98)', foam: '#ffffff',
    g1: 'rgba(255,255,255,0.7)', g2: 'rgba(255,236,224,0.6)', amp: 3.2, sp: 0.3, death: '구름 아래로 추락했습니다!' },
};

class Game {
  constructor(canvas, ui) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.ui = ui;
    this.viewW = 480; this.viewH = 270;
    if (!Save.data) Save.load();
    this.gfx = Save.data.gfx;          // 그래픽 모드: 'pixel' 도트 / '25d' 2.5D(도트 + 3D 이펙트) / 'clean' 깔끔한 2D
    this.state = 'menu'; this.timeScale = 1; this.time = 0;
    this.cam = { x: 0, y: 0 }; this.shake = 0; this.hitFlash = 0;
    this.fx = new FX();
    this.bgs = {};   // 테마별 배경 (처음 쓸 때 만든다)
    this.seed = 20261205;
    this.projs = []; this.supports = [];
    this.run = { kills: 0, deaths: 0, time: 0 };
    this.diffIdx = 0; this.diff = DIFFS[0];   // 난이도 (0 이지 · 1 하드 · 2 헬)
    this.perk = Save.perks();                 // 산 업그레이드의 효과 수치
    this.loadStage(0, null);
  }

  setView(w, h, cssPx, scale = 1) {
    this.viewW = w; this.viewH = h; this.pxScale = scale;      // pxScale = 게임 픽셀 하나의 기기 픽셀 수
    // 화면 모서리를 살짝 어둡게 (시선이 가운데로 모인다)
    const vg = document.createElement('canvas');
    vg.width = w; vg.height = h;
    const vc = vg.getContext('2d'), grad = vc.createRadialGradient(w / 2, h / 2, h * 0.55, w / 2, h / 2, Math.hypot(w, h) * 0.56);
    grad.addColorStop(0, 'rgba(10,8,24,0)'); grad.addColorStop(1, 'rgba(10,8,24,0.34)');
    vc.fillStyle = grad; vc.fillRect(0, 0, w, h);
    vg._hd = false;
    this.vignette = vg;
    document.documentElement.style.setProperty('--px', cssPx + 'px');
    if (this.player) this.snapCamera();
  }

  // ── 초기화 ────────────────────────────────────────────────
  // carry: 이전 스테이지에서 이어받는 { ammo, lives, radios } (없으면 기본 장비)
  loadStage(idx, carry) {
    for (const p of this.projs) p.kill();
    for (const s of this.supports) s.snd.stop();
    SFX.setHeld(false);
    if (this.player) this.player.resetState();
    this.stageIdx = idx;
    this.diff = DIFFS[this.diffIdx]; this.perk = Save.perks();
    const L = STAGES[idx].build(this.seed + idx * 7919);
    CFG.WORLD_W = L.w; CFG.WORLD_H = L.h; CFG.WATER_Y = L.waterY;
    this.level = L; this.terrain = L.terrain;
    const theme = L.theme || 'front';
    SFX.setSpace(theme === 'cave' ? 'cave' : 'open');
    this.bg = this.bgs[theme] || (this.bgs[theme] = new Background(7, theme));
    const T = this.terrain, gy = (x, y) => T.groundBelow(x, y);
    this.fx.clear();
    this.ui.toasts.innerHTML = '';
    this.projs = []; this.supports = []; this.graves = []; this.timers = [];
    this.timeScale = 1; this.shake = 0; this.hitFlash = 0;
    this.fx.liquid = L.liquid || 'water';
    this.gustOn = false; this.gustState = 'calm'; this.gustDir = 1; this.gustT = L.gust ? rand(...L.gust.first) : 0;

    this.player = new Player(this, L.playerStart.x, gy(L.playerStart.x, L.playerStart.y));
    this.player.grounded = true;
    if (carry) {
      for (const w of WEAPONS) if (carry.ammo[w.id] !== undefined) this.player.ammo[w.id] = carry.ammo[w.id];
      this.player.lives = carry.lives; this.player.radios = carry.radios;
    }
    this.stageCarry = carry ? { ammo: { ...carry.ammo }, lives: carry.lives, radios: carry.radios } : null;
    this.enemies = L.enemies.map((e) => {
      const en = new Enemy(this, e.x, gy(e.x, e.y !== undefined ? e.y : L.surf[e.x] - 30), e.kind, e);
      en.unstick(); en.grounded = true;
      return en;
    });
    this.worms = [this.player, ...this.enemies];
    this.items = L.items.map((it) => new Item(this, it.kind, it.x, gy(it.x, it.y !== undefined ? it.y : L.surf[it.x] - 30), false, it));
    this.barrels = L.barrels.map((b) => new Barrel(this, b.x, gy(b.x, b.y !== undefined ? b.y : L.surf[b.x] - 30)));
    this.checkpoints = L.checkpoints.map((c) => ({ x: c.x, y: gy(c.x, c.y), active: false }));
    this.respawn = { x: this.player.x, y: this.player.y };
    this.wind = 0; this.windTarget = rand(-20, 20); this.windT = 12;
    this.crateT = rand(...CRATE_INTERVAL()) * this.perk.crate; this.gateT = -9;
    this.stats = { kills: 0, total: this.enemies.length, deaths: 0, time: 0, money: 0 };   // money = 이번 출격에서 번 현상금 (클리어해야 정산된다)
    this.payout = null;
    this.hintIdx = 0; this.respawnT = 0;
    this.snapCamera();
  }

  start() {
    this.state = 'play';
    this.hideOverlay();
    this.player.holdFire = true;
    this.toast(STAGES[this.stageIdx].title, 3);
  }
  // 진행 중인 루프음(도화선·폭격기)을 모두 끈다
  stopLoops() {
    for (const p of this.projs) if (p.fuseSnd) { p.fuseSnd.stop(); p.fuseSnd = null; }
    for (const s of this.supports) s.snd.stop();
  }
  // 현재 스테이지를 처음부터 (스테이지 시작 때의 장비, 목숨은 다시 가득)
  restart() {
    const c = this.stageCarry;
    this.loadStage(this.stageIdx, c ? { ammo: { ...c.ammo }, lives: CFG.LIVES, radios: c.radios } : null);
    this.start();
  }
  newRun() {
    this.run = { kills: 0, deaths: 0, time: 0 };
    this.loadStage(0, null);
    this.start();
  }
  nextStage() {
    const p = this.player;
    this.diffIdx = Math.min(this.diffIdx, Math.max(0, Save.maxDiff(this.stageIdx + 1)));   // 다음 스테이지에서 아직 안 열린 난이도면 낮춘다
    this.loadStage(this.stageIdx + 1, { ammo: { ...p.ammo }, lives: p.lives, radios: p.radios });
    Save.data.last = this.stageIdx; Save.save();
    this.start();
  }

  // ── 메뉴 · 월드맵 ─────────────────────────────────────────
  setGfx(mode) {
    this.gfx = Save.data.gfx = GLX.ok ? mode : 'pixel';
    Save.save();
    if (this.onViewChange) this.onViewChange();
  }
  // 도트 해상도 (1 = 기본, 2 = 고해상도). 도트 · 2.5D 모드에서만 쓰인다
  setRes(k) {
    Save.data.pxres = k === 1 ? 1 : 2;
    Save.save();
    if (this.onViewChange) this.onViewChange();
  }
  hdK() { return (this.gfx === 'pixel' || this.gfx === '25d') && Save.data.pxres === 2 ? 2 : 1; }
  leaveStage() {
    this.stopLoops(); SFX.setHeld(false);
    const p = this.player;
    if (p.chargeSnd) { p.chargeSnd.stop(); p.chargeSnd = null; }
    p.resetState();
    this.ui.toasts.innerHTML = '';
  }
  openMenu() {
    this.leaveStage();
    this.state = 'menu';
    Menu.show('main');
    Input.pressed = Object.create(null);
  }
  // at = 웜이 서 있을 스테이지, walkTo = 이어서 걸어갈 스테이지 (방금 깬 다음 스테이지)
  openMap(at = 0, walkTo) {
    this.leaveStage();
    Input.pressed = Object.create(null);
    if (!GLX.ok) { this.state = 'menu'; Menu.show('stages'); return; }     // WebGL이 없으면 목록에서 고른다
    this.state = 'map';
    Menu.hide();
    WorldMap.build();
    WorldMap.open(at, walkTo);
    Save.data.last = walkTo !== undefined && Save.unlocked(walkTo) ? walkTo : at; Save.save();
  }
  updateMap(dt) {
    const act = WorldMap.update(dt, this.state === 'map');
    if (this.state !== 'map' || !act) return;
    if (act.back) this.openMenu();
    else if (act.enter !== undefined) this.mapClick(act.enter);
    else if (act.diff) this.setDiff(Save.diffFor(WorldMap.sel()) + act.diff, WorldMap.sel());
    else if (act.skills) Menu.act('skills');
  }
  // 난이도 고르기. stage 를 주면 그 스테이지에서 열린 범위 안에서만 바뀐다 (이지를 깨야 하드, 하드를 깨야 헬)
  setDiff(d, stage) {
    const max = stage === undefined ? 2 : Math.max(0, Save.maxDiff(stage)), cur = stage === undefined ? Save.data.diff : Save.diffFor(stage);
    d = clamp(d, 0, max);
    if (d === cur) { SFX.play('empty'); return; }
    Save.data.diff = d; Save.save();
    SFX.play('pickup', { vol: 0.35, pitch: 1.1 + d * 0.25 });
  }
  // 맵의 스테이지를 눌렀다: 그 자리에 서 있으면 출격, 아니면 걸어간다
  mapClick(i) {
    if (this.state !== 'map') return;
    if (i === WorldMap.cur && !WorldMap.moving()) { if (Save.unlocked(i)) this.enterStage(i); else SFX.play('empty'); }
    else WorldMap.go(i);
  }
  // 스테이지 시작: 그 스테이지의 기본 보급 + (직전 스테이지에서 막 넘어왔다면) 남겨 온 탄약 중 많은 쪽
  //  d = 난이도 (안 주면 마지막으로 고른 난이도). 그 스테이지에서 아직 안 열린 난이도는 열린 데까지만
  enterStage(i, d) {
    this.diffIdx = clamp(d !== undefined ? d : Save.data.diff, 0, Math.max(0, Save.maxDiff(i)));
    const kit = CFG.STAGE_KITS[i], sc = Save.data.carry;
    let carry = null;
    if (kit || (sc && sc.stage === i)) {
      const ammo = { ...(kit ? kit.ammo : {}) };
      let radios = kit ? kit.radios : 0;
      if (sc && sc.stage === i) {
        for (const [k, v] of Object.entries(sc.ammo || {})) {
          const w = WEAPON_BY_ID[k];
          if (w && Number.isFinite(v)) ammo[k] = Math.max(ammo[k] !== undefined ? ammo[k] : (Number.isFinite(w.ammo) ? w.ammo : 0), v);
        }
        radios = Math.max(radios, sc.radios || 0);
      }
      carry = { ammo, lives: CFG.LIVES, radios };
    }
    this.run = { kills: 0, deaths: 0, time: 0 };
    this.loadStage(i, carry);
    Save.data.last = i; Save.save();
    Input.pressed = Object.create(null);
    this.start();
  }
  // 클리어 기록 저장 (최고 기록 · 다음 스테이지로 가져갈 탄약)
  recordClear() {
    const i = this.stageIdx, d = this.diffIdx, D = Save.data, t = this.stats.time, p = this.player;
    this.newBest = !D.best[i][d] || t < D.best[i][d];
    if (this.newBest) D.best[i][d] = Math.round(t * 10) / 10;
    this.newRank = D.cleared[i] < d + 1;                       // 이 난이도를 처음 깼다 → 다음 난이도가 열린다
    D.cleared[i] = Math.max(D.cleared[i], d + 1);
    // 현상금 정산: 같은 스테이지 · 난이도에서 지금까지 받은 최고액보다 더 번 만큼만 준다 (되풀이해서 돌아도 돈이 불어나지 않는다)
    const got = this.stats.money, gain = Math.max(0, got - D.earned[i][d]);
    D.earned[i][d] = Math.max(D.earned[i][d], got); D.money += gain;
    this.payout = { got, gain };
    const ammo = {};
    for (const w of WEAPONS) if (Number.isFinite(p.ammo[w.id])) ammo[w.id] = p.ammo[w.id];
    D.carry = i < STAGES.length - 1 ? { stage: i + 1, ammo, radios: p.radios } : null;
    Save.save();
  }
  pause() {
    if (this.state !== 'play') return;
    this.pausedGfx = this.gfx;
    const p = this.player;
    if (p.charging) { p.charging = false; if (p.chargeSnd) p.chargeSnd.stop(); p.chargeSnd = null; }
    this.state = 'pause';
    SFX.setHeld(true);
    this.showOverlay('pause');
  }
  resume() { this.state = 'play'; SFX.setHeld(false); this.player.holdFire = true; this.hideOverlay(); }

  // ── 프레임 단위 입력 (일시정지/음소거 등) ──────────────────
  frameInput() {
    const consume = (...codes) => { for (const c of codes) Input.pressed[c] = false; Input.mouse.pressed[0] = false; };
    if (Input.hit('KeyM')) {
      Input.pressed.KeyM = false;
      Save.data.mute = SFX.toggleMute(); Save.save();
      this.toast(Save.data.mute ? '음소거' : '소리 켜짐');
      if (Menu.kind === 'settings') Menu.refresh();
    }
    if (this.state === 'play') {
      if (Input.hit('Escape', 'KeyP')) {
        consume('Escape', 'KeyP');
        if (this.player.targeting) this.player.cancelTargeting(); else this.pause();
      }
      return;
    }
    if (this.state === 'map') return;           // 월드맵 입력은 updateMap 에서
    if (this.state === 'menu' && Menu.kind === 'main') {
      for (let n = 0; n < STAGES.length; n++) {      // 숫자키 1~5: 열린 스테이지로 바로 (보급 지급)
        if (!Input.hit('Digit' + (n + 1))) continue;
        if (!Save.unlocked(n)) { SFX.play('empty'); return; }
        this.enterStage(n);
        return;
      }
    }
    if ((this.state === 'pause' || this.state === 'over') && Input.hit('KeyR')) { consume('KeyR'); this.restart(); return; }
    if (Menu.input()) Input.pressed = Object.create(null);
  }

  // ── 갱신 ──────────────────────────────────────────────────
  update(dt) {
    if (this.state !== 'play') return;
    this.lerpMark();
    this.time += dt;
    this.stats.time += dt;
    const p = this.player;

    // 바람
    const L = this.level;
    if (L.noWind) this.wind = 0;                       // 지하: 바람 없음
    else if (L.gust) this.updateGust(dt);              // 눈보라: 예고 후 몰아치는 돌풍
    else {
      this.windT -= dt;
      if (this.windT <= 0) { this.windT = rand(14, 24); this.windTarget = rand(-CFG.WIND_MAX, CFG.WIND_MAX); }
      this.wind += (this.windTarget - this.wind) * Math.min(1, dt * 0.6);
    }

    p.update(dt);
    for (const e of this.enemies) e.update(dt);
    for (let i = 0; i < this.projs.length; i++) { const pr = this.projs[i]; if (!pr.dead) pr.update(dt); }
    for (const it of this.items) if (!it.dead) it.update(dt);
    for (const b of this.barrels) if (!b.dead) b.update(dt);
    for (const gr of this.graves) gr.update(dt);
    for (const s of this.supports) s.update(dt);
    for (const t of this.timers) { t.t -= dt; if (t.t <= 0 && !t.done) { t.done = true; t.fn(); } }
    if (this.terrain.propDirty.length) this.settleProps();
    this.fx.update(dt, this.terrain);

    this.projs = this.projs.filter((x) => !x.dead);
    this.items = this.items.filter((x) => !x.dead);
    this.barrels = this.barrels.filter((x) => !x.dead);
    this.graves = this.graves.filter((x) => !x.dead);
    this.supports = this.supports.filter((x) => !x.done);
    this.timers = this.timers.filter((x) => !x.done);

    if (!p.dead) {
      this.checkCheckpoints();
      this.checkHints();
      this.checkGoal();
    } else {
      this.respawnT -= dt;
      if (this.respawnT <= 0 && this.state === 'play') {
        if (p.lives > 0) this.respawnPlayer(); else this.gameOver();
      }
    }
    this.spawnCrates(dt);
    this.updateCamera(dt / (this.timeScale || 1));   // 카메라는 슬로모션과 무관하게 실제 시간으로 따라간다
    this.shake = Math.max(0, this.shake - dt * 22);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 1.8);
  }

  // 돌풍 주기: 잠잠(calm) → 예고(warn, 방향을 알려 준다) → 강풍(blow) → 잠잠 …
  //  강풍 중에는 로켓이 크게 휘고(바람 영향 무기), 공중에 뜬 웜도 옆으로 밀린다.
  updateGust(dt) {
    const G = this.level.gust;
    this.gustT -= dt;
    if (this.gustState === 'calm' && this.gustT <= 0) {
      this.gustState = 'warn'; this.gustT = G.warn;
      this.gustDir = Math.random() < (G.bias || 0.5) ? -1 : 1;
      this.toast(`눈보라 돌풍 접근!  ${this.gustDir < 0 ? '◀◀◀ 왼쪽으로' : '오른쪽으로 ▶▶▶'}  분다`, 2.6);
      SFX.play('gust', { vol: 0.7 });
    } else if (this.gustState === 'warn' && this.gustT <= 0) {
      this.gustState = 'blow'; this.gustT = rand(...G.dur); this.gustOn = true;
      this.windTarget = this.gustDir * G.force;
    } else if (this.gustState === 'blow' && this.gustT <= 0) {
      this.gustState = 'calm'; this.gustT = rand(...G.every); this.gustOn = false;
      this.windTarget = this.gustDir * rand(6, 18);
    }
    this.wind += (this.windTarget - this.wind) * Math.min(1, dt * (this.gustOn ? 2.4 : 1.3));
  }

  checkCheckpoints() {
    const p = this.player;
    this.checkpoints.forEach((c, i) => {
      if (c.active || Math.abs(p.x - c.x) > 14 || Math.abs(p.y - c.y) > 40) return;
      for (let k = 0; k <= i; k++) this.checkpoints[k].active = true;
      this.respawn = { x: c.x, y: c.y };
      p.hp = Math.min(p.maxHp, p.hp + 25);
      SFX.play('checkpoint');
      this.toast('체크포인트! 체력 +25 · 이곳에서 재출격합니다');
    });
  }

  progress() { return this.level.prog(this.player.x, this.player.y); }

  checkHints() {
    const H = this.level.hints, pr = this.progress();
    while (this.hintIdx < H.length && pr >= H[this.hintIdx].p) {
      this.toast(H[this.hintIdx].text, 5);
      this.hintIdx++;
    }
  }

  bossAlive() { return this.enemies.find((e) => !e.dead && e.boss); }

  // 보스가 부르는 증원군: 보스 근처의 설 수 있는 땅 위로 떨어진다
  spawnAdds(boss, kinds) {
    const T = this.terrain;
    let n = 0;
    for (const off of [-150, -230, 150, 230, -80, 80]) {
      if (n >= kinds.length) break;
      const x = Math.round(boss.x + off);
      if (x < 12 || x > T.w - 12) continue;
      const gy = T.groundBelow(x, boss.y - 70);
      if (gy >= CFG.WATER_Y - 4 || Math.abs(gy - boss.y) > 70) continue;
      const e = new Enemy(this, x, gy - 46, kinds[n++]);
      e.unstick(); e.alert = true; e.react = 1.2; e.fireCd = rand(1.2, 2);
      e.isAdd = true;                               // 증원군은 현상금이 없다 (보스를 살려 두고 돈을 버는 것을 막는다)
      this.enemies.push(e); this.worms.push(e);
      this.stats.total++;
      this.fx.sparks(e.cx, e.cy, 10, ['#ffffff', '#c8d0e0'], 90);
    }
    if (n) this.toast('적 증원군 도착!', 3);
  }

  checkGoal() {
    const p = this.player, gl = this.level.goal;
    if (!(p.grounded && p.x >= gl.x0 && p.x <= gl.x1 && p.y <= gl.y + 2 && p.y >= gl.y - 30)) return;
    const boss = this.bossAlive();
    if (boss) {                                   // 보스가 살아 있으면 헬기가 내려오지 않는다
      if (this.time - this.gateT > 4) {
        this.gateT = this.time;
        this.toast(boss.name + ' 처치 전에는 탈출할 수 없습니다!', 3);
        SFX.play('empty');
      }
      return;
    }
    if (this.stageIdx < STAGES.length - 1) this.stageClear(); else this.win();
  }

  spawnCrates(dt) {
    this.crateT -= dt;
    if (this.crateT > 0) return;
    this.crateT = rand(...CRATE_INTERVAL()) * this.perk.crate;
    const p = this.player, T = this.terrain;
    if (this.level.noAir) return;                 // 지하에는 보급품이 떨어지지 않는다
    if (p.dead || this.items.filter((i) => i.chute).length >= 2 || this.supports.some((s) => s.cargo)) return;
    // 수송기가 화면 위쪽을 가로질러 날아와 상자를 떨어뜨린다. 떨어질 자리는 수송기 고도에서 땅까지 뚫려 있어야 한다
    const alt = Math.round(this.cam.y + 46);
    for (let tries = 0; tries < 12; tries++) {
      const x = Math.round(clamp(p.x + rand(50, 240) * (Math.random() < 0.7 ? p.facing : -p.facing), 20, CFG.WORLD_W - 20));
      const y0 = alt + 9;
      if (T.solid(x, y0) || T.solid(x, y0 - 9)) continue;
      let gy = Math.max(0, y0); while (gy < T.h && !T.blocks(x, gy)) gy++;
      if (gy >= CFG.WATER_Y - 4 || gy < y0 + 30 || gy > this.cam.y + this.viewH - 10) continue;
      this.supports.push(new SupplyPlane(this, x, gy, pickWeighted(CRATE_WEIGHTS), alt));
      this.toast('보급 수송기가 접근 중입니다!', 2.5);
      return;
    }
  }

  // ── 전투 ──────────────────────────────────────────────────
  addProj(type, x, y, vx, vy, owner, mult) {
    const p = new Projectile(this, type, x, y, vx, vy, owner, mult);
    this.projs.push(p);
    return p;
  }

  // 폭발 지점과 대상 사이를 부서지지 않는 지형(강철·암반)이 가로막는가
  hardCover(x0, y0, x1, y1) {
    const T = this.terrain, d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 2);
    for (let i = 1; i < n; i++) if (isHard(T.matAt(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n))) return true;
    return false;
  }

  // carveR: 지형을 깎는 반경 (기본 = 폭발 반경)
  explode(x, y, r, dmg, owner, kb = 250, carveR = r) {
    r = Math.round(r);
    const debris = carveR > 0 ? this.terrain.carve(x, y, Math.round(carveR)) : [];
    if (carveR > 0) this.checkOre(owner);
    this.fx.explosion(x, y, r, debris);
    if (this.onScreen(x, y, 60)) this.shake = Math.min(10, this.shake + r * 0.2);
    SFX.play(r >= 17 ? 'explosion' : 'explosion_small', { size: clamp(r / 26, 0.3, 2), vol: this.volAt(x, y), pan: this.panAt(x) });
    const R = r * 1.55;
    for (const w of this.worms) {
      if (w.dead) continue;
      const dx = w.cx - x, dy = w.cy - y, d = Math.hypot(dx, dy);
      if (d > R) continue;
      const f = 1 - d / R;
      const cover = this.hardCover(x, y, w.cx, w.cy) ? 0.25 : 1;   // 강철·암반 뒤는 피해와 넉백이 1/4
      let dm = dmg * Math.min(1, f * 1.2) * cover;
      if (w.isPlayer) {
        if (owner && owner.team === 'enemy') dm *= CFG.ENEMY_EXP_MULT;
        else if (owner === w) dm *= this.perk.self;   // 자기 폭발은 절반 (방폭 장갑: 1/4)
        else if (!owner) dm *= 0.7;
      }
      if (dmg > 0) w.hurt(Math.max(1, Math.round(dm)), owner);
      const nx = d > 0.5 ? dx / d : 0, ny = d > 0.5 ? dy / d : -1;
      const k = kb * (0.3 + 0.7 * f) * cover;
      w.knock(nx * k, ny * k - 70 * f - 25);
    }
    for (const b of this.barrels) if (!b.dead && dist(b.x, b.y - 5, x, y) < R) b.ignite(owner);
    for (const p of this.projs) {
      if (p.dead || !p.def.fuse) continue;
      const d = dist(p.x, p.y, x, y);
      if (d < R && d > 0.5) {
        const f = 1 - d / R;
        p.vx += ((p.x - x) / d) * kb * f * 0.8; p.vy += ((p.y - y) / d) * kb * f * 0.8 - 40 * f; p.rest = false;
      }
    }
  }

  // 밑동이 끊긴 소품(나무 · 팻말 · 울타리 · 상자)이 무너져 내린다: 조각이 떨어지고 잎은 흩날린다
  settleProps() {
    for (const f of this.terrain.settleProps()) {
      if (!this.onScreen(f.x, f.y, 80)) continue;
      for (const [x, y, c, leaf] of f.bits) {
        if (leaf) this.fx.add({ kind: 'debris', x, y, vx: rand(-26, 26) + this.wind * 0.3, vy: rand(-24, 12), grav: 0.22, drag: 1.7, life: rand(0.7, 1.5), color: css32(c), size: 1 });
        else this.fx.add({ kind: 'debris', x, y, vx: rand(-22, 22), vy: rand(-50, 0), grav: 1, drag: 0.5, life: rand(0.7, 1.3), color: css32(c), size: Math.random() < 0.25 ? 2 : 1 });
      }
      if (f.n >= 12) {
        this.fx.dust(f.x, f.y, Math.min(8, 2 + (f.n >> 5)), '#c8b89a', 0);
        SFX.play('crumble', { size: clamp(f.n / 260, 0.25, 1), vol: 0.8 * this.volAt(f.x, f.y), pan: this.panAt(f.x) });
      }
    }
  }

  // 폭발 광석이 깎였으면 그 자리에서 잠시 뒤 폭발 → 옆의 광석을 깎고 → 또 폭발 … 광맥을 따라 번진다
  checkOre(owner) {
    const o = this.terrain.oreHit;
    if (!o) return;
    this.terrain.oreHit = null;
    this.fx.sparks(o.x, o.y, 8, ['#fff6b0', '#ffd83a', '#ffae2a'], 110);
    this.later(0.13, () => this.explode(o.x, o.y, 19, 34, owner, 220));
  }

  // 즉발 사격(총알). 웜/드럼통에 맞으면 피해, 지형에 닿으면 chip 반경만큼 깎는다.
  //  o: { dmg, range, chip, kb, pierce(관통), start(총구 거리), style(궤적 모양) }
  bullet(owner, x, y, a, o) {
    const ca = Math.cos(a), sa = Math.sin(a), T = this.terrain;
    const fromEnemy = owner && owner.team === 'enemy';
    const start = o.start || 5, hitW = new Set();
    const shoot = fromEnemy ? [] : this.projs.filter((q) => q.def.shootable && !q.dead);   // 총으로 격추할 수 있는 적 유도탄
    let ex = x + ca * o.range, ey = y + sa * o.range;
    outer:
    for (let s = 0; s < o.range; s++) {
      const px = x + ca * s, py = y + sa * s;
      for (const w of this.worms) {
        if (w === owner || w.dead || hitW.has(w)) continue;
        if (fromEnemy && w.team === 'enemy') continue;          // 적끼리는 총알이 통과
        if (Math.abs(px - w.x) >= (w.hw || 4) || py <= w.y - (w.hh || 12) || py >= w.y) continue;
        hitW.add(w);
        let dm = o.dmg;
        if (w.isPlayer && fromEnemy) dm *= CFG.ENEMY_DMG_MULT;
        const wt = w.t || {};                                  // 보스 특성: armor = 총알 피해 배율, steady = 총알에 밀리지 않는다 (연사로 묶어 둘 수 없다)
        if (wt.armor) dm *= wt.armor;
        w.hurt(Math.max(1, Math.round(dm)), owner);
        if (!wt.steady && !(w.isPlayer && w.rope) && Math.abs(w.vx) < o.kb * 0.8) w.knock(ca * o.kb, sa * o.kb * 0.4 - o.kb * 0.2);
        this.fx.sparks(px, py, 5, ['#ffffff', '#ff6a5a', '#ffe46a'], 80);
        if (!o.pierce) { ex = px; ey = py; break outer; }
      }
      if (shoot.length) {
        const q = shoot.find((qq) => !qq.dead && Math.abs(px - qq.x) < 4.5 && Math.abs(py - qq.y) < 4.5);
        if (q) {
          q.kill();
          this.explode(q.x, q.y, 12, 0, null, 60, 0);
          this.fx.text(q.x, q.y - 8, '격추!', '#ffe46a');
          ex = px; ey = py; break;
        }
      }
      const b = this.barrels.find((bb) => !bb.dead && Math.abs(px - bb.x) < 4 && py > bb.y - 10 && py < bb.y);
      if (b) { b.ignite(owner); ex = px; ey = py; break; }
      if (py > CFG.WATER_Y) { this.fx.splash(px, CFG.WATER_Y, 4); ex = px; ey = py; break; }
      if (T.solid(px, py) && !(s < 8 && isLight(T.matAt(px, py)))) {      // 사수가 서 있는 덤불 · 울타리는 총구가 넘어간다
        ex = px; ey = py;
        if (isBulletproof(T.matAt(px, py)) || px < 0 || px >= T.w) {
          this.fx.sparks(px - ca * 2, py - sa * 2, 4, ['#ffffff', '#c8d0e0'], 90);
          if (this.onScreen(px, py)) SFX.play('ricochet', { vol: 0.25 * this.volAt(px, py), pan: this.panAt(px) });
        } else {
          const debris = T.carve(px, py, o.chip);
          this.checkOre(owner);
          for (const c of debris.slice(0, 4)) this.fx.add({ kind: 'debris', x: px, y: py, vx: rand(-60, 60) - ca * 40, vy: rand(-90, -20), grav: 1, drag: 0.5, life: rand(0.4, 0.8), color: css32(c), size: 1 });
          this.fx.sparks(px - ca * 2, py - sa * 2, 3, ['#fff6c0', '#ffb04a'], 60);
        }
        break;
      }
    }
    const st = TRACER[o.style] || TRACER.pistol;
    this.fx.tracer(x + ca * (start + 2), y + sa * (start + 2), ex, ey, st[0], st[1], st[2]);
    return { x: ex, y: ey };
  }

  // 샷건 (적 샷건병): 산탄 3발
  shotgun(owner, x, y, a, m) {
    SFX.play('shotgun', { vol: owner.isPlayer ? 0.8 : 0.5 * this.volAt(x, y), pan: this.panAt(x) });
    this.fx.muzzle(x + Math.cos(a) * 9, y + Math.sin(a) * 9, a);
    const n = m.n || 3;
    for (let i = 0; i < n; i++) {
      const aa = a + (i - (n - 1) / 2) * 0.045 + rand(-0.015, 0.015);
      this.bullet(owner, x, y, aa, { dmg: 14 * m.dmg, range: 220, chip: Math.round(4 * m.r), kb: 110, start: 5, style: 'shotgun' });
    }
  }

  callAirStrike(tx) {
    this.supports.push(new AirStrike(this, tx));
    this.toast('공습 요청 완료! 폭격기 접근 중...');
  }

  // 적 보스가 부르는 공습: 폭탄 4발. 폭격기가 도착하기 전에 표적 표시와 경보가 먼저 나온다
  enemyAirStrike(boss, tx) {
    this.supports.push(new AirStrike(this, clamp(tx, 30, CFG.WORLD_W - 30), boss, 4));
    this.toast('적 공습 경보! 강철 지붕 아래로 피하세요', 2.6);
  }

  later(t, fn) { this.timers.push({ t, fn, done: false }); }

  // ── 사망 / 재출격 / 승패 ──────────────────────────────────
  onPlayerDeath(cause) {
    const p = this.player;
    this.stats.deaths++;
    this.fx.ghost(p.x, Math.min(p.y, CFG.WATER_Y) - 6);
    p.lives--;
    if (cause !== 'drown') this.graves.push(new Grave(this, p.x, p.y - 4, 'YOU'));
    SFX.play('death');
    this.respawnT = 2.0;
    this.toast(cause === 'drown' ? LIQUIDS[this.level.liquid || 'water'].death : '쓰러졌습니다!');
    // 죽으면 가진 무기 탄약이 모두 절반 (소수점 버림: 1개 → 0개). 권총(무한)은 그대로.
    let lost = 0;
    for (const w of WEAPONS) {
      const a = p.ammo[w.id];
      if (!Number.isFinite(a) || a <= 0) continue;
      p.ammo[w.id] = Math.floor(a * this.perk.keep);
      lost += a - p.ammo[w.id];
    }
    if (lost > 0) this.toast(this.perk.keep > 0.5 ? '무기 탄약을 1/4 잃었습니다' : '무기 탄약을 절반 잃었습니다');
  }

  respawnPlayer() {
    const p = this.player, T = this.terrain;
    let x = Math.round(this.respawn.x), y = T.groundBelow(x, this.respawn.y - 8);
    for (let o = 1; y >= CFG.WATER_Y - 4 && o < 300; o++) {      // 체크포인트 땅이 파였으면 가까운 땅을 찾는다
      const xx = x + (o % 2 ? o : -o);
      if (xx < 6 || xx > T.w - 7) continue;
      const yy = T.groundBelow(xx, this.respawn.y - 8);
      if (yy < CFG.WATER_Y - 4) { x = xx; y = yy; }
    }
    p.x = x; p.y = y; p.unstick();
    p.hp = p.maxHp; p.dead = false; p.vx = 0; p.vy = 0; p.grounded = true;
    p.resetState();
    p.invuln = CFG.RESPAWN_INVULN;
    if (!(p.ammo[p.weaponDef.id] > 0)) p.weapon = 0;
    this.toast(`재출격! 남은 목숨 ${p.lives}`);
  }

  onEnemyDeath(e, cause) {
    this.stats.kills++;
    // 현상금: 어떻게 죽었든(익사 · 추락 포함) 받는다. 난이도가 높을수록 많다
    const pay = e.isAdd ? 0 : Math.round(((e.mid && e.t.midBounty) || e.t.bounty || 0) * this.diff.bounty);
    if (pay) { this.stats.money += pay; this.fx.text(e.x, Math.min(e.y, CFG.WATER_Y) - e.hh - 16, '+$' + pay, '#ffd23a'); }
    const vol = this.volAt(e.x, e.y), pan = this.panAt(e.x);
    SFX.play('death', { vol: 0.45 * vol, pitch: 1.35, pan });
    this.fx.ghost(e.x, Math.min(e.y, CFG.WATER_Y) - 6);
    if (cause !== 'drown') {
      const hm = SPR.helmets[e.kind];   // 헬멧이 튕겨 날아간다
      if (hm) this.fx.add({ kind: 'spr', img: hm, x: e.x, y: e.y - e.hh, vx: rand(-55, 55), vy: rand(-170, -110), grav: 1, drag: 0.4, life: rand(1.8, 2.6) });
      this.graves.push(new Grave(this, e.x, e.y - 4, e.name));
      const ex = e.x, ey = e.y;
      this.later(0.22, () => this.explode(ex, ey - 5, 11, 14, null, 160, 4));
      // 드롭: 보스 = 황금 상자, 그 외 = 구급상자 15% / 그 적이 쓰던 무기의 탄약 40% / 무기 상자 5%
      const r = Math.random(), wid = DROP_AMMO[e.kind];
      let it = null;
      if (e.t.boss) it = new Item(this, 'gold', e.x, e.y - 8, false);
      else if (r < 0.15) it = new Item(this, 'health', e.x, e.y - 8, false);
      else if (r < 0.55 && wid) it = new Item(this, 'ammo', e.x, e.y - 8, false, { w: wid, n: Math.ceil(WEAPON_BY_ID[wid].pack / 2) });
      else if (r < 0.6) it = new Item(this, 'weapon', e.x, e.y - 8, false);
      if (it) { it.vy = -90; this.items.push(it); }
    }
    if (e.t.boss) this.toast(e.name + ' 격파!' + (e.boss ? ' 헬기장으로 가세요' : ''));
    if (this.stats.kills === this.stats.total) this.toast('적을 전멸시켰습니다!');
  }

  gameOver() {
    this.state = 'over';
    this.stopLoops();
    SFX.play('gameover');
    this.showOverlay('over');
  }
  addRunStats() { this.run.kills += this.stats.kills; this.run.deaths += this.stats.deaths; this.run.time += this.stats.time; }
  stageClear() {
    this.state = 'clear';
    this.stopLoops();
    this.player.resetState();
    this.addRunStats();
    this.recordClear();
    SFX.play('victory');
    this.showOverlay('clear');
  }
  win() {
    this.state = 'win';
    this.stopLoops();
    this.player.resetState();
    this.addRunStats();
    this.recordClear();
    SFX.play('victory');
    this.showOverlay('win');
  }

  // ── 카메라 / 유틸 ─────────────────────────────────────────
  camTarget() {
    const p = this.player, vw = this.viewW, vh = this.viewH;
    const mx = Input.mouse.inside ? Input.mouse.x - vw / 2 : 0, my = Input.mouse.inside ? Input.mouse.y - vh / 2 : 0;
    const look = p.targeting ? 0.75 : 0.28;
    let tx = p.x - vw / 2 + clamp(mx * look, -vw * 0.4, vw * 0.4);
    let ty = p.cy - vh * (this.level.camY || 0.55) + clamp(my * look * 0.8, -vh * 0.3, vh * 0.3);
    return this.clampCam(tx, ty);
  }
  clampCam(x, y) {
    const vw = this.viewW, vh = this.viewH;
    x = clamp(x, 0, Math.max(0, CFG.WORLD_W - vw));
    y = vh >= CFG.WORLD_H + 60 ? (CFG.WORLD_H - vh) / 2 : clamp(y, -60, CFG.WORLD_H - vh);
    return { x, y };
  }
  snapCamera() { const t = this.camTarget(); this.cam.x = t.x; this.cam.y = t.y; }
  updateCamera(dt) {
    const t = this.camTarget(), k = 1 - Math.exp(-dt * (this.player.rope ? 7 : 5));
    this.cam.x += (t.x - this.cam.x) * k;
    this.cam.y += (t.y - this.cam.y) * k;
  }
  onScreen(x, y, m = 0) {
    return x > this.cam.x - m && x < this.cam.x + this.viewW + m && y > this.cam.y - m - 40 && y < this.cam.y + this.viewH + m;
  }
  volAt(x, y) {
    const d = Math.hypot(x - (this.cam.x + this.viewW / 2), (y - (this.cam.y + this.viewH / 2)) * 0.7);
    return clamp(1 - (d - this.viewW * 0.45) / 450, 0.1, 1);
  }
  panAt(x) { return clamp((x - (this.cam.x + this.viewW / 2)) / (this.viewW * 0.6), -1, 1) * 0.6; }

  // ── DOM UI ────────────────────────────────────────────────
  toast(text, sec = 3.2) {
    const box = this.ui.toasts;
    while (box.children.length >= 4) box.removeChild(box.firstChild);
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    box.appendChild(el);
    setTimeout(() => el.classList.add('out'), sec * 1000);
    setTimeout(() => el.remove(), sec * 1000 + 400);
  }
  showWeaponLabel() {
    const w = this.player.weaponDef, el = this.ui.wlabel;
    el.innerHTML = `<b>${w.name}</b><span>${w.desc}</span>`;
    el.classList.add('show');
    clearTimeout(this._wl);
    this._wl = setTimeout(() => el.classList.remove('show'), 1800);
  }
  showOverlay(kind) { Menu.show(kind === 'title' ? 'main' : kind); }
  // 타이틀 화면의 마스코트 (게임 스프라이트를 그대로 확대)
  mascot(skin, weapon, angle) {
    const c = document.createElement('canvas');
    c.width = 26; c.height = 18;
    const g = c.getContext('2d');
    const S = SPECIES[SKINS[skin].sp || 'worm'];
    g.drawImage(SPR.worm[skin].normal.idle.r, 11 - S.ax, 17 - S.H);
    g.translate(12, 17 - S.c); g.rotate(angle);
    g.drawImage(SPR[weapon].r, -4, -2);
    return c.toDataURL();
  }
  hideOverlay() { Menu.hide(); }

  // ── 렌더링 ────────────────────────────────────────────────
  // 상태·그래픽 모드에 맞게 캔버스와 이름표를 켜고 끈다
  syncDom() {
    const mapLike = this.state === 'menu' || this.state === 'map';
    const useGL = GLX.ok && (mapLike || (this.gfx === '25d' ? Models.ready : this.gfx !== 'pixel' && Render3D.supports(this.terrain)));
    const cls = `gfx-${this.gfx} st-${this.state} ${useGL ? 'use-gl' : 'use-2d'}`;
    if (cls !== this._cls) { this._cls = cls; document.body.className = cls; }
    Menu.mapLabels(this.state === 'map' && GLX.ok);
    return { mapLike, useGL };
  }
  // ── 스텝 보간 ─────────────────────────────────────────────
  // 물리는 60Hz 고정 스텝이라 화면 주사율과 어긋나면 한 프레임에 0번 · 2번 스텝이 섞여 움직임이 끊겨 보인다.
  // 스텝 직전 위치를 적어 두었다가, 그릴 때만 잠깐 (이전 → 현재) 사이 위치로 바꿔 놓는다.
  lerpMark() {
    const mark = (o) => { o._ix = o.x; o._iy = o.y; };
    for (const w of this.worms) mark(w);
    for (const o of this.projs) mark(o);
    for (const o of this.items) mark(o);
    for (const o of this.supports) mark(o);
    mark(this.cam);
  }
  lerpOn(a) {
    const S = this._lerp || (this._lerp = []);
    S.length = 0;
    if (!(a >= 0 && a < 1)) return;
    const put = (o) => {
      if (o._ix === undefined) return;
      const dx = o.x - o._ix, dy = o.y - o._iy;
      if ((dx === 0 && dy === 0) || Math.abs(dx) > 40 || Math.abs(dy) > 40) return;   // 순간이동은 보간하지 않는다
      S.push(o, o.x, o.y);
      o.x = o._ix + dx * a; o.y = o._iy + dy * a;
    };
    for (const w of this.worms) if (!w.dead && (!w.grounded || w.rope)) put(w);   // 땅 위의 웜은 정수 좌표 그대로
    for (const o of this.projs) put(o);
    for (const o of this.items) put(o);
    for (const o of this.supports) put(o);
    put(this.cam);
  }
  lerpOff() {
    const S = this._lerp;
    for (let i = 0; i < S.length; i += 3) { S[i].x = S[i + 1]; S[i].y = S[i + 2]; }
    S.length = 0;
  }
  render(dt = 1 / 60, alpha = 1) {
    const d = this.syncDom();
    if (d.mapLike) return this.renderNow(d, dt);
    this.lerpOn(alpha);
    try { this.renderNow(d, dt); } finally { this.lerpOff(); }
  }
  renderNow(d, dt) {
    if (d.useGL && d.mapLike) {
      WorldMap.render({ w: GLX.canvas.width, h: GLX.canvas.height, lowW: this.viewW * HD.K, lowH: this.viewH * HD.K, mode: this.gfx === '25d' ? 'pixel' : this.gfx, menu: this.state === 'menu' }, dt);
      return;
    }
    if (d.useGL && this.gfx === '25d') return Render3D.render25(this, dt);   // 도트 화면을 그린 뒤 그 위에 3D 이펙트
    if (d.useGL) {
      Render3D.render(this, dt);
      HDUI.render(this);
      return;
    }
    this.renderPixel();
  }
  // split (2.5D 모드): 먼 배경은 this.bgCanvas, 세계(지형 · 캐릭터)는 this.canvas, 화면 효과 · UI 는 this.uiCanvas 에 따로 그린다.
  // 투사체 · 폭발 · 파티클 · 어둠은 건너뛴다 (WebGL이 그 사이에 그려 넣는다). 반환 = 그릴 때 쓴 카메라
  renderPixel(split) {
    const ctx = this.ctx, vw = this.viewW, vh = this.viewH, T = this.terrain, K = HD.K;
    HD.begin(ctx);                      // 고해상도 도트면 K배 캔버스에 K배로 확대해 그린다 (좌표는 그대로 게임 픽셀)
    if (K > 1) {
      T.ensureHD();
      if (!this.bg._hdWarm) { this.bg._hdWarm = true; HD.warm(this.bg); }     // 배경 그림의 2배 그림을 미리
    }
    let shx = 0, shy = 0;
    if (this.shake > 0.4 && Save.data.shake) { shx = Math.round(rand(-1, 1) * this.shake); shy = Math.round(rand(-1, 1) * this.shake); }
    const cam = { x: Math.round(this.cam.x) + shx, y: Math.round(this.cam.y) + shy };

    let bgc = ctx;                      // 먼 배경을 그릴 곳
    if (split) {
      const layer = (key) => {
        const c = this[key] || (this[key] = document.createElement('canvas'));
        if (c.width !== vw * K || c.height !== vh * K) { c.width = vw * K; c.height = vh * K; }
        c._hd = false;
        return HD.begin(c.getContext('2d'));
      };
      bgc = layer('bgCanvas'); this._uictx = layer('uiCanvas');
      ctx.clearRect(0, 0, vw, vh);
    }
    this.bg.render(bgc, { x: cam.x, y: cam.y - this.level.bgRef }, vw, vh, this.time, this.wind);

    for (const s of this.supports) if (s.renderBack) s.renderBack(bgc, cam);   // 먼 하늘의 수송기

    const sx0 = Math.max(0, cam.x), sy0 = Math.max(0, cam.y);
    const sx1 = Math.min(T.w, cam.x + vw), sy1 = Math.min(T.h, cam.y + vh);
    if (sx1 > sx0 && sy1 > sy0) {
      if (K > 1) {                      // 고해상도: 조각으로 나눠 둔 2배 지형 그림
        if (T.hdBack) HD.drawTiles(ctx, T.hdBack, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 - cam.x, sy0 - cam.y);
        HD.drawTiles(ctx, T.hd, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 - cam.x, sy0 - cam.y);
      } else {
        ctx.drawImage(T.back, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 - cam.x, sy0 - cam.y, sx1 - sx0, sy1 - sy0);
        ctx.drawImage(T.canvas, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 - cam.x, sy0 - cam.y, sx1 - sx0, sy1 - sy0);
      }
    }

    this.renderUpdrafts(ctx, cam);
    this.renderLamps(ctx, cam);
    this.renderGoal(ctx, cam);
    for (const c of this.checkpoints) this.renderFlag(ctx, cam, c.x, c.y, c.active ? '#5ee05a' : '#c8c8d0');
    for (const g of this.graves) g.render(ctx, cam);
    for (const b of this.barrels) b.render(ctx, cam);
    for (const it of this.items) it.render(ctx, cam);
    for (const e of this.enemies) e.render(ctx, cam);
    // 공중 · 로프의 플레이어는 소수 좌표라, 카메라와 따로 반올림하면 1px씩 떨린다 → 카메라 기준으로 한 번만 반올림
    const camP = this.player.grounded && !this.player.rope ? cam : { x: this.cam.x + shx, y: this.cam.y + shy };
    this.player.renderRope(ctx, cam, camP);
    this.player.render(ctx, camP);
    if (!split) for (const p of this.projs) p.render(ctx, cam);
    for (const s of this.supports) s.render(ctx, cam);
    this.fx.render(ctx, cam, split);
    this.renderWater(ctx, cam);
    if (!split) this.renderDark(ctx, cam);
    this.renderGust(ctx, vw, vh);

    let u = ctx;                       // 여기부터는 화면 효과 · UI
    if (split) {
      u = this._uictx;
      u.clearRect(0, 0, vw, vh);
      for (const q of this.projs) {     // 투사체는 WebGL이 그린다: 남은 시간 숫자만 여기서
        if (!q.def.fuse || q.type === 'cluster') continue;
        const n = Math.ceil(q.fuse);
        PixelFont.draw(u, String(n), Math.round(q.x - cam.x), Math.round(q.y - cam.y) - (q.def.fuseFx ? 15 : 10), n <= 1 ? '#ff6a5a' : '#ffffff', { align: 'center', shadow: '#1a1020' });
      }
    }
    if (this.fx.flash > 0.01) { u.fillStyle = `rgba(255,244,214,${this.fx.flash.toFixed(3)})`; u.fillRect(0, 0, vw, vh); }
    if (this.vignette) u.drawImage(this.vignette, 0, 0);

    for (const e of this.enemies) e.renderUI(u, cam);
    this.player.renderAimUI(u, cam);
    this.fx.renderTexts(u, cam);

    this.renderDamage(u, vw, vh);
    if (this.state !== 'menu' && this.state !== 'map') {
      HUD.render(u, this);
      if (this.state === 'play') HUD.crosshair(u, this);
    }
    if (this.player.targeting) {
      u.fillStyle = 'rgba(120,20,20,0.12)'; u.fillRect(0, 0, vw, vh);
    }
    return cam;
  }

  renderWater(ctx, cam) {
    const vw = this.viewW, vh = this.viewH, wy = CFG.WATER_Y - cam.y, t = this.time;
    if (wy >= vh) return;
    const y0 = Math.round(wy), Q = LIQUIDS[this.level.liquid || 'water'], ts = t * Q.sp;
    if (Q.glow) for (let i = 0; i < 6; i++) { ctx.fillStyle = Q.glow + (0.16 - i * 0.025).toFixed(3) + ')'; ctx.fillRect(0, y0 - 6 - i * 7, vw, 7); }   // 용암의 열기
    // 깊이에 따라 3단으로 짙어진다
    ctx.fillStyle = Q.a; ctx.fillRect(0, y0 + 2, vw, 7);
    ctx.fillStyle = Q.b; ctx.fillRect(0, y0 + 9, vw, 9);
    ctx.fillStyle = Q.c; ctx.fillRect(0, y0 + 18, vw, vh);
    // 물결 표면: 열마다 점을 찍으면 그리기 명령이 수천 개가 되므로, 작은 띠 한 장에 써서 한 번에 올린다
    const cloud = this.level.liquid === 'cloud', OY = 8, SH = 28;
    let S = this.waterStrip;
    if (!S || S.w !== vw) {
      const cv = document.createElement('canvas'); cv.width = vw; cv.height = SH; cv._hd = false;
      const sc = cv.getContext('2d'), img = sc.createImageData(vw, SH);
      S = this.waterStrip = { w: vw, cv, sc, img, d: new Uint32Array(img.data.buffer) };
    }
    const C = Q.px || (Q.px = { line: color32(Q.line), foam: color32(Q.foam), b: color32(Q.b), c: color32(Q.c), g1: color32(Q.g1), g2: color32(Q.g2) });
    const d = S.d;
    d.fill(0);
    for (let x = 0; x < vw; x++) {
      const wx = x + cam.x;
      let o = Math.round((Math.sin(wx * 0.06 + ts * 2.2) * 1.2 + Math.sin(wx * 0.13 - ts * 1.4) * 0.8) * Q.amp);
      if (cloud) o = Math.round(-Math.abs(Math.sin(wx * 0.045 + ts * 0.8)) * 7 - Math.abs(Math.sin(wx * 0.11 - ts * 0.5)) * 3) + 4;   // 뭉게뭉게 솟은 구름 윗면
      const top = OY + o, bot = cloud ? OY + 3 : top + 3;
      for (let y = Math.max(0, Math.min(top, bot)), y1 = Math.min(SH, Math.max(top, bot)); y < y1; y++) d[y * vw + x] = C.line;
      if ((wx + Math.floor(ts * 6)) % 9 < 4 && top >= 0 && top < SH) d[top * vw + x] = C.foam;
      // 경계의 점묘 + 표면 아래 반짝임
      if ((wx + ((y0 + 9) & 1)) % 2 === 0) d[(OY + 8) * vw + x] = C.b;
      if ((wx & 1) === 0) d[(OY + 17) * vw + x] = C.c;
      const gl = (wx * 7 + Math.floor(ts * 2.5 + wx * 0.02) * 31) % 47;
      if (gl < 2) { const i = (OY + 5 + (wx % 3)) * vw + x; d[i] = C.g1; if (x + 1 < vw) d[i + 1] = C.g1; }
      else if (gl === 20) { const i = (OY + 12 + (wx % 4)) * vw + x; for (let k = 0; k < 3 && x + k < vw; k++) d[i + k] = C.g2; }
    }
    S.sc.putImageData(S.img, 0, 0);
    ctx.drawImage(S.cv, 0, y0 - OY);
    if (Q.glow && Math.random() < 0.25) {      // 용암에서 튀는 불티
      const bx = cam.x + rand(0, vw);
      this.fx.add({ kind: 'spark', x: bx, y: CFG.WATER_Y, vx: rand(-8, 8), vy: rand(-70, -25), grav: 0.25, drag: 0.6, life: rand(0.5, 1.1), color: choose(['#ffd84a', '#ff8a22', '#fff3a0']), size: 1 });
    }
  }

  // 상승 기류: 위로 흐르는 바람줄기
  renderUpdrafts(ctx, cam) {
    const U = this.level.updrafts;
    if (!U) return;
    const t = this.time;
    for (const u of U) {
      const sx = Math.round(u.x - cam.x), sy = Math.round(u.y - cam.y);
      if (sx > this.viewW || sx + u.w < 0 || sy > this.viewH || sy + u.h < 0) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(sx, sy, u.w, u.h);
      const n = Math.max(4, Math.round(u.w / 5));
      for (let i = 0; i < n; i++) {
        const hx = hash2(i, u.x, 5), len = 5 + Math.floor(hash2(i, u.y, 6) * 9);
        const k = ((t * (70 + hx * 60) + hash2(i, 3, u.x) * u.h) % u.h) / u.h;      // 0(아래) → 1(위)
        const x = sx + 2 + Math.floor(hash2(i, 9, u.x) * (u.w - 4)) + Math.round(Math.sin(t * 3 + i) * 1.2);
        const y = sy + Math.round((1 - k) * u.h);
        ctx.fillStyle = `rgba(255,255,255,${(0.5 * Math.sin(k * Math.PI)).toFixed(2)})`;
        ctx.fillRect(x, y, 1, len);
      }
      // 분출구 표시 (아래쪽 화살표)
      ctx.fillStyle = Math.floor(t * 4) % 2 ? '#ffe46a' : '#c8a83a';
      const ax = sx + (u.w >> 1), ay = Math.min(sy + u.h, Math.round(CFG.WATER_Y - cam.y)) - 8;
      ctx.fillRect(ax, ay - 4, 1, 6); ctx.fillRect(ax - 1, ay - 3, 3, 1); ctx.fillRect(ax - 2, ay - 2, 5, 1);
    }
  }

  // 갱도의 작업등
  renderLamps(ctx, cam) {
    const Lm = this.level.lamps;
    if (!Lm) return;
    for (const l of Lm) {
      const sx = Math.round(l.x - cam.x), sy = Math.round(l.y - cam.y);
      if (sx < -70 || sx > this.viewW + 70 || sy < -70 || sy > this.viewH + 70) continue;
      ctx.fillStyle = '#2a2014'; ctx.fillRect(sx, sy - 5, 1, 5);
      ctx.drawImage(SPR.lamp.r, sx - 2, sy);
    }
  }

  // 어둠: 화면을 어둡게 덮고, 빛이 닿는 곳(플레이어 · 작업등 · 폭발 · 탄 · 경계 중인 적 …)만 구멍을 뚫는다
  renderDark(ctx, cam) {
    const D = this.level.dark;
    if (!D) return;
    const vw = this.viewW, vh = this.viewH, t = this.time;
    if (!this.lightSpr) { this.lightSpr = makeLightSprite(96); this.lightSpr._hd = false; }
    let c = this.darkCv;
    const K = HD.K;
    if (!c || c.width !== vw * K || c.height !== vh * K) { c = this.darkCv = document.createElement('canvas'); c.width = vw * K; c.height = vh * K; c._hd = false; }
    const g = HD.begin(c.getContext('2d'));
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.clearRect(0, 0, vw, vh);
    g.fillStyle = D.color; g.fillRect(0, 0, vw, vh);
    g.globalCompositeOperation = 'destination-out';
    const spr = this.lightSpr;
    const light = (x, y, r, a = 1) => {
      const sx = Math.round(x - cam.x), sy = Math.round(y - cam.y);
      if (sx < -r || sx > vw + r || sy < -r || sy > vh + r) return;
      g.globalAlpha = a; g.drawImage(spr, sx - r, sy - r, r * 2, r * 2);
    };
    const p = this.player;
    if (!p.dead) light(p.cx, p.cy, 88 + Math.round(Math.sin(t * 9) * 1.5));
    if (this.level.lamps) for (const l of this.level.lamps) light(l.x, l.y + 3, 62 + Math.round(Math.sin(t * 7 + l.x) * 2 + Math.sin(t * 13 + l.y) * 1.5), 0.92);
    for (const b of this.fx.blasts) {
      const k = b.t / b.max;
      if (b.muzzle) light(b.x, b.y, 30, 0.85); else light(b.x, b.y, Math.round(b.r * (3.4 - k)), 1 - k * 0.8);
    }
    for (const q of this.projs) light(q.x, q.y, q.def.trail || q.def.fuseFx ? 24 : 13, 0.8);
    for (const e of this.enemies) if (!e.dead && e.alert) light(e.cx, e.cy, e.state === 'aim' ? 38 : e.t.boss ? 44 : 27, 0.8);
    for (const it of this.items) light(it.x, it.y - 5, 15, 0.55);
    for (const b of this.barrels) if (b.fuse >= 0) light(b.x, b.y - 5, 26, 0.9);
    for (const cp of this.checkpoints) light(cp.x, cp.y - 12, cp.active ? 34 : 22, 0.6);
    const gl = this.level.goal;
    light((gl.x0 + gl.x1) / 2, gl.y - 16, 58, 0.9);
    // 용암은 스스로 빛난다
    if (this.level.liquid === 'lava') {
      const wy = Math.round(CFG.WATER_Y - cam.y);
      if (wy < vh + 80) {
        g.fillStyle = '#000';
        g.globalAlpha = 1; g.fillRect(0, wy - 4, vw, vh);
        for (let i = 0; i < 9; i++) { g.globalAlpha = 0.86 - i * 0.095; g.fillRect(0, wy - 4 - (i + 1) * 9, vw, 9); }
      }
    }
    g.globalAlpha = 1;
    ctx.drawImage(c, 0, 0, vw, vh);
    if (!p.dead) {      // 플레이어의 헤드램프: 은은한 노란빛
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.07;
      ctx.fillStyle = '#ffd89a'; fillCircle(ctx, Math.round(p.cx - cam.x), Math.round(p.cy - cam.y), 40);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    // 작업등의 따뜻한 빛
    if (this.level.lamps) {
      ctx.globalCompositeOperation = 'lighter';
      for (const l of this.level.lamps) {
        const sx = Math.round(l.x - cam.x), sy = Math.round(l.y - cam.y) + 3;
        if (sx < -40 || sx > vw + 40 || sy < -40 || sy > vh + 40) continue;
        ctx.globalAlpha = 0.16 + 0.03 * Math.sin(t * 7 + l.x);
        ctx.fillStyle = '#ff9a3a'; fillCircle(ctx, sx, sy, 26);
        ctx.fillStyle = '#ffc86a'; fillCircle(ctx, sx, sy, 13);
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }

  // 돌풍이 불 때 화면을 가로지르는 눈발
  renderGust(ctx, vw, vh) {
    if (!this.level.gust) return;
    const k = clamp(Math.abs(this.wind) / this.level.gust.force, 0, 1);
    if (k < 0.25) return;
    const t = this.time, dir = Math.sign(this.wind) || 1, n = Math.round(34 * k);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < n; i++) {
      const sp = 260 + hash2(i, 1, 7) * 240, len = 5 + Math.floor(hash2(i, 2, 7) * 12);
      const x = (((hash2(i, 3, 7) * (vw + 60) + dir * t * sp) % (vw + 60)) + vw + 60) % (vw + 60) - 30;
      const y = ((hash2(i, 4, 7) * vh + t * (30 + hash2(i, 5, 7) * 40)) % vh);
      ctx.globalAlpha = (0.25 + hash2(i, 6, 7) * 0.4) * k;
      ctx.fillRect(Math.round(x), Math.round(y), len, 1);
    }
    ctx.globalAlpha = 1;
  }

  renderFlag(ctx, cam, x, y, color) {
    const sx = Math.round(x - cam.x), sy = Math.round(y - cam.y);
    if (sx < -20 || sx > this.viewW + 20) return;
    ctx.fillStyle = '#3a3a48'; ctx.fillRect(sx, sy - 20, 1, 20);
    ctx.fillStyle = '#e0e4ea'; ctx.fillRect(sx - 1, sy - 21, 3, 1);
    for (let i = 0; i < 9; i++) {
      const o = Math.round(Math.sin(this.time * 6 - i * 0.7));
      ctx.fillStyle = i === 0 ? '#2a2a34' : color;
      ctx.fillRect(sx + 1 + i, sy - 20 + o, 1, 6);
    }
    ctx.fillStyle = '#4a4a58'; ctx.fillRect(sx - 2, sy - 1, 5, 1);
  }

  // 피격 시 화면 가장자리가 붉게 번쩍인다. 체력이 낮으면 은은하게 계속 깜빡인다.
  renderDamage(ctx, vw, vh) {
    const p = this.player;
    let a = this.hitFlash * 0.6;
    if (this.state === 'play' && !p.dead && p.hp <= 25) a = Math.max(a, 0.14 + 0.08 * Math.sin(this.time * 6));
    if (a <= 0.01) return;
    const t = 3;
    for (let i = 0; i < 6; i++) {
      const o = i * t;
      ctx.fillStyle = `rgba(255,40,30,${(a * (1 - i / 6)).toFixed(3)})`;
      ctx.fillRect(o, o, vw - 2 * o, t); ctx.fillRect(o, vh - o - t, vw - 2 * o, t);
      ctx.fillRect(o, o + t, t, vh - 2 * o - 2 * t); ctx.fillRect(vw - o - t, o + t, t, vh - 2 * o - 2 * t);
    }
  }

  // 광산 승강기 (지하 스테이지의 탈출 지점): 보스가 살아 있으면 위에 매달린 채 잠겨 있다
  renderLift(ctx, cx, gy, gl, cam) {
    const t = this.time, locked = !!this.bossAlive();
    const x0 = Math.round(gl.x0 - cam.x), x1 = Math.round(gl.x1 - cam.x);
    ctx.fillStyle = '#3a3a48'; ctx.fillRect(cx - 12, gy - 120, 2, 120); ctx.fillRect(cx + 11, gy - 120, 2, 120);   // 레일
    ctx.fillStyle = '#23232e'; for (let y = gy - 116; y < gy; y += 12) { ctx.fillRect(cx - 12, y, 2, 1); ctx.fillRect(cx + 11, y, 2, 1); }
    const cy = gy - (locked ? 58 : 0) + (locked ? 0 : Math.round(Math.sin(t * 2) * 0.6));
    ctx.fillStyle = '#6a5a3a'; ctx.fillRect(cx, cy - 120 + (gy - cy), 1, 98);                                       // 케이블
    ctx.fillStyle = '#2a2a34'; ctx.fillRect(cx - 10, cy - 22, 21, 22);
    ctx.fillStyle = '#c8a03a'; ctx.fillRect(cx - 10, cy - 22, 21, 2); ctx.fillRect(cx - 10, cy - 2, 21, 2);
    ctx.fillRect(cx - 10, cy - 22, 2, 22); ctx.fillRect(cx + 9, cy - 22, 2, 22);
    ctx.fillStyle = '#4a4436'; for (let x = cx - 6; x <= cx + 6; x += 4) ctx.fillRect(x, cy - 20, 1, 18);            // 창살
    ctx.fillStyle = locked ? (Math.floor(t * 3) % 2 ? '#ff4a3a' : '#5a1a1a') : '#5ee05a'; ctx.fillRect(cx - 1, cy - 26, 3, 3);
    const on = Math.floor(t * 3) % 2;
    ctx.fillStyle = on ? '#ff4a3a' : '#5a1a1a'; ctx.fillRect(x0 + 1, gy - 2, 2, 2); ctx.fillRect(x1 - 3, gy - 2, 2, 2);
    if (locked) { if (Math.floor(t * 2) % 2) PixelFont.draw(ctx, 'LOCKED', cx, gy - 12, '#ff5a4a', { align: 'center', shadow: '#1a1020' }); }
    else PixelFont.draw(ctx, 'EXIT', cx, gy - 36 + Math.round(Math.sin(t * 4)), '#ffd23a', { align: 'center', shadow: '#1a1020' });
  }

  renderGoal(ctx, cam) {
    const gl = this.level.goal, t = this.time;
    const cx = Math.round((gl.x0 + gl.x1) / 2 - cam.x), gy = Math.round(gl.y - cam.y);
    if (cx < -80 || cx > this.viewW + 80) return;
    if (gl.kind === 'lift') return this.renderLift(ctx, cx, gy, gl, cam);
    // 헬기장 H 마크
    ctx.fillStyle = '#ffd23a';
    ctx.fillRect(cx - 6, gy + 1, 2, 3); ctx.fillRect(cx + 4, gy + 1, 2, 3); ctx.fillRect(cx - 4, gy + 2, 8, 1);
    // 경고등
    const on = Math.floor(t * 3) % 2;
    ctx.fillStyle = on ? '#ff4a3a' : '#5a1a1a';
    ctx.fillRect(gl.x0 - cam.x + 1, gy - 2, 2, 2); ctx.fillRect(gl.x1 - cam.x - 3, gy - 2, 2, 2);
    // 헬리콥터
    const locked = !!this.bossAlive();
    const hx = cx + 4, hy = gy - (locked ? 62 : 44) + Math.round(Math.sin(t * 2) * 2);
    ctx.fillStyle = '#3e5a24'; fillCircle(ctx, hx, hy, 7);
    ctx.fillStyle = '#5d7f3a'; fillCircle(ctx, hx, hy - 1, 6);
    ctx.fillStyle = '#bfe3ff'; fillCircle(ctx, hx + 3, hy - 2, 3);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(hx + 3, hy - 4, 1, 1);
    ctx.fillStyle = '#4a6a2e'; ctx.fillRect(hx - 22, hy - 2, 16, 3); ctx.fillRect(hx - 24, hy - 7, 3, 8);
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(hx - 8, hy + 9, 17, 1); ctx.fillRect(hx - 4, hy + 6, 1, 3); ctx.fillRect(hx + 4, hy + 6, 1, 3);
    ctx.fillRect(hx, hy - 10, 1, 3);
    const rl = 4 + Math.round(Math.abs(Math.sin(t * 22)) * 15);
    ctx.fillStyle = '#d8d8d8'; ctx.fillRect(hx - rl, hy - 10, rl * 2 + 1, 1);
    const tr = Math.floor(t * 20) % 2;
    ctx.fillRect(hx - 23, hy - 9 + tr * 2, 1, 4 - tr * 2);
    if (locked) {
      if (Math.floor(t * 2) % 2) PixelFont.draw(ctx, 'LOCKED', cx, gy - 18, '#ff5a4a', { align: 'center', shadow: '#1a1020' });
    } else PixelFont.draw(ctx, 'EXIT', cx, gy - 18 + Math.round(Math.sin(t * 4)), '#ffd23a', { align: 'center', shadow: '#1a1020' });
  }
}

function CRATE_INTERVAL() { return CFG.CRATE_INTERVAL; }

// 빛 스프라이트: 가운데가 진하고 가장자리로 갈수록 옅어지는 원 (계단식 + 점묘 → 도트 느낌)
function makeLightSprite(R) {
  const c = document.createElement('canvas');
  c.width = c.height = R * 2;
  const g = c.getContext('2d'), img = g.createImageData(R * 2, R * 2), d = img.data;
  const B = [[0, 2], [3, 1]];
  for (let y = 0; y < R * 2; y++) for (let x = 0; x < R * 2; x++) {
    const k = Math.hypot(x - R + 0.5, y - R + 0.5) / R;
    if (k >= 1) continue;
    let a = k < 0.42 ? 1 : 1 - Math.pow((k - 0.42) / 0.58, 1.25);
    const q = a * 6, f = Math.floor(q);
    a = (f + ((q - f) * 4 > B[y & 1][x & 1] + 0.5 ? 1 : 0)) / 6;
    const i = (y * R * 2 + x) * 4;
    d[i + 3] = Math.round(clamp(a, 0, 1) * 255);
  }
  g.putImageData(img, 0, 0);
  return c;
}
