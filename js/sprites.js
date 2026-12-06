'use strict';
// ─────────────────────────────────────────────────────────────
//  도트 스프라이트: 문자열 맵 + 팔레트 → 캔버스로 굽기
//  '.' = 투명. 모든 스프라이트는 "오른쪽을 보는" 방향으로 정의한다.
// ─────────────────────────────────────────────────────────────
const SPR = {};

// hd = false 로 부르면 고해상도 그림(_hd)을 함께 굽지 않는다
function bakeSprite(rows, pal, hd = true) {
  const h = rows.length, w = rows[0].length;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      if (ch === '.' || !pal[ch]) continue;
      g.fillStyle = pal[ch];
      g.fillRect(x, y, 1, 1);
    }
  }
  // 고해상도 도트용 2배 그림: 글자 격자에서 바로 굽는다 (그린 그림을 되읽지 않는다 → 게임 도중 멈칫하지 않는다)
  c._hd = hd ? bakeSprite(rows2x(rows), pal, false) : false;
  return c;
}
function flipCanvas(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const g = c.getContext('2d');
  g.translate(src.width, 0); g.scale(-1, 1); g.drawImage(src, 0, 0);
  if (src._hd) c._hd = flipCanvas(src._hd);       // 고해상도 그림도 같이 뒤집는다
  return c;
}
// 글자 격자를 2배로 (Scale2x): 대각선으로 이어지는 계단을 반 칸으로 줄인다. 반환 = 글자 배열의 배열
function rows2x(rows) {
  const h = rows.length, w = rows[0].length, out = [];
  const at = (x, y, e) => (x < 0 || y < 0 || x >= w || y >= h ? e : rows[y][x]);
  for (let y = 0; y < h; y++) {
    const r0 = [], r1 = [];
    for (let x = 0; x < w; x++) {
      const E = rows[y][x], B = at(x, y - 1, '.'), H = at(x, y + 1, '.'), D = at(x - 1, y, '.'), F = at(x + 1, y, '.');
      const ok = B !== H && D !== F;
      r0.push(ok && D === B ? D : E, ok && B === F ? F : E);
      r1.push(ok && D === H ? D : E, ok && H === F ? F : E);
    }
    out.push(r0, r1);
  }
  return out;
}
// 고해상도 웜 몸통 (가로세로 2배). 계단을 다듬은 뒤, 작은 그림에서는 넣지 못한 것을 더한다:
//  · 눈: 네모 반듯한 흰자 + 한쪽으로 쏠린 눈동자 + 눈동자의 반짝임(g)
//  · 몸: 밝은 면과 그늘 사이에 중간색(B · L)을 한 줄씩 넣어 둥글게
function wormRows2x(rows) {
  const g = rows2x(rows), h = rows.length, w = rows[0].length;
  const eye = (c) => c === 'w' || c === 'p';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = rows[y][x];
    if (!eye(c)) continue;
    const X = x * 2, Y = y * 2;
    g[Y][X] = g[Y][X + 1] = g[Y + 1][X] = g[Y + 1][X + 1] = c;      // 눈은 계단 다듬기에서 뺀다
    if (c === 'p') { if (rows[y][x + 1] === 'w') g[Y][X + 1] = 'g'; else if (rows[y][x - 1] === 'w') g[Y][X] = 'g'; }   // 흰자 쪽 위 귀퉁이에 반짝임
    else if (!eye(rows[y + 1][x]) && rows[y + 1][x] !== 'k') {      // 흰자 아래 모서리를 둥글게
      if (!eye(rows[y][x - 1])) g[Y + 1][X] = rows[y + 1][x];
      if (!eye(rows[y][x + 1])) g[Y + 1][X + 1] = rows[y + 1][x];
    }
  }
  const H = g.length, W = g[0].length, src = g.map((r) => r.slice());
  const touch = (x, y, c) => (y > 0 && src[y - 1][x] === c) || (y < H - 1 && src[y + 1][x] === c) || (x > 0 && src[y][x - 1] === c) || (x < W - 1 && src[y][x + 1] === c);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (src[y][x] !== 'b') continue;
    if (touch(x, y, 'd')) g[y][x] = 'B'; else if (touch(x, y, 'l')) g[y][x] = 'L';
  }
  return g;
}
const mixHex = (a, b, t) => {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16), m = (s) => Math.round(lerp((p >> s) & 255, (q >> s) & 255, t));
  return '#' + ((1 << 24) | (m(16) << 16) | (m(8) << 8) | m(0)).toString(16).slice(1);
};
function bakeBoth(rows, pal) { const r = bakeSprite(rows, pal); return { r, l: flipCanvas(r) }; }

