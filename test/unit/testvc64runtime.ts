import assert from 'assert';
import fs from 'fs';
import { describe, it } from 'mocha';
import { installPageFocusHandlers, isPageOrEmulatorFocused, PLATFORMS } from '../../src/common/emu';
import '../../src/platform/c64';

const { JSDOM } = require('jsdom');
const keyboardScript = fs.readFileSync('res/vc64/vc64_keyboard.js', 'utf8');

function runner(failBios = false) {
  const html = fs.readFileSync('res/vc64/runner.html', 'utf8')
    .replace('<script src="vc64_keyboard.js"></script>', () => `<script>${keyboardScript}</script>`);
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'http://localhost/res/vc64/runner.html',
    beforeParse(window: any) {
      window.fetch = async () => ({
        ok: !failBios,
        arrayBuffer: async () => new Uint8Array(20480).buffer,
      });
    },
  });
  const win = dom.window as any;
  const commands: string[] = [];
  const joyCommands: string[] = [];
  const scheduledKeys: Array<[number, number, number, number]> = [];
  const loadedFiles: string[] = [];
  const configuredOpts: Array<[string, number]> = [];
  const sidModels: number[] = [];
  const sidEngines: string[] = [];
  const secondSids: number[] = [];
  const palettes: string[] = [];
  const borderlessCalls: number[] = [];
  const warpCalls: number[] = [];
  const mem: Record<number, number> = {
    0x0001: 0x36,
    0x00cc: 0x80,
    0xdc02: 0xff,
  };
  let disk = false;
  win.Module._wasm_peek = (addr: number) => {
    const a = addr & 0xffff;
    return mem[a] !== undefined ? mem[a] : 0;
  };
  // fake WASM heap: take_user_snapshot reports a 4-byte buffer at address 1024
  win.Module.HEAPU8 = new Uint8Array(8192);
  win.Module.HEAPU8.set([9, 9, 9, 9], 1024);
  win.Module._malloc = () => 4096;
  win.Module._free = () => {};
  win.Module.cwrap = (name: string) => {
    switch (name) {
      case 'wasm_loadFile': return (filename: string) => {
        loadedFiles.push(filename);
        if (filename === '1541.rom') return 'vc1541_rom';
        if (filename.endsWith('.d64')) disk = true;
        if (filename === 'basic.rom') return 'basic_rom';
        if (filename === 'char.rom') return 'char_rom';
        if (filename === 'kernal.rom') return 'kernal_rom';
        return '';
      };
      case 'wasm_get_cpu_cycles': return () => 600000;
      case 'wasm_take_user_snapshot': return () => JSON.stringify({ address: 1024, size: 4, width: 0, height: 0 });
      case 'wasm_sprite_info': return () => '100,50,200,60,0,0,0,0,0,0,0,0,0,0,0,0';
      case 'wasm_rom_info': return () => JSON.stringify({ drive_rom: 'Unknown ROM' });
      case 'wasm_has_disk': return () => disk;
      case 'wasm_auto_type': return (text: string) => commands.push(text);
      case 'wasm_eject_disk': return () => { disk = false; };
      case 'wasm_joystick': return (cmd: string) => joyCommands.push(cmd);
      case 'wasm_configure': return (opt: string, val: number) => configuredOpts.push([opt, val]);
      case 'wasm_set_sid_model': return (m: number) => sidModels.push(m);
      case 'wasm_set_sid_engine': return (e: string) => sidEngines.push(e);
      case 'wasm_set_2nd_sid': return (addr: number) => secondSids.push(addr);
      case 'wasm_set_color_palette': return (p: string) => palettes.push(p);
      case 'wasm_set_borderless': return (b: number) => borderlessCalls.push(b);
      case 'wasm_set_warp': return (w: number) => warpCalls.push(w);
      case 'wasm_schedule_key': return (r: number, c: number, down: number, delay: number) => {
        scheduledKeys.push([r, c, down, delay]);
      };
      default: return () => {};
    }
  };
  return {
    dom, win, host: win.vc64Host, commands, joyCommands, scheduledKeys, mem, loadedFiles,
    configuredOpts, sidModels, sidEngines, secondSids, palettes, borderlessCalls, warpCalls,
  };
}

