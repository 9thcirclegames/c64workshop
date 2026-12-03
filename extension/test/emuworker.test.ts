
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Worker } from 'worker_threads';
import { Rpc } from '../src/rpc';
import { findRootDir } from '../src/projectinfo';
import { Builder, ProjectFileProvider } from '../src/buildcore';
import type { AudioChunk, EmuStatus, FrameEvent, ScriptResult, ViewEvent } from '../src/emuworker';
import { WorkerDebugBackend } from '../src/debugbackend';
import { EmuDebugSession } from '../../src/tools/dapsession';
import { DapClient } from '../../test/unit/dapclient';

// Drives out/emuworker.js in a worker thread, the way the extension host does.
// Mocha runs from extension/, so BIOS fetches must resolve against ROOT.
const ROOT = findRootDir(__dirname);

function rom() {
  return new Uint8Array(fs.readFileSync(path.join(ROOT, 'test/roms/c64/climber.c.rom')));
}

// Dedicated filenames keep the shared build store independent of other tests.
const MAIN_PATH = 'emuworker_fixture.c';
const MAIN = [
  'volatile unsigned char value;',
  'void inner(void) {',
  '  value++;',
  '}',
  'void outer(void) {',
  '  inner(); value++;', // keep the call from becoming a tail jump
  '}',
  'void main(void) {',
  '  while (1) {',
  '    outer();',
  '    value++;',
  '  }',
  '}',
  '',
].join('\n');

async function buildFixture() {
  const read = async (rel: string) => rel === MAIN_PATH ? new TextEncoder().encode(MAIN) : null;
  const built = await new Builder(ROOT).build({
    platform: 'c64', mainPath: MAIN_PATH, mainText: MAIN,
    files: new ProjectFileProvider(read, ROOT, 'c64'),
  });
  assert.ok(built.success, JSON.stringify(built.diagnostics));
  assert.deepEqual(built.diagnostics, []);
  assert.ok(built.output);
  return built;
}

function buildInfo(built: Awaited<ReturnType<Builder['build']>>) {
  return { listings: built.listings, symbolmap: built.symbolmap, mainPath: MAIN_PATH, paths: built.paths };
}

