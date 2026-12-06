'use strict';
// ─────────────────────────────────────────────────────────────
//  저장: 설정(그래픽 모드 · 도트 해상도 · 소리) + 진행 상황  → localStorage
//   cleared[i] = 그 스테이지를 깬 난이도 단계 (0 없음 · 1 이지 · 2 하드 · 3 헬). 이지를 깨야 하드, 하드를 깨야 헬이 열린다
//   best[i][d] · earned[i][d] = 스테이지 × 난이도별 최고 기록(초)과 지금까지 정산받은 최고 현상금
//   money · skills = 가진 돈과 산 업그레이드
// ─────────────────────────────────────────────────────────────
const Save = {
  KEY: 'worm_commando_save_v1',
  data: null,
  grid() { return [0, 1, 2, 3, 4].map(() => [0, 0, 0]); },
  defaults() {
    return { gfx: 'pixel', pxres: 2, vol: 0.5, mute: false, shake: true, cleared: [0, 0, 0, 0, 0], best: this.grid(), earned: this.grid(), diff: 0, money: 0, skills: {}, last: 0, carry: null };
  },
  load() {
    const d = this.defaults();
    try {
      const raw = JSON.parse(localStorage.getItem(this.KEY) || 'null');
      if (raw && typeof raw === 'object') {
        for (const k of Object.keys(d)) if (raw[k] !== undefined && raw[k] !== null && typeof raw[k] === typeof d[k]) d[k] = raw[k];
        if (raw.carry && typeof raw.carry === 'object') d.carry = raw.carry;
      }
    } catch (e) { /* 저장을 읽지 못하면 기본값으로 */ }
    if (d.gfx === '3d') d.gfx = 'clean';        // 3D 모드는 없어졌다
    if (!['pixel', '25d', 'clean'].includes(d.gfx)) d.gfx = 'pixel';
    if (d.pxres !== 1) d.pxres = 2;            // 도트 해상도: 1 = 기본, 2 = 고해상도
    const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
    // 예전 저장: cleared 는 참/거짓, best 는 숫자 하나였다 → 이지 난이도 기록으로 옮긴다
    d.cleared = Array.isArray(d.cleared) && d.cleared.length === 5 ? d.cleared.map((v) => (v === true ? 1 : clamp(Math.floor(num(v)), 0, 3))) : [0, 0, 0, 0, 0];
    for (const k of ['best', 'earned']) {
      const src = Array.isArray(d[k]) && d[k].length === 5 ? d[k] : [];
      d[k] = [0, 1, 2, 3, 4].map((i) => (Array.isArray(src[i]) ? [0, 1, 2].map((j) => num(src[i][j])) : [num(src[i]), 0, 0]));
    }
    d.diff = clamp(Math.floor(num(d.diff)), 0, 2);
    d.money = Math.floor(num(d.money));
    const sk = {};
    if (d.skills && !Array.isArray(d.skills)) for (const s of SKILLS) if (d.skills[s.id]) sk[s.id] = true;
    d.skills = sk;
    this.data = d;
    return d;
  },
  save() { try { localStorage.setItem(this.KEY, JSON.stringify(this.data)); } catch (e) { /* 저장 불가 (사생활 보호 모드 등) */ } },
  unlocked(i) { return i === 0 || this.data.cleared[i - 1] > 0; },
  // 그 스테이지에서 고를 수 있는 가장 높은 난이도 (0 이지 · 1 하드 · 2 헬). 스테이지가 잠겨 있으면 -1
  maxDiff(i) { return this.unlocked(i) ? Math.min(2, this.data.cleared[i]) : -1; },
  // 지금 고른 난이도를 그 스테이지에서 쓸 수 있는 범위로 맞춘 값
  diffFor(i) { return clamp(this.data.diff, 0, Math.max(0, this.maxDiff(i))); },

  // ── 업그레이드 ──
  has(id) { return !!this.data.skills[id]; },
  canBuy(s) { return !this.has(s.id) && this.data.money >= s.cost && (!s.req.length || s.req.some((r) => this.has(r))); },
  buy(id) {
    const s = SKILLS.find((q) => q.id === id);
    if (!s || !this.canBuy(s)) return false;
    this.data.money -= s.cost; this.data.skills[id] = true;
    this.save();
    return true;
  },
  // 산 것을 모두 되팔아 돈으로 돌려받는다 (무료)
  respec() {
    let back = 0;
    for (const s of SKILLS) if (this.has(s.id)) back += s.cost;
    this.data.money += back; this.data.skills = {};
    this.save();
    return back;
  },
  // 산 업그레이드를 게임이 쓰는 수치로 (Game.loadStage 가 출격할 때마다 읽는다)
  perks() {
    const h = (id) => this.has(id);
    return {
      cd: h('F1') ? 0.9 : 1, gun: h('F2') ? 1.15 : 1, spread: h('F2') ? 0.8 : 1, exp: h('F3') ? 1.12 : 1, oc: h('F4') ? 20 : CFG.OVERCHARGE_TIME,
      hp: h('S1') ? 120 : CFG.PLAYER_HP, med: h('S2') ? 55 : 40, self: h('S3') ? 0.25 : 0.5, keep: h('S4') ? 0.75 : 0.5,
      walk: h('M1') ? 1.1 : 1, rope: h('M2') ? 1.15 : 1, fall: h('M3') ? 60 : 0, crate: h('M4') ? 0.75 : 1,
    };
  },
  resetProgress() {
    const d = this.defaults();
    for (const k of ['cleared', 'best', 'earned', 'diff', 'money', 'skills', 'last', 'carry']) this.data[k] = d[k];
    this.save();
  },
};
