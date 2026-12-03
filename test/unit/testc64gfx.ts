// [c64lp] 2B.4 + 2B.3 + shared gfx decoder tests.

import assert from "assert";
import * as fs from "fs";
import { before, describe, it } from "mocha";
import { bitmapPixelAddr, bitmapPixelColor, charsetGlyph, decodeSprite, gfxModeFromRegs, readSpriteData } from "../../c64lp/panels/gfx";
import { screenModel } from "../../c64lp/panels/screen";
import { spriteCollisions, spriteInfo } from "../../c64lp/panels/sprites";
import { vicLayout, vicSeesCharRom } from "../../c64lp/panels/memory";
import { C64StateProvider } from "../../c64lp/panels/state";
import { setLocale } from "../../c64lp/i18n";
import { EmuTarget as EmuCore, loadPlatform } from "../../src/tools/emutarget";

const ROM_PATH = 'test/roms/c64/climber.c.rom';

describe('2B.4/2B.3 gfx, screen, sprites', function () {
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

  it('gfxModeFromRegs decodes $D011/$D016, including invalid and off', function () {
    assert.strictEqual(gfxModeFromRegs(0x1b, 0x00).kind, 'text');
    assert.strictEqual(gfxModeFromRegs(0x1b, 0x10 | 0x10).kind, 'text-multicolor');
    assert.strictEqual(gfxModeFromRegs(0x3b, 0x00).kind, 'bitmap');
    assert.strictEqual(gfxModeFromRegs(0x3b, 0x10).kind, 'bitmap-multicolor');
    assert.strictEqual(gfxModeFromRegs(0x5b, 0x00).kind, 'extbg');
    assert.strictEqual(gfxModeFromRegs(0x7b, 0x00).kind, 'invalid-ecm-bmm'); // ECM+BMM
    assert.strictEqual(gfxModeFromRegs(0x0b, 0x00).kind, 'off'); // DEN=0
  });

  it('decodeSprite: hires and multicolor', function () {
    const data = new Uint8Array(63);
    data[0] = 0xff; // row 0, byte 0: all 8 pixels set
    const colors = { mc0: 5, mc1: 6, sprite: 1 };
    const hires = decodeSprite(data, false, colors);
    assert.strictEqual(hires.length, 24 * 21);
    for (let i = 0; i < 8; i++) assert.strictEqual(hires[i], 1, 'row0 pixel ' + i);
    assert.strictEqual(hires[8], -1);
    assert.strictEqual(hires[24], -1); // row 1 empty
    // multicolor: byte 0b11_01_10_00 -> [sprite, mc0, mc1, transparent]
    const data2 = new Uint8Array(63);
    data2[0] = 0xd8;
    const mc = decodeSprite(data2, true, colors);
    assert.deepStrictEqual([mc[0], mc[1], mc[2], mc[3]], [1, 5, 6, -1]);
  });

  it('bitmapPixelAddr follows the 8x8 cell layout (8000 bytes total)', function () {
    const base = 0x2000;
    assert.strictEqual(bitmapPixelAddr(base, 0, 0), base);
    assert.strictEqual(bitmapPixelAddr(base, 7, 0), base);
    assert.strictEqual(bitmapPixelAddr(base, 8, 0), base + 1);
    assert.strictEqual(bitmapPixelAddr(base, 0, 1), base + 8);
    assert.strictEqual(bitmapPixelAddr(base, 0, 8), base + 320);
    assert.strictEqual(bitmapPixelAddr(base, 319, 199), base + 7775);
  });

  it('bitmapPixelColor: hires uses screen nibbles, multicolor uses the 4-color map', function () {
    // hires: bit 7 set at x=0 -> screen hi nibble; x=1 -> lo nibble
    assert.strictEqual(bitmapPixelColor(0x80, 0, false, 0x1a, 0, 6), 0x1);
    assert.strictEqual(bitmapPixelColor(0x80, 1, false, 0x1a, 0, 6), 0xa);
    // multicolor: 0b11_01_10_00 -> [colorRam, screenLo, screenHi, bg0]
    assert.strictEqual(bitmapPixelColor(0xd8, 0, true, 0x1a, 0x07, 6), 0x07);
    assert.strictEqual(bitmapPixelColor(0xd8, 1, true, 0x1a, 0x07, 6), 0xa);
    assert.strictEqual(bitmapPixelColor(0xd8, 2, true, 0x1a, 0x07, 6), 0x1);
    assert.strictEqual(bitmapPixelColor(0xd8, 3, true, 0x1a, 0x07, 6), 6);
  });

  it('screenModel reads screen + color RAM as the VIC sees them, cells map to addresses', function () {
    const snap = provider.snapshot();
    const readVic = (a: number) => provider.readMemory(a, 'vic');
    const layout = vicLayout(snap, readVic);
    const model = screenModel(provider, snap);
    assert.strictEqual(model.mode.kind, gfxModeFromRegs(snap.vic.registers[0x11], snap.vic.registers[0x16]).kind);
    for (const i of [0, 399, 999]) {
      assert.strictEqual(model.chars[i], readVic(layout.screenAddr + i));
      assert.strictEqual(model.colors[i], snap.colorRam[i] & 0x0f);
    }
    const c = model.cell(3, 2);
    const i = 2 * 40 + 3;
    assert.strictEqual(c.screenAddr, layout.screenAddr + i);
    assert.strictEqual(c.charCode, model.chars[i]);
    assert.strictEqual(c.colorAddr, 0xd800 + i);
    assert.strictEqual(c.color, model.colors[i]);
    assert.strictEqual(c.charsetAddr, layout.charsetAddr + c.charCode * 8);
    // glyph bytes match what the VIC fetches (CHAR ROM window included)
    for (let r = 0; r < 8; r++) {
      assert.strictEqual(c.glyph[r], readVic(layout.charsetAddr + c.charCode * 8 + r));
    }
    if (vicSeesCharRom(layout.charsetAddr)) {
      const machine: any = core.machine;
      assert.strictEqual(c.glyph[0], machine.biosarr[0x2000 + ((layout.charsetAddr + c.charCode * 8) & 0xfff)]);
    }
    // bitmap pixel model is null in text mode
    assert.strictEqual(model.bitmapPixel(0, 0), null);
  });

  it('bitmap mode reads 8000 bytes and decodes pixels when $D011 has BMM', function () {
    const snap = provider.snapshot();
    const fake = { ...snap, vic: { ...snap.vic, registers: snap.vic.registers.slice() } };
    fake.vic.registers[0x11] |= 0x20; // BMM
    const model = screenModel(provider, fake);
    assert.ok(model.bitmap && model.bitmap.length === 8000);
    const readVic = (a: number) => provider.readMemory(a, 'vic');
    const layout = vicLayout(fake, readVic);
    assert.strictEqual(model.bitmap[0], readVic(layout.bitmapAddr));
    const p = model.bitmapPixel(0, 0);
    assert.ok(p && p.addr === layout.bitmapAddr);
  });

  it('spriteInfo: 8 sprites, X bit 9 from $D010, pointers/data addresses from the VIC bank', function () {
    const snap = provider.snapshot();
    const infos = spriteInfo(provider, snap, undefined, true);
    assert.strictEqual(infos.length, 8);
    const readVic = (a: number) => provider.readMemory(a, 'vic');
    const layout = vicLayout(snap, readVic);
    for (let n = 0; n < 8; n++) {
      assert.strictEqual(infos[n].ptr, readVic(layout.spritePtrTable + n));
      assert.strictEqual(infos[n].dataAddr, layout.bankBase + infos[n].ptr * 64);
      assert.ok(infos[n].pixels && infos[n].pixels.length === 504);
      // decoded pixels match a direct read+decode of the 63 bytes
      const data = readSpriteData(readVic, infos[n].dataAddr);
      const r = snap.vic.registers;
      const again = decodeSprite(data, !!(r[0x1c] & (1 << n)), { mc0: r[0x25] & 15, mc1: r[0x26] & 15, sprite: r[0x27 + n] & 15 });
      assert.deepStrictEqual(Array.from(infos[n].pixels), Array.from(again));
    }
    // X bit 9: synthetic register set
    const fake = { ...snap, vic: { ...snap.vic, registers: snap.vic.registers.slice() } };
    fake.vic.registers[0x00] = 0x2c; // sprite 0 X lo
    fake.vic.registers[0x10] = 0x01; // sprite 0 X bit 9
    const f = spriteInfo(provider, fake)[0];
    assert.strictEqual(f.x, 0x12c);
  });

  it('spriteCollisions decodes $D01E/$D01F bits', function () {
    const snap = provider.snapshot();
    const fake = { ...snap, vic: { ...snap.vic, registers: snap.vic.registers.slice() } };
    fake.vic.registers[0x1e] = 0b00000101;
    fake.vic.registers[0x1f] = 0b10000000;
    const c = spriteCollisions(fake);
    assert.deepStrictEqual(c.spriteSprite, [0, 2]);
    assert.deepStrictEqual(c.spriteBg, [7]);
  });
});

