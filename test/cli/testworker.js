var assert = require('assert');
var fs = require('fs');
// Match the browser worker's module-loading environment.
require('../../gen/worker/wasmutils.js');
require('./workertestutils.js');

async function request(data) {
  return new Promise((resolve, reject) => {
    global.postMessage = resolve;
    Promise.resolve(global.onmessage({ data })).catch(reject);
  });
}

async function build(tool, path, code) {
  await global.onmessage({ data: { reset: true } });
  return request({ tool, path, code, platform: 'c64', mainfile: true });
}

describe('C64 worker', function () {
  this.timeout(180000);

  before(async function () {
    for (const tool of ['cc65', 'ca65', 'sdcc'])
      await global.onmessage({ data: { preload: tool, platform: 'c64' } });
  });

  it('lists and reads C64 toolchain headers', async function () {
    const root = '/share/cc65/include';
    const base = { preload_fs: 'wasi:cc65-fs-c64.zip', updates: [], buildsteps: [] };
    const list = await request({ ...base, listshared: root, qid: 123 });
    assert.ok(list.output.includes('share/cc65/include/c64.h'));
    assert.equal(list.qid, 123);
    const file = await request({ ...base, readshared: root + '/c64.h', qid: 124 });
    assert.ok(file.output instanceof Uint8Array && file.output.length > 100);
    assert.equal(file.qid, 124);
    const missing = await request({ ...base, readshared: root + '/no-such-header.h', qid: 125 });
    assert.strictEqual(missing.output, null);
  });

  it('rejects a library file not exposed by the platform', async function () {
    const msg = await request({ platform: 'c64', readlib: 'missing.h', updates: [], buildsteps: [], qid: 126 });
    assert.strictEqual(msg.output, null);
    assert.equal(msg.qid, 126);
  });

  it('compiles C with cc65 and returns listings and symbols', async function () {
    const result = await build('cc65', 'main.c', 'int main(void) { return 7; }\n');
    assert.ok(!result.errors || !result.errors.length, JSON.stringify(result.errors));
    assert.ok(result.output instanceof Uint8Array && result.output.length > 2);
    assert.deepStrictEqual(Array.from(result.output.slice(0, 2)), [1, 8]);
    assert.ok(result.symbolmap._main > 0);
    assert.ok(Object.keys(result.listings).length > 0);
  });

  it('reports compilation errors and their source file', async function () {
    const result = await build('cc65', 'bad.c', 'int main(void) { return missing_symbol; }\n');
    assert.ok(result.errors && result.errors.length);
    assert.ok(result.errors.some(e => e.path === 'bad.c' && e.line > 0));
  });

  it('reports warnings separately from errors', async function () {
    const result = await build('cc65', 'warn.c', 'int main(void) { const const int x=7; return x; }\n');
    assert.ok(!result.errors || !result.errors.length, JSON.stringify(result.errors));
    assert.ok(result.output.length > 0);
    assert.ok(result.warnings && result.warnings.some(w => w.severity === 'warning'));
  });

  it('compiles the SDCC C64 preset as a PRG', async function () {
    const result = await build('sdcc', 'hello-sdcc.c', fs.readFileSync('examples/hello-sdcc/hello-sdcc.c', 'utf8'));
    assert.ok(!result.errors || !result.errors.length, JSON.stringify(result.errors));
    assert.deepStrictEqual(Array.from(result.output.slice(0, 12)),
      [1, 8, 0x0b, 8, 10, 0, 0x9e, 0x32, 0x30, 0x36, 0x31, 0]);
  });

  it('compiles Oscar64 with debug information', async function () {
    const result = await build('oscar64', 'main.cpp', 'int main(void) { return 3; }\n');
    assert.ok(!result.errors || !result.errors.length, JSON.stringify(result.errors));
    assert.ok(result.output.length > 0);
    assert.ok(result.symbolmap && result.symbolmap.main > 0);
    assert.ok(Object.keys(result.listings).length > 0);
  });

  it('reports an unchanged build instead of rebuilding it', async function () {
    await global.onmessage({ data: { reset: true } });
    const msg = { tool: 'cc65', path: 'same.c', code: 'int main(void) { return 0; }\n', platform: 'c64', mainfile: true };
    const first = await request(msg);
    assert.ok(first.output && first.output.length);
    const second = await request(msg);
    assert.ok(second.unchanged);
  });
});