// ── 웜 ─────────────────────────────────────────────────────
//  k 외곽선 · b 몸 · d 그늘 · l 하이라이트 · s 마디 · w 흰자 · p 눈동자 · m 입
const WORM_FRAMES = {
  idle: [
    '......kkkkk.',
    '.....klllbbk',
    '.....kwwbwwk',
    '.....kwpbwpk',
    '.....kbbbbbk',
    '.....kbbmmbk',
    '.....ksbbbdk',
    '.....kbbbbdk',
    '....kbsbbbdk',
    '.kkkkbbbbbdk',
    'kblbbsbbbdk.',
    'kddddddddk..',
    '.kkkkkkkk...',
  ],
  idle2: [   // 숨쉬기: 살짝 눌린다
    '............',
    '......kkkkk.',
    '.....klllbbk',
    '.....kwwbwwk',
    '.....kwpbwpk',
    '.....kbbbbbk',
    '.....kbbmmbk',
    '.....ksbbbdk',
    '....kbsbbbdk',
    '.kkkkbbbbbdk',
    'kblbbsbbbdk.',
    'kddddddddk..',
    '.kkkkkkkk...',
  ],
  walk1: [   // 자벌레 걸음: 꼬리를 당겨 등이 솟는다
    '............',
    '......kkkkk.',
    '.....klllbbk',
    '.....kwwbwwk',
    '.....kwpbwpk',
    '.....kbbbbbk',
    '.....kbbmmbk',
    '..kkkkbbbbdk',
    '.kblbsbbbbdk',
    '.kbdkkbbbbdk',
    'kbdk.kbbbbdk',
    'kddk.kddddk.',
    '.kk...kkkk..',
  ],
  walk2: [   // 등이 가장 높이 솟은 순간
    '............',
    '......kkkkk.',
    '.....klllbbk',
    '.....kwwbwwk',
    '.....kwpbwpk',
    '.....kbbbbbk',
    '...kkkbbmmbk',
    '..kblbsbbbdk',
    '..kbdkkbbbdk',
    '.kbdk.kbbbdk',
    '.kbdk.kbbbdk',
    '.kddk.kdddk.',
    '..kk...kkk..',
  ],
  jump: [   // 뛰어오름: 몸이 길게 늘어난다
    '......kkkkk.',
    '.....klllbbk',
    '.....kwwbwwk',
    '.....kwpbwpk',
    '.....kbbbbbk',
    '.....kbbmmbk',
    '.....ksbbbdk',
    '.....kbbbbdk',
    '.....kbsbbdk',
    '......kbbbdk',
    '......kbsdk.',
    '.......kddk.',
    '........kk..',
  ],
  fall: [    // 떨어짐: 꼬리가 들리고 입을 벌린다
    '......kkkkk.',
    '.....klllbbk',
    '.....kwwbwwk',
    '.....kpwbpwk',
    '.....kbbbbbk',
    '.kk..kbmmmbk',
    'kblk.kbmmmdk',
    'kbdbkksbbbdk',
    '.kdbbbbbbbdk',
    '..kdbsbbbbdk',
    '...kdddddddk',
    '....kkkkkkk.',
    '............',
  ],
  hurt: [    // 맞았을 때: 눈을 질끈 감는다
    '......kkkkk.',
    '.....klllbbk',
    '.....kkbbbkk',
    '.....kbkbkbk',
    '.....kbbbbbk',
    '.....kbmmmbk',
    '.....ksmmbdk',
    '.....kbbbbdk',
    '....kbsbbbdk',
    '.kkkkbbbbbdk',
    'kblbbsbbbdk.',
    'kddddddddk..',
    '.kkkkkkkk...',
  ],
  land: [    // 착지: 납작하게 눌린다
    '............',
    '............',
    '......kkkkk.',
    '.....klllbbk',
    '.....kwwbwwk',
    '.....kwpbwpk',
    '.....kbbmmbk',
    '....kbsbbbdk',
    '...kbbbbbbdk',
    'kkkkbsbbbbdk',
    'kblbbbbbbbdk',
    'kdddddddddk.',
    '.kkkkkkkkk..',
  ],
};
// ── 작은 지렁이 (플레이어 · 일반 병사). 위의 큰 그림은 보스가 쓴다 ──
const WORM_S_FRAMES = {
  idle: [
    '.....kkkk.',
    '....kllbbk',
    '....kwwbwk',
    '....kwpbpk',
    '....kbbbbk',
    '....kbmmbk',
    '....ksbbdk',
    '...kbsbbdk',
    '.kkkbbbbdk',
    'kblbsbddk.',
    '.kkkkkkk..',
  ],
  idle2: [
    '..........',
    '.....kkkk.',
    '....kllbbk',
    '....kwwbwk',
    '....kwpbpk',
    '....kbbbbk',
    '....kbmmbk',
    '...kbsbbdk',
    '.kkkbbbbdk',
    'kblbsbddk.',
    '.kkkkkkk..',
  ],
  walk1: [
    '..........',
    '.....kkkk.',
    '....kllbbk',
    '....kwwbwk',
    '....kwpbpk',
    '....kbmmbk',
    '.kkkkbbbdk',
    'kblbsbbbdk',
    'kbdkkbbbdk',
    'kdk.kdddk.',
    '.k...kkk..',
  ],
  walk2: [
    '..........',
    '.....kkkk.',
    '....kllbbk',
    '....kwwbwk',
    '....kwpbpk',
    '..kkkbmmbk',
    '.kblsbbbdk',
    '.kbdkkbbdk',
    '.kbk.kbbdk',
    '.kdk.kddk.',
    '..k...kk..',
  ],
  jump: [
    '.....kkkk.',
    '....kllbbk',
    '....kwwbwk',
    '....kwpbpk',
    '....kbmmbk',
    '....ksbbdk',
    '....kbbbdk',
    '....kbsbdk',
    '.....kbdk.',
    '.....kdk..',
    '......k...',
  ],
  fall: [
    '.....kkkk.',
    '....kllbbk',
    '....kwwbwk',
    '....kpwbpk',
    '.k..kbmmbk',
    'kbk.kbmmdk',
    'kbdkksbbdk',
    '.kdbbbbbdk',
    '..kdsbbbdk',
    '...kddddk.',
    '....kkkk..',
  ],
  hurt: [
    '.....kkkk.',
    '....kllbbk',
    '....kkbbkk',
    '....kbkkbk',
    '....kbbbbk',
    '....kmmmbk',
    '....ksmbdk',
    '...kbsbbdk',
    '.kkkbbbbdk',
    'kblbsbddk.',
    '.kkkkkkk..',
  ],
  land: [
    '..........',
    '..........',
    '.....kkkk.',
    '....kllbbk',
    '....kwwbwk',
    '....kwpbpk',
    '....kbmmbk',
    '..kkbsbbdk',
    'kkbbsbbbdk',
    'kblbbbdddk',
    '.kkkkkkkk.',
  ],
};
const GEAR_S = {
  bandanaA: ['..........', '...Hhhhhh.', '..hH......', '.h........'],
  bandanaB: ['..........', '..hHhhhhh.', '.h........', '..........'],
  helmet:   ['.....hhhh.', '....hhhhhh', '...Hhhhhhh'],
};

