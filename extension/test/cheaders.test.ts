import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { clangArgs, clangConfig, extractHeaders, patchHeaderForClang } from '../src/cheaders';

const WORKER = path.resolve(__dirname, '../../../src/worker');
const DIRS = { headerDir: '/h', shimDir: '/shims', sourceDir: '/src' };

describe('patchHeaderForClang', function () {
  it('turns cc65 void arrays into byte arrays', function () {
    assert.equal(patchHeaderForClang('cc65', 'extern void c64_ram_emd[];'), 'extern unsigned char c64_ram_emd[];');
    assert.equal(patchHeaderForClang('cc65', 'extern const void joy_static_stddrv[];'),
      'extern const unsigned char joy_static_stddrv[];');
    assert.equal(patchHeaderForClang('cc65', 'void __fastcall__ f(void* p);'), 'void __fastcall__ f(void* p);');
  });

  it('parenthesizes SDCC __at and drops inline assembly', function () {
    assert.equal(patchHeaderForClang('sdcc', 'static volatile __sfr __at 0xbe port;'),
      'static volatile __sfr __at(0xbe) port;');
    assert.equal(patchHeaderForClang('sdcc', 'void f(void) {\n__asm\n  ld a,#1\n__endasm;\n}'),
      'void f(void) {\n;\n}');
    assert.equal(patchHeaderForClang('sdcc', '__asm__("di");'), '__asm__("di");');
  });
});

describe('clangConfig', function () {
  it('passes cc65 the platform defines and C89 with unsigned char', function () {
    const c = clangConfig('cc65', 'c64', DIRS)!;
    assert.deepEqual(c.defines, ['__CC65__', '__8BITWORKSHOP__', '__CBM__', '__C64__']);
    assert.equal(c.std, 'gnu89');
    assert.equal(c.target, 'msp430');
    assert.ok(clangArgs(c).includes('-funsigned-char'));
    assert.equal(c.forcedInclude, path.join('/shims', 'cc65.h'));
    assert.ok(c.includeDirs.includes(path.join('/h', 'share', 'cc65', 'include')));
  });

  it('uses the SDCC 6502 target for C64 headers', function () {
    const c = clangConfig('sdcc', 'c64', DIRS)!;
    assert.ok(c.defines.includes('__SDCC_mos6502'));
    assert.ok(!c.defines.includes('__SDCC_z80'));
    assert.ok(c.includeDirs.includes(path.join('/h', 'lib')));
    assert.ok(c.includeDirs.includes(path.join('/h', 'share', 'sdcc', 'include')));
    for (const platform of ['c64.wasm', 'c64.mame']) {
      const variant = clangConfig('sdcc', platform, DIRS)!;
      assert.ok(variant.defines.includes('__SDCC_mos6502'), platform);
      assert.ok(variant.defines.includes('__C64__'), platform);
    }
  });

  it('always searches the lib directory, as the worker stages it', function () {
    const c = clangConfig('cc65', 'c64', DIRS)!;
    assert.ok(c.includeDirs.includes(path.join('/h', 'lib')));
  });

  it('has nothing for other tools', function () {
    assert.equal(clangConfig('dasm', 'c64', DIRS), undefined);
  });
});

describe('extractHeaders', function () {
  it('writes patched package and lib headers', function () {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cheaders-'));
    try {
      const files = extractHeaders(WORKER, 'cc65', 'c64', out);
      assert.ok(files.some((f) => f.endsWith(path.join('share', 'cc65', 'include', 'c64.h'))));
      const c64 = fs.readFileSync(path.join(out, 'share', 'cc65', 'include', 'c64.h'), 'latin1');
      assert.ok(!/extern void \w+\[\]/.test(c64));
      const sdcc = extractHeaders(WORKER, 'sdcc', 'c64', out);
      assert.ok(sdcc.some((f) => f.endsWith(path.join('share', 'sdcc', 'include', 'stdlib.h'))));
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});
