// [c64lp] SPD helpers: sprite decode (via the shared 2B.3 decoder) and
// .bin / assembler exports.

import assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { describe, it } from "mocha";
import { parseSpd, SpdInfo } from "../../src/common/contract";
import { exportSpdAsm, exportSpdBin, spdLabelFromFilename, spriteToPixels, SPRITE_W, SPRITE_H } from "../../c64lp/spd";
import { C64_PALETTE_RGB } from "../../c64lp/panels/gfx";

const fixture = (name: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "../../../test/fixtures/spd", name)));

function syntheticSpd(): SpdInfo {
  // v2 file, 2 sprites: sprite0 hires color 5, sprite1 multicolor color 6
  const hdr = [0x53, 0x50, 0x44, 2, 0, 2, 0, 0, 0, 1, 0, 8, 8, 0x00, 0x0b, 0x01];
  const s0 = new Uint8Array(64);
  s0[0] = 0b10101010; s0[63] = 0x05;                    // hires, color 5
  const s1 = new Uint8Array(64);
  s1[0] = 0b11100100; s1[63] = 0x80 | 0x06;             // multicolor, color 6
  return parseSpd(new Uint8Array([...hdr, ...s0, ...s1]));
}

describe("c64lp SPD helpers", () => {
  it("decodes a hires sprite to 24x21 RGBA pixels with the sprite color", () => {
    const spd = syntheticSpd();
    const px = spriteToPixels(spd.sprites[0], spd.backgroundColor, spd.multicolor1, spd.multicolor2);
    assert.strictEqual(px.length, SPRITE_W * SPRITE_H);
    // byte 0 = 0b10101010: bits 0,2,4,6 set -> sprite color at x=0,2,4,6 of row 0
    assert.strictEqual(px[0] >>> 0, (0xff000000 | C64_PALETTE_RGB[5]) >>> 0);
    assert.strictEqual(px[1], 0); // transparent
    assert.strictEqual(px[2] >>> 0, (0xff000000 | C64_PALETTE_RGB[5]) >>> 0);
  });

  it("decodes a multicolor sprite: 2 bits/pixel -> mc0/mc1/sprite colors", () => {
    const spd = syntheticSpd();
    const px = spriteToPixels(spd.sprites[1], spd.backgroundColor, spd.multicolor1, spd.multicolor2);
    // byte 0 = 0b11100100: pixels 11,10,01,00 -> sprite, mc1, mc0, transparent
    assert.strictEqual(px[0] >>> 0, (0xff000000 | C64_PALETTE_RGB[6]) >>> 0); // 11 sprite
    assert.strictEqual(px[1] >>> 0, (0xff000000 | C64_PALETTE_RGB[spd.multicolor2]) >>> 0); // 10 = mc1 ($D026)
    assert.strictEqual(px[2] >>> 0, (0xff000000 | C64_PALETTE_RGB[spd.multicolor1]) >>> 0); // 01 = mc0 ($D025)
    assert.strictEqual(px[3], 0); // 00 transparent
  });

  it("parses real fixture files and decodes all their sprites", () => {
    for (const name of ["pacman.spd", "Io.spd"]) {
      const spd = parseSpd(fixture(name));
      assert.ok(spd.sprites.length > 0, name);
      for (const s of spd.sprites) {
        const px = spriteToPixels(s, spd.backgroundColor, spd.multicolor1, spd.multicolor2);
        assert.strictEqual(px.length, SPRITE_W * SPRITE_H);
      }
    }
  });

  it("exports .bin as 63 bytes per sprite", () => {
    const spd = syntheticSpd();
    const bin = exportSpdBin(spd);
    assert.strictEqual(bin.length, 2 * 63);
    assert.strictEqual(bin[0], 0b10101010);
    assert.strictEqual(bin[63], 0b11100100);
  });

  it("exports assembler sources with a label for every supported syntax", () => {
    const spd = syntheticSpd();
    for (const syntax of ["ca65", "64tass", "dasm", "acme", "xa", "cc65"] as const) {
      const out = exportSpdAsm(spd, "pacman_sprites", syntax);
      assert.ok(out.includes("pacman_sprites_sprite0"), syntax);
      assert.ok(out.includes("pacman_sprites"), syntax);
      if (syntax === "cc65") assert.ok(out.includes("const unsigned char pacman_sprites["), syntax);
      else assert.ok(out.toLowerCase().includes("$aa"), syntax); // 0b10101010
    }
    // per-sprite flags byte is preserved in the combined block (byte 63)
    const tass = exportSpdAsm(spd, "s", "64tass");
    assert.ok(tass.includes("!byte"), tass);
  });

  it("derives a safe label from a file name", () => {
    assert.strictEqual(spdLabelFromFilename("assets/Pac-Man v2.spd"), "Pac_Man_v2_sprites");
  });
});