// ── 다른 벌레들: 몸통 그림 + 다리 한 줄 (걸을 때 다리만 번갈아 바뀐다) ──
//  b 등딱지 · d 그늘 · l 윤기 · s 점무늬 · n 머리(검은 부분) · w 눈
function bugFrames(body, hurt, legA, legB, legUp) {
  const f = (b, leg) => b.concat([leg]);
  return { idle: f(body, legA), idle2: f(body, legA), walk1: f(body, legB), walk2: f(body, legA), jump: f(body, legUp), fall: f(body, legUp), hurt: f(hurt, legA), land: f(body, legA) };
}
const LADYBUG_BODY = [
  '...kkkk...',
  '.kkbllbk..',
  'kbbsbbbkk.',
  'kbbbbsbkwk',
  'kdbsbbdknk',
  '.kkkkkkkk.',
];
const BEETLE_BODY = [
  '...............kk.',
  '....kkkkk.....knk.',
  '..kklllbbkk..knk..',
  '.kllbbbbbbdkknk...',
  'kblbbbbbbbdknnk...',
  'kbbbbbbbbbdknwnk..',
  'kbbbbbbbbddknnnk..',
  'kdbbbbbbdddknnk...',
  '.kddddddddkkkk....',
  '..kkkkkkkkk.......',
];
const BUG_FRAMES = {
  ladybug: bugFrames(LADYBUG_BODY, LADYBUG_BODY.map((r) => r.replace('w', 'n')), '..k..k.k..', '.k..k.k...', '..........'),
  beetle: bugFrames(BEETLE_BODY, BEETLE_BODY.map((r) => r.replace('w', 'n')), '..k..k..k..k......', '.k..k..k..k.......', '...k..k..k........'),
};
const WORM_HEAD_OFF = { idle: 0, idle2: 1, walk1: 1, walk2: 1, jump: 0, fall: 0, hurt: 0, land: 2 };

