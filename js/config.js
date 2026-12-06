'use strict';
// ─────────────────────────────────────────────────────────────
//  게임 전역 설정값 (밸런스 조정은 여기서)
// ─────────────────────────────────────────────────────────────
const CFG = {
  // 월드 크기와 수면 높이는 스테이지를 불러올 때(Game.loadStage) 덮어쓴다
  WORLD_W: 4400,
  WORLD_H: 360,
  WATER_Y: 334,          // 수면 높이 (이 아래로 떨어지면 익사)
  STEP: 1 / 60,          // 고정 물리 스텝

  GRAVITY: 420,
  WALK_SPEED: 44,        // px/s
  JUMP_VX: 78,
  JUMP_VY: -168,
  BACKFLIP_VX: -32,
  BACKFLIP_VY: -235,
  AIR_ACCEL: 170,
  AIR_MAX: 85,
  FALL_SAFE_SPEED: 300,  // 이 속도 이상으로 착지하면 낙하 데미지
  FALL_DMG_FACTOR: 0.16,

  PLAYER_HP: 100,
  LIVES: 3,
  RESPAWN_INVULN: 2.0,

  CHARGE_TIME: 0.95,     // 최대 파워까지 차지 시간

  ROPE_SPEED: 700,
  ROPE_MAX: 175,
  ROPE_MIN: 10,
  ROPE_CLIMB: 95,
  ROPE_SWING: 420,
  ROPE_MAX_SPEED: 430,

  ENEMY_DMG_MULT: 0.6,   // 적의 총알이 플레이어에게 들어갈 때 배율
  ENEMY_EXP_MULT: 0.5,   // 적의 폭발이 플레이어에게 들어갈 때 배율
  CRATE_INTERVAL: [22, 32],
  WIND_MAX: 55,

  OVERCHARGE_TIME: 15,
  OVERCHARGE: { r: 1.45, dmg: 1.5, cd: 0.4, gunCd: 0.75 },   // 총기는 연사 속도 보너스를 작게
  // 타이틀에서 숫자키로 중간 스테이지부터 시작할 때의 보급 (STAGE 1은 기본 장비)
  STAGE_KITS: [
    null,
    { ammo: { mg: 40, sniper: 4, grenade: 4, bazooka: 4 }, radios: 1 },
    { ammo: { mg: 60, sniper: 6, grenade: 5, bazooka: 5, mlrs: 2 }, radios: 1 },
    { ammo: { rifle: 90, mg: 60, sniper: 6, grenade: 5, bazooka: 6, mlrs: 2, homing: 2 }, radios: 2 },
    { ammo: { rifle: 90, mg: 80, sniper: 8, grenade: 6, bazooka: 6, mlrs: 3, homing: 3, dynamite: 2, mega: 1 }, radios: 2 },
  ],
};

// 벌레 종(種)별 크기. 일반 병사와 플레이어는 작은 지렁이(worm), 보스는 큰 지렁이(bigworm)
//  W·H = 도트 그림 크기, ax = 발 중심이 놓이는 열, top = 그림 위에 장비용으로 비워 둔 줄 수, sh = 발밑 그림자 반폭
//  pts = 지형 충돌 판정 점(발바닥 중앙 기준), hw·hh = 총알이 맞는 반폭·키, c = 몸 중심 높이, s3 = 3D 모델 배율
const SPECIES = {
  worm:    { W: 10, H: 12, ax: 7, top: 1, sh: 4, hw: 3, hh: 10, c: 5, s3: 0.84,
             pts: [[-1, -1], [0, -1], [1, -1], [-2, -4], [2, -4], [-2, -7], [2, -7], [-1, -9], [0, -9], [1, -9]] },
  bigworm: { W: 12, H: 14, ax: 8, top: 1, sh: 5, hw: 4, hh: 12, c: 6, s3: 1.12,
             pts: [[-2, -1], [0, -1], [2, -1], [-3, -4], [3, -4], [-3, -8], [3, -8], [-2, -11], [0, -11], [2, -11]] },
  ladybug: { W: 10, H: 7, ax: 5, top: 0, sh: 4, hw: 4, hh: 7, c: 3, s3: 1,
             pts: [[-2, -1], [0, -1], [2, -1], [-3, -3], [3, -3], [-2, -5], [0, -5], [2, -5]] },
  beetle:  { W: 18, H: 11, ax: 7, top: 0, sh: 7, hw: 7, hh: 11, c: 5, s3: 1,
             pts: [[-3, -1], [0, -1], [3, -1], [-4, -4], [4, -4], [-4, -7], [4, -7], [-3, -9], [0, -9], [3, -9]] },
};

