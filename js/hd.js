'use strict';
// ─────────────────────────────────────────────────────────────
//  고해상도 도트: 게임 픽셀 하나를 K×K(= 2×2) 칸으로 쪼개 그린다
//   - 좌표는 그대로 '게임 픽셀' 단위다. 캔버스만 K배로 크고, 기본 변환으로 K배 확대해 그린다
//   - 미리 구워 둔 그림(스프라이트 · 배경 · 글자)은 계단을 반 칸으로 줄인 2배 그림(_hd)으로 바꿔 그린다
//   - 지형은 가장자리를 반 칸 단위로 다듬고, 윤곽의 빛 · 그늘과 고운 결을 더한다 (terrain)
//   물리 · 판정은 건드리지 않는다 (보이는 것만 촘촘해진다)
// ─────────────────────────────────────────────────────────────
const HD = {
  K: 1,                 // 지금 그리는 배율 (1 = 기본 도트, 2 = 고해상도 도트)
  LIMIT: 1 << 20,       // 이보다 넓은 그림은 자동으로 2배 그림을 만들지 않는다 (지형은 따로 만든다)
  TILE: 512,            // 큰 2배 그림(지형)을 나눠 두는 조각의 한 변 (게임 픽셀)

  // Scale2x: 같은 색이 대각선으로 이어지는 곳의 계단을 반 칸으로 줄이는 2배 확대. 새 색을 만들지 않는다
  scale2x(src, w, h) {
    const ow = w * 2, out = new Uint32Array(ow * h * 2);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x, E = src[i];
        const B = y > 0 ? src[i - w] : E, H = y < h - 1 ? src[i + w] : E;
        const D = x > 0 ? src[i - 1] : E, F = x < w - 1 ? src[i + 1] : E;
        const o = y * 2 * ow + x * 2;
        if (B !== H && D !== F) {
          out[o] = D === B ? D : E; out[o + 1] = B === F ? F : E;
          out[o + ow] = D === H ? D : E; out[o + ow + 1] = H === F ? F : E;
        } else out[o] = out[o + 1] = out[o + ow] = out[o + ow + 1] = E;
      }
    }
    return out;
  },

  canvasOf(pix, w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h; c._hd = false;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pix.buffer), w, h), 0, 0);
    return c;
  },
  // 그림(캔버스)의 2배 그림. grain > 0 이면 칸마다 밝기를 조금씩 달리해 결을 넣는다
  twin(src, grain = 0) {
    if (!src || !src.getContext || !src.width || !src.height) return null;
    const w = src.width, h = src.height;
    let data;
    try { data = src.getContext('2d').getImageData(0, 0, w, h).data; } catch (e) { return null; }
    const out = this.scale2x(new Uint32Array(data.buffer), w, h);
    if (grain > 0) this.grain(out, w * 2, grain);
    return this.canvasOf(out, w * 2, h * 2);
  },
  grain(out, ow, amount) {
    for (let i = 0; i < out.length; i++) {
      const c = out[i];
      if ((c >>> 24) === 255) out[i] = shade32(c, 1 + (hash2(i % ow, (i / ow) | 0, 77) - 0.5) * amount);
    }
    return out;
  },

  // 객체(배경 등)가 들고 있는 그림들의 2배 그림을 미리 만들어 둔다. 그린 그림을 되읽는 일은 화면이 잠깐 멈출 수
  // 있어서, 게임 도중이 아니라 스테이지를 시작할 때(또는 설정을 바꾼 직후) 한꺼번에 해 둔다
  warm(o, depth = 0) {
    if (!o || typeof o !== 'object' || depth > 4) return;
    if (typeof HTMLCanvasElement !== 'undefined' && o instanceof HTMLCanvasElement) {
      if (o._hd === undefined) o._hd = (o.width * o.height <= this.LIMIT && this.twin(o)) || false;
      return;
    }
    if (Array.isArray(o)) { for (const v of o) this.warm(v, depth + 1); return; }
    if (Object.getPrototypeOf(o) !== Object.prototype && depth > 0) return;
    for (const k of Object.keys(o)) this.warm(o[k], depth + 1);
  },

  // ── 조각 그림: 아주 큰 2배 그림을 한 장으로 두면 (그래픽카드가 다룰 수 있는 크기를 넘거나) 한 점만 바뀌어도
  //    통째로 다시 올려야 해서 느리다. 작은 조각 여러 장으로 나눠, 바뀐 조각만 갱신하고 보이는 조각만 그린다 ──
  tiles(w, h) {
    const T = this.TILE, nx = Math.ceil(w / T), ny = Math.ceil(h / T), list = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = document.createElement('canvas');
      c.width = Math.min(T, w - i * T) * 2; c.height = Math.min(T, h - j * T) * 2; c._hd = false;
      list.push({ c, g: c.getContext('2d'), x: i * T, y: j * T, w: c.width / 2, h: c.height / 2 });
    }
    return { w, h, nx, ny, list };
  },
  // out = (rw*2 × rh*2) 색 배열. 게임 픽셀 (x0, y0) 자리에 써 넣는다
  putTiles(ts, out, x0, y0, rw, rh) {
    const img = new ImageData(new Uint8ClampedArray(out.buffer), rw * 2, rh * 2), T = this.TILE;
    const i1 = Math.min(ts.nx - 1, Math.floor((x0 + rw - 1) / T)), j1 = Math.min(ts.ny - 1, Math.floor((y0 + rh - 1) / T));
    for (let j = Math.max(0, Math.floor(y0 / T)); j <= j1; j++) for (let i = Math.max(0, Math.floor(x0 / T)); i <= i1; i++) {
      const t = ts.list[j * ts.nx + i];
      t.g.putImageData(img, (x0 - t.x) * 2, (y0 - t.y) * 2);
    }
  },
  // 게임 픽셀 구역 (sx, sy, sw, sh)을 그림판의 (dx, dy)에 그린다
  drawTiles(ctx, ts, sx, sy, sw, sh, dx, dy) {
    for (const t of ts.list) {
      const ax = Math.max(sx, t.x), ay = Math.max(sy, t.y), bx = Math.min(sx + sw, t.x + t.w), by = Math.min(sy + sh, t.y + t.h);
      if (bx > ax && by > ay) ctx.drawImage(t.c, (ax - t.x) * 2, (ay - t.y) * 2, (bx - ax) * 2, (by - ay) * 2, dx + ax - sx, dy + ay - sy, bx - ax, by - ay);
    }
  },

  // 지형의 한 구역(x0, y0, rw, rh)을 2배로. pix = 게임 픽셀 색(0 = 빈 곳). 반환 = (rw*2 × rh*2) 색 배열
  //  ① 계단 모서리: 볼록한 귀퉁이는 깎고 오목한 귀퉁이는 메운다 (한 칸짜리 풀잎 · 점은 그대로 둔다)
  //  ② 윤곽: 위 · 왼쪽 가장자리는 밝게, 아래 · 오른쪽 가장자리는 어둡게 (반 칸 두께의 가는 테두리)
  //  ③ 결: 비슷한 색끼리는 이웃 픽셀의 색을 반 칸씩 섞어 들여(새 색은 만들지 않는다) 덩어리진 네모를 풀고,
  //         칸마다 밝기를 조금씩 달리한다. 색 차이가 큰 경계(돌 테두리 · 철판 이음매)는 또렷하게 둔다
  //  ④ 한 칸 굵기의 풀잎은 끝을 반 칸으로 뾰족하게
  terrain(pix, w, h, x0, y0, rw, rh) {
    const ow = rw * 2, out = new Uint32Array(ow * rh * 2);
    // 반 칸 (hx, hy) 하나의 색: 바탕은 제 픽셀 색 P 또는 그쪽 이웃(가로 A · 세로 B)의 색, 거기에 밝기 f 와 결을 곱한다
    const sub = (P, A, B, hx, hy, f) => {
      let k = (hx * 374761393 + hy * 668265263) | 0;
      k = Math.imul(k ^ (k >>> 13), 1274126177); k = (k ^ (k >>> 16)) >>> 0;
      const r = k & 255, N = r < 61 ? A : r < 122 ? B : 0;
      let c = P;
      if (N !== 0 && Math.abs((P & 255) - (N & 255)) + Math.abs(((P >> 8) & 255) - ((N >> 8) & 255)) + Math.abs(((P >> 16) & 255) - ((N >> 16) & 255)) < 120) c = N;
      f *= 0.975 + ((k >>> 8) & 255) * (0.05 / 255);
      const cr = (c & 255) * f, cg = ((c >> 8) & 255) * f, cb = ((c >> 16) & 255) * f;
      return ((255 << 24) | ((cb > 255 ? 255 : cb + 0.5) << 16) | ((cg > 255 ? 255 : cg + 0.5) << 8) | (cr > 255 ? 255 : cr + 0.5)) >>> 0;
    };
    for (let y = y0; y < y0 + rh; y++) {
      for (let x = x0; x < x0 + rw; x++) {
        const i = y * w + x, P = pix[i];
        const U = y > 0 ? pix[i - w] : 0, D = y < h - 1 ? pix[i + w] : P;
        const L = x > 0 ? pix[i - 1] : P, R = x < w - 1 ? pix[i + 1] : P;
        const o = (y - y0) * 2 * ow + (x - x0) * 2, hx = x * 2, hy = y * 2;
        if (P === 0) {                      // 빈 곳: 오목한 귀퉁이만 메운다
          if (U !== 0 && D === 0) {
            if (L !== 0 && R === 0) out[o] = shade32(L, 0.9);
            else if (R !== 0 && L === 0) out[o + 1] = shade32(R, 0.84);
          } else if (D !== 0 && U === 0) {
            if (L !== 0 && R === 0) out[o + ow] = shade32(L, 1.06);
            else if (R !== 0 && L === 0) out[o + ow + 1] = R;
          }
          continue;
        }
        const fT = U === 0 ? 1.12 : 1, fB = D === 0 ? 0.78 : 1;
        if (L === 0 && R === 0) {           // 한 칸 굵기 (풀잎 · 꽃대 · 가는 줄): 섞지 않는다. 맨 끝은 반 칸만
          const tip = U === 0 && D !== 0, side = ((x * 7 + y * 13) & 2) === 0;
          out[o] = tip && side ? 0 : shade32(P, fT * 1.04);
          out[o + 1] = tip && !side ? 0 : shade32(P, fT * 0.9);
          out[o + ow] = shade32(P, fB * 1.04);
          out[o + ow + 1] = shade32(P, fB * 0.9);
          continue;
        }
        const fL = L === 0 ? 1.05 : 1, fR = R === 0 ? 0.86 : 1;
        out[o] = (U === 0 && L === 0 && R !== 0 && D !== 0) ? 0 : sub(P, L, U, hx, hy, fT * fL);
        out[o + 1] = (U === 0 && R === 0 && L !== 0 && D !== 0) ? 0 : sub(P, R, U, hx + 1, hy, fT * fR);
        out[o + ow] = (D === 0 && L === 0 && R !== 0 && U !== 0) ? 0 : sub(P, L, D, hx, hy + 1, fB * fL);
        out[o + ow + 1] = (D === 0 && R === 0 && L !== 0 && U !== 0) ? 0 : sub(P, R, D, hx + 1, hy + 1, fB * fR);
      }
    }
    return out;
  },

  // 2D 그림판 준비: 그림을 그릴 때 2배 그림이 있으면(없으면 처음 한 번 만들어) 그것으로 바꿔 그리게 한다.
  // 원본 크기의 그림을 그대로 그리고 싶으면 그 그림에 _hd = false 를 달아 둔다 (매 프레임 다시 그리는 그림판 등)
  wrap(ctx) {
    if (ctx._hdWrap) return ctx;
    ctx._hdWrap = true;
    const base = ctx.drawImage;
    ctx.drawImage = function (img, a, b, c, d, e, f, g, h) {
      const n = arguments.length;
      let hd = null;
      if (HD.K > 1 && img._hd !== false) {
        hd = img._hd;
        if (hd === undefined) hd = img._hd = (img.width * img.height <= HD.LIMIT && HD.twin(img)) || false;
      }
      if (!hd) {
        if (n === 3) return base.call(this, img, a, b);
        if (n === 5) return base.call(this, img, a, b, c, d);
        return base.call(this, img, a, b, c, d, e, f, g, h);
      }
      if (n === 3) return base.call(this, hd, a, b, img.width, img.height);
      if (n === 5) return base.call(this, hd, a, b, c, d);
      return base.call(this, hd, a * 2, b * 2, c * 2, d * 2, e, f, g, h);
    };
    return ctx;
  },
  // 그림판을 지금 배율에 맞춘다 (이후의 좌표는 모두 게임 픽셀 단위)
  begin(ctx) {
    this.wrap(ctx);
    ctx.setTransform(this.K, 0, 0, this.K, 0, 0);
    ctx.imageSmoothingEnabled = false;
    return ctx;
  },
};
