// [c64lp] 2B.0 acceptance tests: C64StateProvider over the Chips C64, plus the
// degraded (peek-only) path a non-rewindable environment like c64.vc64 would use.

import assert from "assert";
import * as fs from "fs";
import { before, describe, it } from "mocha";
import { C64StateProvider, C64Snapshot, getLocale, setLocale, t } from "../../c64lp/panels/state";
import { timestamp } from "../../src/common/timeline";
import { EmuTarget as EmuCore, loadPlatform } from "../../src/tools/emutarget";

const ROM_PATH = 'test/roms/c64/climber.c.rom';

/** A small, comparable extract of a snapshot (the full 64K RAM is too heavy to diff). */
function extract(s: C64Snapshot) {
  return {
    at: s.at, pc: s.cpu && s.cpu.PC, a: s.cpu && s.cpu.A, x: s.cpu && s.cpu.X, y: s.cpu && s.cpu.Y,
    port01: s.port01.value, vic: s.vic.registers.slice(), rasterY: s.vic.rasterY,
    vicBank: s.banking.vicBank, irqVec: s.vectors.irq,
  };
}

describe('C64StateProvider (2B.0)', function () {
  this.timeout(60000);

  let core: EmuCore;
  let provider: C64StateProvider;

  before(async function () {
    core = await loadPlatform('c64');
    await core.start();
    await core.loadROM(new Uint8Array(fs.readFileSync(ROM_PATH)));
    provider = new C64StateProvider(core);
  });

  it('detects full capabilities on the Chips C64', function () {
    const cap = provider.capabilities;
    assert.strictEqual(cap.platform, 'c64');
    assert.strictEqual(cap.rewind, true);
    assert.strictEqual(cap.probe, true);
    assert.strictEqual(cap.rasterPos, true);
    assert.strictEqual(cap.internal, true);
    assert.strictEqual(cap.granularity, 'clock');
  });

  it('snapshots CPU and registers matching the machine', function () {
    for (let i = 0; i < 5; i++) core.advanceFrame();
    const snap = provider.snapshot();
    const machine: any = core.machine;
    const st = machine.saveState();
    assert.strictEqual(snap.cpu.PC, core.getPC());
    assert.strictEqual(snap.cpu.A, st.c.A);
    assert.strictEqual(snap.port01.value, st.pla[3]);
    assert.strictEqual(snap.vic.registers.length, 64);
    assert.strictEqual(snap.sid.registers.length, 32);
    assert.strictEqual(snap.cia1.registers.length, 16);
    assert.strictEqual(snap.cia2.icr, st.cia2[13]);
    assert.strictEqual(snap.vic.rasterY, machine.getRasterY());
    // the CPU map matches the $01 bits (whatever the program set them to)
    const p = snap.port01.value;
    const what = (a: number) => snap.banking.cpu.find(r => a >= r.start && a <= r.end).what;
    assert.strictEqual(what(0xa000), (p & 3) === 3 ? 'basic' : 'ram');
    assert.strictEqual(what(0xd000), snap.port01.ioMapped ? 'io' : ((p & 3) !== 0 ? 'charrom' : 'ram'));
    assert.strictEqual(what(0xe000), (p & 2) ? 'kernal' : 'ram');
    // vectors read through the CPU bus (KERNAL ROM visible at $FFFA-$FFFF)
    assert.strictEqual(snap.vectors.romBrk, core.read(0xfffe) | (core.read(0xffff) << 8));
    assert.strictEqual(snap.vectors.kernalMapped, !!(p & 2));
    assert.strictEqual(snap.vic.rasterCompare, snap.vic.registers[0x12] | ((snap.vic.registers[0x11] & 0x80) ? 0x100 : 0));
  });

  it('snapshot(at) reproduces the recorded state, identically on repeat reads', function () {
    // record a few frame-boundary positions with their snapshots
    const seen: { at: any, ex: any }[] = [];
    for (let i = 0; i < 12; i++) {
      core.advanceFrame();
      seen.push({ at: core.now(), ex: extract(provider.snapshot()) });
    }
    // run on, then go back to a middle position
    for (let i = 0; i < 5; i++) core.advanceFrame();
    const target = seen[6];
    const back = provider.snapshot(target.at);
    assert.deepStrictEqual(extract(back), target.ex);
    // reading the same timeline position twice gives identical snapshots
    const again = provider.snapshot(target.at);
    assert.deepStrictEqual(extract(again), extract(back));
    assert.deepStrictEqual(again.at, target.at);
  });

  it('subscribe() notifies on change, at most once per position, until unsubscribed', function () {
    let calls = 0;
    const unsub = provider.subscribe('test.pc', s => s.cpu && s.cpu.PC, () => calls++);
    provider.refresh();
    provider.refresh(); // same position: no new snapshot, no call
    assert.strictEqual(calls, 1);
    let tsCalls = 0;
    provider.subscribe('test.ts', s => s.at, () => tsCalls++);
    provider.refresh(); // same position again: still nothing
    assert.strictEqual(tsCalls, 0);
    for (let i = 0; i < 4; i++) { core.advanceFrame(); provider.refresh(); }
    assert.strictEqual(tsCalls, 4); // timestamp selector changes every frame
    assert.ok(calls >= 1 && calls <= 5, 'pc selector fires only when PC changes, got ' + calls);
    // a constant selector fires exactly once ever
    let constCalls = 0;
    provider.subscribe('test.const', () => 42, () => constCalls++);
    for (let i = 0; i < 3; i++) { core.advanceFrame(); provider.refresh(); }
    assert.strictEqual(constCalls, 1);
    unsub();
    const before = calls;
    for (let i = 0; i < 3; i++) { core.advanceFrame(); provider.refresh(); }
    assert.strictEqual(calls, before, 'unsubscribed panel is not notified');
  });

  it('explain() decodes registers in English and Italian', function () {
    setLocale('en');
    assert.strictEqual(getLocale(), 'en');
    const e = provider.explain('$D011', 0x1b);
    assert.ok(e.includes('$1B'), e);
    assert.ok(e.includes('screen on'), e);
    assert.ok(e.includes('25 rows'), e);
    assert.ok(e.includes('scroll Y = 3'), e);
    assert.ok(provider.explain('$D020', 6).includes('blue'));
    assert.ok(provider.explain('$1234', 0xff).includes('$1234'));
    setLocale('it');
    const i = provider.explain('$D011', 0x1b);
    assert.ok(i.includes('schermo acceso'), i);
    assert.ok(i.includes('25 righe'), i);
    assert.ok(provider.explain('$D020', 6).includes('blu'));
    // missing key falls back to English, then to the key
    assert.strictEqual(t('no.such.key'), 'no.such.key');
    setLocale('en');
  });

  it('snapshot cost stays under 1 ms per call', function () {
    for (let i = 0; i < 10; i++) core.advanceFrame();
    const n = 200;
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < n; i++) provider.snapshot();
    const ms = Number(process.hrtime.bigint() - t0) / 1e6 / n;
    assert.ok(ms < 1, `snapshot cost ${ms.toFixed(3)} ms >= 1 ms`);
  });

  it('platformHost adapts a bare IDE platform to the same host interface', function () {
    const { platformHost } = require('../../c64lp/panels/host');
    const fakePlatform: any = {
      frameCount: 7, debugClock: 42,
      readAddress: (a: number) => (a === 1 ? 0x37 : 0),
      getCPUState: () => null,
      machine: null,
    };
    const p = new C64StateProvider(platformHost('c64', fakePlatform));
    const cap = p.capabilities;
    assert.strictEqual(cap.rewind, false);
    assert.strictEqual(cap.probe, false);
    assert.strictEqual(cap.granularity, 'none');
    assert.deepStrictEqual(p.core.now(), timestamp(7, 42));
    const snap = p.snapshot();
    assert.strictEqual(snap.port01.value, 0x37);
    assert.strictEqual(snap.vic.source.raster, 'unavailable');
    assert.throws(() => p.snapshot(timestamp(1, 0)), /rewind/);
  });

  it('platformHost with the IDE StateRecorder exposes a rewind timeline', function () {
    const { platformHost } = require('../../c64lp/panels/host');
    const fakeRecorder = {
      currentFrame: () => 12, currentStep: () => 34, numFrames: () => 20,
      loadFrame: (f: number, s: number) => { fakeRecorder.currentFrame = () => f; fakeRecorder.currentStep = () => s; return f; },
    };
    const fakePlatform: any = {
      frameCount: 20, loadState: () => ({}), readAddress: () => 0,
      getCPUState: () => null, machine: null,
    };
    const p = new C64StateProvider(platformHost('c64', fakePlatform, fakeRecorder));
    const cap = p.capabilities;
    assert.strictEqual(cap.rewind, true);
    assert.strictEqual(cap.granularity, 'clock');
    assert.deepStrictEqual(p.core.now(), timestamp(12, 34));
    assert.strictEqual(p.core.isInPast(), true); // 12 < 20
    assert.deepStrictEqual(p.core.history.last(), timestamp(20, 0));
    p.core.seek(timestamp(5, 100)); // recorder.loadFrame(5, 100)
    assert.deepStrictEqual(p.core.now(), timestamp(5, 100));
  });

  it('degrades to peek-only on a non-rewindable core (vc64-like)', function () {
    const stub: any = {
      id: 'c64.vc64',
      get machine() { return null; },
      get history() { return null; },
      get supportsRewind() { return false; },
      now: () => timestamp(3, 0),
      isInPast: () => false,
      read: (a: number) => (a === 1 ? 0x37 : a === 0xd011 ? 0x1b : 0),
      getCPUState: () => null,
    };
    const p = new C64StateProvider(stub);
    const cap = p.capabilities;
    assert.strictEqual(cap.rewind, false);
    assert.strictEqual(cap.probe, false);
    assert.strictEqual(cap.rasterPos, false);
    assert.strictEqual(cap.internal, false);
    assert.strictEqual(cap.granularity, 'none');
    const snap = p.snapshot();
    assert.strictEqual(snap.cpu, null);
    assert.strictEqual(snap.port01.value, 0x37);
    assert.strictEqual(snap.vic.registers[0x11], 0x1b);
    assert.strictEqual(snap.vic.rasterY, null);
    assert.strictEqual(snap.vic.source.raster, 'unavailable');
    assert.throws(() => p.snapshot(timestamp(1, 0)), /rewind/);
  });

  it('host with getRasterPos exposes a derived raster position (vc64-style)', function () {
    const stub: any = {
      id: 'c64.vc64',
      get machine() { return null; },
      get history() { return null; },
      get supportsRewind() { return false; },
      now: () => timestamp(3, 0),
      isInPast: () => false,
      read: (a: number) => (a === 1 ? 0x37 : 0),
      getCPUState: () => null,
      getRasterPos: () => ({ frame: 3, line: 163, cycle: 51 }),
    };
    const p = new C64StateProvider(stub);
    const cap = p.capabilities;
    assert.strictEqual(cap.rasterPos, true);
    assert.strictEqual(cap.probe, false);
    assert.strictEqual(cap.internal, false);
    const snap = p.snapshot();
    assert.strictEqual(snap.vic.rasterY, 163);
    assert.strictEqual(snap.vic.rasterX, 51);
    assert.strictEqual(snap.vic.source.raster, 'derived');
  });

  it('platformHost on a VirtualC64-like platform: cycle-driven now(), snapshot rewind, derived raster', function () {
    const { platformHost } = require('../../c64lp/panels/host');
    const CPF = 312 * 63; // PAL cycles per frame
    let cycles = 0;
    let restored: Uint8Array | null = null;
    let pauses = 0;
    const fake: any = {
      readAddress: (a: number) => (a === 1 ? 0x37 : a === 0xd011 ? 0x1b : 0),
      getCPUState: () => null,
      machine: null,
      getCpuCycles: () => cycles,
      getRuntimeConfig: () => ({ videoStandard: 'PAL 50Hz 6569 R3' }),
      getRasterPos: () => {
        const c = ((cycles % CPF) + CPF) % CPF;
        return { frame: Math.floor(cycles / CPF), line: Math.floor(c / 63), cycle: c % 63 };
      },
      takeSnapshotBytes: () => new Uint8Array([Math.floor(cycles / CPF) & 0xff]), // encode the frame in the snapshot
      loadSnapshotBytes: (b: Uint8Array) => { restored = b; cycles = b[0] * CPF; return true; }, // restores that frame's cycles
      pause: () => { pauses++; },
    };
    const p = new C64StateProvider(platformHost('c64.vc64', fake));

    // run three frames, touching now() at each frame boundary so snapshots get recorded
    cycles = 1 * CPF + 10; p.core.now();
    cycles = 2 * CPF + 20; p.core.now();
    cycles = 3 * CPF + 100; p.core.now();

    const cap = p.capabilities;
    assert.strictEqual(cap.rewind, true);       // snapshot timeline available
    assert.strictEqual(cap.probe, false);       // no bus probe on vc64
    assert.strictEqual(cap.rasterPos, true);    // cycle-derived raster
    assert.strictEqual(cap.internal, false);
    assert.strictEqual(cap.granularity, 'frame');

    assert.deepStrictEqual(p.core.now(), timestamp(3, 100));
    const snap = p.snapshot();
    assert.strictEqual(snap.vic.rasterY, 1);    // 100 cycles into the frame -> line 1
    assert.strictEqual(snap.vic.rasterX, 37);   // 100 % 63
    assert.strictEqual(snap.vic.source.raster, 'derived');
    assert.strictEqual(snap.inPast, false);

    assert.deepStrictEqual(p.core.history.first(), timestamp(1, 0));
    assert.deepStrictEqual(p.core.history.last(), timestamp(3, 0));

    // seek back to frame 1: pauses and restores the recorded snapshot
    p.core.seek(timestamp(1, 0));
    assert.strictEqual(pauses, 1);
    assert.deepStrictEqual(Array.from(restored as any), [1]);
    assert.deepStrictEqual(p.core.now(), timestamp(1, 0));
    assert.strictEqual(p.core.isInPast(), true);
    assert.strictEqual(p.snapshot().inPast, true);

    // back to live head (as if resumed): the old future past the seek point is dropped
    cycles = 3 * CPF + 100;
    p.core.now();
    assert.strictEqual(p.core.isInPast(), false);
    // seeking before the oldest recorded frame throws a clear error
    assert.throws(() => p.core.seek(timestamp(0, 0)), /no recorded snapshot/);
    // seeking past the head clamps to the newest recorded frame
    p.core.seek(timestamp(99, 0));
    assert.deepStrictEqual(p.core.now(), timestamp(3, 0));
  });
});