// 난이도. 스테이지마다 이지 → 하드 → 헬 순서로 열린다.  hp 적 체력 · dmg 적이 주는 피해 · cool 적의 사격 간격 · err 조준 오차 · react 발견 뒤 반응 시간 · bounty 현상금 배율
const DIFFS = [
  { id: 'easy', name: '이지', tag: 'EASY', col: '#8ae06a', hp: 1,    dmg: 1,    cool: 1,    err: 1,   react: 1,    bounty: 1 },
  { id: 'hard', name: '하드', tag: 'HARD', col: '#ffb43a', hp: 1.35, dmg: 1.3,  cool: 0.8,  err: 0.8, react: 0.75, bounty: 1.5 },
  { id: 'hell', name: '헬',   tag: 'HELL', col: '#ff5a4a', hp: 1.8,  dmg: 1.65, cool: 0.62, err: 0.6, react: 0.5,  bounty: 2.2 },
];

// 업그레이드 (스킬트리). 적을 처치해 번 돈으로 산다. req = 선행 노드 (여럿이면 그중 하나만 있으면 된다). 효과 수치는 Save.perks()
const SKILL_BRANCHES = [['F', '화력'], ['S', '생존'], ['M', '기동']];
const SKILLS = [
  { id: 'F1', name: '속사 훈련',     desc: '모든 무기의 재사용 대기 −10%',        cost: 50,  req: [] },
  { id: 'F2', name: '정밀 사격',     desc: '총기 피해 +15% · 탄퍼짐 −20%',        cost: 100, req: ['F1'] },
  { id: 'F3', name: '고폭 장약',     desc: '폭발 피해 +12%',                      cost: 110, req: ['F1'] },
  { id: 'F4', name: '오버차지 증폭', desc: '파워 코어 지속 15 → 20초',            cost: 200, req: ['F2', 'F3'] },
  { id: 'S1', name: '방탄 외피',     desc: '최대 체력 100 → 120',                 cost: 50,  req: [] },
  { id: 'S2', name: '응급 처치',     desc: '구급상자 회복 40 → 55',               cost: 90,  req: ['S1'] },
  { id: 'S3', name: '방폭 장갑',     desc: '자기 폭발에 입는 피해 절반으로',      cost: 110, req: ['S1'] },
  { id: 'S4', name: '탄약 주머니',   desc: '죽어도 탄약을 75% 지킨다 (원래 50%)', cost: 190, req: ['S2', 'S3'] },
  { id: 'M1', name: '경량 부츠',     desc: '이동 속도 +10%',                      cost: 50,  req: [] },
  { id: 'M2', name: '빠른 로프',     desc: '로프 감기 · 흔들기 +15%',             cost: 100, req: ['M1'] },
  { id: 'M3', name: '충격 흡수',     desc: '더 높은 곳에서 떨어져도 다치지 않는다', cost: 110, req: ['M1'] },
  { id: 'M4', name: '보급 신호기',   desc: '보급 수송기가 25% 더 자주 온다',      cost: 180, req: ['M2', 'M3'] },
];