describe('extension emuworker', function () {
  this.timeout(60000);
  var worker: Worker;
  var rpc: Rpc;
  var frames: FrameEvent[];
  var statuses: EmuStatus[];
  var audios: AudioChunk[];
  var viewEvents: ViewEvent[];

  beforeEach(function () {
    worker = new Worker(path.join(__dirname, '..', 'emuworker.js'), { workerData: { rootDir: ROOT } });
    rpc = new Rpc(worker);
    frames = [];
    statuses = [];
    audios = [];
    viewEvents = [];
    rpc.on('view', v => viewEvents.push(v));
    rpc.on('frame', f => frames.push(f));
    rpc.on('status', s => statuses.push(s));
    rpc.on('audio', c => audios.push(c));
  });

  afterEach(async function () {
    await worker.terminate();
  });

  async function waitForFrames(n: number) {
    var start = frames.length;
    for (var i = 0; i < 200 && frames.length - start < n; i++) await new Promise(r => setTimeout(r, 20));
    assert.ok(frames.length - start >= n, `only ${frames.length - start} frames`);
  }

  async function waitForAudio(n: number) {
    var start = audios.length;
    for (var i = 0; i < 200 && audios.length - start < n; i++) await new Promise(r => setTimeout(r, 20));
    assert.ok(audios.length - start >= n, `only ${audios.length - start} audio chunks`);
  }

  it('streams C64 frames at the screen size', async function () {
    var s = await rpc.call<EmuStatus>('start', 'c64', rom());
    assert.equal(s.state, 'running');
    await waitForFrames(30);
    var f = frames[frames.length - 1];
    assert.equal(f.width, 392);
    assert.equal(f.height, 272);
    var px = new Uint32Array(f.pixels);
    assert.equal(px.length, 392 * 272);
    assert.ok(px.some(p => p !== px[0]), 'screen is blank');
    assert.ok(!statuses.some(s => s && s.state === 'halted'), JSON.stringify(statuses));
  });

  it('sends the Machine view its debug info only while it is showing', async function () {
    var s = await rpc.call<EmuStatus>('start', 'c64', rom());
    assert.ok(s.debugInfo, 'c64 has debug info');
    assert.strictEqual(s.screen, true, 'platforms with a screen say so');
    await waitForFrames(10);
    assert.equal(viewEvents.length, 0, 'nothing is sent to a hidden view');
    await rpc.call('setViews', ['machine']);
    await waitForFrames(30);
    assert.ok(viewEvents.length > 0);
    var ev = viewEvents[viewEvents.length - 1];
    assert.equal(ev.id, 'machine');
    assert.ok(ev.sections && ev.sections.length > 0 && ev.sections[0].text.length > 0);
    // a stop sends the state it stopped in, whatever the throttle
    var n = viewEvents.length;
    await rpc.call('pause');
    assert.ok(viewEvents.length > n);
    // hiding it stops the data
    await rpc.call('setViews', []);
    n = viewEvents.length;
    await rpc.call('resume');
    await waitForFrames(30);
    assert.equal(viewEvents.length, n);
  });

  it('pauses, resumes, resets, and takes keys', async function () {
    await rpc.call('start', 'c64', rom());
    await waitForFrames(5);
    var s = await rpc.call<EmuStatus>('pause');
    assert.equal(s.state, 'paused');
    var n = frames.length;
    await new Promise(r => setTimeout(r, 100));
    assert.equal(frames.length, n);
    await rpc.call('key', 32, 32, 1);  // space down
    await rpc.call('key', 32, 32, 64); // space up
    s = await rpc.call<EmuStatus>('resume');
    assert.equal(s.state, 'running');
    await waitForFrames(5);
    await rpc.call('reset');
    await waitForFrames(5);
  });

  it('stops while hidden without changing its paused state', async function () {
    await rpc.call('start', 'c64', rom());
    await waitForFrames(5);
    await rpc.call('setVisible', false);
    var n = frames.length;
    await new Promise(r => setTimeout(r, 100));
    assert.equal(frames.length, n);
    assert.equal((await rpc.call<EmuStatus>('status')).state, 'running');
    await rpc.call('setVisible', true);
    await waitForFrames(5);
    // a pause while hidden stays paused when shown
    await rpc.call('setVisible', false);
    await rpc.call('pause');
    await rpc.call('setVisible', true);
    n = frames.length;
    await new Promise(r => setTimeout(r, 100));
    assert.equal(frames.length, n);
  });

  it('runs one emulator per worker and rejects a second start', async function () {
    var s = await rpc.call<EmuStatus>('start', 'c64', rom());
    assert.equal(s.state, 'running');
    await waitForFrames(5);
    await assert.rejects(rpc.call('start', 'c64', rom()), /new worker/);
  });

  it('refuses VCD recording on a platform without signals', async function () {
    var s = await rpc.call<EmuStatus>('start', 'c64', rom());
    assert.ok(!s.vcd);
    await assert.rejects(rpc.call('startVcd', path.join(os.tmpdir(), '8bws-c64-no-signals.vcd')), /no signals/);
  });

  it('streams audio chunks at the resampled rate', async function () {
    var s = await rpc.call<EmuStatus>('start', 'c64', rom());
    assert.ok(s.audio, 'status reports an audio rate');
    assert.equal(s.audio.sampleRate, 48000);
    await waitForAudio(2);
    var c = audios[audios.length - 1];
    assert.equal(c.sampleRate, 48000);
    assert.equal(new Float32Array(c.samples).length, 2048);
  });

  it('stops sending audio while muted', async function () {
    await rpc.call('start', 'c64', rom());
    await waitForAudio(1);
    await rpc.call('setMuted', true);
    var n = audios.length;
    await new Promise(r => setTimeout(r, 200));
    assert.equal(audios.length, n);
    await rpc.call('setMuted', false);
    await waitForAudio(1);
  });

  it('runs a script on a paused machine for the language model tools', async function () {
    var built = await buildFixture();
    await rpc.call('start', 'c64', built.output, built.files, { paused: true });
    var build = buildInfo(built);
    var r = await rpc.call<ScriptResult>('script', 'run 30; mem main 4', build);
    assert.equal(r.error, undefined);
    assert.equal(r.frame, 30);
    assert.match(r.output, /[0-9a-f]{4}/i);
    assert.deepEqual([...r.png.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    // No frames streamed: the script drives the machine, not the pacing loop.
    assert.equal(frames.length, 0);
    r = await rpc.call<ScriptResult>('script', 'bogus', build);
    assert.match(r.error, /unknown command 'bogus'/);
  });

  describe('debugging', function () {
    var built: Awaited<ReturnType<Builder['build']>>;
    var stops: any[];

    before(async function () {
      built = await buildFixture();
    });

    beforeEach(function () {
      stops = [];
      rpc.on('stopped', e => stops.push(e));
    });

    /** The next stop not yet seen; it may have come before the call's reply. */
    async function nextStop() {
      for (var i = 0; i < 300 && !stops.length; i++) await new Promise(r => setTimeout(r, 20));
      assert.ok(stops.length, 'never stopped');
      return stops.shift();
    }

    const debug = (method: string, ...args: any[]) => rpc.call('debug', method, ...args);

    it('starts stopped, then stops at a source breakpoint, steps, and steps back', async function () {
      var s = await rpc.call<EmuStatus>('start', 'c64', built.output, built.files, { paused: true });
      assert.equal(s.state, 'paused');
      var caps = await debug('capabilities');
      assert.ok(caps.step && caps.rewind, JSON.stringify(caps));
      assert.notEqual(caps.granularity, 'frame');
      await debug('setBuild', buildInfo(built));
      var [bp] = await debug('setBreakpoints', [{ id: 1, type: 'source', file: MAIN_PATH, line: 10, enabled: true }]);
      assert.ok(bp.verified, bp.message);
      await debug('continue');
      assert.equal((await nextStop()).reason, 'breakpoint');
      assert.equal((await debug('location')).source.line, 10);
      await debug('step', 'over', 'line');
      assert.equal((await nextStop()).reason, 'step');
      assert.equal((await debug('location')).source.line, 11);
      await debug('stepBack', 'line');
      assert.equal((await nextStop()).reason, 'step');
      assert.equal((await debug('location')).source.line, 10);
      assert.equal(statuses[statuses.length - 1].state, 'paused');
    });

    it('steps into a C64 function and back to its caller', async function () {
      await rpc.call('start', 'c64', built.output, built.files, { paused: true });
      await debug('setBuild', buildInfo(built));
      var [bp] = await debug('setBreakpoints', [{ id: 1, type: 'source', file: MAIN_PATH, line: 6, enabled: true }]);
      assert.ok(bp.verified, bp.message);
      await debug('continue');
      assert.equal((await nextStop()).reason, 'breakpoint');
      assert.equal((await debug('location')).source.line, 6);
      await debug('step', 'in', 'line');
      assert.equal((await nextStop()).reason, 'step');
      assert.equal((await debug('location')).source.line, 3);
      await debug('stepBack', 'line');
      assert.equal((await nextStop()).reason, 'step');
      assert.equal((await debug('location')).source.line, 6);
      await debug('setBreakpoints', []);
    });

    it('browses the C64 machine state, symbols and call stack', async function () {
      await rpc.call('start', 'c64', built.output, built.files, { paused: true });
      await debug('setBuild', buildInfo(built));
      var caps = await debug('capabilities');
      assert.equal(caps.tree, true);
      assert.equal(caps.write, true);
      assert.deepEqual(await debug('debugTree', []), [{ name: 'state', value: '', expandable: true }]);
      var cpu = await debug('debugTree', ['state', 'c']);
      assert.ok(cpu.find((e: any) => e.name === 'PC'));
      var syms = await debug('symbols');
      assert.ok(syms.find((s: any) => s.name === '_main'));
      // Zero page, through the machine's write.
      assert.equal(await debug('writeMemory', 0x10, [0x5a]), 1);
      assert.deepEqual(await debug('readMemory', 0x10, 1), [0x5a]);

      await debug('setBreakpoints', [{ id: 2, type: 'address', target: 'inner', enabled: true }]);
      await debug('continue');
      assert.equal((await nextStop()).reason, 'breakpoint');
      var stack = await debug('callStack');
      // The C64 startup's final return is not backed by a known JSR.
      assert.deepEqual(stack.map((f: any) => [f.symbol?.name, f.source?.line ?? null, !!f.unsure]),
        [['_inner', 3, false], ['_outer', 6, false], ['_main', 10, false], ['Start', null, true]]);
      await debug('setBreakpoints', []);
    });

    it('drives the debug adapter through the worker, as the extension does', async function () {
      var backend = new WorkerDebugBackend((method, ...args) => rpc.call('debug', method, ...args), async () => {
        await rpc.call('start', 'c64', built.output, built.files, { paused: true });
        await rpc.call('debug', 'setBuild', buildInfo(built));
        return { root: '/proj' };
      }, async () => { });
      rpc.on('stopped', e => backend.handleStop(e));
      var c = new DapClient(new EmuDebugSession(backend));
      await c.request('initialize', { adapterID: '8bitworkshop', pathFormat: 'path', linesStartAt1: true, columnsStartAt1: true });
      await c.request('launch', { mainFile: MAIN_PATH });
      await c.event('initialized');
      var { breakpoints } = await c.request('setBreakpoints', { source: { path: '/proj/' + MAIN_PATH }, breakpoints: [{ line: 10 }] });
      assert.ok(breakpoints[0].verified);
      await c.request('configurationDone');
      assert.equal((await c.event('stopped')).reason, 'breakpoint');
      var frame = await c.where();
      assert.equal(frame.source.path, '/proj/' + MAIN_PATH);
      assert.equal(frame.line, 10);
      await c.request('next', { threadId: 1 });
      await c.event('stopped');
      assert.equal((await c.where()).line, 11);
      await c.request('stepBack', { threadId: 1 });
      await c.event('stopped');
      assert.equal((await c.where()).line, 10);
      assert.match((await c.request('evaluate', { expression: 'now', context: 'repl' })).result, /past/);
    });

    it('pauses with a stop, and seeks to a recorded frame', async function () {
      await rpc.call('start', 'c64', built.output, built.files);
      await waitForFrames(10);
      await rpc.call('pause');
      assert.equal((await nextStop()).reason, 'pause');
      var s = await rpc.call<EmuStatus>('seekFrame', 3);
      assert.equal((await nextStop()).reason, 'goto');
      assert.equal(s.timeline.now.frame, 3);
      assert.ok(s.timeline.past);
      assert.ok(s.timeline.last >= 10);
    });
  });
});
