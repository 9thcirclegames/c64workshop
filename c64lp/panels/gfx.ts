// [c64lp] Shared VIC-II graphics decoders. Used by 2B.3 (sprites) and 2B.4
// (screen/charset/bitmap); the asset views (3A.x) reuse this module too.
// Pure functions over bytes + register values — no emulator access here.

import { C64_COLOR_PALETTE } from "../../src/common/c64reference";

/** The 16 C64 colors as 0xRRGGBB, from the same palette the reference view uses. */
export const C64_PALETTE_RGB: number[] = C64_COLOR_PALETTE.map(c => parseInt(c.rgbHex.slice(1), 16));

export type GfxModeKind =
  | 'text' | 'text-multicolor' | 'extbg'
  | 'bitmap' | 'bitmap-multicolor'
  | 'invalid-ecm-bmm' // ECM+BMM together: not a real VIC-II mode
  | 'off';            // DEN=0

export interface GfxMode {
  kind: GfxModeKind;
  den: boolean; ecm: boolean; bmm: boolean; mcm: boolean;
}

/** Graphics mode from $D011/$D016 (DEN bit 4, BMM bit 5, ECM bit 6; MCM = $D016 bit 4). */
export function gfxModeFromRegs(d011: number, d016: number): GfxMode {
  const den = !!(d011 & 0x10), bmm = !!(d011 & 0x20), ecm = !!(d011 & 0x40), mcm = !!(d016 & 0x10);
  let kind: GfxModeKind;
  if (ecm && bmm) kind = 'invalid-ecm-bmm';
  else if (bmm) kind = mcm ? 'bitmap-multicolor' : 'bitmap';
  else if (ecm) kind = 'extbg';
  else kind = mcm ? 'text-multicolor' : 'text';
  if (!den) kind = 'off';
  return { kind, den, ecm, bmm, mcm };
}

/** The 8 bytes of one charset glyph. */
export function charsetGlyph(readByte: (addr: number) => number, charsetAddr: number, code: number): Uint8Array {
  const g = new Uint8Array(8);
  for (let i = 0; i < 8; i++) g[i] = readByte(charsetAddr + code * 8 + i) & 0xff;
  return g;
}

/** Address of one bitmap pixel's byte: bitmap is 320x200, 8x8 cells, 40 bytes/row of cells. */
export function bitmapPixelAddr(bitmapAddr: number, x: number, y: number): number {
  return bitmapAddr + ((y >> 3) * 320) + ((y & 7) * 8) + (x >> 3);
}

export interface BitmapColors { bg0: number; screenLo: number; screenHi: number; colorRam: number; }

/**
 * Color index of one bitmap pixel. Hires: bit 1 -> screen hi nibble, 0 -> screen lo.
 * Multicolor: 2 bits -> 00 bg0 ($D021), 01 screen lo, 10 screen hi, 11 color RAM.
 * `cellByte` is the screen-RAM byte of the 8x8 cell, `colorByte` the color-RAM byte.
 */
export function bitmapPixelColor(bitByte: number, x: number, multicolor: boolean, cellByte: number, colorByte: number, bg0: number): number {
  if (!multicolor) {
    const bit = (bitByte >> (7 - (x & 7))) & 1;
    return bit ? (cellByte >> 4) & 15 : cellByte & 15;
  }
  const v = (bitByte >> (6 - (x & 3) * 2)) & 3;
  if (v === 0) return bg0;
  if (v === 1) return cellByte & 15;
  if (v === 2) return (cellByte >> 4) & 15;
  return colorByte & 15;
}

export interface SpriteColors { mc0: number; mc1: number; sprite: number; }

/**
 * Decode the 63 data bytes of a sprite into 24x21 color indices.
 * -1 = transparent. Hires: bit set -> sprite color. Multicolor: 2 bits/pixel,
 * 00 transparent, 01 mc0 ($D025), 10 mc1 ($D026), 11 sprite color.
 */
export function decodeSprite(data: Uint8Array, multicolor: boolean, colors: SpriteColors): Int8Array {
  const out = new Int8Array(24 * 21).fill(-1);
  for (let row = 0; row < 21; row++) {
    for (let b = 0; b < 3; b++) {
      const byte = data[row * 3 + b] & 0xff;
      if (!multicolor) {
        for (let bit = 0; bit < 8; bit++) {
          if (byte & (0x80 >> bit)) out[row * 24 + b * 8 + bit] = colors.sprite;
        }
      } else {
        for (let p = 0; p < 4; p++) {
          const v = (byte >> (6 - p * 2)) & 3;
          if (v === 1) out[row * 24 + b * 4 + p] = colors.mc0;
          else if (v === 2) out[row * 24 + b * 4 + p] = colors.mc1;
          else if (v === 3) out[row * 24 + b * 4 + p] = colors.sprite;
        }
      }
    }
  }
  return out;
}

/** Read the 63 sprite data bytes for a sprite data address. */
export function readSpriteData(readByte: (addr: number) => number, dataAddr: number): Uint8Array {
  const d = new Uint8Array(63);
  for (let i = 0; i < 63; i++) d[i] = readByte(dataAddr + i) & 0xff;
  return d;
}