// 플레이어 무기 슬롯 (1~9, 0). 뒤로 갈수록 강력하다.
//  kind: gun(즉발 사격) / throw(던지기) / launcher(발사체) / salvo / homing / place(설치)
//  ammo: 시작 탄약, pack: 상자·드롭으로 얻는 양. 죽으면 무한이 아닌 탄약은 절반(버림)으로 줄어든다.
//  총기: dmg 한 발 데미지, range 사거리, spread 탄퍼짐(도), chip 지형 깎는 반경, kb 넉백, auto 연사
const WEAPONS = [
  { id: 'pistol',   kind: 'gun',      name: '권총',         key: 'Digit1', cooldown: 0.28, ammo: Infinity, dmg: 10, range: 300, spread: 1.0, chip: 4, kb: 60, sfx: 'pistol', desc: '기본 무기 · 탄약 무한 · 땅도 판다' },
  { id: 'rifle',    kind: 'gun',      name: '소총',         key: 'Digit2', cooldown: 0.11, ammo: 60, pack: 45, auto: true, dmg: 8, range: 340, spread: 2.0, chip: 3, kb: 50, sfx: 'rifle', shake: 0.4, desc: '누르고 있으면 연사' },
  { id: 'mg',       kind: 'gun',      name: '기관총',       key: 'Digit3', cooldown: 0.085, ammo: 0, pack: 60, auto: true, dmg: 7, range: 320, spread: 4.0, chip: 4, kb: 75, sfx: 'mg', shake: 0.8, recoil: 9, desc: '고속 연사 · 지형도 깎아낸다' },
  { id: 'sniper',   kind: 'gun',      name: '저격총',       key: 'Digit4', cooldown: 1.3, ammo: 0, pack: 6, dmg: 65, range: 720, spread: 0, chip: 6, kb: 230, pierce: true, laser: true, sfx: 'sniper', shake: 2, desc: '적을 관통하는 저격 · 레이저 조준' },
  { id: 'grenade',  kind: 'throw',    name: '수류탄',       key: 'Digit5', charge: true, cooldown: 1.2, ammo: 3, pack: 4, speed: [90, 360], proj: 'grenade', desc: '튕기는 수류탄 · 2.5초 후 폭발 · 길게 눌러 파워' },
  { id: 'bazooka',  kind: 'launcher', name: '바주카',       key: 'Digit6', charge: true, cooldown: 1.1, ammo: 3, pack: 4, speed: [150, 440], proj: 'rocket', desc: '바람 영향 로켓 · 길게 눌러 파워' },
  { id: 'mlrs',     kind: 'salvo',    name: '다연장 로켓',  key: 'Digit7', cooldown: 4.0, ammo: 0, pack: 2, desc: '소형 로켓 6연발' },
  { id: 'homing',   kind: 'homing',   name: '유도 미사일',  key: 'Digit8', cooldown: 2.5, ammo: 0, pack: 2, desc: '커서 근처의 적을 자동 추적' },
  { id: 'dynamite', kind: 'place',    name: '다이너마이트', key: 'Digit9', cooldown: 3.0, ammo: 0, pack: 2, desc: '발밑에 설치 · 3초 후 대폭발' },
  { id: 'mega',     kind: 'launcher', name: '메가 바주카',  key: 'Digit0', charge: true, cooldown: 2.0, ammo: 0, pack: 1, speed: [170, 400], proj: 'mega', desc: '초대형 폭발' },
];
const WEAPON_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));

// 무기 상자에서 나오는 무기와 확률 가중치 (강한 무기일수록 드물다)
const CRATE_POOL = [['rifle', 20], ['mg', 16], ['sniper', 12], ['grenade', 14], ['bazooka', 14], ['mlrs', 9], ['homing', 8], ['dynamite', 5], ['mega', 2]];
const GOLD_POOL = [['homing', 40], ['dynamite', 30], ['mega', 30]];
// 적이 죽으면 떨어뜨리는 탄약 종류
const DROP_AMMO = { pistol: 'rifle', ladybug: 'mg', beetle: 'bazooka', grunt: 'bazooka', grenadier: 'grenade', gunner: 'mg', rifleman: 'rifle', sniper: 'sniper', heavy: 'mlrs', warlord: 'mlrs',
  bomber: 'grenade', rocketeer: 'homing', foreman: 'dynamite', icebreaker: 'mg', admiral: 'mega' };

