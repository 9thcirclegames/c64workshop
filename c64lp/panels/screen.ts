// [c64lp] 2B.4 — screen, charset and bitmap model: decode the background
// graphics from memory, from a C64Snapshot. Pure model; the view renders it
// and makes every address clickable (link to memory view / source / timeline).

import { C64StateProvider } from "./state/provider";
import { C64Snapshot } from "./state/types";
import { bitmapPixelAddr, bitmapPixelColor, charsetGlyph, GfxMode, gfxModeFromRegs } from "./gfx";
import { VicLayout, vicLayout } from "./memory";

export interface ScreenCell {
  col: number; row: number;
  screenAddr: number;   // address of the char code in screen RAM
  charCode: number;
  charsetAddr: number;  // address of the glyph's first byte
  glyph: Uint8Array;     // 8 bytes as the VIC reads them
  colorAddr: number;    // color RAM address
  color: number;        // 0-15
}

export interface ScreenModel {
  mode: GfxMode;
  layout: VicLayout;
  chars: Uint8Array;    // 40x25 char codes, as the VIC reads them
  colors: Uint8Array;   // 40x25 color RAM nibbles
  bitmap?: Uint8Array;  // 8000 bytes, if bitmap mode
  cell(col: number, row: number): ScreenCell;
  bitmapPixel(x: number, y: number): { addr: number; color: number } | null;
}

export function screenModel(provider: C64StateProvider, snap: C64Snapshot): ScreenModel {
  const readVic = (a: number) => provider.readMemory(a, 'vic');
  const layout = vicLayout(snap, readVic);
  const mode = gfxModeFromRegs(snap.vic.registers[0x11], snap.vic.registers[0x16]);
  const chars = new Uint8Array(1000);
  for (let i = 0; i < 1000; i++) chars[i] = readVic(layout.screenAddr + i);
  const colors = new Uint8Array(1000);
  for (let i = 0; i < 1000; i++) colors[i] = (snap.colorRam ? snap.colorRam[i] : provider.readMemory(0xd800 + i, 'cpu')) & 0x0f;
  let bitmap: Uint8Array | undefined;
  if (mode.bmm) {
    bitmap = new Uint8Array(8000);
    for (let i = 0; i < 8000; i++) bitmap[i] = readVic(layout.bitmapAddr + i);
  }
  const model: ScreenModel = {
    mode, layout, chars, colors, bitmap,
    cell(col: number, row: number): ScreenCell {
      const i = row * 40 + col;
      const charCode = chars[i];
      return {
        col, row,
        screenAddr: layout.screenAddr + i,
        charCode,
        charsetAddr: layout.charsetAddr + charCode * 8,
        glyph: charsetGlyph(readVic, layout.charsetAddr, charCode),
        colorAddr: 0xd800 + i,
        color: colors[i],
      };
    },
    bitmapPixel(x: number, y: number) {
      if (!bitmap || x < 0 || x >= 320 || y < 0 || y >= 200) return null;
      const addr = bitmapPixelAddr(layout.bitmapAddr, x, y);
      const cell = (y >> 3) * 40 + (x >> 3);
      const color = bitmapPixelColor(bitmap[addr - layout.bitmapAddr], x, mode.mcm, chars[cell], colors[cell], snap.vic.registers[0x21]);
      return { addr, color };
    },
  };
  return model;
}
