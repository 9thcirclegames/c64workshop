// [c64lp] SpritePad (.spd) helpers: render sprites to RGB pixels (reusing the
// shared 2B.3 decoder) and export to .bin / assembler sources.
// Pure functions over a parsed SpdInfo — no emulator access.

import { SpdInfo, SpdSprite } from "../src/common/contract";
import { C64_PALETTE_RGB, decodeSprite } from "./panels/gfx";
import { hex } from "../src/common/util";

export const SPRITE_W = 24;
export const SPRITE_H = 21;

/** Decode one SPD sprite block to 24x21 RGBA pixels (Uint32Array, 0 = transparent). */
export function spriteToPixels(
  spr: SpdSprite,
  backgroundColor: number,
  multicolor1: number,
  multicolor2: number
): Uint32Array {
  const idx = decodeSprite(spr.data, spr.multicolor, {
    mc0: multicolor1,
    mc1: multicolor2,
    sprite: spr.color,
  });
  const out = new Uint32Array(SPRITE_W * SPRITE_H);
  for (let i = 0; i < idx.length; i++) {
    const c = idx[i];
    out[i] = c < 0 ? 0 : (0xff000000 | C64_PALETTE_RGB[c & 15]) >>> 0;
  }
  return out;
}

/** Decode all sprites of an SPD file. */
export function spdToSpritePixels(spd: SpdInfo): Uint32Array[] {
  return spd.sprites.map((s) => spriteToPixels(s, spd.backgroundColor, spd.multicolor1, spd.multicolor2));
}

/** Raw .bin export: the 63 data bytes of every sprite, back to back. */
export function exportSpdBin(spd: SpdInfo): Uint8Array {
  const out = new Uint8Array(spd.sprites.length * 63);
  spd.sprites.forEach((s, i) => out.set(s.data, i * 63));
  return out;
}

export type AsmSyntax = 'ca65' | '64tass' | 'dasm' | 'acme' | 'xa' | 'cc65';

const hex2 = (v: number) => '$' + hex(v & 0xff, 2);

function emitBytes(label: string, bytes: Uint8Array, syntax: AsmSyntax): string {
  // cc65 has no .byte directive; emit a C array instead
  if (syntax === 'cc65') {
    const arr = Array.from(bytes).map((b) => '0x' + hex(b, 2)).join(', ');
    return `const unsigned char ${label}[${bytes.length}] = { ${arr} };`;
  }
  const directive = syntax === '64tass' || syntax === 'acme' ? '!byte' : '.byte';
  const lines: string[] = [];
  const perLine = 8;
  for (let off = 0; off < bytes.length; off += perLine) {
    const chunk = Array.from(bytes.slice(off, off + perLine)).map(hex2).join(', ');
    lines.push(off === 0 ? `${label}: ${directive} ${chunk}` : `  ${directive} ${chunk}`);
  }
  return lines.join('\n');
}

/**
 * Assembler/C source export of all sprites. Each sprite gets its own label
 * (`<label>_sprite0`, ...) plus a combined `<label>` array of 64-byte blocks
 * (63 data + flags), so the file can be .incbin'd whole. Also emits the three
 * common colors as comments/constants for $D020/$D025/$D026.
 */
export function exportSpdAsm(spd: SpdInfo, label: string, syntax: AsmSyntax = '64tass'): string {
  const safe = label.replace(/[^A-Za-z0-9_]/g, '_');
  const head: string[] = [];
  head.push(`; SpritePad data — ${spd.spriteCount} sprite(s), format v${spd.version}`);
  head.push(`; background=$${hex(spd.backgroundColor, 2)} multicolor1=$${hex(spd.multicolor1, 2)} multicolor2=$${hex(spd.multicolor2, 2)}`);
  for (let i = 0; i < spd.sprites.length; i++) {
    const s = spd.sprites[i];
    const flags = (s.multicolor ? 0x80 : 0) | (s.doubleY ? 0x40 : 0) | (s.doubleX ? 0x20 : 0) | (s.overlay ? 0x10 : 0) | (s.color & 0x0f);
    head.push(`; sprite ${i}: color=$${hex(s.color, 2)}${s.multicolor ? ' multicolor' : ''}${s.doubleX ? ' 2x' : ''}${s.doubleY ? ' 2y' : ''}${s.overlay ? ' overlay' : ''}`);
    const block = new Uint8Array(64);
    block.set(s.data, 0);
    block[63] = flags;
    head.push(emitBytes(`${safe}_sprite${i}`, block, syntax));
  }
  // combined block array: 64 bytes per sprite, sprite pointer = index
  const all = new Uint8Array(spd.sprites.length * 64);
  spd.sprites.forEach((s, i) => {
    all.set(s.data, i * 64);
    const flags = (s.multicolor ? 0x80 : 0) | (s.doubleY ? 0x40 : 0) | (s.doubleX ? 0x20 : 0) | (s.overlay ? 0x10 : 0) | (s.color & 0x0f);
    all[i * 64 + 63] = flags;
  });
  head.push(emitBytes(safe, all, syntax));
  return head.join('\n') + '\\n';
}

/** Suggest a label from the file name: "pacman.spd" -> "pacman_sprites" */
export function spdLabelFromFilename(path: string): string {
  const base = path.split('/').pop() || 'sprites';
  return base.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_]/g, '_') + '_sprites';
}
