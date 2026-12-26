/*
 * bbc_video.js — Standalone BBC Micro Bitmap Video (MODE 0, 1, 2, 4, 5),
 * Hardware ULA Palette + Flash, BBC OS 8x8 Font, and F11 Fullscreen Helper
 *
 * Palette & ULA pixel bit-packing adapted from jsbeeb (https://github.com/mattgodbolt/jsbeeb).
 *
 * Supported BBC Micro Bitmap Modes:
 *   MODE 0: 640x256,  2 colours (1 bpp), 20 KB VRAM (&3000-&7FFF), 80x32 text
 *   MODE 1: 320x256,  4 colours (2 bpp), 20 KB VRAM (&3000-&7FFF), 40x32 text
 *   MODE 2: 160x256, 16 colours (4 bpp), 20 KB VRAM (&3000-&7FFF), 20x32 text (2x wide pixels -> 320x256)
 *   MODE 4: 320x256,  2 colours (1 bpp), 10 KB VRAM (&5800-&7FFF), 40x32 text
 *   MODE 5: 160x256,  4 colours (2 bpp), 10 KB VRAM (&5800-&7FFF), 20x32 text (2x wide pixels -> 320x256)
 *
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BBCVideo = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Standard BBC Micro 8 physical colours in ABGR (0xffBBGGRR, little-endian canvas RGBA)
  // Exact match to jsbeeb/src/bbc-palette.js
  const DEFAULT_PALETTE = new Uint32Array([
    0xff000000, // 0: Black
    0xff0000ff, // 1: Red
    0xff00ff00, // 2: Green
    0xff00ffff, // 3: Yellow
    0xffff0000, // 4: Blue
    0xffff00ff, // 5: Magenta
    0xffffff00, // 6: Cyan
    0xffffffff, // 7: White
  ]);

  const RGB_TABLE = [
    [0x00, 0x00, 0x00], // 0: Black
    [0xff, 0x00, 0x00], // 1: Red
    [0x00, 0xff, 0x00], // 2: Green
    [0xff, 0xff, 0x00], // 3: Yellow
    [0x00, 0x00, 0xff], // 4: Blue
    [0xff, 0x00, 0xff], // 5: Magenta
    [0x00, 0xff, 0xff], // 6: Cyan
    [0xff, 0xff, 0xff], // 7: White
  ];

  // Mode metadata matching authentic Acorn BBC Micro MOS screen geometry
  const MODES = {
    0: { mode: 0, width: 640, height: 256, canvasW: 640, canvasH: 256, bpp: 1, colours: 2,  bytesPerRow: 640, vramSize: 0x5000, baseAddr: 0x3000, cols: 80, rows: 32, pixelScaleX: 1, defaultPalette: [0, 7] },
    1: { mode: 1, width: 320, height: 256, canvasW: 320, canvasH: 256, bpp: 2, colours: 4,  bytesPerRow: 640, vramSize: 0x5000, baseAddr: 0x3000, cols: 40, rows: 32, pixelScaleX: 1, defaultPalette: [0, 1, 3, 7] },
    2: { mode: 2, width: 160, height: 256, canvasW: 320, canvasH: 256, bpp: 4, colours: 16, bytesPerRow: 640, vramSize: 0x5000, baseAddr: 0x3000, cols: 20, rows: 32, pixelScaleX: 2, defaultPalette: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] },
    4: { mode: 4, width: 320, height: 256, canvasW: 320, canvasH: 256, bpp: 1, colours: 2,  bytesPerRow: 320, vramSize: 0x2800, baseAddr: 0x5800, cols: 40, rows: 32, pixelScaleX: 1, defaultPalette: [0, 7] },
    5: { mode: 5, width: 160, height: 256, canvasW: 320, canvasH: 256, bpp: 2, colours: 4,  bytesPerRow: 320, vramSize: 0x2800, baseAddr: 0x5800, cols: 20, rows: 32, pixelScaleX: 2, defaultPalette: [0, 1, 3, 7] },
  };

  // Authentic BBC Micro 8x8 bitmap font (ASCII 32..126)
  const FONT8 = {
    ' ': [0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00],
    '!': [0x18,0x18,0x18,0x18,0x18,0x00,0x18,0x00],
    '"': [0x6C,0x6C,0x6C,0x00,0x00,0x00,0x00,0x00],
    '#': [0x36,0x36,0x7F,0x36,0x7F,0x36,0x36,0x00],
    '$': [0x18,0x3E,0x60,0x3C,0x06,0x7C,0x18,0x00],
    '%': [0x62,0x64,0x08,0x10,0x26,0x46,0x00,0x00],
    '&': [0x38,0x6C,0x38,0x76,0xDC,0xCC,0x76,0x00],
    "'": [0x18,0x18,0x30,0x00,0x00,0x00,0x00,0x00],
    '(': [0x0C,0x18,0x30,0x30,0x30,0x18,0x0C,0x00],
    ')': [0x30,0x18,0x0C,0x0C,0x0C,0x18,0x30,0x00],
    '*': [0x00,0x66,0x3C,0xFF,0x3C,0x66,0x00,0x00],
    '+': [0x00,0x18,0x18,0x7E,0x18,0x18,0x00,0x00],
    ',': [0x00,0x00,0x00,0x00,0x00,0x18,0x18,0x30],
    '-': [0x00,0x00,0x00,0x7E,0x00,0x00,0x00,0x00],
    '.': [0x00,0x00,0x00,0x00,0x00,0x18,0x18,0x00],
    '/': [0x02,0x06,0x0C,0x18,0x30,0x60,0x40,0x00],
    '0': [0x3C,0x66,0x6E,0x76,0x66,0x66,0x3C,0x00],
    '1': [0x18,0x38,0x18,0x18,0x18,0x18,0x7E,0x00],
    '2': [0x3C,0x66,0x06,0x1C,0x30,0x60,0x7E,0x00],
    '3': [0x3C,0x66,0x06,0x1C,0x06,0x66,0x3C,0x00],
    '4': [0x0C,0x1C,0x3C,0x6C,0x7E,0x0C,0x0C,0x00],
    '5': [0x7E,0x60,0x7C,0x06,0x06,0x66,0x3C,0x00],
    '6': [0x3C,0x60,0x7C,0x66,0x66,0x66,0x3C,0x00],
    '7': [0x7E,0x06,0x0C,0x18,0x30,0x30,0x30,0x00],
    '8': [0x3C,0x66,0x66,0x3C,0x66,0x66,0x3C,0x00],
    '9': [0x3C,0x66,0x66,0x3E,0x06,0x0C,0x38,0x00],
    ':': [0x00,0x18,0x18,0x00,0x18,0x18,0x00,0x00],
    ';': [0x00,0x18,0x18,0x00,0x18,0x18,0x30,0x00],
    '<': [0x0C,0x18,0x30,0x60,0x30,0x18,0x0C,0x00],
    '=': [0x00,0x00,0x7E,0x00,0x7E,0x00,0x00,0x00],
    '>': [0x30,0x18,0x0C,0x06,0x0C,0x18,0x30,0x00],
    '?': [0x3C,0x66,0x06,0x0C,0x18,0x00,0x18,0x00],
    '@': [0x3C,0x66,0x6E,0x6E,0x60,0x62,0x3C,0x00],
    'A': [0x18,0x3C,0x66,0x66,0x7E,0x66,0x66,0x00],
    'B': [0x7C,0x66,0x66,0x7C,0x66,0x66,0x7C,0x00],
    'C': [0x3C,0x66,0x60,0x60,0x60,0x66,0x3C,0x00],
    'D': [0x78,0x6C,0x66,0x66,0x66,0x6C,0x78,0x00],
    'E': [0x7E,0x60,0x60,0x78,0x60,0x60,0x7E,0x00],
    'F': [0x7E,0x60,0x60,0x78,0x60,0x60,0x60,0x00],
    'G': [0x3C,0x66,0x60,0x6E,0x66,0x66,0x3E,0x00],
    'H': [0x66,0x66,0x66,0x7E,0x66,0x66,0x66,0x00],
    'I': [0x3C,0x18,0x18,0x18,0x18,0x18,0x3C,0x00],
    'J': [0x1E,0x0C,0x0C,0x0C,0x6C,0x6C,0x38,0x00],
    'K': [0x66,0x6C,0x78,0x70,0x78,0x6C,0x66,0x00],
    'L': [0x60,0x60,0x60,0x60,0x60,0x60,0x7E,0x00],
    'M': [0x63,0x77,0x7F,0x6B,0x63,0x63,0x63,0x00],
    'N': [0x66,0x76,0x7E,0x7E,0x6E,0x66,0x66,0x00],
    'O': [0x3C,0x66,0x66,0x66,0x66,0x66,0x3C,0x00],
    'P': [0x7C,0x66,0x66,0x7C,0x60,0x60,0x60,0x00],
    'Q': [0x3C,0x66,0x66,0x66,0x6A,0x6C,0x36,0x00],
    'R': [0x7C,0x66,0x66,0x7C,0x6C,0x66,0x66,0x00],
    'S': [0x3C,0x66,0x60,0x3C,0x06,0x66,0x3C,0x00],
    'T': [0x7E,0x18,0x18,0x18,0x18,0x18,0x18,0x00],
    'U': [0x66,0x66,0x66,0x66,0x66,0x66,0x3C,0x00],
    'V': [0x66,0x66,0x66,0x66,0x66,0x3C,0x18,0x00],
    'W': [0x63,0x63,0x63,0x6B,0x7F,0x77,0x63,0x00],
    'X': [0x66,0x66,0x3C,0x18,0x3C,0x66,0x66,0x00],
    'Y': [0x66,0x66,0x66,0x3C,0x18,0x18,0x18,0x00],
    'Z': [0x7E,0x06,0x0C,0x18,0x30,0x60,0x7E,0x00],
    '[': [0x3C,0x30,0x30,0x30,0x30,0x30,0x3C,0x00],
    '\\':[0x40,0x60,0x30,0x18,0x0C,0x06,0x02,0x00],
    ']': [0x3C,0x0C,0x0C,0x0C,0x0C,0x0C,0x3C,0x00],
    '^': [0x18,0x3C,0x66,0x00,0x00,0x00,0x00,0x00],
    '_': [0x00,0x00,0x00,0x00,0x00,0x00,0x7E,0x00],
    '`': [0x30,0x18,0x0C,0x00,0x00,0x00,0x00,0x00],
    'a': [0x00,0x00,0x3C,0x06,0x3E,0x66,0x3E,0x00],
    'b': [0x60,0x60,0x7C,0x66,0x66,0x66,0x7C,0x00],
    'c': [0x00,0x00,0x3C,0x60,0x60,0x66,0x3C,0x00],
    'd': [0x06,0x06,0x3E,0x66,0x66,0x66,0x3E,0x00],
    'e': [0x00,0x00,0x3C,0x66,0x7E,0x60,0x3C,0x00],
    'f': [0x1C,0x30,0x7C,0x30,0x30,0x30,0x30,0x00],
    'g': [0x00,0x00,0x3E,0x66,0x66,0x3E,0x06,0x3C],
    'h': [0x60,0x60,0x7C,0x66,0x66,0x66,0x66,0x00],
    'i': [0x18,0x00,0x38,0x18,0x18,0x18,0x3C,0x00],
    'j': [0x0C,0x00,0x1C,0x0C,0x0C,0x6C,0x38,0x00],
    'k': [0x60,0x60,0x66,0x6C,0x78,0x6C,0x66,0x00],
    'l': [0x38,0x18,0x18,0x18,0x18,0x18,0x3C,0x00],
    'm': [0x00,0x00,0x66,0x7F,0x6B,0x63,0x63,0x00],
    'n': [0x00,0x00,0x7C,0x66,0x66,0x66,0x66,0x00],
    'o': [0x00,0x00,0x3C,0x66,0x66,0x66,0x3C,0x00],
    'p': [0x00,0x00,0x7C,0x66,0x66,0x7C,0x60,0x60],
    'q': [0x00,0x00,0x3E,0x66,0x66,0x3E,0x06,0x06],
    'r': [0x00,0x00,0x7C,0x66,0x60,0x60,0x60,0x00],
    's': [0x00,0x00,0x3E,0x60,0x3C,0x06,0x7C,0x00],
    't': [0x30,0x30,0x7C,0x30,0x30,0x36,0x1C,0x00],
    'u': [0x00,0x00,0x66,0x66,0x66,0x66,0x3E,0x00],
    'v': [0x00,0x00,0x66,0x66,0x66,0x3C,0x18,0x00],
    'w': [0x00,0x00,0x63,0x63,0x6B,0x7F,0x36,0x00],
    'x': [0x00,0x00,0x66,0x3C,0x18,0x3C,0x66,0x00],
    'y': [0x00,0x00,0x66,0x66,0x66,0x3E,0x06,0x3C],
    'z': [0x00,0x00,0x7E,0x0C,0x18,0x30,0x7E,0x00],
    '{': [0x0E,0x18,0x18,0x70,0x18,0x18,0x0E,0x00],
    '|': [0x18,0x18,0x18,0x18,0x18,0x18,0x18,0x00],
    '}': [0x70,0x18,0x18,0x0E,0x18,0x18,0x70,0x00],
    '~': [0x32,0x4C,0x00,0x00,0x00,0x00,0x00,0x00],
  };

  // Exact BBC Micro 2bpp (MODE 1 / 5) pixel bit masks & shift encoders
  // Byte layout: pixel 0 = bits (7,3), pixel 1 = bits (6,2), pixel 2 = bits (5,1), pixel 3 = bits (4,0)
  const MODE1_MASK = [0x88, 0x44, 0x22, 0x11];
  const MODE1_BITS = [
    [0x00, 0x08, 0x80, 0x88],
    [0x00, 0x04, 0x40, 0x44],
    [0x00, 0x02, 0x20, 0x22],
    [0x00, 0x01, 0x10, 0x11],
  ];

  // Exact BBC Micro 4bpp (MODE 2) pixel bit encoders
  // Left pixel = bits (7,5,3,1), Right pixel = bits (6,4,2,0)
  function encodeMode2Left(c) {
    return ((c & 8) ? 0x80 : 0) | ((c & 4) ? 0x20 : 0) | ((c & 2) ? 0x08 : 0) | ((c & 1) ? 0x02 : 0);
  }
  function encodeMode2Right(c) {
    return ((c & 8) ? 0x40 : 0) | ((c & 4) ? 0x10 : 0) | ((c & 2) ? 0x04 : 0) | ((c & 1) ? 0x01 : 0);
  }

  class BbcDisplay {
    constructor(canvas, options) {
      const o = options || {};
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext("2d", { alpha: false }) : null;
      this.udg = Object.create(null);
      this.palette = new Uint8Array(16);
      this.collook = new Uint32Array(DEFAULT_PALETTE);
      this.flashPhase = 0;
      this.flashPeriodMs = o.flashPeriodMs || 500;
      this.setMode(o.mode !== undefined ? o.mode : 1);
    }

    setMode(mode) {
      const spec = MODES[mode];
      if (!spec) throw new Error("Unsupported BBC bitmap mode: " + mode);
      this.mode = spec.mode;
      this.spec = spec;
      this.width = spec.width;
      this.height = spec.height;
      this.canvasW = spec.canvasW;
      this.canvasH = spec.canvasH;
      this.baseAddr = spec.baseAddr;
      this.vram = new Uint8Array(spec.vramSize);
      if (this.canvas) {
        this.canvas.width = spec.canvasW;
        this.canvas.height = spec.canvasH;
        this.img = this.ctx.createImageData(spec.canvasW, spec.canvasH);
        this.fb32 = new Uint32Array(this.img.data.buffer);
      } else {
        this.img = null;
        this.fb32 = new Uint32Array(spec.canvasW * spec.canvasH);
      }
      this.resetPalette();
    }

    resetPalette() {
      const def = this.spec.defaultPalette;
      for (let i = 0; i < 16; ++i) {
        this.palette[i] = def[i % def.length] & 15;
      }
    }

    /** VDU 19, logical, physical, 0, 0, 0 */
    setPalette(logical, physical) {
      this.palette[logical & 15] = physical & 15;
    }

    /** Hardware &FE21 Video ULA palette register write: hi nibble = logical, lo nibble = physical XOR 7 */
    writeUlaPalette(byte) {
      const logical = (byte >>> 4) & 15;
      const physical = (byte & 15) ^ 7;
      this.palette[logical] = physical;
    }

    /** Define a custom 8x8 user character (VDU 23) */
    defineChar(ch, rows8) {
      const key = typeof ch === "number" ? String.fromCharCode(ch) : ch;
      this.udg[key] = rows8;
    }

    getGlyph(ch) {
      return this.udg[ch] || FONT8[ch] || FONT8[' '];
    }

    /** Clear VRAM to a logical colour (default 0 = background) */
    clear(logicalColor) {
      const c = (logicalColor || 0) & (this.spec.colours - 1);
      if (c === 0) {
        this.vram.fill(0);
        return;
      }
      let fillByte = 0;
      if (this.spec.bpp === 1) {
        fillByte = c ? 0xff : 0x00;
      } else if (this.spec.bpp === 2) {
        fillByte = MODE1_BITS[0][c] | MODE1_BITS[1][c] | MODE1_BITS[2][c] | MODE1_BITS[3][c];
      } else {
        fillByte = encodeMode2Left(c) | encodeMode2Right(c);
      }
      this.vram.fill(fillByte);
    }

    /** Convert (x, y) in native mode pixels to BBC interleaved VRAM offset */
    pixelAddress(x, y) {
      const charRow = y >>> 3;
      const scan = y & 7;
      const pixelsPerByte = 8 / this.spec.bpp;
      const byteCol = (x / pixelsPerByte) | 0;
      return charRow * this.spec.bytesPerRow + (byteCol << 3) + scan;
    }

    setPixel(x, y, logicalColor) {
      x |= 0;
      y |= 0;
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return;
      const charRow = y >>> 3;
      const scan = y & 7;
      const c = logicalColor & (this.spec.colours - 1);
      if (this.spec.bpp === 1) {
        const idx = charRow * this.spec.bytesPerRow + ((x >>> 3) << 3) + scan;
        const bit = 0x80 >>> (x & 7);
        if (c) this.vram[idx] |= bit;
        else this.vram[idx] &= ~bit;
      } else if (this.spec.bpp === 2) {
        const idx = charRow * this.spec.bytesPerRow + ((x >>> 2) << 3) + scan;
        const sub = x & 3;
        this.vram[idx] = (this.vram[idx] & ~MODE1_MASK[sub]) | MODE1_BITS[sub][c];
      } else {
        const idx = charRow * this.spec.bytesPerRow + ((x >>> 1) << 3) + scan;
        if ((x & 1) === 0) {
          this.vram[idx] = (this.vram[idx] & 0x55) | encodeMode2Left(c);
        } else {
          this.vram[idx] = (this.vram[idx] & 0xaa) | encodeMode2Right(c);
        }
      }
    }

    getPixel(x, y) {
      x |= 0;
      y |= 0;
      if (x < 0 || x >= this.width || y < 0 || y >= this.height) return 0;
      const charRow = y >>> 3;
      const scan = y & 7;
      if (this.spec.bpp === 1) {
        const idx = charRow * this.spec.bytesPerRow + ((x >>> 3) << 3) + scan;
        return (this.vram[idx] & (0x80 >>> (x & 7))) ? 1 : 0;
      } else if (this.spec.bpp === 2) {
        const idx = charRow * this.spec.bytesPerRow + ((x >>> 2) << 3) + scan;
        const b = this.vram[idx];
        const shift = 3 - (x & 3);
        return (((b >>> (shift + 4)) & 1) << 1) | ((b >>> shift) & 1);
      } else {
        const idx = charRow * this.spec.bytesPerRow + ((x >>> 1) << 3) + scan;
        const b = this.vram[idx];
        if ((x & 1) === 0) {
          return ((b & 0x80) >> 4) | ((b & 0x20) >> 3) | ((b & 0x08) >> 2) | ((b & 0x02) >> 1);
        }
        return ((b & 0x40) >> 3) | ((b & 0x10) >> 2) | ((b & 0x04) >> 1) | (b & 0x01);
      }
    }

    fillRect(x, y, w, h, logicalColor) {
      const x0 = Math.max(0, x | 0);
      const y0 = Math.max(0, y | 0);
      const x1 = Math.min(this.width, (x + w) | 0);
      const y1 = Math.min(this.height, (y + h) | 0);
      for (let py = y0; py < y1; ++py) {
        for (let px = x0; px < x1; ++px) {
          this.setPixel(px, py, logicalColor);
        }
      }
    }

    drawLine(x0, y0, x1, y1, logicalColor) {
      x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
      const dx = Math.abs(x1 - x0);
      const dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;
      while (true) {
        this.setPixel(x0, y0, logicalColor);
        if (x0 === x1 && y0 === y1) break;
        const e2 = err << 1;
        if (e2 > -dy) { err -= dy; x0 += sx; }
        if (e2 < dx) { err += dx; y0 += sy; }
      }
    }

    drawChar(ch, px, py, fg, bg, scaleY) {
      const glyph = this.getGlyph(ch);
      const syScale = scaleY || 1;
      const hasBg = bg !== undefined && bg !== null && bg >= 0;
      for (let r = 0; r < 8; ++r) {
        const bits = glyph[r];
        for (let sy = 0; sy < syScale; ++sy) {
          const y = py + r * syScale + sy;
          for (let c = 0; c < 8; ++c) {
            if (bits & (0x80 >>> c)) {
              this.setPixel(px + c, y, fg);
            } else if (hasBg) {
              this.setPixel(px + c, y, bg);
            }
          }
        }
      }
    }

    drawText(str, px, py, fg, bg, scaleY) {
      for (let i = 0; i < str.length; ++i) {
        this.drawChar(str[i], px + i * 8, py, fg, bg, scaleY);
      }
    }

    /** Character-grid text write matching BBC MOS text cursor cells (col, row) */
    drawTextCell(col, row, ch, fg, bg) {
      this.drawChar(ch, col * 8, row * 8, fg !== undefined ? fg : (this.spec.colours - 1), bg !== undefined ? bg : 0);
    }

    drawTextRow(col, row, str, fg, bg) {
      for (let i = 0; i < str.length; ++i) {
        this.drawTextCell(col + i, row, str[i], fg, bg);
      }
    }

    /**
     * Blit an indexed sprite buffer (values 0..colours-1) into BBC VRAM.
     * Supports transparency (default 0), horizontal/vertical flips, and clipping.
     */
    blitIndexed(x, y, w, h, pixels, opts) {
      const o = opts || {};
      const flipX = !!o.flipX;
      const flipY = !!o.flipY;
      const transparent = o.transparent !== undefined ? o.transparent : 0;
      const clipX0 = o.clipX0 !== undefined ? o.clipX0 : 0;
      const clipY0 = o.clipY0 !== undefined ? o.clipY0 : 0;
      const clipX1 = o.clipX1 !== undefined ? o.clipX1 : this.width;
      const clipY1 = o.clipY1 !== undefined ? o.clipY1 : this.height;
      for (let r = 0; r < h; ++r) {
        const py = y + r;
        if (py < clipY0 || py >= clipY1) continue;
        const sr = flipY ? (h - 1 - r) : r;
        const rowOff = sr * w;
        for (let c = 0; c < w; ++c) {
          const px = x + c;
          if (px < clipX0 || px >= clipX1) continue;
          const sc = flipX ? (w - 1 - c) : c;
          const col = pixels[rowOff + sc];
          if (col === transparent) continue;
          this.setPixel(px, py, col);
        }
      }
    }

    /** Resolve current ABGR colour LUT for logical colours 0..15 with hardware flash */
    _resolveLut(flashPhase) {
      const lut = new Uint32Array(16);
      const pal = this.palette;
      const col = this.collook;
      for (let i = 0; i < 16; ++i) {
        const p = pal[i];
        const phys = (p >= 8) ? (flashPhase ? (p ^ 7) & 7 : p & 7) : p;
        lut[i] = col[phys];
      }
      return lut;
    }

    /** Decode BBC interleaved VRAM -> 32-bit RGBA framebuffer and present to canvas */
    render(flashPhaseOverride) {
      let flashPhase;
      if (flashPhaseOverride !== undefined) {
        flashPhase = flashPhaseOverride ? 1 : 0;
      } else {
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        flashPhase = (Math.floor(now / this.flashPeriodMs) & 1);
      }
      this.flashPhase = flashPhase;

      const lut = this._resolveLut(flashPhase);
      const vram = this.vram;
      const fb32 = this.fb32;
      const bpr = this.spec.bytesPerRow;
      const cols = bpr >>> 3; // 80 for 20KB modes, 40 for 10KB modes

      if (this.spec.bpp === 1) {
        // MODE 0 (640x256, 80 cols) or MODE 4 (320x256, 40 cols)
        const c0 = lut[0];
        const c1 = lut[1];
        const cw = this.canvasW;
        for (let charRow = 0; charRow < 32; ++charRow) {
          const rowBase = charRow * bpr;
          for (let scan = 0; scan < 8; ++scan) {
            let dst = ((charRow << 3) | scan) * cw;
            let src = rowBase + scan;
            for (let col = 0; col < cols; ++col, src += 8) {
              const b = vram[src];
              fb32[dst++] = (b & 0x80) ? c1 : c0;
              fb32[dst++] = (b & 0x40) ? c1 : c0;
              fb32[dst++] = (b & 0x20) ? c1 : c0;
              fb32[dst++] = (b & 0x10) ? c1 : c0;
              fb32[dst++] = (b & 0x08) ? c1 : c0;
              fb32[dst++] = (b & 0x04) ? c1 : c0;
              fb32[dst++] = (b & 0x02) ? c1 : c0;
              fb32[dst++] = (b & 0x01) ? c1 : c0;
            }
          }
        }
      } else if (this.spec.bpp === 2) {
        // MODE 1 (320x256, 80 cols, 1x) or MODE 5 (160x256 -> 320x256, 40 cols, 2x)
        const wide = this.spec.pixelScaleX === 2;
        const cw = this.canvasW;
        for (let charRow = 0; charRow < 32; ++charRow) {
          const rowBase = charRow * bpr;
          for (let scan = 0; scan < 8; ++scan) {
            let dst = ((charRow << 3) | scan) * cw;
            let src = rowBase + scan;
            if (!wide) {
              for (let col = 0; col < cols; ++col, src += 8) {
                const b = vram[src];
                fb32[dst++] = lut[((b & 0x80) >> 6) | ((b & 0x08) >> 3)];
                fb32[dst++] = lut[((b & 0x40) >> 5) | ((b & 0x04) >> 2)];
                fb32[dst++] = lut[((b & 0x20) >> 4) | ((b & 0x02) >> 1)];
                fb32[dst++] = lut[((b & 0x10) >> 3) | (b & 0x01)];
              }
            } else {
              for (let col = 0; col < cols; ++col, src += 8) {
                const b = vram[src];
                const p0 = lut[((b & 0x80) >> 6) | ((b & 0x08) >> 3)];
                const p1 = lut[((b & 0x40) >> 5) | ((b & 0x04) >> 2)];
                const p2 = lut[((b & 0x20) >> 4) | ((b & 0x02) >> 1)];
                const p3 = lut[((b & 0x10) >> 3) | (b & 0x01)];
                fb32[dst++] = p0; fb32[dst++] = p0;
                fb32[dst++] = p1; fb32[dst++] = p1;
                fb32[dst++] = p2; fb32[dst++] = p2;
                fb32[dst++] = p3; fb32[dst++] = p3;
              }
            }
          }
        }
      } else {
        // MODE 2 (160x256 -> 320x256, 80 cols, 2x wide pixels)
        const cw = this.canvasW;
        for (let charRow = 0; charRow < 32; ++charRow) {
          const rowBase = charRow * bpr;
          for (let scan = 0; scan < 8; ++scan) {
            let dst = ((charRow << 3) | scan) * cw;
            let src = rowBase + scan;
            for (let col = 0; col < cols; ++col, src += 8) {
              const b = vram[src];
              const pL = lut[((b & 0x80) >> 4) | ((b & 0x20) >> 3) | ((b & 0x08) >> 2) | ((b & 0x02) >> 1)];
              const pR = lut[((b & 0x40) >> 3) | ((b & 0x10) >> 2) | ((b & 0x04) >> 1) | (b & 0x01)];
              fb32[dst++] = pL; fb32[dst++] = pL;
              fb32[dst++] = pR; fb32[dst++] = pR;
            }
          }
        }
      }

      if (this.ctx && this.img) {
        if (this.canvas.width !== this.canvasW || this.canvas.height !== this.canvasH) {
          this.canvas.width = this.canvasW;
          this.canvas.height = this.canvasH;
        }
        this.ctx.putImageData(this.img, 0, 0);
      }
    }
  }

  /**
   * Clean F11 + Fullscreen button + touch double-tap helper shared across all BBC games.
   * Hides all surrounding chrome/text and scales the game canvas to fill 100vw x 100dvh
   * with crisp pixelated aspect-ratio preservation — working for JS Fullscreen API,
   * native browser F11 fullscreen, and iOS Safari double-tap touch fullscreen!
   *
   * When `opts.touchBar` is provided, touch controls stay cleanly docked BELOW the
   * game stage on coarse-pointer (phone/tablet) screens with zero pixel overlap.
   *
   * @param {object} opts
   * @param {HTMLElement} opts.stage - The canvas wrapper / bezel element to expand fullscreen
   * @param {HTMLCanvasElement} opts.canvas - The game canvas element
   * @param {HTMLButtonElement} [opts.button] - Optional Fullscreen toggle button
   * @param {HTMLElement} [opts.touchBar] - Optional touch control bar to dock below canvas on touch devices
   * @param {string|number} [opts.aspectRatio="4 / 3"] - Target display aspect ratio in fullscreen
   * @param {string[]} [opts.hideSelectors] - Extra selectors to hide in fullscreen
   */
  function attachFullscreen(opts) {
    if (typeof document === "undefined" || !opts || !opts.stage || !opts.canvas) return null;
    const stage = opts.stage;
    const canvas = opts.canvas;
    const button = opts.button || null;
    const touchBar = opts.touchBar || null;
    const aspectRatio = opts.aspectRatio || "4 / 3";

    stage.classList.add("bbc-fs-stage");
    canvas.classList.add("bbc-fs-canvas");
    if (touchBar) touchBar.classList.add("bbc-fs-touchbar");

    if (!document.getElementById("bbc-video-fs-style")) {
      const style = document.createElement("style");
      style.id = "bbc-video-fs-style";
      style.textContent = `
        .bbc-fs-stage, .bbc-fs-canvas {
          touch-action: manipulation;
        }
        body.bbc-fs {
          background: #000 !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
          width: 100vw !important;
          height: 100vh !important;
          height: 100dvh !important;
        }
        body.bbc-fs .bbc-fs-hide {
          display: none !important;
        }
        body.bbc-fs .bbc-fs-parent {
          position: fixed !important;
          inset: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          height: 100dvh !important;
          max-width: none !important;
          max-height: none !important;
          margin: 0 !important;
          padding: 0 !important;
          gap: 0 !important;
          background: #000 !important;
          display: flex !important;
          flex-direction: column !important;
          align-items: center !important;
          justify-content: center !important;
          z-index: 9000 !important;
        }
        body.bbc-fs .bbc-fs-slot {
          flex: 1 1 0 !important;
          min-height: 0 !important;
          width: 100% !important;
          height: 100% !important;
          max-width: none !important;
          max-height: none !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #000 !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          container-type: size !important;
        }
        body.bbc-fs .bbc-fs-stage {
          position: relative !important;
          flex: 1 1 0 !important;
          min-height: 0 !important;
          width: 100% !important;
          height: 100% !important;
          aspect-ratio: auto !important;
          max-width: none !important;
          max-height: none !important;
          margin: 0 !important;
          padding: 0 !important;
          border: none !important;
          border-radius: 0 !important;
          box-shadow: none !important;
          background: #000 !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          container-type: size !important;
          overflow: hidden !important;
        }
        body.bbc-fs .bbc-fs-canvas {
          width: min(100cqw, calc(100cqh * var(--bbc-fs-ar, 1.333333))) !important;
          height: min(100cqh, calc(100cqw / var(--bbc-fs-ar, 1.333333))) !important;
          max-width: 100% !important;
          max-height: 100% !important;
          object-fit: contain !important;
          image-rendering: pixelated !important;
          image-rendering: crisp-edges !important;
          border: none !important;
          border-radius: 0 !important;
          box-shadow: none !important;
        }
        body.bbc-fs .bbc-fs-touchbar {
          display: none !important;
        }
        @media (pointer: coarse) {
          body.bbc-fs .bbc-fs-touchbar {
            display: flex !important;
            flex: 0 0 auto !important;
            width: 100% !important;
            max-width: 760px !important;
            padding: 8px 12px calc(8px + env(safe-area-inset-bottom, 0px)) !important;
            background: #07090e !important;
            border-top: 1px solid #1e2536 !important;
            z-index: 9001 !important;
          }
        }
      `;
      document.head.appendChild(style);
    }

    // Parse "4 / 3" or "5 / 4" into numeric ratio for --bbc-fs-ar
    let arNum = 4 / 3;
    if (typeof aspectRatio === "number") {
      arNum = aspectRatio;
    } else if (typeof aspectRatio === "string") {
      const parts = aspectRatio.split("/");
      if (parts.length === 2) {
        const a = parseFloat(parts[0]), b = parseFloat(parts[1]);
        if (a > 0 && b > 0) arNum = a / b;
      } else {
        const v = parseFloat(aspectRatio);
        if (v > 0) arNum = v;
      }
    }
    stage.style.setProperty("--bbc-fs-ar", String(arNum));

    // Mark direct top-level wrapper under body as .bbc-fs-parent, intermediate wrappers as .bbc-fs-slot,
    // and every non-ancestor sibling (except touchBar) as .bbc-fs-hide.
    const keepSet = new Set();
    for (let el = stage; el; el = el.parentElement) keepSet.add(el);
    if (touchBar) {
      for (let el = touchBar; el; el = el.parentElement) keepSet.add(el);
    }
    // Find the outermost ancestor directly inside document.body
    let topParent = stage;
    while (topParent.parentElement && topParent.parentElement !== document.body) {
      topParent = topParent.parentElement;
    }
    if (topParent !== stage) {
      topParent.classList.add("bbc-fs-parent");
      for (let el = stage.parentElement; el && el !== topParent; el = el.parentElement) {
        el.classList.add("bbc-fs-slot");
      }
    } else {
      stage.classList.add("bbc-fs-parent");
    }

    for (const anc of keepSet) {
      if (!anc.parentElement || anc === document.documentElement) continue;
      for (const child of anc.parentElement.children) {
        if (!keepSet.has(child) && child.tagName !== "SCRIPT" && child.tagName !== "STYLE") {
          child.classList.add("bbc-fs-hide");
        }
      }
    }
    if (Array.isArray(opts.hideSelectors)) {
      for (const sel of opts.hideSelectors) {
        document.querySelectorAll(sel).forEach((el) => el.classList.add("bbc-fs-hide"));
      }
    }

    let forcedFs = false;
    let wasNativeFs = false;
    let enteredAt = 0;

    function isNativeFs() {
      if (document.fullscreenElement || document.webkitFullscreenElement) return true;
      if (window.matchMedia && window.matchMedia("(display-mode: fullscreen)").matches) return true;
      return false;
    }

    function syncState() {
      const nativeNow = isNativeFs();
      const active = forcedFs || nativeNow;
      document.body.classList.toggle("bbc-fs", active);
      if (button) {
        button.textContent = active ? "Exit Fullscreen" : "Fullscreen (F11)";
        button.classList.toggle("active", active);
      }
      if (typeof opts.onChange === "function") opts.onChange(active);
    }

    function onNativeFsChange() {
      const nativeNow = !!(document.fullscreenElement || document.webkitFullscreenElement);
      const elapsed = (typeof performance !== "undefined" ? performance.now() : Date.now()) - enteredAt;
      if (wasNativeFs && !nativeNow && elapsed > 350) {
        forcedFs = false;
      }
      wasNativeFs = nativeNow;
      syncState();
    }

    function toggle() {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl || forcedFs) {
        forcedFs = false;
        wasNativeFs = false;
        syncState();
        if (fsEl) {
          try {
            if (document.exitFullscreen) Promise.resolve(document.exitFullscreen()).catch(() => {});
            else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
          } catch (_) {}
        }
        return;
      }
      enteredAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      forcedFs = true;
      syncState();
      const root = document.documentElement;
      const req = root.requestFullscreen || root.webkitRequestFullscreen;
      if (req) {
        try {
          Promise.resolve(req.call(root)).then(() => {
            wasNativeFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
            syncState();
          }).catch(() => {});
        } catch (_) {}
      }
    }

    // Touch double-tap on the game stage/canvas enters/exits fullscreen cleanly (iOS/Android)
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;
    let lastTouchEventAt = 0;

    function handleTouchTap(x, y, target, ev) {
      if (target && target.closest && target.closest("button, a, input, select, .touchbar, .touch-bar, .overlay-input")) {
        lastTapTime = 0;
        return;
      }
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const dt = now - lastTapTime;
      const dist = Math.hypot(x - lastTapX, y - lastTapY);
      if (lastTapTime > 0 && dt >= 0 && dt <= 350 && dist <= 40) {
        lastTapTime = 0;
        if (ev && ev.cancelable) ev.preventDefault();
        toggle();
      } else {
        lastTapTime = now;
        lastTapX = x;
        lastTapY = y;
      }
    }

    stage.addEventListener("touchend", (e) => {
      if (e.touches && e.touches.length > 0) {
        lastTapTime = 0; // ignore multi-touch
        return;
      }
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      lastTouchEventAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      const t = e.changedTouches[0];
      handleTouchTap(t.clientX, t.clientY, e.target, e);
    }, { passive: false });

    stage.addEventListener("pointerup", (e) => {
      if (e.pointerType !== "touch") return;
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now - lastTouchEventAt < 50) return; // already handled by touchend
      handleTouchTap(e.clientX, e.clientY, e.target, e);
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "F11" || e.code === "F11") {
        e.preventDefault();
        if (!e.repeat) toggle();
      } else if ((e.key === "Escape" || e.code === "Escape") && forcedFs && !document.fullscreenElement) {
        e.preventDefault();
        e.stopPropagation();
        forcedFs = false;
        syncState();
      }
    }, true);

    document.addEventListener("fullscreenchange", onNativeFsChange);
    document.addEventListener("webkitfullscreenchange", onNativeFsChange);
    window.addEventListener("resize", syncState);
    if (button) {
      button.addEventListener("click", () => {
        toggle();
        if (button.blur) button.blur();
        if (canvas && canvas.focus) canvas.focus();
      });
    }
    syncState();

    return { toggle, syncState, isFullscreen: () => document.body.classList.contains("bbc-fs") };
  }

  return {
    DEFAULT_PALETTE,
    RGB_TABLE,
    MODES,
    FONT8,
    encodeMode2Left,
    encodeMode2Right,
    BbcDisplay,
    attachFullscreen,
  };
});
