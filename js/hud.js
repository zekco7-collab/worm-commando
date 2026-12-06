'use strict';
// ─────────────────────────────────────────────────────────────
//  HUD (저해상도 캔버스에 직접 그림)
// ─────────────────────────────────────────────────────────────
const HUD_ICON = {
  pistol: 'i_pistol', rifle: 'w_rifle', mg: 'w_mg', sniper: 'w_sniper', grenade: 'grenade',
  bazooka: 'w_bazooka', mlrs: 'w_mlrs', homing: 'w_homing', dynamite: 'dynamite', mega: 'w_mega',
};
const SLOT = 20, SLOT_GAP = 2;

// 패널: 반투명 바탕 + 어두운 테두리(모서리 1px 깎음) + 위쪽 하이라이트
function hudPanel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(18,14,34,0.78)'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(8,6,18,0.85)';
  ctx.fillRect(x + 1, y - 1, w - 2, 1); ctx.fillRect(x + 1, y + h, w - 2, 1);
  ctx.fillRect(x - 1, y + 1, 1, h - 2); ctx.fillRect(x + w, y + 1, 1, h - 2);
  ctx.fillStyle = 'rgba(160,150,220,0.22)'; ctx.fillRect(x + 1, y, w - 2, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 1, y + h - 1, w - 2, 1);
}

