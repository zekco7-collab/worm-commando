'use strict';
// ─────────────────────────────────────────────────────────────
//  3D 모델 (코드로 생성). 모델 공간: x = 앞(오른쪽), y = 위, z = 화면 앞쪽. 단위 = 게임 픽셀
//   웜은 몸통 / 머리(뜬 눈 · 감은 눈) 메시로 나눠 굽고, 그릴 때 따로 움직여 애니메이션한다.
// ─────────────────────────────────────────────────────────────
const Models = {
  ready: false, worm: {}, held: {}, proj: {}, item: {}, misc: {},

  init() {
    if (this.ready || !GLX.ok) return;
    const I = M4.ident(), T = M4.trans, G = () => new Geo(), mk = (g) => GLX.mesh(g);

    // ── 웜 ──
    for (const [name, sk] of Object.entries(SKINS)) {
      const P = BODY_PAL[sk.body];
      if (sk.sp === 'ladybug') {          // 무당벌레: 빨간 반구 등딱지 + 검은 점 + 검은 머리
        const b = G();
        b.sphere(M4.trs(-0.6, 1.0, 0, 0, 0, 0, 4.7, 4.6, 4.3), P.b, 1, 14, 0, 0.5).cyl(T(-0.6, 0.6, 0), P.d, 4.5, 4.4, 0.5, 14);
        b.box(T(-0.6, 5.3, 0), P.k, 7.6, 0.5, 0.3);                                         // 등딱지 가운데 금
        for (const [x, y, z] of [[-2.9, 4.0, 1.9], [0.9, 4.5, 1.7], [-1.0, 2.9, 3.6], [2.2, 2.6, 3.1], [-3.6, 2.4, 2.9]]) for (const s of [-1, 1]) b.sphere(T(x, y, z * s), P.s, 0.95, 8);
        for (const x of [-3.0, -0.6, 1.8]) for (const s of [-1, 1]) b.box(T(x, 0.45, s * 3.6), P.k, 0.55, 0.9, 0.55);
        const hd = (blink) => {
          const h = G().sphere(I, P.n, 2.1, 12);
          for (const s of [-1, 1]) {
            if (blink) h.box(T(1.75, 0.4, s * 1.0), P.k, 0.4, 0.3, 1.0); else h.sphere(T(1.5, 0.45, s * 1.05), P.w, 0.7, 8);
            h.box(M4.trs(1.3, 2.3, s * 0.8, 0, 0, -0.5), P.k, 0.3, 1.8, 0.3);                 // 더듬이
          }
          return mk(h);
        };
        this.worm[name] = { body: mk(b), head: hd(false), blink: hd(true), hx: 3.7, hy: 2.2 };
        continue;
      }
      if (sk.sp === 'beetle') {           // 장수풍뎅이: 큼직한 갈색 등딱지 + 앞으로 솟은 뿔
        const b = G();
        b.sphere(M4.trs(-1.6, 5.2, 0, 0, 0, 0, 7.4, 4.9, 5.6), P.b, 1, 16).sphere(M4.trs(-2.2, 6.6, 0, 0, 0, 0, 5.6, 3.6, 4.4), P.l, 1, 12)
          .sphere(M4.trs(-1.6, 3.2, 0, 0, 0, 0, 7.0, 2.6, 5.2), P.d, 1, 12).box(T(-2.0, 10.1, 0), P.k, 9.5, 0.45, 0.35);
        for (const x of [-5.4, -1.8, 1.8]) for (const s of [-1, 1]) b.box(M4.trs(x, 1.3, s * 4.9, s * 0.35, 0, 0), P.k, 0.9, 2.9, 0.9);
        const hd = (blink) => {
          const h = G().sphere(M4.scale(2.9, 2.6, 2.9), P.n, 1, 12);
          h.cyl(M4.trs(1.2, 1.3, 0, 0, 0, -0.85), P.n, 1.05, 0.5, 6.6, 8).cyl(M4.trs(6.0, 5.6, 0, 0, 0, 0.2), P.n, 0.5, 0.15, 1.9, 6)       // 뿔 + 갈라진 끝
            .cyl(M4.trs(0.2, 2.2, 0, 0, 0, -0.25), P.d, 0.7, 0.2, 2.2, 6);                                                                  // 가슴의 작은 뿔
          for (const s of [-1, 1]) { if (blink) h.box(T(2.5, 0.2, s * 1.5), P.k, 0.4, 0.3, 1.0); else h.sphere(T(2.2, 0.3, s * 1.6), P.w, 0.75, 8); }
          return mk(h);
        };
        this.worm[name] = { body: mk(b), head: hd(false), blink: hd(true), hx: 6.6, hy: 4.3 };
        continue;
      }
      const body = G();
      body.sphere(T(-5.4, 1.3, 0), P.d, 1.3, 8).sphere(T(-3.8, 1.7, 0), P.d, 1.8, 10).sphere(T(-2.0, 2.3, 0), P.s, 2.3, 10)
        .sphere(T(-0.4, 3.7, 0), P.b, 2.7, 12).sphere(T(0.5, 5.7, 0), P.b, 2.9, 12)
        .sphere(M4.trs(1.6, 5.2, 0, 0, 0, 0, 1.6, 2.2, 2.0), P.l, 1, 10);                       // 밝은 배
      if (sk.vest) {
        body.cyl(T(0.4, 4.3, 0), sk.vest.a, 3.15, 3.2, 2.6, 12, false);
        body.cyl(T(0.4, 5.3, 0), sk.vest.A, 3.3, 3.3, 0.6, 12, false);
      }
      const head = (blink) => {
        const h = G();
        h.sphere(I, P.b, 3.3, 14).sphere(M4.trs(1.2, -0.9, 0, 0, 0, 0, 2.3, 1.9, 2.5), P.l, 1, 10);     // 머리 + 밝은 주둥이
        for (const s of [-1, 1]) {
          if (blink) h.box(M4.trs(2.75, 0.8, s * 1.4, 0, s * 0.35, 0), P.k, 0.6, 0.35, 1.5);
          else { h.sphere(T(2.2, 0.85, s * 1.4), P.w, 1.25, 10); h.sphere(T(3.05, 0.9, s * 1.5), P.p, 0.62, 8); }
        }
        h.sphere(M4.trs(3.0, -1.35, 0, 0, 0, 0, 0.55, 0.3, 0.9), P.m, 1, 8);                    // 입
        if (sk.gear === 'helmet') {
          h.sphere(T(-0.15, 0.5, 0), sk.gp.h, 3.72, 14, 0, 0.5);
          h.cyl(T(-0.15, 0.35, 0), sk.gp.H, 4.0, 3.9, 0.6, 14);
          h.sphere(T(1.1, 3.2, 0), sk.gp.H, 0.7, 6);
        } else {      // 머리띠 + 뒤로 날리는 끈
          h.cyl(T(0, 1.15, 0), sk.gp.h, 3.42, 3.3, 1.2, 14, false);
          h.box(M4.trs(-4.3, 1.5, 0.7, 0, 0.3, 0.35), sk.gp.H, 2.6, 0.9, 0.4).box(M4.trs(-4.5, 0.9, -0.5, 0, -0.2, -0.3), sk.gp.h, 2.8, 0.9, 0.4);
        }
        return mk(h);
      };
      this.worm[name] = { body: mk(body), head: head(false), blink: head(true) };
    }

    // ── 월드맵의 주인공: 머리가 크고 눈이 반짝이는 2등신 지렁이 + 코만도의 X자 탄띠 ──
    {
      const P = BODY_PAL.player, gp = SKINS.player.gp, belt = '#6e4424', brass = '#f2c84a', tip = '#b8642a', blush = '#ff6f96';
      const b = G();
      b.sphere(T(-6.4, 2.7, 0), P.d, 0.85, 8).sphere(T(-5.3, 1.7, 0), P.d, 1.35, 8).sphere(T(-3.6, 1.9, 0), P.s, 2.1, 10)      // 끝이 살짝 말려 올라간 꼬리
        .sphere(M4.trs(0, 4.0, 0, 0, 0, 0, 3.4, 4.0, 3.3), P.b, 1, 14)                                                           // 통통한 몸
        .sphere(M4.trs(1.4, 3.6, 0, 0, 0, 0, 2.2, 3.0, 2.4), P.l, 1, 10);                                                         // 밝은 배
      for (const s of [-1, 1]) {          // 탄띠 두 줄: 기울인 고리 둘이 가슴과 등에서 X자로 엇갈린다
        const ring = M4.mul(T(0, 4.1, 0), M4.rotX(s * 0.62));
        b.cyl(M4.mul(ring, T(0, -0.7, 0)), belt, 3.72, 3.72, 1.4, 18, false);
        for (const th of [-1.5, -1.0, -0.5, 0.5, 1.0, 1.5]) {                              // 꽂아 둔 총알 (앞 · 옆)
          const at = M4.mul(ring, T(Math.cos(th) * 3.84, -0.52, Math.sin(th) * 3.84));
          b.cyl(at, brass, 0.3, 0.3, 0.8, 6).cyl(M4.mul(at, T(0, 0.8, 0)), tip, 0.3, 0.17, 0.3, 6);
        }
      }
      b.sphere(M4.trs(3.72, 4.1, 0, 0, 0, 0, 0.5, 0.8, 0.8), brass, 1, 8);                                                         // 엇갈리는 자리의 버클
      const head = (blink) => {
        const h = G();
        h.sphere(M4.scale(3.9, 3.7, 3.95), P.b, 1, 16).sphere(M4.trs(2.0, -1.7, 0, 0, 0, 0, 1.9, 1.4, 2.3), P.l, 1, 10);           // 큰 머리 + 밝은 주둥이
        for (const s of [-1, 1]) {
          if (blink) {                    // 감은 눈: ∧ 모양으로 웃는다
            for (const d of [-1, 1]) h.box(M4.trs(3.45, 0.35, s * 1.6 + d * 0.42, d * 0.6), P.k, 0.9, 0.38, 1.05);
          } else {                        // 뜬 눈: 세로로 긴 큰 눈동자 + 반짝이는 점 둘
            h.sphere(M4.trs(2.75, 0.3, s * 1.62, 0, 0, 0, 1.0, 1.32, 1.3), P.w, 1, 12);
            h.sphere(M4.trs(3.38, 0.25, s * 1.6, 0, 0, 0, 0.56, 1.04, 0.98), P.p, 1, 10);
            h.sphere(T(3.78, 0.75, s * 1.6 + 0.36), P.w, 0.4, 8).sphere(T(3.86, -0.17, s * 1.6 - 0.28), P.w, 0.2, 6);
          }
          h.sphere(M4.trs(2.5, -1.25, s * 2.68, 0, 0, 0, 0.6, 0.48, 0.66), blush, 1, 8);                                            // 볼 터치
        }
        h.sphere(M4.trs(3.72, -1.85, 0, 0, 0, 0, 0.3, 0.36, 0.56), P.m, 1, 8);                                                     // 작은 입
        h.cyl(T(0, 1.75, 0), gp.h, 3.58, 2.84, 1.0, 16, false);                                                                   // 머리띠
        h.sphere(T(-3.35, 2.2, 0), gp.H, 0.8, 8);                                                                                   //  매듭과 뒤로 날리는 끈
        h.box(M4.trs(-5.0, 2.1, 0.8, 0, 0.3, 0.35), gp.H, 3.0, 1.0, 0.4).box(M4.trs(-5.2, 1.3, -0.6, 0, -0.2, -0.3), gp.h, 3.2, 1.0, 0.4);
        return mk(h);
      };
      this.worm.hero = { body: mk(b), head: head(false), blink: head(true), hx: 0.9, hy: 10.4 };
    }

    // ── 손에 든 무기 (손잡이가 원점, +x 방향이 총구) ──
    const dark = '#2e3038', steel = '#8a8f9c', wood = '#8a5a30', olive = '#5d7f3a';
    const tube = (g, len, r, col, x0 = 0) => g.cyl(M4.trs(x0, 0, 0, 0, 0, -Math.PI / 2), col, r, r, len, 10);
    this.held.w_pistol = mk(G().box(T(2.2, 0.3, 0), dark, 4.2, 1.5, 1.1).box(T(0.6, -1.1, 0), '#4a3a30', 1.3, 2.2, 1.0));
    this.held.w_rifle = mk(G().box(T(3, 0.2, 0), dark, 9.5, 1.5, 1.1).box(T(-2.6, -0.3, 0), wood, 3.2, 1.8, 1.0).box(T(2, -1.4, 0), '#1e2026', 1.2, 2.2, 0.9).box(T(8.5, 0.3, 0), steel, 2.2, 0.7, 0.7));
    this.held.w_mg = mk(G().box(T(3.5, 0.2, 0), dark, 11, 1.9, 1.3).box(T(-2.8, -0.2, 0), wood, 3, 2, 1.1).box(T(2.4, -1.7, 0), '#5a5a3a', 2.6, 2.4, 1.5).box(T(9.8, 0.3, 0), steel, 3, 0.8, 0.8));
    this.held.w_sniper = mk(G().box(T(4, 0.1, 0), '#3a3f2e', 12, 1.2, 1.0).box(T(-3, -0.3, 0), wood, 3.4, 1.8, 1.0).box(T(10.5, 0.15, 0), steel, 3.5, 0.6, 0.6)
      .cyl(M4.trs(1.2, 1.3, 0, 0, 0, -Math.PI / 2), '#1e2026', 0.7, 0.7, 4.4, 8));
    this.held.w_shotgun = mk(G().box(T(3, 0.2, 0), '#55585f', 8.5, 1.4, 1.2).box(T(-2.4, -0.4, 0), wood, 3.2, 1.9, 1.1).box(T(3.4, -0.8, 0), wood, 3.2, 0.9, 1.3));
    this.held.w_bazooka = mk(tube(tube(G(), 11, 1.5, olive, -4), 1.2, 1.95, '#3e5a24', 6.2).box(T(0.5, -1.6, 0), '#3e5a24', 1.2, 2, 1));
    this.held.w_mlrs = mk(G().box(T(2, 0.4, 0), '#4a5a66', 7.5, 3.6, 3.4).box(T(5.9, 0.4, 0), '#1e2026', 0.4, 2.8, 2.8).box(T(0, -1.9, 0), dark, 1.3, 1.8, 1.1));
    this.held.w_homing = mk(tube(tube(G(), 10.5, 1.4, '#d8dce6', -4), 1.6, 1.5, '#d83a3a', 6.5).box(T(-2, 1.6, 0), '#3a3f4a', 2.4, 1.0, 1.0).box(T(0.5, -1.6, 0), dark, 1.2, 2, 1));
    this.held.w_ehoming = mk(tube(tube(G(), 10, 1.4, '#7a2a30', -4), 1.6, 1.5, '#ffd23a', 6).box(T(0.5, -1.6, 0), dark, 1.2, 2, 1));
    this.held.w_mega = mk(tube(tube(tube(G(), 11.5, 2.1, '#6a3ca0', -4), 1.4, 2.6, '#c070ff', 7.5), 1, 2.4, '#3c1c66', -4.5).box(T(0.5, -2.2, 0), dark, 1.3, 2, 1.1));
    this.held.grenade = mk(G().sphere(I, '#4a7a3a', 1.9, 10).cyl(T(0, 1.6, 0), '#c8c8d0', 0.6, 0.6, 1, 6).box(T(0.9, 2.2, 0), '#d8d8e0', 1.6, 0.3, 0.3));
    this.held.cluster = mk(G().sphere(I, '#c8443a', 2.0, 10).cyl(M4.trs(0, -0.5, 0), '#f4d03a', 2.06, 2.06, 1.0, 10, false).cyl(T(0, 1.7, 0), '#c8c8d0', 0.6, 0.6, 1, 6));
    const dyn = G();
    for (const z of [-1.1, 0, 1.1]) dyn.cyl(T(0, 0, z), '#c8302a', 0.9, 0.9, 6, 8);
    dyn.cyl(T(0, 2.2, 0), '#3a2a20', 2.1, 2.1, 0.8, 8, false).cyl(T(0, 6, 0), '#e8e0c8', 0.2, 0.2, 2, 4);
    this.held.dynamite = mk(dyn);
    this.held.radio = mk(G().box(T(0, 3, 0), '#4a6a3a', 5, 6, 2.4).box(T(0, 3.6, 1.25), '#1e2a1a', 3.4, 2, 0.2).cyl(T(1.6, 6, 0), '#c8c8d0', 0.25, 0.2, 6, 4).sphere(T(-1.4, 1.4, 1.3), '#ff4a3a', 0.6, 6));

    // ── 투사체 (+x 방향으로 날아간다) ──
    const rocket = (len, r, body, nose, fin) => {
      const g = tube(G(), len, r, body, -len / 2);
      g.cyl(M4.trs(len / 2, 0, 0, 0, 0, -Math.PI / 2), nose, r, 0, r * 2.2, 10);
      for (let k = 0; k < 4; k++) g.box(M4.mul(M4.rotX((k * Math.PI) / 2), T(-len / 2 + r * 0.8, r * 1.3, 0)), fin, r * 1.8, r * 1.6, 0.3);
      return mk(g);
    };
    this.proj.rocket = rocket(6, 1.3, '#c8ccd6', '#d83a3a', '#5a5f6c');
    this.proj.minirocket = rocket(3.6, 0.8, '#d8c890', '#ff8a22', '#6a5f4c');
    this.proj.homing = rocket(7, 1.4, '#e8ecf4', '#3a8aff', '#3a4a7a');
    this.proj.e_homing = rocket(6, 1.3, '#7a2a30', '#ffd23a', '#3a1a1e');
    this.proj.mega = rocket(8.5, 2.3, '#6a3ca0', '#e0a0ff', '#3c1c66');
    this.proj.grenade = this.held.grenade; this.proj.cluster = this.held.cluster; this.proj.dynamite = this.held.dynamite;
    this.proj.bomblet = mk(G().sphere(I, '#f4d03a', 1.2, 8).sphere(T(0.6, 0.6, 0), '#c8443a', 0.6, 6));
    const bomb = G().sphere(M4.scale(3.2, 1.9, 1.9), '#3a3f4a', 1, 10);
    for (let k = 0; k < 4; k++) bomb.box(M4.mul(M4.rotX((k * Math.PI) / 2 + 0.78), T(-3.2, 1.5, 0)), '#6a707c', 1.8, 1.8, 0.3);
    this.proj.bomb = mk(bomb);

    // ── 아이템 · 소품 (바닥 가운데가 원점) ──
    const crate = (c1, c2) => G().box(T(0, 4, 0), c1, 8, 8, 8).box(T(0, 4, 0), c2, 8.3, 1.2, 8.3).box(T(0, 4, 0), c2, 1.2, 8.3, 8.3);
    this.item.health = mk(G().box(T(0, 4, 0), '#f2f2f6', 8.4, 8, 8).box(T(0, 4, 4.1), '#e8383d', 5.2, 1.7, 0.4).box(T(0, 4, 4.1), '#e8383d', 1.7, 5.2, 0.4)
      .box(T(0, 8.2, 0), '#e8383d', 5.2, 0.4, 1.7).box(T(0, 8.2, 0), '#e8383d', 1.7, 0.4, 5.2));
    this.item.weapon = mk(crate('#a87440', '#5a3a1c'));
    this.item.gold = mk(crate('#ffd23a', '#fff6c0').sphere(T(0, 9.4, 0), '#fff6c0', 1.2, 6));
    this.item.ammo = mk(G().box(T(0, 2.6, 0), '#5a7a3a', 7, 5.2, 5).box(T(0, 5.3, 0), '#3e5a24', 7.3, 0.6, 5.3).box(T(0, 2.6, 2.55), '#f4d03a', 3, 1.6, 0.2));
    this.item.radio = this.held.radio;
    const core = G();
    core.cyl(T(0, 0, 0), '#e07aff', 0, 3.2, 3.6, 6).cyl(T(0, 3.6, 0), '#c050f0', 3.2, 0, 3.6, 6);
    this.item.power = mk(core);
    const chute = G().sphere(T(0, 0, 0), '#f2f2f6', 8, 12, 0, 0.5);
    for (let k = 0; k < 6; k += 2) chute.sphere(M4.rotY((k * Math.PI) / 3 + 0.5), '#e8383d', 8.08, 6, 0.04, 0.5);
    this.misc.chute = mk(chute);
    this.misc.barrel = mk(G().cyl(I, '#c8302a', 3.3, 3.3, 9.5, 12).cyl(T(0, 3.6, 0), '#f4d03a', 3.42, 3.42, 1.6, 12, false).cyl(T(0, 9.4, 0), '#7a1c1a', 3.5, 3.5, 0.4, 12)
      .cyl(T(0, 0, 0), '#7a1c1a', 3.5, 3.5, 0.5, 12));
    this.misc.grave = mk(G().box(T(0, 3, 0), '#9a9aa8', 5, 6, 1.8).cyl(M4.trs(0, 6, -0.9, Math.PI / 2), '#9a9aa8', 2.5, 2.5, 1.8, 10).box(T(0, 5, 1.0), '#5a5a68', 2.6, 0.6, 0.2).box(T(0, 5, 1.0), '#5a5a68', 0.6, 2.8, 0.2));
    this.misc.pole = mk(G().cyl(I, '#4a4a58', 0.45, 0.45, 20, 6).sphere(T(0, 20.4, 0), '#e0e4ea', 0.9, 6).cyl(I, '#5a5a68', 2, 1.6, 0.8, 8));
    this.misc.flag = mk(G().tris([0, 0, 0, 9, -3, 0.6, 0, -6, 0, 0, 0, 0, 0, -6, 0, 9, -3, -0.6], I, '#ffffff'));
    const heli = G();
    heli.sphere(M4.scale(8, 6.4, 5.6), '#5d7f3a', 1, 14).sphere(M4.trs(3.6, 1, 0, 0, 0, 0, 4.4, 4, 4.9), '#bfe3ff', 1, 10)
      .box(T(-13, 1, 0), '#4a6a2e', 16, 2.6, 2).box(M4.trs(-21, 4, 0, 0, 0, -0.3), '#3e5a24', 2.4, 8, 0.8)
      .cyl(T(0, 6, 0), '#2a2a2a', 0.5, 0.5, 3.2, 6);
    for (const z of [-3.6, 3.6]) heli.box(T(0, -8.4, z), '#2a2a2a', 16, 0.6, 0.6).box(T(-3, -7, z), '#2a2a2a', 0.5, 2.6, 0.5).box(T(3, -7, z), '#2a2a2a', 0.5, 2.6, 0.5);
    this.misc.heli = mk(heli);
    this.misc.rotor = mk(G().box(T(0, 0, 0), '#d8d8d8', 38, 0.3, 1.6).box(T(0, 0, 0), '#d8d8d8', 1.6, 0.3, 38));
    this.misc.tailRotor = mk(G().box(I, '#d8d8d8', 0.3, 7, 1));
    const lift = G();
    for (const [x, z] of [[-10, -6], [10, -6], [-10, 6], [10, 6]]) lift.box(T(x, 11, z), '#c8a03a', 1.4, 22, 1.4);
    lift.box(T(0, 0.6, 0), '#3a3a48', 21, 1.2, 13).box(T(0, 21.6, 0), '#c8a03a', 21, 1.4, 13);
    for (let x = -6; x <= 6; x += 4) lift.box(T(x, 11, -6), '#4a4436', 0.6, 20, 0.6);
    this.misc.lift = mk(lift);
    this.misc.rail = mk(G().box(T(-11.5, 60, -7), '#3a3a48', 1.6, 120, 1.6).box(T(11.5, 60, -7), '#3a3a48', 1.6, 120, 1.6));
    this.misc.lamp = mk(G().cyl(T(0, 0, 0), '#2a2014', 0.3, 0.3, 5, 4).cyl(T(0, -3.2, 0), '#4a3a20', 2.6, 1, 2.2, 8).sphere(T(0, -3.6, 0), '#ffe6a0', 1.5, 8));
    const plane = (c1, c2) => mk(G().sphere(M4.scale(13, 3, 3), c1, 1, 10).box(T(1, 0.4, 0), c2, 6, 0.7, 26).box(T(-11, 0.6, 0), c2, 3.4, 0.5, 9).box(M4.trs(-11.5, 2.6, 0, 0, 0, -0.25), c2, 3, 4.4, 0.6)
      .sphere(M4.trs(5, 1.6, 0, 0, 0, 0, 3.2, 1.7, 1.9), '#bfe3ff', 1, 8));
    this.misc.plane = plane('#6a7a8c', '#4a5868'); this.misc.plane_e = plane('#7a2a30', '#3a1a1e');
    // 보급 수송기: 통통한 동체 + 높은 날개 + 엔진 4개 (프로펠러는 따로 돌린다)
    const cargo = G().sphere(M4.scale(20, 4.6, 4.4), '#8a9a6a', 1, 12).sphere(M4.trs(-1, -1.5, 0, 0, 0, 0, 17.5, 3.4, 4.0), '#5f6d48', 1, 10)
      .box(T(2, 4.1, 0), '#55633f', 8.5, 0.9, 46).box(T(-17.5, 3.2, 0), '#55633f', 5, 0.6, 15).box(M4.trs(-18, 6.4, 0, 0, 0, -0.32), '#6f7d54', 5, 7.5, 0.7)
      .sphere(M4.trs(14.4, 1.9, 0, 0, 0, 0, 3.6, 1.9, 2.9), '#bfe3ff', 1, 8).box(T(-9, 0.4, 0), '#f2f2e8', 1.5, 7.2, 8.3);
    for (const ez of [-17, -9, 9, 17]) cargo.sphere(M4.trs(5, 2.9, ez, 0, 0, 0, 3.6, 1.25, 1.25), '#353c2a', 1, 8);
    this.misc.cargo = mk(cargo);
    this.misc.prop = mk(G().box(I, '#e8e8e8', 0.3, 8, 1));
    this.misc.sphere = mk(G().sphere(I, '#ffffff', 1, 12));
    this.misc.box = mk(G().box(I, '#ffffff', 1, 1, 1));
    this.misc.ghost = mk(G().sphere(T(0, 3, 0), '#ffffff', 3, 10).cyl(I, '#ffffff', 2.2, 3, 3, 10, false).sphere(T(1.6, 3.6, 2.4), '#2a2040', 0.6, 6).sphere(T(-1.0, 3.6, 2.6), '#2a2040', 0.6, 6));
    this.misc.hook = mk(G().box(I, '#e8e8f0', 3, 3, 3).box(I, '#2a2a34', 4.2, 1.2, 1.2).box(I, '#2a2a34', 1.2, 4.2, 1.2));
    this.ready = true;
  },
};