describe('overlay coordinate mapping', function () {
  it('maps raster and sprite positions to canvas pixels like the emulator crosshair', function () {
    const { rasterCycleX, rasterLineY, spriteBox } = require('../../c64lp/panels/overlay');
    // 392x272 PAL canvas = visible window starting at vis_x0=8 cycles, vis_y0=24 lines, 1:1
    assert.strictEqual(rasterCycleX(8, 392), 0);          // left edge of visible area
    assert.strictEqual(rasterCycleX(57, 392), 392);        // vis_x1 = 8 + 49 cycles
    assert.strictEqual(rasterLineY(24, 272), 0);
    assert.strictEqual(rasterLineY(296, 272), 272);
    // sprite left edge: VIC pixel xpos + 104 (pipeline), minus vis_x0=64 px -> sprX + 40
    const b = spriteBox(24, 50, false, false, 392, 272);
    assert.strictEqual(b.x, 24 + 40);
    assert.strictEqual(b.y, 50 - 24);
    assert.strictEqual(b.w, 24);
    assert.strictEqual(b.h, 21);
    const bx = spriteBox(0x100 + 10, 100, true, true, 392, 272); // X bit 9 + expansion
    assert.strictEqual(bx.x, 0x10a + 40);
    assert.strictEqual(bx.w, 48);
    assert.strictEqual(bx.h, 42);
  });
});
