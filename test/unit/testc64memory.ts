// [c64lp] 2B.1 acceptance tests: memory & banking model over the Chips C64.

import assert from "assert";
import * as fs from "fs";
import { before, describe, it } from "mocha";
import { cpuBlocks, cpuRegionsFromPort, formatWarning, hex4, vicBankFromCia2, vicLayout, vicSeesCharRom } from "../../c64lp/panels/memory";
import { MemoryRegion as MemoryRegionLike } from "../../c64lp/panels/state/types";
import { C64StateProvider } from "../../c64lp/panels/state";
import { setLocale } from "../../c64lp/i18n";
import { EmuTarget as EmuCore, loadPlatform } from "../../src/tools/emutarget";

const ROM_PATH = 'test/roms/c64/climber.c.rom';

describe('2B.1 memory & banking', function () {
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

  it('CPU map follows $01 (default: BASIC, I/O, KERNAL mapped)', function () {
    const snap = provider.snapshot();
    const p = snap.port01.value;
    const what = (a: number) => cpuBlocks(snap).find(r => a >= r.start && a <= r.end).what;
    assert.strictEqual(what(0x0400), 'ram');
    assert.strictEqual(what(0xa000), (p & 3) === 3 ? 'basic' : 'ram');
    assert.strictEqual(what(0xd000), snap.port01.ioMapped ? 'io' : ((p & 3) !== 0 ? 'charrom' : 'ram'));
    assert.strictEqual(what(0xe000), (p & 2) ? 'kernal' : 'ram');
  });

  it('CPU map rules from $01: $30 -> all RAM at $A000/$D000/$E000, $37 -> BASIC/IO/KERNAL', function () {
    // (core.write only reaches RAM — the CPU port is handled in the tick —
    // so the $01 rules are tested on the pure function the provider uses)
    const what = (regs: MemoryRegionLike[], a: number) => regs.find(r => a >= r.start && a <= r.end).what;
    const off = cpuRegionsFromPort(0x30, false);
    assert.strictEqual(what(off, 0xa000), 'ram');
    assert.strictEqual(what(off, 0xd000), 'ram');
    assert.strictEqual(what(off, 0xe000), 'ram');
    const on = cpuRegionsFromPort(0x37, true);
    assert.strictEqual(what(on, 0xa000), 'basic');
    assert.strictEqual(what(on, 0xd000), 'io');
    assert.strictEqual(what(on, 0xe000), 'kernal');
    // CHAREN=1 + LORAM=1, I/O not mapped -> CHAR ROM at $D000
    const char = cpuRegionsFromPort(0x35, false);
    assert.strictEqual(what(char, 0xd000), 'charrom');
  });

  it('VIC bank rules from $DD00: bits 0-1 inverted (3->bank 0, 0->bank 3)', function () {
    assert.deepStrictEqual(vicBankFromCia2(0x03), { bank: 0, bankBase: 0x0000 });
    assert.deepStrictEqual(vicBankFromCia2(0x00), { bank: 3, bankBase: 0xc000 });
    assert.deepStrictEqual(vicBankFromCia2(0x01), { bank: 2, bankBase: 0x8000 });
  });

  it('VIC layout follows the live snapshot: screen/charset/sprite pointers, CHAR ROM warning when applicable', function () {
    const snap = provider.snapshot();
    const readVic = (a: number) => provider.readMemory(a, 'vic');
    const layout = vicLayout(snap, readVic);
    const d018 = snap.vic.registers[0x18];
    assert.strictEqual(layout.bank, snap.banking.vicBank);
    assert.strictEqual(layout.bankBase, snap.banking.vicBankBase);
    assert.strictEqual(layout.screenAddr, layout.bankBase + (d018 >> 4) * 0x400);
    assert.strictEqual(layout.charsetAddr, layout.bankBase + (d018 & 14) * 0x400);
    assert.strictEqual(layout.spritePtrTable, layout.screenAddr + 0x3f8);
    assert.strictEqual(layout.spriteData.length, 8);
    for (let n = 0; n < 8; n++) {
      const ptr = readVic(layout.spritePtrTable + n);
      assert.strictEqual(layout.spriteData[n], layout.bankBase + ptr * 64);
    }
    // the warning fires exactly when the charset lands in a CHAR ROM window
    const warned = layout.warnings.some(w => w.key === 'warn.charset.charrom');
    assert.strictEqual(warned, vicSeesCharRom(layout.charsetAddr));
    if (warned) assert.ok(formatWarning(layout.warnings.find(w => w.key === 'warn.charset.charrom')).length > 0);
    // with bank 0 + $D018=$14 (the KERNAL default) charset is $1000: CHAR ROM
    const fake = { ...snap, banking: { ...snap.banking, vicBank: 0, vicBankBase: 0 } };
    fake.vic = { ...snap.vic, registers: snap.vic.registers.slice() };
    fake.vic.registers[0x18] = 0x14;
    const l0 = vicLayout(fake, readVic);
    assert.strictEqual(l0.charsetAddr, 0x1000);
    assert.ok(l0.warnings.some(w => w.key === 'warn.charset.charrom'));
  });

  it("readMemory(addr, 'vic') serves CHAR ROM from the BIOS image and RAM otherwise", function () {
    const machine: any = core.machine;
    // CHAR ROM window: $1000-$1FFF maps to biosarr[0x2000..0x2fff]
    assert.strictEqual(provider.readMemory(0x1008, 'vic'), machine.biosarr[0x2008]);
    assert.strictEqual(provider.readMemory(0x9000, 'vic'), machine.biosarr[0x2000]);
    // outside the windows the VIC sees RAM
    const st = machine.saveState();
    assert.strictEqual(provider.readMemory(0x0400, 'vic'), st.ram[0x0400]);
    assert.strictEqual(provider.readMemory(0xc000, 'vic'), st.ram[0xc000]);
    // cpu view goes through the bus (KERNAL ROM at $FFFC when $01 maps it)
    const snap = provider.snapshot();
    if (snap.vectors.kernalMapped) {
      assert.strictEqual(provider.readMemory(0xfffc, 'cpu'), machine.biosarr[0x3000 + 0x1ffc]);
    }
    assert.strictEqual(hex4(0x1b), '$001B');
  });
});