// 웜 한 마리 그리기 (게임 화면과 월드맵 공용).  base = 발밑 위치까지의 변환 (모델 공간 y-up 기준)
//  a: { skin, facing(-1|1 → yaw는 호출 쪽에서 base에 포함), frame, t, walk, blink, flash, outline }
function drawWormModel(base, a) {
  const W = Models.worm[a.skin] || Models.worm.grunt;
  let sx = 1, sy = 1, lean = 0, hy = 0, hx = 0, tilt = 0;
  const br = Math.sin(a.t * 3.7) * 0.03;
  switch (a.frame) {
    case 'walk1': sx = 0.86; sy = 1.1; hy = 0.5; break;
    case 'walk2': sx = 1.12; sy = 0.92; hx = 0.9; hy = -0.5; break;
    case 'jump': sx = 0.9; sy = 1.14; lean = -0.12; hy = 0.6; break;
    case 'fall': sx = 0.94; sy = 1.08; lean = 0.2; tilt = 0.25; hy = 0.5; break;
    case 'hurt': sx = 1.1; sy = 0.9; lean = -0.2; tilt = -0.3; break;
    case 'land': sx = 1.22; sy = 0.74; hy = -2.0; break;
    default: sy = 1 + br; sx = 1 - br * 0.6; hy = br * 6;
  }
  const o = { flash: a.flash || 0, outline: a.outline || 0, tint: a.tint, alpha: a.alpha, emis: a.emis };
  const body = M4.mul(base, M4.mul(M4.rotZ(lean), M4.scale(sx, sy, 1)));
  GLX.drawMesh(W.body, body, o);
  // 머리 위치: 지렁이는 몸 위(0.9, 9), 다른 벌레는 모델에 적힌 자리 (머리가 덜 까딱거린다)
  const bug = W.hx !== undefined, HX = bug ? W.hx : 0.9, HY = bug ? W.hy : 9.0, q = bug ? 0.35 : 1;
  const head = M4.mulAll(base, M4.rotZ(lean), M4.trans(HX * sx + hx * q, HY * sy + hy * q, 0), M4.rotZ(tilt * q));
  GLX.drawMesh(a.blink ? W.blink : W.head, head, o);
}
