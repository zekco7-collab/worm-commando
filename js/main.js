'use strict';
// ─────────────────────────────────────────────────────────────
//  진입점: 화면 크기 맞추기 + 고정 스텝 메인 루프
// ─────────────────────────────────────────────────────────────
(function () {
  const canvas = document.getElementById('game'), glc = document.getElementById('gl'), hdc = document.getElementById('hd');
  Save.load();
  SFX.setVolume(Save.data.vol); SFX.setMuted(Save.data.mute);
  // WebGL2 (깔끔한 2D · 2.5D 모드와 월드맵). 못 쓰면 도트 모드만 남긴다
  try { if (GLX.init(glc)) Models.init(); } catch (e) { GLX.ok = false; console.warn('WebGL 초기화 실패 — 도트 모드로 실행합니다:', e.message); }
  if (!GLX.ok) Save.data.gfx = 'pixel';
  Sprites.init();
  Input.init(canvas);
  Input.onFirstGesture = () => SFX.init();

  const ui = {
    toasts: document.getElementById('toasts'),
    wlabel: document.getElementById('wlabel'),
    overlay: document.getElementById('overlay'),
    maplabels: document.getElementById('maplabels'),
    mapinfo: document.getElementById('mapinfo'),
    hd: hdc,
  };
  const game = new Game(canvas, ui);
  window.GAME = game;
  Menu.init(game, ui);

  // 정수배 확대: 내부 해상도 높이를 약 270px로 맞추고 기기 픽셀 단위로 딱 떨어지게 키운다
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const devW = Math.round(window.innerWidth * dpr), devH = Math.round(window.innerHeight * dpr);
    const K = HD.K = game.hdK();          // 고해상도 도트: 게임 픽셀 하나를 K×K 칸으로
    const s = K * Math.max(1, Math.round(devH / (270 * K)));   // 한 칸이 기기 픽셀 정수 개가 되게
    const vw = Math.ceil(devW / s), vh = Math.ceil(devH / s);
    canvas.width = vw * K; canvas.height = vh * K;
    canvas.style.width = (vw * s) / dpr + 'px';
    canvas.style.height = (vh * s) / dpr + 'px';
    for (const c of [glc, hdc]) {      // WebGL · 고해상도 UI 캔버스는 기기 픽셀 그대로
      c.width = vw * s; c.height = vh * s;
      c.style.width = canvas.style.width; c.style.height = canvas.style.height;
    }
    game.setView(vw, vh, s / dpr, s);
  }
  window.addEventListener('resize', resize);
  game.onViewChange = resize;         // 그래픽 모드 · 도트 해상도가 바뀌면 캔버스를 다시 맞춘다
  resize();
  game.openMenu();

  window.addEventListener('blur', () => game.pause());

  let last = performance.now(), acc = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    game.frameInput();
    if (game.state === 'play') {
      // 슬로모션은 스텝 수를 줄이지 않고 스텝 길이를 줄인다 (화면이 끊기지 않게)
      acc += dt;
      let n = 0;
      while (acc >= CFG.STEP && n < 6) {
        game.update(CFG.STEP * game.timeScale);
        Input.endStep();
        acc -= CFG.STEP;
        n++;
      }
      if (n >= 6) acc = 0;
    } else {
      game.time += dt;
      acc = 0;
      if (game.state === 'menu' || game.state === 'map') game.updateMap(dt);
      Input.endStep();
    }
    // 물리 스텝 사이의 남은 시간만큼 위치를 보간해서 그린다 (로프·투사체가 끊겨 보이지 않게)
    game.render(dt, game.state === 'play' ? acc / CFG.STEP : 1);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