const HUD = {
  slotsRect(vw, vh) {
    const n = WEAPONS.length + 2;   // 무기 10 + 로프 + 공습
    const w = n * SLOT + (n - 1) * SLOT_GAP;
    return { x: Math.round((vw - w) / 2), y: vh - SLOT - 4, w, n };
  },

  render(ctx, g) {
    const vw = g.viewW, vh = g.viewH, p = g.player;

    // ── 체력 / 목숨 / 무전기 ──
    hudPanel(ctx, 3, 3, 92, 24);
    ctx.drawImage(SPR.heart.r, 6, 6);
    const f = p.hp / p.maxHp;
    ctx.fillStyle = '#0c0a18'; ctx.fillRect(15, 6, 54, 7);
    ctx.fillStyle = '#2a1a2a'; ctx.fillRect(16, 7, 52, 5);
    ctx.fillStyle = f > 0.5 ? '#6ee06a' : f > 0.25 ? '#ffc43a' : '#ff4a3a';
    ctx.fillRect(16, 7, Math.round(52 * f), 5);
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(16, 7, Math.round(52 * f), 1);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(16, 11, Math.round(52 * f), 1);
    ctx.fillStyle = 'rgba(12,10,24,0.55)'; for (const q of [13, 26, 39]) ctx.fillRect(16 + q, 7, 1, 5);   // 25% 눈금
    PixelFont.draw(ctx, String(Math.ceil(p.hp)), 72, 7, '#ffffff', { shadow: '#1a1020' });
    for (let i = 0; i < p.lives; i++) {
      const head = SPR.worm.player.normal.idle.r;
      ctx.drawImage(head, 0, 1, 10, 8, 6 + i * 11, 15, 10, 8);
    }

    // 오버차지 게이지
    if (p.overcharge > 0) {
      hudPanel(ctx, 3, 27, 92, 9);
      const k = p.overcharge / g.perk.oc;
      ctx.fillStyle = '#3a1a4a'; ctx.fillRect(6, 30, 86, 3);
      ctx.fillStyle = Math.floor(g.time * 8) % 2 ? '#e07aff' : '#c050f0';
      ctx.fillRect(6, 30, Math.round(86 * k), 3);
    }

    // ── 진행도 바 (상단 중앙) ──
    const bw = Math.min(170, vw - 220), bx = Math.round((vw - bw) / 2), by = 6;
    hudPanel(ctx, bx - 17, 3, bw + 21, 11);
    ctx.fillStyle = '#4a4a5e'; ctx.fillRect(bx, by + 3, bw, 1);
    const L = g.level, X = (wx, wy) => bx + Math.round(L.prog(wx, wy) * bw);   // 스테이지 진행도(가로/세로 공통)
    for (const c of g.checkpoints) { ctx.fillStyle = c.active ? '#6ee06a' : '#8a8aa0'; ctx.fillRect(X(c.x, c.y), by + 1, 1, 5); }
    for (const e of g.enemies) if (!e.dead) { ctx.fillStyle = e.t.boss ? '#ff6a4a' : '#b9a6ee'; ctx.fillRect(X(e.x, e.y), by + 2, 1, 3); }
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(bx + bw - 1, by, 2, 7);
    ctx.fillStyle = '#f7a1b5'; ctx.fillRect(X(p.x, p.y) - 1, by + 1, 3, 5);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(X(p.x, p.y), by + 2, 1, 3);
    PixelFont.draw(ctx, `S${g.stageIdx + 1}`, bx - 14, by, '#ffd23a', { shadow: '#1a1020' });

    // ── 바람 / 처치 수 (우상단) ──
    hudPanel(ctx, vw - 71, 3, 68, 31);
    const gusty = g.gustState === 'warn' || g.gustOn;
    if (gusty && Math.floor(g.time * 5) % 2) PixelFont.draw(ctx, 'GUST', vw - 67, 6, '#ff9a4a', { shadow: '#1a1020' });
    else PixelFont.draw(ctx, 'WIND', vw - 67, 6, g.level.noWind ? '#5a6480' : '#a8c8ff', { shadow: '#1a1020' });
    const wk = clamp(g.wind / CFG.WIND_MAX, -1, 1), cxw = vw - 30;
    ctx.fillStyle = '#2a2a3e'; ctx.fillRect(cxw - 18, 7, 37, 3);
    const len = Math.round(Math.abs(wk) * 18);
    ctx.fillStyle = Math.abs(wk) > 0.6 ? '#ff8a4a' : '#7ac8ff';
    if (wk >= 0) ctx.fillRect(cxw, 7, len, 3); else ctx.fillRect(cxw - len, 7, len, 3);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(cxw, 6, 1, 5);
    if (len > 2) { const tip = wk >= 0 ? cxw + len : cxw - len; ctx.fillRect(tip + (wk >= 0 ? 0 : -1), 6, 1, 5); }
    PixelFont.draw(ctx, `KILL ${g.stats.kills}/${g.stats.total}`, vw - 67, 15, '#ffe46a', { shadow: '#1a1020' });
    PixelFont.draw(ctx, '$' + g.stats.money, vw - 67, 24, '#8af07a', { shadow: '#1a1020' });                     // 이번 출격에서 번 돈 · 난이도
    PixelFont.draw(ctx, g.diff.tag, vw - 7, 24, g.diff.col, { align: 'right', shadow: '#1a1020' });

    // ── 무기 슬롯 (하단 중앙) ──
    const r = this.slotsRect(vw, vh);
    this.bossBar(ctx, g, vw, r.y - 9);
    hudPanel(ctx, r.x - 3, r.y - 3, r.w + 10, SLOT + 6);
    WEAPONS.forEach((w, i) => {
      const sx = r.x + i * (SLOT + SLOT_GAP), sy = r.y;
      const sel = i === p.weapon, ammo = p.ammo[w.id], empty = ammo <= 0;
      ctx.fillStyle = sel ? '#3a3050' : '#221c30'; ctx.fillRect(sx, sy, SLOT, SLOT);
      ctx.fillStyle = sel ? '#544878' : '#30284a'; ctx.fillRect(sx, sy, SLOT, 1); ctx.fillRect(sx, sy, 1, SLOT);                    // 입체 테두리
      ctx.fillStyle = '#14101e'; ctx.fillRect(sx, sy + SLOT - 1, SLOT, 1); ctx.fillRect(sx + SLOT - 1, sy, 1, SLOT);
      const icon = SPR[HUD_ICON[w.id]].r;
      ctx.globalAlpha = empty ? 0.3 : 1;
      ctx.drawImage(icon, sx + Math.floor((SLOT - icon.width) / 2), sy + Math.floor((SLOT - icon.height) / 2) + 1);
      ctx.globalAlpha = 1;
      const cd = p.cool[w.id];
      if (cd > 0) {
        const total = w.cooldown * p.cdMult(w);
        const h = Math.ceil(SLOT * Math.min(1, cd / total));
        ctx.fillStyle = 'rgba(10,6,20,0.7)'; ctx.fillRect(sx, sy + SLOT - h, SLOT, h);
        ctx.fillStyle = '#ff9a4a'; ctx.fillRect(sx, sy + SLOT - h, SLOT, 1);
      }
      PixelFont.draw(ctx, String((i + 1) % 10), sx + 1, sy + 1, sel ? '#ffe46a' : '#8a84a0');
      if (Number.isFinite(ammo)) PixelFont.draw(ctx, String(ammo), sx + SLOT - 1, sy + SLOT - 6, empty ? '#ff6a5a' : '#ffffff', { align: 'right', shadow: '#1a1020' });
      if (sel) {
        ctx.fillStyle = p.overcharge > 0 && Math.floor(g.time * 8) % 2 ? '#e07aff' : '#ffe46a';
        ctx.fillRect(sx - 1, sy - 1, SLOT + 2, 1); ctx.fillRect(sx - 1, sy + SLOT, SLOT + 2, 1);
        ctx.fillRect(sx - 1, sy, 1, SLOT); ctx.fillRect(sx + SLOT, sy, 1, SLOT);
      }
    });
    // 로프 슬롯
    {
      const sx = r.x + WEAPONS.length * (SLOT + SLOT_GAP) + 4, sy = r.y;
      ctx.fillStyle = '#1c2430'; ctx.fillRect(sx, sy, SLOT, SLOT);
      ctx.fillStyle = p.rope ? '#ffe46a' : '#d8b47a';
      drawLinePx(ctx, sx + 4, sy + 16, sx + 15, sy + 5);
      ctx.fillStyle = '#e8e8f0'; ctx.fillRect(sx + 14, sy + 4, 3, 3);
      PixelFont.draw(ctx, 'RMB', sx + 1, sy + 1, '#8a9ab0');
    }
    // 공습 슬롯
    {
      const sx = r.x + (WEAPONS.length + 1) * (SLOT + SLOT_GAP) + 4, sy = r.y;
      ctx.fillStyle = p.targeting ? '#4a2020' : '#1c2a1c'; ctx.fillRect(sx, sy, SLOT, SLOT);
      ctx.globalAlpha = p.radios > 0 ? 1 : 0.3;
      ctx.drawImage(SPR.radio.r, sx + 6, sy + 5);
      ctx.globalAlpha = 1;
      PixelFont.draw(ctx, 'F', sx + 1, sy + 1, p.radios > 0 ? '#c4f27a' : '#6a7a6a');
      PixelFont.draw(ctx, String(p.radios), sx + SLOT - 1, sy + SLOT - 6, '#ffffff', { align: 'right', shadow: '#1a1020' });
    }
  },

  // 보스 체력바 (무기 슬롯 위). 보스가 플레이어를 발견했거나 화면에 보일 때만.
  bossBar(ctx, g, vw, y) {
    const b = g.bossAlive();
    if (!b || !(b.alert || g.onScreen(b.x, b.y))) return;
    const w = 132, x = Math.round((vw - w) / 2), f = clamp(b.hp / b.maxHp, 0, 1);
    hudPanel(ctx, x - 3, y - 9, w + 6, 16);
    PixelFont.draw(ctx, b.name, Math.round(vw / 2), y - 7, '#ff9a7a', { align: 'center', shadow: '#1a1020' });
    ctx.fillStyle = '#2a1a2a'; ctx.fillRect(x, y, w, 4);
    ctx.fillStyle = b.flash > 0 ? '#ffffff' : (b.enraged ? '#ff3a6a' : '#ff5a3a'); ctx.fillRect(x, y, Math.round(w * f), 4);
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x, y, Math.round(w * f), 1);
    ctx.fillStyle = '#1a1020';
    for (const ph of [b.t.phase2, b.t.phase3]) if (ph) ctx.fillRect(x + Math.round(w * ph), y, 1, 4);
  },

  crosshair(ctx, g) {
    if (!Input.mouse.inside) return;
    const x = Math.round(Input.mouse.x), y = Math.round(Input.mouse.y), p = g.player;
    if (p.targeting) {
      const col = Math.floor(g.time * 10) % 2 ? '#ff3a3a' : '#ffd0c8';
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      for (const [dx, dy] of [[1, 1]]) { ctx.fillRect(x - 51 + dx, y - 6 + dy, 5, 1); ctx.fillRect(x + 46 + dx, y - 6 + dy, 5, 1); }
      ctx.fillStyle = col;
      // 투하 범위 괄호
      ctx.fillRect(x - 51, y - 6, 5, 1); ctx.fillRect(x - 51, y - 6, 1, 12); ctx.fillRect(x - 51, y + 5, 5, 1);
      ctx.fillRect(x + 46, y - 6, 5, 1); ctx.fillRect(x + 50, y - 6, 1, 12); ctx.fillRect(x + 46, y + 5, 5, 1);
      for (let yy = y + 8; yy < g.viewH; yy += 4) ctx.fillRect(x, yy, 1, 2);
      strokeCircle(ctx, x, y, 5);
      ctx.fillRect(x, y, 1, 1);
      return;
    }
    const col = p.overcharge > 0 ? '#f0a0ff' : '#ffffff';
    ctx.fillStyle = 'rgba(20,10,30,0.8)';
    for (const [dx, dy, w, h] of [[-5, 0, 3, 1], [3, 0, 3, 1], [0, -5, 1, 3], [0, 3, 1, 3]]) ctx.fillRect(x + dx + 1, y + dy + 1, w, h);
    ctx.fillStyle = col;
    ctx.fillRect(x - 5, y, 3, 1); ctx.fillRect(x + 3, y, 3, 1); ctx.fillRect(x, y - 5, 1, 3); ctx.fillRect(x, y + 3, 1, 3);
    ctx.fillRect(x, y, 1, 1);
  },
};