// 투사체 정의
//  grav: 중력 배율, wind: 바람 배율, impact: 충돌 즉시 폭발, bounce: 반발계수, fuse: 신관(초)
//  expR: 폭발 반경, dmg: 최대 데미지, kb: 넉백
const PROJ = {
  rocket:     { grav: 1.0, wind: 1.0, impact: true,  expR: 22, dmg: 55, kb: 250, trail: 'smoke', spr: 'rocket' },
  grenade:    { grav: 1.0, wind: 0.0, bounce: 0.45, fuse: 2.5, expR: 24, dmg: 55, kb: 250, spr: 'grenade', spin: true },
  cluster:    { grav: 1.0, wind: 0.0, bounce: 0.40, fuse: 2.2, expR: 18, dmg: 30, kb: 210, spr: 'cluster', spin: true, sub: 6 },
  bomblet:    { grav: 1.0, wind: 0.0, impact: true,  expR: 13, dmg: 20, kb: 160, spr: 'bomblet', armDelay: 0.08 },
  minirocket: { grav: 0.55, wind: 0.4, impact: true, expR: 14, dmg: 21, kb: 170, trail: 'spark', spr: 'minirocket' },
  homing:     { grav: 1.0, wind: 0.0, impact: true,  expR: 26, dmg: 62, kb: 290, trail: 'smoke', spr: 'homing', homing: true },
  dynamite:   { grav: 1.0, wind: 0.0, bounce: 0.12, fuse: 3.0, expR: 46, dmg: 120, kb: 350, spr: 'dynamite', fuseFx: true },
  bomb:       { grav: 1.0, wind: 0.2, impact: true,  expR: 25, dmg: 42, kb: 240, spr: 'bomb', armDelay: 0.25 },
  mega:       { grav: 0.8, wind: 0.5, impact: true,  expR: 60, dmg: 110, kb: 450, trail: 'fire', spr: 'mega' },
  // 적 유도탄: 느리게 선회(turn rad/s)하고 연료가 짧다 → 꺾어서 피하거나 총으로 격추(shootable)할 수 있다
  e_homing:   { grav: 1.0, wind: 0.0, impact: true,  expR: 19, dmg: 44, kb: 220, trail: 'smoke', spr: 'e_homing', homing: true, turn: 2.3, maxSpd: 205, fuel: 2.6, shootable: true },
};

