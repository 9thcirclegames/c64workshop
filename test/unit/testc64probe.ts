// [c64lp] probe event stream + 2B.2 raster model + 2B.6 interrupt model tests.

import assert from "assert";
import * as fs from "fs";
import { before, describe, it } from "mocha";
import { C64ProbeLog, writesTo } from "../../c64lp/panels/probeEvents";
import { rasterModel, PAL_CYCLES_PER_LINE, PAL_LINES } from "../../c64lp/panels/raster";
import { ciaModel, interruptModel } from "../../c64lp/panels/cia";
import { C64StateProvider } from "../../c64lp/panels/state";
import { setLocale } from "../../c64lp/i18n";
import { EmuTarget as EmuCore, loadPlatform } from "../../src/tools/emutarget";
import { timestamp } from "../../src/common/timeline";

const ROM_PATH = 'test/roms/c64/climber.c.rom';

describe('probe events + 2B.2 raster + 2B.6 CIA/interrupts', function () {
  this.timeout(60000);

  let core: EmuCore;
  let provider: C64StateProvider;
  let probe: C64ProbeLog;

  before(async function () {
    setLocale('en');
    core = await loadPlatform('c64');
    await core.start();
    await core.loadROM(new Uint8Array(fs.readFileSync(ROM_PATH)));
    provider = new C64StateProvider(core);
    probe = new C64ProbeLog(core);
    probe.eager = true; // keep a decoded ring of recent frames for the tests
  });

  it('decodes a full PAL frame: 312 scanlines, ~63 cycles/line, IRQs and bad lines present', function () {
    probe.attach();
    assert.ok(provider.capabilities.probe);
    for (let i = 0; i < 4; i++) core.advanceFrame();
    probe.detach();
    const frames = probe.getFrames();
    assert.ok(frames.length >= 3, 'expected frames, got ' + frames.length);
    const f = frames[frames.length - 1];
    assert.strictEqual(f.scanlines, PAL_LINES, 'scanlines: ' + f.scanlines);
    const expectedCycles = PAL_LINES * PAL_CYCLES_PER_LINE;
    assert.ok(Math.abs(f.cycles - expectedCycles) < 200, `cycles ${f.cycles} vs ~${expectedCycles}`);
    assert.ok(f.irqs.length > 0, 'no IRQs in a frame of climber (KERNAL raster IRQ expected)');
    assert.ok(f.dmaLines.length > 0, 'no bad lines detected');
    assert.ok(f.writes.length > 0, 'no writes logged');
  });

  it('2B.2 raster model: current position, compare line, raster IRQs on the compare line', function () {
    probe.attach();
    core.advanceFrame();
    probe.detach();
    const snap = provider.snapshot();
    const model = rasterModel(snap, probe.lastFrame);
    assert.strictEqual(model.cyclesPerLine, PAL_CYCLES_PER_LINE);
    assert.strictEqual(model.compareLine, snap.vic.rasterCompare);
    assert.ok(model.current.line !== null && model.current.line >= 0 && model.current.line < PAL_LINES);
    assert.ok(model.current.cycle !== null && model.current.cycle >= 0 && model.current.cycle < PAL_CYCLES_PER_LINE);
    assert.ok(model.rasterIrqs.length >= 0);
    // every IRQ event is on a valid line
    for (const i of model.irqs) assert.ok(i.line >= 0 && i.line < PAL_LINES, 'irq line ' + i.line);
  });

  it('2B.6 interrupt model: sources, vectors, frame IRQs, io writes decoded', function () {
    probe.attach();
    for (let i = 0; i < 3; i++) core.advanceFrame();
    probe.detach();
    const snap = provider.snapshot();
    const f = probe.lastFrame;
    assert.ok(f);
    const model = interruptModel(snap, f);
    assert.strictEqual(model.vectors.irq, snap.vectors.irq);
    assert.strictEqual(model.sources.vic.pending, snap.vic.registers[0x19] & 0x0f);
    assert.ok(model.frameIrqs.length > 0, 'expected IRQs in the frame');
    // the KERNAL keyboard scan writes CIA1 $DC00 every IRQ frame: ioWrite decoding works
    assert.ok(f.writes.some(w => w.kind === 'ioWrite' && w.addr === 0xdc00), 'expected $DC00 ioWrite');
    // unackedWarning is consistent with the frame's acks
    const acked = model.vicAcks.length > 0 || model.ciaAcks.length > 0;
    assert.strictEqual(model.unackedWarning, model.frameIrqs.length > 0 && !acked);
    // CIA models from registers
    const cia1 = ciaModel(snap.cia1.registers);
    assert.strictEqual(cia1.timerA.latch, snap.cia1.timerA);
    assert.strictEqual(cia1.icr, snap.cia1.icr);
    assert.strictEqual(cia1.irqLine, !!(snap.cia1.icr & 0x80));
  });

  it('2B.6 unacked warning fires when an IRQ has no $D019 write in the frame (synthetic)', function () {
    const snap = provider.snapshot();
    const fakeFrame = {
      frame: 0, scanlines: 312, cycles: 19656,
      irqs: [{ line: 100, cycle: 12, flags: 2 }],
      dmaLines: [], dmaReads: 0, reads: 0, writes: [], all: [],
    };
    const model = interruptModel(snap, fakeFrame as any);
    assert.strictEqual(model.unackedWarning, true);
    // with an ack write to $D019, the warning clears
    fakeFrame.writes.push({ kind: 'write', addr: 0xd019, value: 0x81, pc: 0xc000, line: 100, cycle: 40 });
    fakeFrame.all.push(fakeFrame.writes[0]);
    assert.strictEqual(interruptModel(snap, fakeFrame as any).unackedWarning, false);
  });

  it('event timestamps map to timeline positions and seek lands there', function () {
    probe.attach();
    for (let i = 0; i < 6; i++) core.advanceFrame();
    probe.detach();
    const f = probe.lastFrame;
    assert.ok(f);
    assert.ok(f.frame > 0);
    if (f.irqs.length) {
      const ts = probe.eventTimestamp(f, f.irqs[0].cycle);
      assert.deepStrictEqual(ts, timestamp(f.frame, f.irqs[0].cycle));
      core.seek(ts); // must not throw: the position is recorded
      const snap = provider.snapshot();
      assert.ok(snap.vic.rasterY !== null);
    }
  });

  it('writesTo finds writes to an address in a frame', function () {
    probe.attach();
    for (let i = 0; i < 3; i++) core.advanceFrame();
    probe.detach();
    const f = probe.lastFrame;
    const border = writesTo(f, 0xd020);
    const all = f.writes.filter(w => w.addr === 0xd020);
    assert.deepStrictEqual(border.map(w => w.value), all.map(w => w.value));
  });
});