const GEAR = {
  bandanaA: ['............', '....Hhhhhhh.', '...hH.......', '..h.........'],
  bandanaB: ['............', '...hHhhhhhh.', '..h.........', '............'],
  helmet:   ['......hhhh..', '.....hhhhhh.', '....Hhhhhhhh'],
  vest: ['............', '............', '............', '............', '............',
         '......aaaaa.', '......aAaAa.', '......aaaaa.', '.....aaaaaa.'],
};

const BANDANA_A = ['idle', 'idle2', 'hurt', 'land', 'fall'];   // 머리띠 끝이 늘어진 프레임 (나머지는 뒤로 날린다)
const BODY_PAL = {
  player: { k: '#3b1626', b: '#f7a1b5', d: '#d06a86', l: '#ffd6e0', w: '#ffffff', p: '#1a1020', s: '#e588a0', m: '#8a2a44' },
  enemy:  { k: '#22183a', b: '#b9a6ee', d: '#8a72c8', l: '#e2d8ff', w: '#ffffff', p: '#1a1020', s: '#a08cdc', m: '#3a2466' },
  heavy:  { k: '#1c1430', b: '#9d8ad6', d: '#6f5aa8', l: '#c9bcf5', w: '#ffffff', p: '#1a1020', s: '#8674c0', m: '#30204e' },
  foreman: { k: '#2a1c08', b: '#e0a848', d: '#a87428', l: '#ffe0a0', w: '#ffffff', p: '#1a1020', s: '#c48c38', m: '#5a3410' },
  icebreaker: { k: '#0e2238', b: '#8ad0f0', d: '#4a94c8', l: '#e0f6ff', w: '#ffffff', p: '#1a1020', s: '#6ab4e0', m: '#1a3a5a' },
  admiral: { k: '#0e0e1c', b: '#7a84a8', d: '#4a5278', l: '#b8c2e0', w: '#fff2c0', p: '#c81e2a', s: '#636c92', m: '#1c1e38' },
  warlord: { k: '#2a0e12', b: '#d8685a', d: '#9c3836', l: '#ffb09a', w: '#fff2c0', p: '#1a1020', s: '#b84c46', m: '#4a1014' },
  ladybug: { k: '#1a1020', b: '#e23a30', d: '#a82030', l: '#ff8f70', s: '#1a1020', n: '#2e2838', w: '#ffffff', p: '#1a1020', m: '#1a1020' },
  beetle:  { k: '#1c1008', b: '#7a4a24', d: '#52300f', l: '#b8824a', s: '#52300f', n: '#3a2414', w: '#ffe9a8', p: '#1a1020', m: '#1c1008' },
};
const SKINS = {
  player:    { body: 'player', gear: 'bandana', gp: { h: '#e8383d', H: '#a8202a' } },
  // sp = 종(種). 안 적으면 작은 지렁이. 보스는 큰 지렁이
  pistol:    { body: 'enemy', gear: 'helmet', gp: { h: '#9aa0ac', H: '#5a5f6c' } },
  ladybug:   { sp: 'ladybug', body: 'ladybug' },
  beetle:    { sp: 'beetle', body: 'beetle' },
  grunt:     { body: 'enemy', gear: 'helmet', gp: { h: '#5d7f3a', H: '#3e5a24' } },
  grenadier: { body: 'enemy', gear: 'helmet', gp: { h: '#a8743a', H: '#6a4520' } },
  gunner:    { body: 'enemy', gear: 'helmet', gp: { h: '#3a3a48', H: '#d83a3a' } },
  rifleman:  { body: 'enemy', gear: 'helmet', gp: { h: '#4a6a8a', H: '#2e4660' } },
  sniper:    { body: 'enemy', gear: 'helmet', gp: { h: '#8a7a4a', H: '#3a5a2a' } },
  heavy:     { sp: 'bigworm', body: 'heavy', gear: 'helmet', gp: { h: '#8a929c', H: '#4a525c' }, vest: { a: '#5a626c', A: '#2e333a' } },
  bomber:    { body: 'enemy', gear: 'helmet', gp: { h: '#c8443a', H: '#f4d03a' } },
  rocketeer: { body: 'enemy', gear: 'helmet', gp: { h: '#e8e8f0', H: '#d83a3a' } },
  foreman:   { sp: 'bigworm', body: 'foreman', gear: 'helmet', gp: { h: '#ffd23a', H: '#fff6c0' }, vest: { a: '#6a4a2e', A: '#2e241a' } },
  icebreaker: { sp: 'bigworm', body: 'icebreaker', gear: 'helmet', gp: { h: '#f0f4fa', H: '#b8c8dc' }, vest: { a: '#3a4a66', A: '#1e2738' } },
  admiral:   { sp: 'bigworm', body: 'admiral', gear: 'helmet', gp: { h: '#1e2230', H: '#ffd23a' }, vest: { a: '#2a3050', A: '#ffd23a' } },
  warlord:   { sp: 'bigworm', body: 'warlord', gear: 'helmet', gp: { h: '#f0c848', H: '#a87a1c' }, vest: { a: '#4a3238', A: '#24161c' } },
};

