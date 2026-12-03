import assert from "assert";
import { describe, it } from "mocha";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { compileSourceFile, preload } from "../../src/tools/testlib";
import { withStartupObjects } from "../../src/worker/tools/sdcc";

// Startup objects go ahead of the program unless it supplies its own.
describe('sdcc startup objects', function () {
  it('go first', function () {
    assert.deepStrictEqual(withStartupObjects(['sfr.rel', 'crt0.rel'], ['main.rel', 'util.rel']),
      ['sfr.rel', 'crt0.rel', 'main.rel', 'util.rel']);
  });

  it('give way to the project\'s own, by file name', function () {
    assert.deepStrictEqual(withStartupObjects(['sfr.rel', 'crt0.rel'], ['gb/sfr.rel', 'gb/crt0.rel', 'main.rel']),
      ['gb/sfr.rel', 'gb/crt0.rel', 'main.rel']);
    assert.deepStrictEqual(withStartupObjects(['sfr.rel', 'crt0.rel'], ['crt0.rel', 'main.rel']),
      ['sfr.rel', 'crt0.rel', 'main.rel']);
  });

  it('leave other platforms alone', function () {
    assert.deepStrictEqual(withStartupObjects(undefined, ['main.rel']), ['main.rel']);
    assert.deepStrictEqual(withStartupObjects([], ['main.rel']), ['main.rel']);
  });
});

describe('C64 SDCC build', function () {
  this.timeout(60000);
  let tmpdir: string;
  before(async function () {
    tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), "sdcclink-"));
    await preload('sdcc', 'c64');
  });
  after(function () { fs.rmSync(tmpdir, { recursive: true, force: true }); });

  function build(name: string, code: string) {
    const p = path.join(tmpdir, name);
    fs.writeFileSync(p, code);
    return compileSourceFile('sdcc', 'c64', p);
  }

  it('links a C64 program with its startup and headers', async function () {
    const result = await build('plain.c', '#include <stdint.h>\nvoid main(void) { *(volatile uint8_t *)0xd020 = 6; }\n');
    assert.deepStrictEqual(result.errors || [], []);
    assert.ok(result.output.length > 2);
    assert.deepStrictEqual(Array.from(result.output.slice(0, 2)), [1, 8]);
  });
});