describe('VirtualC64 browser runtime', () => {
  it('rejects readiness when the bundled BIOS cannot be loaded', async () => {
    const { dom, win, host } = runner(true);
    try {
      const ready = host.whenReady();
      await win.Module.postRun[0]();
      await assert.rejects(ready, /Failed to fetch/);
      await assert.rejects(host.whenReady(), /Failed to fetch/);
    } finally { dom.window.close(); }
  });

  it('uses the PRG when the drive ROM is unavailable', async () => {
    const { dom, win, host, commands } = runner();
    try {
      await win.Module.postRun[0]();
      const result = await host.loadProgram(new Uint8Array([1, 8, 0]), new Uint8Array([1, 2, 3]), 'test.d64');
      assert.strictEqual(result.mode, 'prg');
      assert.strictEqual(result.fallbackReason, 'missing_1541_rom');
      assert.deepStrictEqual(commands, ['run:\n']);
    } finally { dom.window.close(); }
  });

  it('waits for both serial transfers before starting a mounted disk', async () => {
    const { dom, win, host, commands } = runner();
    try {
      await win.Module.postRun[0]();
      assert.strictEqual(host.load1541ROM(new Uint8Array([1, 2, 3])), true);
      const loading = host.loadProgram(new Uint8Array([1, 8, 0]), new Uint8Array([1, 2, 3]), 'test.d64');
      await new Promise(resolve => setImmediate(resolve));
      assert.deepStrictEqual(commands, ['load"*",8,1:\n']);
      win.message_handler('MSG_SER_BUSY');
      win.message_handler('MSG_SER_IDLE');
      await new Promise(resolve => setImmediate(resolve));
      assert.strictEqual(commands.length, 1);
      win.message_handler('MSG_SER_BUSY');
      win.message_handler('MSG_SER_IDLE');
      assert.strictEqual((await loading).mode, 'd64');
      assert.deepStrictEqual(commands, ['load"*",8,1:\n', '\nrun:\n']);
    } finally { dom.window.close(); }
  });

  it('routes arrow keys and space to Joystick 2 while a program runs with CIA1 DDRA=$FF', async () => {
    const { dom, win, joyCommands, scheduledKeys, mem } = runner();
    try {
      await win.Module.postRun[0]();
      mem[0x0001] = 0x36;
      mem[0x00cc] = 0x80; // KERNAL cursor disabled (running game/demo)
      mem[0xdc02] = 0xff; // Standard C64 state: DDRA stays $FF while reading $DC00

      win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'ArrowUp', key: 'ArrowUp', cancelable: true }));
      win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'ArrowUp', key: 'ArrowUp', cancelable: true }));
      assert.deepStrictEqual(joyCommands, ['2PULL_UP', '2RELEASE_Y']);
      assert.deepStrictEqual(scheduledKeys, []);

      joyCommands.length = 0;
      win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'Space', key: ' ', cancelable: true }));
      win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'Space', key: ' ', cancelable: true }));
      assert.deepStrictEqual(joyCommands, ['2PRESS_FIRE', '2RELEASE_FIRE']);
      assert.deepStrictEqual(scheduledKeys, [[7, 4, 1, 0], [7, 4, 0, 1]]);
    } finally { dom.window.close(); }
  });

  it('keeps arrow keys and space on the C64 keyboard when the KERNAL cursor is active', async () => {
    const { dom, win, joyCommands, scheduledKeys, mem } = runner();
    try {
      await win.Module.postRun[0]();
      mem[0x0001] = 0x37;
      mem[0x00cc] = 0x00; // BASIC / getchar() blinking cursor active

      win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'ArrowUp', key: 'ArrowUp', cancelable: true }));
      win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'ArrowUp', key: 'ArrowUp', cancelable: true }));
      assert.deepStrictEqual(joyCommands, []);
      assert.deepStrictEqual(scheduledKeys, [
        [1, 7, 1, 0],
        [0, 7, 1, 0],
        [1, 7, 0, 1],
        [0, 7, 0, 1],
      ]);

      scheduledKeys.length = 0;
      const metaEvt = new win.KeyboardEvent('keydown', { code: 'KeyR', key: 'r', metaKey: true, cancelable: true });
      win.dispatchEvent(metaEvt);
      assert.strictEqual(metaEvt.defaultPrevented, false);
      assert.deepStrictEqual(scheduledKeys, []);
    } finally { dom.window.close(); }
  });

  it('tracks iframe focus, unlocks audio hint on gesture, and treats emulator iframe focus as page-focused', async () => {
    const parentDom = new JSDOM('<!doctype html><html><body><div id="emuscreen"></div></body></html>', {
      url: 'http://localhost/',
    });
    const prevDoc = (globalThis as any).document;
    const prevWin = (globalThis as any).window;
    const prevFetch = globalThis.fetch;
    (globalThis as any).document = parentDom.window.document;
    (globalThis as any).window = parentDom.window;
    (globalThis as any).fetch = async () => ({ ok: false } as any);
    try {
      const emuscreen = parentDom.window.document.getElementById('emuscreen') as HTMLElement;
      const platform: any = new PLATFORMS['c64.vc64'](emuscreen);
      const focusEvents: boolean[] = [];
      platform.onFocusChange((f: boolean) => focusEvents.push(f));

      let hostFocused = 0;
      const fakeIframeWin = new parentDom.window.EventTarget() as any;
      fakeIframeWin.focus = () => { hostFocused++; };
      fakeIframeWin.close = () => {};
      fakeIframeWin.vc64Host = {
        isReady: () => true,
        whenReady: async () => {},
        setMuted: () => {},
        pause: () => {},
        resume: () => {},
        isRunning: () => true,
        focus: () => { hostFocused++; },
        handleKeyEvent: () => {},
      };

      const origCreate = parentDom.window.document.createElement.bind(parentDom.window.document);
      parentDom.window.document.createElement = ((tag: string) => {
        const el = origCreate(tag);
        if (tag.toLowerCase() === 'iframe') {
          Object.defineProperty(el, 'contentWindow', { value: fakeIframeWin, configurable: true });
          Object.defineProperty(el, 'contentDocument', {
            value: { hasFocus: () => platform.isFocused() },
            configurable: true,
          });
        }
        return el;
      }) as any;

      await platform.start();
      let paused = 0;
      let resumed = 0;
      installPageFocusHandlers(
        () => platform,
        () => { paused++; platform.pause(); },
        () => { resumed++; platform.resume(); },
        parentDom.window as any,
        parentDom.window.document
      );
      const wrap = emuscreen.querySelector('.emuvideo.vc64-iframe-wrap') as HTMLElement;
      const iframe = emuscreen.querySelector('iframe.vc64-iframe') as HTMLIFrameElement;
      assert.ok(wrap, 'expected .emuvideo wrapper');
      assert.strictEqual(platform.isAudioBlocked(), true);
      assert.strictEqual(platform.isFocused(), false);

      // Clicking/focusing the VirtualC64 screen blurs parent window into the iframe:
      // unlocks audio hint, marks wrapper focused, and does NOT pause the emulator.
      parentDom.window.document.hasFocus = () => false;
      Object.defineProperty(parentDom.window.document, 'activeElement', {
        get: () => iframe,
        configurable: true,
      });
      fakeIframeWin.dispatchEvent(new parentDom.window.Event('pointerdown'));
      fakeIframeWin.dispatchEvent(new parentDom.window.Event('keydown')); // repeat gesture must not re-emit focus
      parentDom.window.dispatchEvent(new parentDom.window.Event('blur'));
      await new Promise(resolve => setTimeout(resolve, 10));
      assert.strictEqual(paused, 0);
      assert.strictEqual(platform.isFocused(), true);
      assert.strictEqual(platform.isAudioBlocked(), false);
      assert.strictEqual(wrap.classList.contains('is-focused'), true);
      assert.strictEqual(isPageOrEmulatorFocused(parentDom.window.document), true);

      // Leaving the iframe when parent also lacks focus pauses, and refocusing resumes.
      fakeIframeWin.dispatchEvent(new parentDom.window.Event('blur'));
      await new Promise(resolve => setTimeout(resolve, 10));
      assert.strictEqual(paused, 1);
      assert.strictEqual(platform.isFocused(), false);
      assert.strictEqual(wrap.classList.contains('is-focused'), false);
      assert.strictEqual(isPageOrEmulatorFocused(parentDom.window.document), false);

      platform.focus();
      assert.strictEqual(resumed, 1);
      assert.strictEqual(hostFocused > 0, true);
      assert.deepStrictEqual(focusEvents, [true, false, true]);
    } finally {
      (globalThis as any).document = prevDoc;
      (globalThis as any).window = prevWin;
      globalThis.fetch = prevFetch;
      parentDom.window.close();
    }
  });

  it('applies VirtualC64 hardware configuration and routes joystick port 1 or both when configured', async () => {
    const {
      dom, win, host, joyCommands, mem,
      configuredOpts, sidModels, sidEngines, secondSids, palettes, borderlessCalls, warpCalls,
    } = runner();
    try {
      await win.Module.postRun[0]();
      configuredOpts.length = 0;
      sidModels.length = 0;
      sidEngines.length = 0;
      secondSids.length = 0;
      palettes.length = 0;
      borderlessCalls.length = 0;
      warpCalls.length = 0;

      const applied = host.applyConfig({
        videoStandard: 'NTSC 60Hz 6567',
        palette: 'amber',
        borderless: true,
        sidModel: 8580,
        sidEngine: 'ReSID resample',
        secondSidAddress: 0xd420,
        warpMode: 2,
        drive9: true,
        reuKb: 512,
        georamKb: 256,
        runAhead: 2,
        joystickPort: 'both',
      });

      assert.strictEqual(applied.videoStandard, 'NTSC 60Hz 6567');
      assert.strictEqual(applied.palette, 'amber');
      assert.strictEqual(applied.borderless, true);
      assert.deepStrictEqual(palettes, ['amber']);
      assert.deepStrictEqual(sidModels, [8580]);
      assert.deepStrictEqual(sidEngines, ['ReSID resample']);
      assert.deepStrictEqual(secondSids, [0xd420]);
      assert.deepStrictEqual(borderlessCalls, [1]);
      assert.deepStrictEqual(warpCalls, [1]);
      assert.deepStrictEqual(configuredOpts, [
        ['NTSC 60Hz 6567', 1],
        ['OPT_C64_WARP_MODE', 2],
        ['DRIVE9_CONNECT', 1],
        ['REU', 512],
        ['GeoRAM', 256],
        ['OPT_EMU_RUN_AHEAD', 2],
      ]);

      mem[0x0001] = 0x36;
      mem[0x00cc] = 0x80;
      win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft', cancelable: true }));
      win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'ArrowLeft', key: 'ArrowLeft', cancelable: true }));
      assert.deepStrictEqual(joyCommands, ['1PULL_LEFT', '2PULL_LEFT', '1RELEASE_X', '2RELEASE_X']);

      joyCommands.length = 0;
      host.applyConfig({ joystickPort: '1' });
      win.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'ArrowRight', key: 'ArrowRight', cancelable: true }));
      win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'ArrowRight', key: 'ArrowRight', cancelable: true }));
      assert.deepStrictEqual(joyCommands, ['1PULL_RIGHT', '1RELEASE_X']);
    } finally {
      dom.window.close();
    }
  });

  it('exposes cycle counter, derived raster position, snapshots and sprite info for the debug panels', async () => {
    const { dom, win, host, loadedFiles } = runner();
    try {
      await win.Module.postRun[0]();
      // 600000 cycles PAL: frame = floor(600000/19656) = 30, in-frame = 10320 -> line 163, cycle 51
      assert.strictEqual(host.getCpuCycles(), 600000);
      const pos = host.getRasterPos();
      assert.strictEqual(pos.frame, 30);
      assert.strictEqual(pos.line, 163);
      assert.strictEqual(pos.cycle, 51);

      // snapshot round-trip: takeSnapshot copies the shim buffer, loadSnapshot feeds it back as .v64
      const snap = host.takeSnapshot();
      assert.deepStrictEqual(Array.from(snap), [9, 9, 9, 9]);
      loadedFiles.length = 0;
      assert.strictEqual(host.loadSnapshot(snap), true);
      assert.deepStrictEqual(loadedFiles, ['snapshot.v64']);

      assert.deepStrictEqual(Array.from(host.getSpriteInfo()).slice(0, 4), [100, 50, 200, 60]);

      // NTSC config switches the timing map (263 lines x 65 cycles = 17095)
      host.applyConfig({ videoStandard: 'NTSC 60Hz 6567' });
      const ntsc = host.getRasterPos();
      assert.strictEqual(ntsc.frame, Math.floor(600000 / 17095));
      assert.strictEqual(ntsc.line, Math.floor((600000 % 17095) / 65));
      assert.strictEqual(ntsc.cycle, (600000 % 17095) % 65);
    } finally {
      dom.window.close();
    }
  });
});