function buildWormSkin(skin) {
  const spName = skin.sp || 'worm', S = SPECIES[spName], bug = !!BUG_FRAMES[spName];
  const FR = bug ? BUG_FRAMES[spName] : spName === 'bigworm' ? WORM_FRAMES : WORM_S_FRAMES, GR = spName === 'bigworm' ? GEAR : GEAR_S;
  const out = {};
  for (const variant of ['normal', 'blink', 'flash']) {
    const pal = Object.assign({}, BODY_PAL[skin.body]);
    if (variant === 'blink') { if (pal.n) pal.w = pal.n; else { pal.w = pal.b; pal.p = pal.k; } }
    if (variant === 'flash') { pal.b = '#ffffff'; pal.d = '#e8e0f0'; pal.l = '#ffffff'; pal.s = '#f2ecf8'; }
    out[variant] = {};
    // 고해상도용 색: 반짝임 · 중간 음영
    const pal2 = Object.assign({ g: variant === 'blink' ? pal.p : '#ffffff', B: mixHex(pal.b, pal.d, 0.5), L: mixHex(pal.b, pal.l, 0.5) }, pal);
    for (const fname of Object.keys(FR)) {
      const ho = WORM_HEAD_OFF[fname];
      // k = 1: 원래 크기, k = 2: 고해상도 (같은 그림을 2배 격자로 다시 굽는다)
      const build = (k) => {
        const c = document.createElement('canvas');
        c.width = S.W * k; c.height = S.H * k;
        const g = c.getContext('2d'), R = k === 1 ? (rows) => rows : rows2x;
        if (bug) { g.drawImage(bakeSprite(R(FR[fname]), pal, false), 0, 0); return c; }
        g.drawImage(bakeSprite(k === 1 ? FR[fname] : wormRows2x(FR[fname]), k === 1 ? pal : pal2, false), 0, k);
        if (skin.vest) g.drawImage(bakeSprite(R(GR.vest), skin.vest, false), 0, (1 + ho) * k);
        if (skin.gear === 'helmet') g.drawImage(bakeSprite(R(GR.helmet), skin.gp, false), 0, ho * k);
        if (skin.gear === 'bandana') g.drawImage(bakeSprite(R(BANDANA_A.includes(fname) ? GR.bandanaA : GR.bandanaB), skin.gp, false), 0, (1 + ho) * k);
        return c;
      };
      const c = build(1);
      c._hd = build(2); c._hd._hd = false;
      out[variant][fname] = { r: c, l: flipCanvas(c) };
    }
  }
  return out;
}

