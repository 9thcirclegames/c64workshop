// [c64lp] Wave 3A tests: shared render layer c64lp/gfx.ts over the live C64.

import assert from "assert";
import * as fs from "fs";
import { before, describe, it } from "mocha";
import {
  C64_PALETTE_RGB, SCREEN_W, SCREEN_H,
  renderScreen, renderCharsetSheet, renderGlyph, renderSpritePixels,
  renderBitmapScreen, textColorsFromRegs,
} from "../../c64lp/gfx";
import { decodeSprite } from "../../c64lp/panels/gfx";
import { screenModel } from "../../c64lp/panels/screen";
import { vicLayout } from "../../c64lp/panels/memory";
import { C64StateProvider } from "../../c64lp/panels/state";
import { setLocale } from "../../c64lp/i18n";
import { EmuTarget as EmuCore, loadPlatform } from "../../src/tools/emutarget";

const ROM_PATH = 'test/roms/c64/climber.c.rom';

describe('Wave 3A shared render layer (c64lp/gfx.ts)', function () {
  this.timeout(60000);

  let core: EmuCore;
  let provider: C64StateProvider;

  before(async function () {
    setLocale('en');
    core = await loadPlatform('c64');
    await core.start();
    await core.loadROM(new Uint8Array(fs.readFileSync(ROM_PATH)));
    provider = new C64StateProvider(core);
    for (let i = 0; i < 5; i++) core.advanceFrame();
  });

  it('renders the live screen as 320x200 pixels matching the cell model', function () {
    const snap = provider.snapshot();
    const readVic = (a: number) => provider.readMemory(a, 'vic');
    const model = screenModel(provider, snap);
    const lay = vicLayout(snap, readVic);
    const px = renderScreen(
      readVic, snap.vic.registers[0x11], snap.vic.registers[0x16],
      lay.screenAddr, lay.charsetAddr, lay.bitmapAddr,
      model.chars, model.colors, model.bitmap, snap.vic.registers
    );
    assert.strictEqual(px.length, SCREEN_W * SCREEN_H);
    // check a handful of pixels against the cell model (text mode path)
    if (!model.mode.bmm && !model.mode.mcm) {
      for (const [c, r, gx, gy] of [[0, 0, 0, 0], [5, 3, 7, 7], [39, 24, 3, 5]] as const) {
        const cell = model.cell(c, r);
        const bit = (cell.glyph[gy] >> (7 - gx)) & 1;
        const expectColor = bit ? cell.color : snap.vic.registers[0x21] & 15;
        assert.strictEqual(px[(r * 8 + gy) * SCREEN_W + c * 8 + gx], C64_PALETTE_RGB[expectColor & 15],
          `pixel cell ${c},${r} ${gx},${gy}`);
      }
    }
  });

  it('renders a 256-glyph charset sheet (128x128) from the live charset address', function () {
    const snap = provider.snapshot();
    const readVic = (a: number) => provider.readMemory(a, 'vic');
    const lay = vicLayout(snap, readVic);
    const sheet = renderCharsetSheet(readVic, lay.charsetAddr, 1, 6);
    assert.strictEqual(sheet.length, 128 * 128);
    // the sheet must match renderGlyph of the actual glyph bytes, cell by cell
    const { charsetGlyph } = require('../../c64lp/panels/gfx') as any;
    for (const code of [0, 1, 0x41, 0xe4]) {
      const glyph = charsetGlyph(readVic, lay.charsetAddr, code);
      const expect = renderGlyph(glyph, 1, 6);
      const ox = (code % 16) * 8, oy = (code >> 4) * 8;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          assert.strictEqual(sheet[(oy + y) * 128 + ox + x], expect[y * 8 + x], `glyph ${code} ${x},${y}`);
        }
      }
    }
  });

  it('renderGlyph and renderSpritePixels map colors through the palette', function () {
    const glyph = new Uint8Array([0xff, 0x00, 0x81, 0, 0, 0, 0, 0]);
    const g = renderGlyph(glyph, 1, 6);
    assert.strictEqual(g[0], C64_PALETTE_RGB[1]);
    assert.strictEqual(g[8], C64_PALETTE_RGB[6]);
    assert.strictEqual(g[16], C64_PALETTE_RGB[1]); // 0x81 bit7
    assert.strictEqual(g[23], C64_PALETTE_RGB[1]); // 0x81 bit0
    const data = new Uint8Array(63); data[0] = 0xff;
    const pixels = decodeSprite(data, false, { mc0: 5, mc1: 6, sprite: 2 });
    const sp = renderSpritePixels(pixels, 6);
    assert.strictEqual(sp.length, 24 * 21);
    assert.strictEqual(sp[0], C64_PALETTE_RGB[2]);
    assert.strictEqual(sp[8], C64_PALETTE_RGB[6]); // transparent -> bg
  });

  it('bitmap renderer: synthetic 8x8 cell maps bits to screen nibbles', function () {
    const bitmap = new Uint8Array(8000);
    bitmap[0] = 0xff; // first row of cell (0,0): all bits set
    const screen = new Uint8Array(1000);
    for (let i = 0; i < 40; i++) screen[i] = 0x1a; // whole first cell row: hi=1 fg, lo=a bg
    const colors = new Uint8Array(1000);
    const px = renderBitmapScreen(0x2000, bitmap, screen, colors, false, 6);
    assert.strictEqual(px[0], C64_PALETTE_RGB[1]); // bit set -> screen hi nibble
    assert.strictEqual(px[8], C64_PALETTE_RGB[0xa]); // next row byte 0 -> bit clear -> lo nibble
    assert.strictEqual(px[SCREEN_W], C64_PALETTE_RGB[0xa]);
    // multicolor: byte 0b11_00_00_00 -> x=0 -> colorRAM, x=1..3 -> bg0
    colors[0] = 0x07;
    const pxMc = renderBitmapScreen(0x2000, (() => { const b = new Uint8Array(8000); b[0] = 0xc0; return b; })(), screen, colors, true, 6);
    assert.strictEqual(pxMc[0], C64_PALETTE_RGB[7]);   // 11 -> color RAM
    assert.strictEqual(pxMc[1], C64_PALETTE_RGB[6]);   // 00 -> bg0
    assert.strictEqual(pxMc[2], C64_PALETTE_RGB[6]);   // 00 -> bg0
  });

  it('textColorsFromRegs reads $D021-$D026', function () {
    const regs = new Array(0x40).fill(0);
    regs[0x21] = 6; regs[0x22] = 1; regs[0x23] = 2; regs[0x24] = 3; regs[0x25] = 4; regs[0x26] = 5;
    assert.deepStrictEqual(textColorsFromRegs(regs), { bg0: 6, bg1: 1, bg2: 2, bg3: 3, mc0: 4, mc1: 5 });
  });
});
