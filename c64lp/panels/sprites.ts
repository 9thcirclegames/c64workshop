// [c64lp] 2B.3 — sprite model: the 8 sprites as the VIC-II sees them, from
// $D000-$D02F. Positions include the X bit 9 from $D010. The 63-byte preview
// uses the shared decoder in gfx.ts.

import { C64StateProvider } from "./state/provider";
import { C64Snapshot } from "./state/types";
import { decodeSprite, readSpriteData, SpriteColors } from "./gfx";
import { VicLayout, vicLayout } from "./memory";

export interface SpriteInfo {
  n: number;
  enabled: boolean;      // $D015
  x: number;             // $D000+2n, plus bit 9 from $D010
  y: number;             // $D001+2n
  ptr: number;           // sprite pointer (screen + $3F8 + n)
  dataAddr: number;      // bankBase + ptr*64
  color: number;         // $D027+n
  multicolor: boolean;   // $D01C
  expandX: boolean;      // $D01D
  expandY: boolean;      // $D017
  behindBackground: boolean; // $D01B bit n: 1 = behind background
  pixels?: Int8Array;    // 24x21, decoded on request
}

export interface SpriteCollisions {
  spriteSprite: number[]; // sprite numbers in $D01E
  spriteBg: number[];     // sprite numbers in $D01F
}

export function spriteInfo(provider: C64StateProvider, snap: C64Snapshot, layout?: VicLayout, decode = false): SpriteInfo[] {
  const readVic = (a: number) => provider.readMemory(a, 'vic');
  const lay = layout || vicLayout(snap, readVic);
  const r = snap.vic.registers;
  const out: SpriteInfo[] = [];
  for (let n = 0; n < 8; n++) {
    const info: SpriteInfo = {
      n,
      enabled: !!(r[0x15] & (1 << n)),
      x: r[n * 2] | ((r[0x10] & (1 << n)) ? 0x100 : 0),
      y: r[n * 2 + 1],
      ptr: readVic(lay.spritePtrTable + n),
      dataAddr: lay.spriteData[n],
      color: r[0x27 + n] & 15,
      multicolor: !!(r[0x1c] & (1 << n)),
      expandX: !!(r[0x1d] & (1 << n)),
      expandY: !!(r[0x17] & (1 << n)),
      behindBackground: !!(r[0x1b] & (1 << n)),
    };
    if (decode) {
      const colors: SpriteColors = { mc0: r[0x25] & 15, mc1: r[0x26] & 15, sprite: info.color };
      info.pixels = decodeSprite(readSpriteData(readVic, info.dataAddr), info.multicolor, colors);
    }
    out.push(info);
  }
  return out;
}

export function spriteCollisions(snap: C64Snapshot): SpriteCollisions {
  const r = snap.vic.registers;
  const list = (v: number) => { const l: number[] = []; for (let i = 0; i < 8; i++) if (v & (1 << i)) l.push(i); return l; };
  return { spriteSprite: list(r[0x1e]), spriteBg: list(r[0x1f]) };
}