// ── 각종 소품 ──────────────────────────────────────────────
const PROP_DEFS = {
  grave: [[
    '..kkk..', '.kgggk.', 'kgglggk', 'kglllgk', 'kgglggk', 'kgglggk', 'kgggggk', 'kgggggk', 'kkkkkkk',
  ], { k: '#2c3038', g: '#9aa1ad', l: '#e6e9ef' }],

  rocket: [['k.ggg..', 'kggggrr', 'k.ggg..'], { k: '#2a2a2a', g: '#7a8a4a', r: '#e04a3a' }],
  minirocket: [['kmmmr'], { k: '#333333', m: '#d8d8d8', r: '#ff6a3a' }],
  grenade: [['.kmk.', 'kgggk', 'kghgk', 'kgggk', '.kkk.'], { k: '#1e2a18', g: '#4f8a3c', h: '#9ad86a', m: '#a0a6b0' }],
  cluster: [['.kyk.', 'krrrk', 'kryrk', 'krrrk', '.kkk.'], { k: '#3a0c0c', r: '#d83a3a', y: '#f4d03a' }],
  bomblet: [['.r.', 'rrr', '.r.'], { r: '#ff7a3a' }],
  dynamite: [['..k.', 'kkkk', 'krrk', 'kRrk', 'krrk', 'krrk', 'kkkk'], { k: '#2a0a0a', r: '#c8283a', R: '#ff8a7a' }],
  bomb: [['k.kkkk.', 'kkmmmmk', 'kkmmhmk', 'k.kkkk.'], { k: '#20242c', m: '#5a6070', h: '#9aa2b4' }],
  mega: [['kk.kkkk..', '.kkmmmmyk', 'kkkmwmmyy', '.kkmmmmyk', 'kk.kkkk..'], { k: '#1e0e38', m: '#8a5ae0', w: '#ffffff', y: '#ffd23a' }],

  homing: [['k.www..', 'kwwwwrr', 'k.www..'], { k: '#2a2a2a', w: '#e8e8f0', r: '#ff3a3a' }],
  e_homing: [['k.rrr..', 'krrrryy', 'k.rrr..'], { k: '#2a2a2a', r: '#d83a3a', y: '#ffd23a' }],
  w_ehoming: [['.kkkkkkkkkk.', 'kghhhhhhhhgk', 'kGGGGGGGGGGk', '.kkkkkkkkkk.', '.....kk.....'], { k: '#1c0e0e', g: '#8a2a2a', h: '#d85a4a', G: '#3a3a44' }],
  lamp: [['.kkk.', 'kyyyk', 'kyYyk', 'kyyyk', '.kkk.'], { k: '#2a2014', y: '#ffc84a', Y: '#fff6c8' }],
  w_pistol: [['kkkkkkk', 'kmmmmmk', 'kgkk...', 'kgk....'], { k: '#1e1e24', m: '#a8aeb8', g: '#6a4a30' }],
  i_pistol: [['mmmmmmmmm.', 'mhhhhhhhmm', 'mmmmmmmmm.', '.gg.m.....', '.gG.......', '.gG.......'], { m: '#a8aeb8', h: '#eef1f6', g: '#a06a3c', G: '#7a4c28' }],   // HUD용 (큼직하게)
  w_rifle: [['...hhh.......', 'bbbbbbbbbbbbh', 'bbb.bb.b.....', '....bb.b.....'], { b: '#5a606c', h: '#b4bccb' }],
  w_mg: [['..hhhhh........', 'bbbbbbbbbbbbbbh', 'bbbbbbbb.......', 'bb..yy.b.......', '....yy.........'], { b: '#56603e', h: '#a4b08a', y: '#e0b84a' }],
  w_sniper: [['.....kssk........', 'bbbbbbbbbbbbbbbbh', 'bbbb..b..........', 'bb....b..........'], { k: '#111111', s: '#5ab0ff', b: '#5e6c4a', h: '#c2cab2' }],
  w_homing: [['.kkkkkkkkkk.', 'kghhhhhhhhgk', 'kGGGGGGGGGGk', '.kkkkkkkkkk.', '.....kk.....'], { k: '#2a1414', g: '#d8d8e0', h: '#ffffff', G: '#b83a3a' }],
  ammo: [['.y.y.y.y.', '.y.y.y.y.', 'kkkkkkkkk', 'kgggggggk', 'kgkkkkkgk', 'kgggggggk', 'kkkkkkkkk'], { y: '#e8c050', g: '#5f7f45', k: '#18200f' }],
  w_bazooka: [['.kkkkkkkkkk.', 'kghhhhhhhhgk', 'kGGGGGGGGGGk', '.kkkkkkkkkk.', '.....kk.....'], { k: '#1e2814', g: '#6a8a3a', h: '#a6c662', G: '#4a6a2a' }],
  w_mega: [['.kkkkkkkkkk.', 'kghhhhhhhhgk', 'kGGGGGGGGGGk', '.kkkkkkkkkk.', '.....kk.....'], { k: '#1e0e38', g: '#8a5ae0', h: '#d2b8ff', G: '#5a32a8' }],
  w_shotgun: [['kkkkkkkkkkk.', 'kwwwkmmmmmmk', 'kwwkkkkkkkk.', 'kwk.........'], { k: '#1e1e24', w: '#9a6432', m: '#a8aeb8' }],
  w_mlrs: [['kkkkkkkkkkk', 'kgggggggkok', 'kgggggggkkk', 'kgggggggkok', 'kGGGGGGGkkk', 'kGGGGGGGkok', 'kkkkkkkkkkk'], { k: '#1a1c10', g: '#7a7f5a', G: '#585d3c', o: '#0c0a06' }],

  radio: [['..k.....', '..k.....', '..k.....', 'kkkkkkkk', 'kggggggk', 'kgyyyygk', 'kggggggk', 'kgkgkgGk', 'kggggggk', 'kGGGGGGk', 'kkkkkkkk'],
    { k: '#18200f', g: '#5f7f45', G: '#3f5a2c', y: '#c4f27a' }],
  core: [['...k...', '..kck..', '.kcwck.', 'kccwcck', 'kcccCck', '.kcCck.', '..kCk..', '...k...'],
    { k: '#2a1040', c: '#e07aff', w: '#ffffff', C: '#9a3ad8' }],
  crate_weapon: [[
    'kkkkkkkkkkkk', 'kffffffffffk', 'kfwwwwwwywfk', 'kfvvvvvvyvfk', 'kfwwwkkkwwfk', 'kfwwkkkkkwfk',
    'kfvvkkkkkvfk', 'kfwwwkkkwwfk', 'kfwwwwwwwwfk', 'kffffffffffk', 'kkkkkkkkkkkk',
  ], { k: '#2a1a0c', f: '#d0985a', w: '#9a6432', v: '#86562a', y: '#ffe04a' }],
  crate_health: [[
    'kkkkkkkkkkkk', 'kwwwwwwwwwwk', 'kwwwwrrwwwwk', 'kwwwwrrwwwwk', 'kwwrrrrrrwwk', 'kwwrrrrrrwwk',
    'kwwwwrrwwwwk', 'kwwwwrrwwwwk', 'kwwwwwwwwwwk', 'kggggggggggk', 'kkkkkkkkkkkk',
  ], { k: '#3a3a44', w: '#f2f2ee', r: '#e03a3a', g: '#b8b8c0' }],
  crate_gold: [[
    'kkkkkkkkkkkk', 'kyyyyyyyyyyk', 'kyooooooooyk', 'kyooooWoooyk', 'kyoooWWWooyk', 'kyoWWWWWWoyk',
    'kyooWWWWooyk', 'kyooWooWooyk', 'kyooooooooyk', 'kyyyyyyyyyyk', 'kkkkkkkkkkkk',
  ], { k: '#5a3a08', y: '#ffe27a', o: '#e0a020', W: '#fff6c0' }],
  barrel: [[
    '.kkkkkk.', 'krrrrrrk', 'kRRRRRRk', 'kryyyyrk', 'krykkyrk', 'kryyyyrk', 'krrrrrrk', 'kRRRRRRk', 'krrrrrrk', '.kkkkkk.',
  ], { k: '#2a0e0a', r: '#c83a2a', R: '#8a2418', y: '#f4d03a' }],
  parachute: [[
    '....kkkkkkk....', '..kkwwrrrwwkk..', '.kwwwrrrrrwwwk.', 'kwwwrrrrrrrwwwk', 'kkkkkkkkkkkkkkk',
    '..s....s....s..', '....s..s..s....', '......sss......',
  ], { k: '#5a5a5a', w: '#f4f4f0', r: '#e04a3a', s: '#d0d0d0' }],
  plane: [[
    '.kk.........................',
    '.kmk........................',
    '.kmmk.......kkkkkk..........',
    '.kmmmkkkkkkkwwwwwwkkkkk.....',
    '..kmmmmmmmmmmmmmmmmmmmmmkkp.',
    '.kkmmmmmrrmmmmmmmmmmmmmmmkp.',
    '..kdddddddddddddddddddddkkp.',
    '...kkkkkkkddddddddkkkkkk....',
    '..........kkkkkkkk..........',
  ], { k: '#262b1c', m: '#8f9d6b', d: '#66734a', w: '#bfe3ff', p: '#e8e8e8', r: '#d8403a' }],
  cargo: [[
    '..kkk.....................................',
    '..kmmk....................................',
    '..kmmmk...................................',
    '..kmmmmk......kkkkkkkkkkkkkkkkk...........',
    '.kkmmmmmkkkkkkkwwwwwwwwwwweeeekkkkkkkk....',
    'kmmmmmmmmmmmmmmmmmmmmmmmmmeeeemmmmmbbbkk..',
    'kmmmmmyymmmmmmmmmmmmmmmmmmmmmmmmmmmbbbbmk.',
    '.kkmmmyymmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmk',
    '...kkdddddddddddddddddddddddddddddddddkk..',
    '.....kkkddddddddddddddddddddddddddkkkk....',
    '........kkkkkkkkkkkkkkkkkkkkkkkkkk........',
  ], { k: '#1e2416', m: '#8a9a6a', d: '#5f6d48', w: '#55633f', e: '#353c2a', b: '#bfe3ff', y: '#f2f2e8' }],
  heart: [['.kk.kk.', 'krrkrrk', 'krRrrrk', '.krrrk.', '..krk..', '...k...'], { k: '#3a0a12', r: '#e83a4a', R: '#ff9aa4' }],
  ghost: [['..www..', '.wwwww.', 'wwpwpww', 'wwwwwww', 'wwwgwww', 'wwwwwww', 'wgwwwgw', 'w.ww.ww', '..w...w'], { w: '#f4f8ff', p: '#3a4a6a', g: '#c8d8ee' }],
  hook: [['.h.', 'hhh', 'h.h'], { h: '#e8e8f0' }],
};
const OUTLINE_HELD = ['w_rifle', 'w_mg', 'w_sniper'];   // 가는 총은 어두운 외곽선을 둘러 배경과 구분되게