// 적 종류.  bounty = 처치 현상금($). 약한 무기일수록 싸고, 보스는 훨씬 크다
//  몸집에 맞는 역할: 무당벌레(소형) = 빠르게 달라붙는 척후병 · 지렁이(중형) = 무기별 보병 · 장수풍뎅이(대형) = 총알을 튕겨 내며 들이받는 돌격병
const ENEMY_TYPES = {
  pistol:    { hp: 34,  weapon: 'rifle',      cool: [1.5, 2.4],  aim: 0.75, err: 4.5, range: 215, vrange: 180, burst: 1, lock: 0.75, gun: { dmg: 8, chip: 1, kb: 35 }, sfx: 'pistol', bounty: 5, label: 'PISTOL' },
  ladybug:   { hp: 26,  weapon: 'rifle',      cool: [1.1, 1.7],  aim: 0.45, err: 5.5, range: 125, vrange: 150, burst: 2, lock: 0.7, gun: { dmg: 5, chip: 1, kb: 25 }, sfx: 'pistol', chase: true, near: 60, fast: 1.5, sight: 190,
               names: ['DOT', 'POLKA', 'RUBY', 'PIP', 'SPECK', 'CHERRY', 'BEAN'], bounty: 6, label: 'SCOUT' },
  beetle:    { hp: 120, weapon: 'ram',        cool: [1.3, 1.6],  aim: 0, err: 0, range: 260, vrange: 110, chase: true, near: 9, fast: 0.8, leash: 260, steady: true, armor: 0.5, ram: { dmg: 18, kb: 250 },
               names: ['TANK', 'HORN', 'BRUTUS', 'ATLAS', 'GORO', 'RHINO'], bounty: 14, label: 'RAM' },
  grunt:     { hp: 50,  weapon: 'rocket',     speed: [150, 440], cool: [2.8, 4.2], aim: 0.9,  err: 4.5, range: 320, helmet: 'grunt',     bounty: 9, label: 'BAZOOKA' },
  grenadier: { hp: 50,  weapon: 'grenade',    speed: [90, 360],  cool: [3.0, 4.6], aim: 0.85, err: 5.5, range: 270, helmet: 'grenadier', bounty: 8, label: 'GRENADE' },
  gunner:    { hp: 42,  weapon: 'shotgun',    cool: [1.3, 1.9],  aim: 0.55, err: 3.0, range: 105, helmet: 'gunner', chase: true, lock: 0.7, bounty: 6, label: 'SHOTGUN' },
  rifleman:  { hp: 48,  weapon: 'rifle',      cool: [2.0, 3.0],  aim: 0.7,  err: 3.0, range: 280, vrange: 220, helmet: 'rifleman', burst: 3, lock: 0.75, gun: { dmg: 9, chip: 2, kb: 50 }, bounty: 7, label: 'RIFLE' },
  sniper:    { hp: 40,  weapon: 'sniper',     cool: [3.6, 5.0],  aim: 1.5,  err: 0.6, range: 470, vrange: 320, helmet: 'sniper', lock: 0.72, gun: { dmg: 45, chip: 3, kb: 180 }, bounty: 10, label: 'SNIPER' },
  // 보스: phase2 = 이 체력 비율 아래로 내려가면 분노 (rage: 연발 수, 쿨타임 배율, 증원군)
  warlord:   { hp: 260, weapon: 'minirocket', speed: [300, 360], cool: [4.4, 5.6], aim: 1.1, err: 2.5, range: 400, helmet: 'heavy', salvo: 5, boss: true, bossName: 'WARLORD', phase2: 0.5, rage: { salvo: 8, cool: 0.6, adds: ['rifleman', 'gunner'] }, bounty: 70, label: 'WARLORD' },
  bomber:    { hp: 52,  weapon: 'cluster',    speed: [100, 340], cool: [3.8, 5.2], aim: 1.0,  err: 5.0, range: 280, helmet: 'bomber', bounty: 12, label: 'CLUSTER' },
  rocketeer: { hp: 50,  weapon: 'e_homing',   direct: 150, cool: [4.0, 5.4], aim: 1.0, err: 6.0, range: 400, vrange: 300, helmet: 'rocketeer', bounty: 15, label: 'HOMING' },
  // STAGE 3 보스: 튀는 집속탄. 분노하면 2발씩
  foreman:   { hp: 230, weapon: 'cluster',    speed: [110, 350], cool: [4.0, 5.0], aim: 1.05, err: 3.5, range: 420, vrange: 260, helmet: 'foreman', salvo: 1, salvoGap: 0.45, boss: true, bossName: 'FOREMAN', steady: true,
               phase2: 0.5, rage: { salvo: 2, cool: 0.8, adds: ['bomber', 'gunner'], msg: '분노! 집속탄을 두 발씩 던집니다' }, bounty: 75, label: 'FOREMAN' },
  // STAGE 4 보스: 쫓아오는 산탄총. 분노하면 더 빨라지고 점프로 덮친다
  icebreaker: { hp: 280, weapon: 'shotgun',   cool: [1.5, 2.0], aim: 0.6, err: 3.0, range: 120, vrange: 200, helmet: 'icebreaker', chase: true, leash: 330, lock: 0.7, pellets: 4, boss: true, bossName: 'ICEBREAKER', steady: true,
               phase2: 0.5, rage: { cool: 0.7, speed: 1.4, leap: true, adds: ['rifleman', 'sniper'], msg: '분노! 더 빠르게 쫓아옵니다 — 거리를 벌리세요' }, bounty: 85, label: 'ICEBREAKER' },
  // STAGE 5 최종 보스: 유도탄 → (65%) 공습 호출 → (30%) 증원군 + 3연발
  admiral:   { hp: 340, weapon: 'e_homing',   direct: 160, cool: [3.4, 4.4], aim: 1.0, err: 5.0, range: 470, vrange: 340, helmet: 'admiral', salvo: 2, salvoGap: 0.4, boss: true, bossName: 'ADMIRAL', steady: true, armor: 0.5,
               phase2: 0.65, rage: { cool: 0.9, strike: 10, msg: '공습을 부릅니다! 강철 지붕 아래로 피하세요' },
               phase3: 0.3, rage3: { salvo: 3, cool: 0.9, strike: 8, adds: ['rocketeer', 'gunner'], msg: '최후의 발악! 유도탄 3연발 + 증원군' }, bounty: 120, label: 'ADMIRAL' },
  heavy:     { hp: 170, weapon: 'minirocket', speed: [300, 360], cool: [4.8, 6.0], aim: 1.15, err: 2.5, range: 380, helmet: 'heavy', salvo: 4, boss: true, bossName: 'BIG BOSS', bounty: 50, midBounty: 40, label: 'HEAVY' },
};

const ENEMY_NAMES = ['BORIS', 'NUBS', 'KEVIN', 'SLUG', 'DIRK', 'MOSS', 'GUS', 'TOAD', 'ZED', 'RUFUS',
  'BLOB', 'OTTO', 'MUDS', 'IGOR', 'PIP', 'HANK', 'LUMP', 'VERN', 'BUZZ', 'SPUD', 'NORB', 'FIZZ'];

// 아이템 종류
const ITEM_TYPES = {
  health: { name: '구급상자',  spr: 'crate_health' },
  weapon: { name: '무기 상자', spr: 'crate_weapon' },
  gold:   { name: '황금 상자', spr: 'crate_gold' },
  radio:  { name: '무전기',    spr: 'radio' },
  power:  { name: '파워 코어', spr: 'core' },
  ammo:   { name: '탄약',      spr: 'ammo' },
};
