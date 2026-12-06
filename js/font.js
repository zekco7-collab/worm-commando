// Tiny 3x5 bitmap pixel font for low-resolution canvas games.
// Exposes window.PixelFont (plain script, no modules, file:// compatible).
(function (global) {
  'use strict';

  var HEIGHT = 5;
  var DEFAULT_WIDTH = 3;
  var FALLBACK_KEY = '\uFFFD';
  var FALLBACK_BITS = '111111111111111'; // Filled 3x5 box for unknown chars

  // Each glyph is 5 rows x 3 cols ('1' = on, '0' = off).
  // Narrow glyphs place their pixels in the leftmost column(s) and set WIDTHS.
  var GLYPHS = {
    // Uppercase letters (lowercase maps here via toUpperCase)
    'A': '010101111101101',
    'B': '110101110101110',
    'C': '011100100100011',
    'D': '110101101101110',
    'E': '111100110100111',
    'F': '111100110100100',
    'G': '011100101101011',
    'H': '101101111101101',
    'I': '111010010010111',
    'J': '011001001101010',
    'K': '101101110101101',
    'L': '100100100100111',
    'M': '101111101101101',
    'N': '110101101101101',
    'O': '010101101101010',
    'P': '110101110100100',
    'Q': '010101101010001',
    'R': '110101110101101',
    'S': '011100010001110',
    'T': '111010010010010',
    'U': '101101101101111',
    'V': '101101101101010',
    'W': '101101101111101',
    'X': '101101010101101',
    'Y': '101101010010010',
    'Z': '111001010100111',

    // Digits
    '0': '111101101101111',
    '1': '010110010010111',
    '2': '111001111100111',
    '3': '111001011001111',
    '4': '101101111001001',
    '5': '111100111001111',
    '6': '111100111101111',
    '7': '111001001010010',
    '8': '111101111101111',
    '9': '111101111001111',

    // Punctuation & symbols ('x' maps to 'X')
    ' ': '000000000000000',
    '.': '000000000000100',
    ',': '000000000010100',
    '!': '100100100000100',
    '?': '110001010000010',
    '-': '000000111000000',
    '+': '000010111010000',
    ':': '000100000100000',
    '/': '001001010100100',
    '%': '101001010100101',
    '(': '001010010010001',
    ')': '100010010010100',
    "'": '100100000000000',
    '*': '000101010101000',
    '#': '101111101111101',
    '$': '011110010011110',
    '<': '001010100010001',
    '>': '100010001010100',
    '=': '000111000111000',
    '_': '000000000000111',
    '|': '100100100100100',
    '[': '011010010010011',
    ']': '110010010010110'
  };

  // Custom glyph widths (advance = width + 1). Space advances 3 (2 + 1).
  var WIDTHS = { ' ': 2, '.': 1, ',': 2, '!': 1, ':': 1, "'": 1, '|': 1 };

  var hasOwn = Object.prototype.hasOwnProperty;

  // Nested cache: glyphCache[color][glyphKey] -> offscreen HTMLCanvasElement
  var glyphCache = Object.create(null);

  function normalizeScale(scale) {
    var s = scale == null ? 1 : Math.floor(scale);
    return s >= 1 ? s : 1;
  }

  function getGlyphWidth(ch) {
    return hasOwn.call(WIDTHS, ch) ? WIDTHS[ch] : DEFAULT_WIDTH;
  }

  function getGlyphCanvas(ch, color) {
    var known = hasOwn.call(GLYPHS, ch);
    var key = known ? ch : FALLBACK_KEY;

    var byColor = glyphCache[color];
    if (!byColor) {
      byColor = Object.create(null);
      glyphCache[color] = byColor;
    }

    var cached = byColor[key];
    if (cached) return cached;

    var bits = known ? GLYPHS[ch] : FALLBACK_BITS;
    var w = known ? getGlyphWidth(ch) : DEFAULT_WIDTH;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = HEIGHT;

    var gctx = canvas.getContext('2d');
    gctx.fillStyle = color;
    for (var row = 0; row < HEIGHT; row++) {
      var rowOffset = row * 3;
      for (var col = 0; col < w; col++) {
        if (bits.charAt(rowOffset + col) === '1') {
          gctx.fillRect(col, row, 1, 1);
        }
      }
    }

    // 고해상도 도트용 2배 글자: 점 격자에서 바로 굽는다 (계단을 반 칸으로 줄이는 Scale2x)
    var on = function (c, r) { return c >= 0 && r >= 0 && c < w && r < HEIGHT && bits.charAt(r * 3 + c) === '1'; };
    var hd = document.createElement('canvas');
    hd.width = w * 2; hd.height = HEIGHT * 2; hd._hd = false;
    var hctx = hd.getContext('2d');
    hctx.fillStyle = color;
    for (var r = 0; r < HEIGHT; r++) {
      for (var c = 0; c < w; c++) {
        var E = on(c, r), B = on(c, r - 1), H = on(c, r + 1), D = on(c - 1, r), F = on(c + 1, r), ok = B !== H && D !== F;
        if (ok && D === B ? D : E) hctx.fillRect(c * 2, r * 2, 1, 1);
        if (ok && B === F ? F : E) hctx.fillRect(c * 2 + 1, r * 2, 1, 1);
        if (ok && D === H ? D : E) hctx.fillRect(c * 2, r * 2 + 1, 1, 1);
        if (ok && H === F ? F : E) hctx.fillRect(c * 2 + 1, r * 2 + 1, 1, 1);
      }
    }
    canvas._hd = hd;

    byColor[key] = canvas;
    return canvas;
  }

  function drawPass(ctx, upper, startX, startY, color, scale) {
    var cx = startX;
    var scaledH = HEIGHT * scale;

    for (var i = 0; i < upper.length; i++) {
      var ch = upper.charAt(i);
      var w = getGlyphWidth(ch);

      if (ch !== ' ') {
        var sprite = getGlyphCanvas(ch, color);
        if (scale === 1) {
          ctx.drawImage(sprite, cx, startY);
        } else {
          ctx.drawImage(sprite, cx, startY, w * scale, scaledH);
        }
      }
      cx += (w + 1) * scale;
    }
  }

  // Measure pixel width of text at integer scale (without shadow or trailing spacing).
  function measure(text, scale) {
    var upper = text == null ? '' : String(text).toUpperCase();
    var len = upper.length;
    if (len === 0) return 0;

    var unscaled = 0;
    for (var i = 0; i < len; i++) {
      var w = getGlyphWidth(upper.charAt(i));
      unscaled += (i < len - 1) ? (w + 1) : w;
    }
    return unscaled * normalizeScale(scale);
  }

  // Draw text with top-left at integer (x, y). Returns drawn width in pixels.
  // opts: { align: 'left'|'center'|'right', scale: int >= 1, shadow: CSS color|null }
  function draw(ctx, text, x, y, color, opts) {
    var upper = text == null ? '' : String(text).toUpperCase();
    if (upper.length === 0) return 0;

    var scale = normalizeScale(opts && opts.scale);
    var align = (opts && opts.align) || 'left';
    var shadow = (opts && opts.shadow) || null;
    var fill = color || '#ffffff';

    var width = measure(upper, scale);
    var startX = align === 'center' ? Math.round(x - width / 2)
      : align === 'right' ? Math.round(x - width)
      : Math.round(x);
    var startY = Math.round(y);

    if (shadow) {
      drawPass(ctx, upper, startX + scale, startY + scale, shadow, scale);
    }
    drawPass(ctx, upper, startX, startY, fill, scale);
    return width;
  }

  global.PixelFont = { HEIGHT: HEIGHT, measure: measure, draw: draw };
})(window);