// 스프라이트 둘레에 1px 외곽선을 두른 캔버스 (크기 +2)
function outlineSprite(src, color) {
  const c = document.createElement('canvas');
  c.width = src.width + 2; c.height = src.height + 2;
  const g = c.getContext('2d');
  for (const [dx, dy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) g.drawImage(src, dx, dy);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-over';
  g.drawImage(src, 1, 1);
  if (src._hd) {                      // 고해상도: 같은 굵기(한 픽셀 = 두 칸)의 외곽선을 모서리만 둥글게
    const hc = document.createElement('canvas');
    hc.width = c.width * 2; hc.height = c.height * 2; hc._hd = false;
    const hg = hc.getContext('2d');
    for (const [dx, dy] of [[0, 2], [4, 2], [2, 0], [2, 4], [1, 1], [3, 1], [1, 3], [3, 3]]) hg.drawImage(src._hd, dx, dy);
    hg.globalCompositeOperation = 'source-in';
    hg.fillStyle = color; hg.fillRect(0, 0, hc.width, hc.height);
    hg.globalCompositeOperation = 'source-over';
    hg.drawImage(src._hd, 2, 2);
    c._hd = hc;
  }
  return c;
}

const Sprites = {
  init() {
    SPR.worm = {};
    for (const key of Object.keys(SKINS)) SPR.worm[key] = buildWormSkin(SKINS[key]);
    for (const key of Object.keys(PROP_DEFS)) {
      const [rows, pal] = PROP_DEFS[key];
      SPR[key] = bakeBoth(rows, pal);
    }
    SPR.plane_e = bakeBoth(PROP_DEFS.plane[0], { k: '#14141c', m: '#5a5a6e', d: '#3a3a4a', w: '#ff8a7a', p: '#e8e8e8', r: '#d8403a' });   // 적 폭격기
    for (const key of OUTLINE_HELD) SPR[key].held = outlineSprite(SPR[key].r, '#1a1420');
    // 죽을 때 날아가는 헬멧 (적 종류별 색)
    SPR.helmets = {};
    for (const key of Object.keys(SKINS)) {
      if (SKINS[key].gear !== 'helmet') continue;
      const big = SKINS[key].sp === 'bigworm';
      SPR.helmets[key] = bakeSprite((big ? GEAR : GEAR_S).helmet.map((r) => r.slice(big ? 4 : 3)), SKINS[key].gp);
    }
  },
};
