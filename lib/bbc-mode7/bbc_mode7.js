/*
 * bbc_mode7.js — Standalone BBC Micro MODE 7 (SAA5050 Teletext) Renderer
 *
 * Extracted from jsbeeb (https://github.com/mattgodbolt/jsbeeb) by Matt Godbolt,
 * originally based on b-em's SAA5050 Teletext implementation.
 *
 * Features:
 *   - Authentic SAA5050 12x20 diagonal-smoothed character ROM (exact jsbeeb/b-em tables)
 *   - Contiguous and separated Teletext mosaic graphics (2x3 sixel blocks)
 *   - Exact set-at vs set-after control-code timing (alpha/gfx colour, flash/steady,
 *     normal/double height, conceal/reveal, black/new background, hold/release graphics)
 *   - Gamma-2.2 anti-aliased colour blending (256-entry lookup table)
 *   - 40x25 screen RAM (&7C00-&7FE7) + BBC MOS VDU/PRINT/TAB helpers
 *
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BBCMode7 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const COLS = 40;
  const ROWS = 25;
  const CELL_W = 16;
  const CELL_H = 20;
  const WIDTH = COLS * CELL_W;   // 640
  const HEIGHT = ROWS * CELL_H;  // 500

  // BBC Micro MODE 7 / Teletext control codes (both 0x80..0x9F BBC VDU form and 0x00..0x1F raw RAM)
  const CTRL = {
    ALPHA_RED: 0x81,
    ALPHA_GREEN: 0x82,
    ALPHA_YELLOW: 0x83,
    ALPHA_BLUE: 0x84,
    ALPHA_MAGENTA: 0x85,
    ALPHA_CYAN: 0x86,
    ALPHA_WHITE: 0x87,
    FLASH: 0x88,
    STEADY: 0x89,
    NORMAL_HEIGHT: 0x8c,
    DOUBLE_HEIGHT: 0x8d,
    GFX_RED: 0x91,
    GFX_GREEN: 0x92,
    GFX_YELLOW: 0x93,
    GFX_BLUE: 0x94,
    GFX_MAGENTA: 0x95,
    GFX_CYAN: 0x96,
    GFX_WHITE: 0x97,
    CONCEAL: 0x98,
    CONTIGUOUS: 0x99,
    SEPARATED: 0x9a,
    BLACK_BG: 0x9c,
    NEW_BG: 0x9d,
    HOLD_GFX: 0x9e,
    RELEASE_GFX: 0x9f,
  };

  // Standard BBC Micro 8-colour palette in ABGR (0xffBBGGRR, little-endian RGBA)
  const DEFAULT_PALETTE = new Uint32Array([
    0xff000000, // 0: black
    0xff0000ff, // 1: red
    0xff00ff00, // 2: green
    0xff00ffff, // 3: yellow
    0xffff0000, // 4: blue
    0xffff00ff, // 5: magenta
    0xffffff00, // 6: cyan
    0xffffffff, // 7: white
  ]);

  // Bit-packed SAA5050 96x60 (6x10) character ROM extracted verbatim from jsbeeb teletext_data.js
  const SAA5050_ROM_B64 = "AAAAAAAAAAAgCIIgAAIAAEVRAAAAAABgJOEQhA8AAKcqHKpyAAAYJoQQMgwAAKEohCqxAAAgCAIAAAAAAIQQBIFAAAAQCARBCAEAAKJyCKciAAAACOIjCAAAAAAAAIAgBAAAAMABAAAAAAAAAAAgAAAAIIQQAgAAAEKJokghAAAgDIIgCAcAACeCGCH4AAD4IISBIgcAAIRRkg9BAAD4ggeCIgcAAEYInihyAAD4IIQQBAEAACeKnChyAABwosiDEAMAAAAgAAAgAAAAAAIACEIAAIQQAoFAAAAAgA/4AAAAAIFAIIQQAABwIoQgAAIAACfqqi5wAAAglCj6oggAgCeKnih6AABwoiAIIgcAgCeKoih6AAD4guAJgg8AgC8IniAIAABwoiDIIg8AgCiKviiKAABwCIIgCAcAAAiCIChyAACIkmIokggAgCAIgiD4AACItqqKoggAgCiaqiyKAABwoiiKIgcAgCeKniAIAABwoiiqEgsAgCeKniKJAABwosCBIgcAgI8gCIIgAACIoiiKIgcAgCiKFIUgAACIoqiqKgUAgChSCCWKAACIIoUgCAIAgA9CCCH4AAAACOETCAAAgCAIggZCCA4ACORDCAAAAIBwKoIAAABQlE/5FAUAAAAAPgAAAAAAAAfyIg8AgCB4oih6AAAAAC8IAg8AAAjyoijyAAAAACf6AgcAAIQgHIIgAAAAAC+KIg9ygCB4oiiKAAAgAIMgCAcAAAIgCIIgBAAQBEkxFAkAAIMgCIJwAAAAgKWqqgoAAAB4oiiKAAAAACeKIgcAAAB4oih6ggAAAC+KIg+CAADQDEEQAAAAAC9woAcAAIJwCIJAAAAAgCiKIg8AAACIIkUhAAAAgCiqKgUAAACIFEKJAAAAgCiKIg9yAAD4EEL4AAAQBEGQMIqDAEVRFEVRAAAYiIGYMIqDAIAAPoAAAAD4vu/7vg8A";

  function decodeRomBits() {
    let bytes;
    if (typeof atob === "function") {
      const bin = atob(SAA5050_ROM_B64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; ++i) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = new Uint8Array(Buffer.from(SAA5050_ROM_B64, "base64"));
    }
    const out = new Uint8Array(96 * 60);
    for (let i = 0; i < out.length; ++i) {
      out[i] = (bytes[i >> 3] >> (i & 7)) & 1;
    }
    return out;
  }

  // Build SAA5050 12x20 diagonal-smoothed glyph tables (exact jsbeeb/b-em algorithm)
  let sharedGlyphs = null;
  function getGlyphTables() {
    if (sharedGlyphs) return sharedGlyphs;
    const charData = decodeRomBits();
    const normalGlyphs = new Uint32Array(96 * 20);
    const graphicsGlyphs = new Uint32Array(96 * 20);
    const separatedGlyphs = new Uint32Array(96 * 20);

    function getLoResGlyphRow(c, row) {
      if (row < 0 || row >= 20) return 0;
      let index = c * 60 + (row >>> 1) * 6;
      let result = 0;
      for (let x = 0; x < 6; ++x) {
        result |= (charData[index++] * 3) << (x * 2);
      }
      return result;
    }

    function combineRows(a, b) {
      return a | ((a >>> 1) & b & ~(b >>> 1)) | ((a << 1) & b & ~(b << 1));
    }

    function makeHiResGlyphs(dest, isGfx) {
      let index = 0;
      for (let c = 0; c < 96; ++c) {
        for (let row = 0; row < 20; ++row) {
          let data;
          if (!isGfx || !!(c & 32)) {
            data = combineRows(getLoResGlyphRow(c, row), getLoResGlyphRow(c, row + (row & 1 ? 1 : -1)));
          } else {
            data = getLoResGlyphRow(c, row);
          }
          dest[index++] =
            (data & 0x1) * 0x7 +
            (data & 0x2) * 0x14 +
            (data & 0x4) * 0x34 +
            (data & 0x8) * 0xe0 +
            (data & 0x10) * 0x280 +
            (data & 0x20) * 0x680 +
            (data & 0x40) * 0x1c00 +
            (data & 0x80) * 0x5000 +
            (data & 0x100) * 0xd000 +
            (data & 0x200) * 0x38000 +
            (data & 0x400) * 0xa0000 +
            (data & 0x800) * 0x1a0000;
        }
      }
    }

    function setGraphicsBlock(c, x, y, w, h, sep, on) {
      for (let yy = 0; yy < h; ++yy) {
        for (let xx = 0; xx < w; ++xx) {
          charData[c * 60 + (y + yy) * 6 + (x + xx)] =
            sep && (xx === 0 || yy === h - 1) ? 0 : (on ? 1 : 0);
        }
      }
    }

    makeHiResGlyphs(normalGlyphs, false);

    for (let c = 0; c < 96; ++c) {
      if (!(c & 32)) {
        setGraphicsBlock(c, 0, 0, 3, 3, false, !!(c & 1));
        setGraphicsBlock(c, 3, 0, 3, 3, false, !!(c & 2));
        setGraphicsBlock(c, 0, 3, 3, 4, false, !!(c & 4));
        setGraphicsBlock(c, 3, 3, 3, 4, false, !!(c & 8));
        setGraphicsBlock(c, 0, 7, 3, 3, false, !!(c & 16));
        setGraphicsBlock(c, 3, 7, 3, 3, false, !!(c & 64));
      }
    }
    makeHiResGlyphs(graphicsGlyphs, true);

    for (let c = 0; c < 96; ++c) {
      if (!(c & 32)) {
        setGraphicsBlock(c, 0, 0, 3, 3, true, !!(c & 1));
        setGraphicsBlock(c, 3, 0, 3, 3, true, !!(c & 2));
        setGraphicsBlock(c, 0, 3, 3, 4, true, !!(c & 4));
        setGraphicsBlock(c, 3, 3, 3, 4, true, !!(c & 8));
        setGraphicsBlock(c, 0, 7, 3, 3, true, !!(c & 16));
        setGraphicsBlock(c, 3, 7, 3, 3, true, !!(c & 64));
      }
    }
    makeHiResGlyphs(separatedGlyphs, true);

    sharedGlyphs = { normalGlyphs, graphicsGlyphs, separatedGlyphs };
    return sharedGlyphs;
  }

  class Mode7Renderer {
    constructor(palette) {
      const g = getGlyphTables();
      this.normalGlyphs = g.normalGlyphs;
      this.graphicsGlyphs = g.graphicsGlyphs;
      this.separatedGlyphs = g.separatedGlyphs;
      this.colour = new Uint32Array(256);
      this.reveal = false;
      this.rebuildColours(palette || DEFAULT_PALETTE);
    }

    rebuildColours(collook) {
      const gamma = 1.0 / 2.2;
      for (let i = 0; i < 256; ++i) {
        const weight = (i & 3) / 3.0;
        const fgIndex = (i >> 2) & 7;
        const bgIndex = (i >> 5) & 7;
        const fgColour = collook[fgIndex];
        const bgColour = collook[bgIndex];
        const fgR = (fgColour & 0xff) / 255;
        const fgG = ((fgColour >> 8) & 0xff) / 255;
        const fgB = ((fgColour >> 16) & 0xff) / 255;
        const bgR = (bgColour & 0xff) / 255;
        const bgG = ((bgColour >> 8) & 0xff) / 255;
        const bgB = ((bgColour >> 16) & 0xff) / 255;
        const blendedR = Math.pow(fgR * weight + bgR * (1.0 - weight), gamma) * 240;
        const blendedG = Math.pow(fgG * weight + bgG * (1.0 - weight), gamma) * 240;
        const blendedB = Math.pow(fgB * weight + bgB * (1.0 - weight), gamma) * 240;
        this.colour[i] = (blendedR | 0) | ((blendedG | 0) << 8) | ((blendedB | 0) << 16) | (0xff << 24);
      }
    }

    /**
     * Render 1000-byte MODE 7 screen RAM into a 640x500 Uint32Array RGBA framebuffer.
     * @param {Uint8Array} ram - 1000 bytes (&7C00..&7FE7)
     * @param {Uint32Array} fb32 - 640*500 pixel buffer
     * @param {boolean} hideFlashing - true during the ~25% flash-off phase
     */
    renderFrame(ram, fb32, hideFlashing) {
      const normalGlyphs = this.normalGlyphs;
      const graphicsGlyphs = this.graphicsGlyphs;
      const separatedGlyphs = this.separatedGlyphs;
      const colour = this.colour;
      const reveal = this.reveal;

      let secondHalfOfDouble = false;

      for (let row = 0; row < ROWS; ++row) {
        let col = 7;
        let bg = 0;
        let holdChar = false;
        let heldChar = 0x20;
        let nextGlyphs = normalGlyphs;
        let heldGlyphs = normalGlyphs;
        let flash = false;
        let sep = false;
        let gfx = false;
        let conceal = false;
        let dbl = false;
        let wasDbl = false;

        const rowOff = row * COLS;
        const baseY = row * CELL_H;

        for (let cx = 0; cx < COLS; ++cx) {
          let data = ram[rowOff + cx] & 0x7f;
          const oldDbl = dbl;
          const prevCol = col;
          let curGlyphs = nextGlyphs;
          let flashThisCell = flash;
          let concealThisCell = conceal;

          if (data < 0x20) {
            const wasGfx = gfx;
            const wasHoldChar = holdChar;
            switch (data) {
              case 1: case 2: case 3: case 4: case 5: case 6: case 7:
                gfx = false;
                col = data;
                conceal = false;
                nextGlyphs = normalGlyphs;
                break;
              case 8:
                flash = true;
                break;
              case 9:
                flash = false;
                break;
              case 12:
              case 13:
                dbl = !!(data & 1);
                if (dbl) wasDbl = true;
                break;
              case 17: case 18: case 19: case 20: case 21: case 22: case 23:
                gfx = true;
                col = data & 7;
                conceal = false;
                nextGlyphs = sep ? separatedGlyphs : graphicsGlyphs;
                break;
              case 24:
                conceal = true;
                break;
              case 25:
                sep = false;
                if (gfx) nextGlyphs = graphicsGlyphs;
                break;
              case 26:
                sep = true;
                if (gfx) nextGlyphs = separatedGlyphs;
                break;
              case 28:
                bg = 0;
                break;
              case 29:
                bg = col;
                break;
              case 30:
                holdChar = true;
                break;
              case 31:
                holdChar = false;
                break;
            }
            if (wasGfx && (wasHoldChar || holdChar) && dbl === oldDbl) {
              data = heldChar;
              curGlyphs = heldGlyphs;
            } else {
              heldChar = 0x20;
              data = 0x20;
            }
          } else if (gfx) {
            if (data & 0x20) {
              heldChar = data;
              heldGlyphs = curGlyphs;
            }
          } else {
            heldChar = 0x20;
          }

          if (flashThisCell && !flash) flashThisCell = false;
          if (conceal) concealThisCell = true;

          const cellGlyphIndex = (data - 32) * 20;
          const cellPalette = ((bg & 7) << 5) | ((prevCol & 7) << 2);
          const blankCell =
            (concealThisCell && !reveal) ||
            (flashThisCell && hideFlashing) ||
            (secondHalfOfDouble && !dbl);
          const bgCol32 = colour[cellPalette & 0xe0];
          const cellX = cx * CELL_W;

          if (blankCell) {
            for (let sy = 0; sy < CELL_H; ++sy) {
              const off = (baseY + sy) * WIDTH + cellX;
              fb32.fill(bgCol32, off, off + CELL_W);
            }
          } else {
            for (let sy = 0; sy < CELL_H; ++sy) {
              const glyphRow = oldDbl ? ((sy >>> 1) + (secondHalfOfDouble ? 10 : 0)) : sy;
              const chardef = curGlyphs[cellGlyphIndex + glyphRow];
              const off = (baseY + sy) * WIDTH + cellX;
              for (let px = 0; px < CELL_W; ++px) {
                fb32[off + px] = colour[cellPalette + ((chardef >>> (px << 1)) & 3)];
              }
            }
          }
        }

        secondHalfOfDouble = secondHalfOfDouble ? false : wasDbl;
      }
    }
  }

  class Mode7Display {
    constructor(canvas, options) {
      const o = options || {};
      this.canvas = canvas;
      if (canvas) {
        canvas.width = WIDTH;
        canvas.height = HEIGHT;
        this.ctx = canvas.getContext("2d", { alpha: false });
        this.img = this.ctx.createImageData(WIDTH, HEIGHT);
        this.fb32 = new Uint32Array(this.img.data.buffer);
      } else {
        this.ctx = null;
        this.img = null;
        this.fb32 = new Uint32Array(WIDTH * HEIGHT);
      }
      this.renderer = new Mode7Renderer(o.palette);
      this.ram = new Uint8Array(COLS * ROWS);
      this.cx = 0;
      this.cy = 0;
      this.cursorVisible = false;
      this._vduState = 0;
      this._vduBuf = [];
      this._rafId = null;
      this.cls();
    }

    cls() {
      this.ram.fill(0x20);
      this.cx = 0;
      this.cy = 0;
    }

    home() {
      this.cx = 0;
      this.cy = 0;
    }

    tab(x, y) {
      this.cx = Math.max(0, Math.min(COLS - 1, x | 0));
      this.cy = Math.max(0, Math.min(ROWS - 1, y | 0));
    }

    poke(offset, byte) {
      if (offset >= 0 && offset < this.ram.length) {
        this.ram[offset] = byte & 0x7f;
      }
    }

    peek(offset) {
      return offset >= 0 && offset < this.ram.length ? this.ram[offset] : 0x20;
    }

    loadBytes(bytes, offset) {
      const off = offset || 0;
      for (let i = 0; i < bytes.length && off + i < this.ram.length; ++i) {
        this.ram[off + i] = bytes[i] & 0x7f;
      }
    }

    setReveal(reveal) {
      this.renderer.reveal = !!reveal;
    }

    setCursorVisible(vis) {
      this.cursorVisible = !!vis;
    }

    _scrollUp() {
      this.ram.copyWithin(0, COLS);
      this.ram.fill(0x20, (ROWS - 1) * COLS);
    }

    _advanceCursor() {
      this.cx++;
      if (this.cx >= COLS) {
        this.cx = 0;
        this.cy++;
        if (this.cy >= ROWS) {
          this._scrollUp();
          this.cy = ROWS - 1;
        }
      }
    }

    vdu(...bytes) {
      for (let i = 0; i < bytes.length; ++i) {
        const b = bytes[i] & 0xff;
        if (this._vduState === 31) {
          this._vduBuf.push(b);
          if (this._vduBuf.length === 2) {
            this.tab(this._vduBuf[0], this._vduBuf[1]);
            this._vduState = 0;
            this._vduBuf.length = 0;
          }
          continue;
        }
        if (this._vduState === 23) {
          this._vduBuf.push(b);
          if (this._vduBuf.length === 9) {
            if (this._vduBuf[0] === 1) this.cursorVisible = this._vduBuf[1] !== 0;
            this._vduState = 0;
            this._vduBuf.length = 0;
          }
          continue;
        }
        if (b === 31) {
          this._vduState = 31;
          this._vduBuf.length = 0;
        } else if (b === 23) {
          this._vduState = 23;
          this._vduBuf.length = 0;
        } else if (b === 12) {
          this.cls();
        } else if (b === 30) {
          this.home();
        } else if (b === 13) {
          this.cx = 0;
        } else if (b === 10) {
          this.cy++;
          if (this.cy >= ROWS) {
            this._scrollUp();
            this.cy = ROWS - 1;
          }
        } else if (b === 8) {
          if (this.cx > 0) this.cx--;
          else if (this.cy > 0) { this.cy--; this.cx = COLS - 1; }
        } else if (b === 9) {
          this._advanceCursor();
        } else if (b === 11) {
          if (this.cy > 0) this.cy--;
        } else if (b >= 128 && b <= 159) {
          this.ram[this.cy * COLS + this.cx] = b & 0x7f;
          this._advanceCursor();
        } else if (b >= 32 && b <= 126) {
          this.ram[this.cy * COLS + this.cx] = b;
          this._advanceCursor();
        }
      }
    }

    print(str) {
      for (let i = 0; i < str.length; ++i) {
        const c = str.charCodeAt(i);
        if (c === 10) {
          this.vdu(13, 10);
        } else {
          this.vdu(c);
        }
      }
    }

    println(str) {
      if (str) this.print(str);
      this.vdu(13, 10);
    }

    /**
     * Convenience helper: writes a double-height banner across `row` and `row + 1`
     * using authentic SAA5050 control codes (141 = Double Height).
     */
    printDoubleHeight(row, text, opts) {
      const o = opts || {};
      const fg = o.fg !== undefined ? (0x80 | (o.fg & 7)) : CTRL.ALPHA_YELLOW;
      const bg = o.bg !== undefined ? o.bg : null;
      const x = o.x !== undefined ? o.x : 0;
      const flash = !!o.flash;
      for (let half = 0; half < 2; ++half) {
        if (row + half >= ROWS) break;
        this.tab(x, row + half);
        if (bg !== null) {
          this.vdu(0x80 | (bg & 7), CTRL.NEW_BG);
        }
        this.vdu(CTRL.DOUBLE_HEIGHT, fg);
        if (flash) this.vdu(CTRL.FLASH);
        this.print(text);
        if (o.endBg && bg !== null) {
          this.vdu(CTRL.BLACK_BG);
        }
      }
    }

    /**
     * Render current MODE 7 screen RAM to the canvas (or target context).
     * Authentic SAA5050 flash duty cycle: ~75% visible / ~25% hidden at ~1 Hz.
     */
    render(nowMs, targetCtx, targetW, targetH) {
      const t = nowMs !== undefined ? nowMs : (typeof performance !== "undefined" ? performance.now() : Date.now());
      const hideFlashing = ((t % 1000) >= 750);
      this.renderer.renderFrame(this.ram, this.fb32, hideFlashing);

      // Optional blinking underline cursor
      if (this.cursorVisible && ((t % 640) < 320)) {
        const x0 = this.cx * CELL_W;
        const y0 = this.cy * CELL_H + CELL_H - 2;
        for (let sy = 0; sy < 2; ++sy) {
          const off = (y0 + sy) * WIDTH + x0;
          this.fb32.fill(0xffffffff, off, off + CELL_W);
        }
      }

      if (this.ctx && this.img) {
        if (this.canvas.width !== WIDTH || this.canvas.height !== HEIGHT) {
          this.canvas.width = WIDTH;
          this.canvas.height = HEIGHT;
        }
        this.ctx.putImageData(this.img, 0, 0);
        if (targetCtx && targetCtx !== this.ctx) {
          targetCtx.imageSmoothingEnabled = false;
          targetCtx.drawImage(this.canvas, 0, 0, targetW || WIDTH, targetH || HEIGHT);
        }
      }
    }

    startFlashLoop() {
      if (this._rafId !== null || typeof requestAnimationFrame === "undefined") return;
      const tick = (ts) => {
        this.render(ts);
        this._rafId = requestAnimationFrame(tick);
      };
      this._rafId = requestAnimationFrame(tick);
    }

    stopFlashLoop() {
      if (this._rafId !== null && typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
    }
  }

  return {
    COLS,
    ROWS,
    CELL_W,
    CELL_H,
    WIDTH,
    HEIGHT,
    CTRL,
    DEFAULT_PALETTE,
    Mode7Renderer,
    Mode7Display,
  };
});
