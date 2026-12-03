// [c64lp] Wave 3A shared render layer: turn live VIC-II state into pixel
// buffers (0xRRGGBB per pixel), so the asset/graphics views (3A.1 sprites,
// 3A.2 screen/charset) and the 2B panels render exactly what the VIC shows.
// Decoders come from panels/gfx.ts; this module adds full-frame renderers.
//
// Pure functions over a byte reader + register values — no emulator access.

export * from "./panels/gfx";
import { bitmapPixelAddr, bitmapPixelColor, charsetGlyph, C64_PALETTE_RGB, GfxMode, gfxModeFromRegs } from "./panels/gfx";

export const SCREEN_W = 320;
export const SCREEN_H = 200;

export interface TextColors { bg0: number; bg1: number; bg2: number; bg3: number; mc0: number; mc1: number; }

/** VIC registers $D021-$D026 as color indices. */
export function textColorsFromRegs(vicRegs: number[]): TextColors {
  return {
    bg0: vicRegs[0x21] & 15, bg1: vicRegs[0x22] & 15, bg2: vicRegs[0x23] & 15, bg3: vicRegs[0x24] & 15,
    mc0: vicRegs[0x25] & 15, mc1: vicRegs[0x26] & 15,
  };
}

/**
 * Render the 40x25 text screen (standard, multicolor, extended background)
 * into a 320x200 pixel buffer. `readVic` reads as the VIC sees it,
 * `screen`/`colors` are the 1000-byte screen and color RAM.
 */
export function renderTextScreen(
  readVic: (addr: number) => number,
  screenAddr: number, charsetAddr: number,
  screen: Uint8Array, colors: Uint8Array,
  mode: GfxMode, tc: TextColors
): Uint32Array {
  const px = new Uint32Array(SCREEN_W * SCREEN_H);
  for (let r = 0; r < 25; r++) {
    for (let c = 0; c < 40; c++) {
      const i = r * 40 + c;
      const raw = screen[i];
      // ECM repurposes the top 2 screen-code bits as background-color selector,
      // leaving 64 glyphs; standard text uses the full 8-bit code
      const code = mode.ecm ? raw & 0x3f : raw;
      const glyph = charsetGlyph(readVic, charsetAddr, code);
      const fg = colors[i] & 15;
      const bg = mode.ecm ? tc[['bg0', 'bg1', 'bg2', 'bg3'][raw >> 6] as keyof TextColors] : tc.bg0;
      for (let gy = 0; gy < 8; gy++) {
        const row = glyph[gy];
        for (let gx = 0; gx < 8; gx++) {
          // standard text and extended background share the 1-bit glyph:
          // set -> color RAM, clear -> background (ECM picks it per cell)
          const color = (row & (0x80 >> gx)) ? fg : bg;
          px[(r * 8 + gy) * SCREEN_W + c * 8 + gx] = C64_PALETTE_RGB[color & 15];
        }
      }
    }
  }
  return px;
}

/**
 * Multicolor text: 2 glyph bits per pixel — 00 bg0, 01 mc0, 10 mc1, 11 color RAM.
 */
export function renderMcTextScreen(
  readVic: (addr: number) => number,
  screenAddr: number, charsetAddr: number,
  screen: Uint8Array, colors: Uint8Array,
  tc: TextColors
): Uint32Array {
  const px = new Uint32Array(SCREEN_W * SCREEN_H);
  for (let r = 0; r < 25; r++) {
    for (let c = 0; c < 40; c++) {
      const i = r * 40 + c;
      const code = screen[i]; // multicolor text uses the full 8-bit code
      const glyph = charsetGlyph(readVic, charsetAddr, code);
      const fg = colors[i] & 15;
      for (let gy = 0; gy < 8; gy++) {
        const row = glyph[gy];
        for (let gx = 0; gx < 4; gx++) { // 4 multicolor pixels per byte
          const v = (row >> (6 - gx * 2)) & 3;
          const color = v === 0 ? tc.bg0 : v === 1 ? tc.mc0 : v === 2 ? tc.mc1 : fg;
          for (let half = 0; half < 2; half++) {
            px[(r * 8 + gy) * SCREEN_W + c * 8 + gx * 2 + half] = C64_PALETTE_RGB[color & 15];
          }
        }
      }
    }
  }
  return px;
}

/**
 * Render the bitmap screen (hires or multicolor) into 320x200 pixels.
 * `bitmap` is the 8000-byte bitmap, screen/color RAM give the cell colors.
 */
export function renderBitmapScreen(
  bitmapAddr: number, bitmap: Uint8Array,
  screen: Uint8Array, colors: Uint8Array,
  multicolor: boolean, bg0: number
): Uint32Array {
  const px = new Uint32Array(SCREEN_W * SCREEN_H);
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) {
      const baddr = bitmapPixelAddr(bitmapAddr, x, y) - bitmapAddr;
      const cell = (y >> 3) * 40 + (x >> 3);
      const color = bitmapPixelColor(bitmap[baddr], x, multicolor, screen[cell], colors[cell], bg0);
      px[y * SCREEN_W + x] = C64_PALETTE_RGB[color & 15];
    }
  }
  return px;
}

/** Render one charset glyph (8x8) into pixels with fg/bg colors. */
export function renderGlyph(glyph: Uint8Array, fg: number, bg: number): Uint32Array {
  const px = new Uint32Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      px[y * 8 + x] = C64_PALETTE_RGB[(glyph[y] & (0x80 >> x)) ? fg : bg];
    }
  }
  return px;
}

/** Render a whole 256-glyph charset sheet: 16x16 glyphs, 128x128 pixels. */
export function renderCharsetSheet(readVic: (addr: number) => number, charsetAddr: number, fg: number, bg: number): Uint32Array {
  const px = new Uint32Array(128 * 128);
  for (let code = 0; code < 256; code++) {
    const g = charsetGlyph(readVic, charsetAddr, code);
    const ox = (code % 16) * 8, oy = (code >> 4) * 8;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        px[(oy + y) * 128 + ox + x] = C64_PALETTE_RGB[(g[y] & (0x80 >> x)) ? fg : bg];
      }
    }
  }
  return px;
}

/** Render a sprite's 24x21 decoded pixels (transparent -> bg fill). */
export function renderSpritePixels(pixels: Int8Array, bg: number): Uint32Array {
  const px = new Uint32Array(24 * 21);
  for (let i = 0; i < pixels.length; i++) {
    const c = pixels[i] >= 0 ? pixels[i] : bg;
    px[i] = C64_PALETTE_RGB[c & 15];
  }
  return px;
}

/** Dispatch: render the current screen according to the mode. */
export function renderScreen(
  readVic: (addr: number) => number,
  d011: number, d016: number,
  screenAddr: number, charsetAddr: number, bitmapAddr: number,
  screen: Uint8Array, colors: Uint8Array, bitmap: Uint8Array | undefined,
  vicRegs: number[]
): Uint32Array {
  const mode = gfxModeFromRegs(d011, d016);
  const tc = textColorsFromRegs(vicRegs);
  if (mode.bmm && bitmap) return renderBitmapScreen(bitmapAddr, bitmap, screen, colors, mode.mcm, tc.bg0);
  if (mode.mcm) return renderMcTextScreen(readVic, screenAddr, charsetAddr, screen, colors, tc);
  return renderTextScreen(readVic, screenAddr, charsetAddr, screen, colors, mode, tc);
}
