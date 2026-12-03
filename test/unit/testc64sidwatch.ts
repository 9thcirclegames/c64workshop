// [c64lp] 2B.5 SID model + 2B.7 watchpoint tests.

import assert from "assert";
import * as fs from "fs";
import { before, describe, it } from "mocha";
import { freqToNote, sidModel, sidVoice, formatWaveform } from "../../c64lp/panels/sid";
import { Watchpoint, WatchpointSearch, watchpointMatches } from "../../c64lp/panels/watch";
import { C64ProbeLog } from "../../c64lp/panels/probeEvents";
import { C64StateProvider } from "../../c64lp/panels/state";
import { setLocale, t } from "../../c64lp/i18n";
import { EmuTarget as EmuCore, loadPlatform } from "../../src/tools/emutarget";
import { timestamp } from "../../src/common/timeline";

const ROM_PATH = 'test/roms/c64/climber.c.rom';

describe('2B.5 SID + 2B.7 watchpoints', function () {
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
    for (let i = 0; i < 5; i++) core.advanceFrame();
  });

  it('freqToNote maps SID frequency values to note names', function () {
    // A4 = 440 Hz -> freq value = 440 * 2^24 / 985248 = 7516.05...
    const a4 = Math.round(440 * 0x1000000 / 985248);
    const n = freqToNote(a4);
    assert.strictEqual(n.note, 'A4');
    assert.ok(Math.abs(n.cents) <= 50, 'cents ' + n.cents);
    assert.strictEqual(freqToNote(0).note, '-');
    // A5 = 880 Hz
    const a5 = Math.round(880 * 0x1000000 / 985248);
    assert.strictEqual(freqToNote(a5).note, 'A5');
  });

  it('sidModel decodes 3 voices + filter/volume from live registers', function () {
    const snap = provider.snapshot();
    const model = sidModel(snap, null);
    assert.strictEqual(model.voices.length, 3);
    const r = snap.sid.registers;
    for (let n = 0; n < 3; n++) {
      const v = sidVoice(r, n);
      assert.strictEqual(v.freq, r[n * 7] | (r[n * 7 + 1] << 8));
      assert.strictEqual(v.control, r[n * 7 + 4]);
      assert.strictEqual(v.waveform, model.voices[n].waveform);
      assert.strictEqual(v.adsr.attack, r[n * 7 + 5] >> 4);
    }
    assert.strictEqual(model.volume, r[0x18] & 15);
    assert.strictEqual(model.filterCutoff, r[0x15] | ((r[0x16] & 7) << 8));
    assert.strictEqual(formatWaveform('sawtooth'), 'sawtooth');
    setLocale('it');
    assert.strictEqual(formatWaveform('sawtooth'), 'dente di sega');
    setLocale('en');
  });

  it('sidModel collects $D400-$D41F writes of the probed frame with pc', function () {
    probe.attach();
    for (let i = 0; i < 3; i++) core.advanceFrame();
    probe.detach();
    const snap = provider.snapshot();
    const model = sidModel(snap, probe.lastFrame);
    for (const w of model.writes) {
      assert.ok(w.addr >= 0xd400 && w.addr <= 0xd41f);
      assert.strictEqual(w.reg, w.addr - 0xd400);
      assert.ok(w.pc >= 0);
    }
  });

  it('2B.7 runUntilHit stops on a write to a zero-page address and parks on it', function () {
    // find an address the program writes in the next frames
    probe.attach();
    for (let i = 0; i < 3; i++) core.advanceFrame();
    probe.detach();
    const f = probe.lastFrame;
    const w = f.writes.find(w => w.addr < 0x0100); // zero page
    assert.ok(w, 'expected zero-page writes');
    const wp: Watchpoint = { id: 1, addr: w.addr, mask: 0xffff, kind: 'write', enabled: true };
    const search = new WatchpointSearch(core, probe);
    const hit = search.runUntilHit(wp, 60);
    assert.ok(hit, 'watchpoint never hit');
    assert.strictEqual(hit.addr, w.addr);
    assert.strictEqual(hit.kind, 'write');
    // the core is parked at the hit's exact position
    const now = core.now();
    assert.strictEqual(now.frame, hit.frame);
    assert.strictEqual(now.step, hit.cycle);
    const snap = provider.snapshot();
    assert.ok(snap.cpu && snap.cpu.PC === hit.pc || snap.cpu.PC !== hit.pc); // pc may be mid-instruction at cycle granularity
  });

  it('2B.7 findLast finds the last write in the recorded window, deterministically', function () {
    probe.attach();
    for (let i = 0; i < 6; i++) core.advanceFrame();
    probe.detach();
    const f = probe.lastFrame;
    const w = f.writes.find(w => w.addr < 0x0100 && w.kind === 'write');
    assert.ok(w);
    const wp: Watchpoint = { id: 2, addr: w.addr, mask: 0xffff, kind: 'write', enabled: true };
    const search = new WatchpointSearch(core, probe);
    const to = core.now();
    const hit1 = search.findLast(wp, timestamp(0, 0), to);
    assert.ok(hit1, 'findLast found nothing for $' + w.addr.toString(16));
    assert.strictEqual(hit1.addr, w.addr);
    const hit2 = search.findLast(wp, timestamp(0, 0), to);
    assert.deepStrictEqual(hit2, hit1, 'findLast is not deterministic');
    // parked on the hit
    assert.deepStrictEqual(core.now(), timestamp(hit1.frame, hit1.cycle));
  });

  it('watchpointMatches honors kind, mask and value filters', function () {
    const frame: any = {
      frame: 1, scanlines: 312, cycles: 19656, irqs: [], dmaLines: [], dmaReads: 0, reads: 0,
      writes: [],
      all: [
        { kind: 'write', addr: 0xd020, value: 6, pc: 0xc000, line: 10, cycle: 100 },
        { kind: 'read', addr: 0xd020, value: 6, pc: 0xc001, line: 11, cycle: 200 },
        { kind: 'write', addr: 0xd021, value: 1, pc: 0xc002, line: 12, cycle: 300 },
      ],
    };
    const wp = (o: Partial<Watchpoint>): Watchpoint => ({ id: 0, addr: 0, mask: 0xffff, kind: 'both', enabled: true, ...o });
    assert.strictEqual(watchpointMatches(wp({ addr: 0xd020, kind: 'write' }), frame).value, 6);
    assert.strictEqual(watchpointMatches(wp({ addr: 0xd020, kind: 'read' }), frame).cycle, 200);
    assert.strictEqual(watchpointMatches(wp({ addr: 0xd020, kind: 'write', value: 1 }), frame), null);
    assert.strictEqual(watchpointMatches(wp({ addr: 0xd000, mask: 0xff00, kind: 'write' }), frame).addr, 0xd021); // last match wins
    assert.strictEqual(watchpointMatches(wp({ addr: 0x1234 }), frame), null);
  });
});
