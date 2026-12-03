import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { copyTemplate, findTemplate, readPresetIndex } from '../../src/tools/presets';
import { UNSUPPORTED_PLATFORMS } from '../../src/tools/exclusions';
import { getRootBasePlatform } from '../../src/common/util';
import { findRootDir } from '../src/projectinfo';

// out/presets.json is written by scripts/presetindex.ts during the build.
// The export-ROM feature reads each platform's romext from it.
describe('preset index', function () {
  var index = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'presets.json'), 'utf-8'));

  function romext(id: string): string | undefined {
    return index.platforms.find((p: any) => p.id === id)?.romext;
  }

  it('records the ROM extension for platforms that define one', function () {
    assert.equal(romext('c64'), '.bin');
    assert.equal(romext('c64.wasm'), '.bin');
  });

  it('offers C64 platforms and their templates', function () {
    for (var id of ['c64', 'c64.wasm', 'c64.mame']) {
      var p = index.platforms.find((p: any) => p.id === id);
      assert.ok(p, `${id} missing from the preset index`);
      assert.ok(p.templates.length > 0, `${id} has no templates`);
    }
  });
});

describe('copying a preset', function () {
  var tmp: string;
  var index = readPresetIndex(path.join(__dirname, '..', 'presets.json'));
  var presets = path.join(findRootDir(__dirname), 'examples');

  beforeEach(function () { tmp = fs.mkdtempSync(path.join(os.tmpdir(), '8bws-new-')); });
  afterEach(function () { fs.rmSync(tmp, { recursive: true, force: true }); });

  it('finds a preset with or without its extension, and says when that is ambiguous', function () {
    assert.equal(findTemplate(index, 'c64/hello-64tass/hello.tass').template.id, 'hello-64tass/hello.tass');
    assert.equal(findTemplate(index, 'C64/HELLO.TASS').template.id, 'hello-64tass/hello.tass');
    var hello = index.platforms.find((p) => p.id === 'c64')!.templates
      .map((t) => t.id).filter((id) => path.posix.basename(id).replace(/\.[^./]+$/, '').toLowerCase() === 'hello');
    assert.ok(hello.length > 1, 'c64/hello should be ambiguous');
    assert.throws(() => findTemplate(index, 'c64/hello'), (err: Error) =>
      err.message === `'c64/hello' matches ${hello.length} presets (${hello.join(', ')}); give the extension.`);
    assert.throws(() => findTemplate(index, 'c64/nope'), /No preset 'nope'/);
    assert.throws(() => findTemplate(index, 'nope/hello.c'), /No platform/);
    assert.throws(() => findTemplate(index, 'hello.c'), /<platform>\/<file>/);
  });

  it('leaves out platforms the packaged CLI cannot run', function () {
    for (var p of index.platforms) assert.ok(!UNSUPPORTED_PLATFORMS.includes(getRootBasePlatform(p.id)), `${p.id} offered`);
    assert.ok(readPresetIndex(path.join(__dirname, '..', 'presets.json'), () => false).platforms.every(p => p.templates.length === 0));
  });

  it('copies a workspace example and its files relative to the project root', function () {
    var { platform, template } = findTemplate(index, 'c64/hello-64tass/hello.tass');
    var files = copyTemplate(presets, platform, template, path.join(tmp, 'a'));
    assert.deepEqual(files, ['hello.tass', 'basicheader.tass', 'c64workspace.json']);
    for (var f of files) assert.ok(fs.existsSync(path.join(tmp, 'a', f)), f);
  });

  it('copies shared library files only when requested', function () {
    var root = path.join(tmp, 'source');
    fs.mkdirSync(path.join(root, 'demo'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demo', 'main.c'), 'main');
    fs.writeFileSync(path.join(root, 'demo', 'util.h'), 'local');
    fs.writeFileSync(path.join(root, 'demo', 'lib.h'), 'shared');
    var platform = index.platforms.find(p => p.id === 'c64')!;
    var template = { id: 'demo/main.c', name: 'Demo', category: 'Tests', tool: 'cc65', saveAs: 'main.c',
      files: ['demo/util.h'], shared: ['demo/lib.h'] };
    assert.deepEqual(copyTemplate(root, platform, template, path.join(tmp, 'a')), ['main.c', 'util.h']);
    assert.deepEqual(copyTemplate(root, platform, template, path.join(tmp, 'b'), { libraries: true }), ['main.c', 'util.h', 'lib.h']);
  });

  it('saves a blank program as main.<ext>', function () {
    var { platform, template } = findTemplate(index, 'c64/skeleton.64tass');
    assert.deepEqual(copyTemplate(presets, platform, template, tmp), ['main.tass']);
  });

  it('refuses to overwrite without force, and changes nothing', function () {
    var { platform, template } = findTemplate(index, 'c64/hello-64tass/hello.tass');
    fs.writeFileSync(path.join(tmp, 'hello.tass'), 'mine');
    assert.throws(() => copyTemplate(presets, platform, template, tmp, { libraries: true }), /already in/);
    assert.equal(fs.readFileSync(path.join(tmp, 'hello.tass'), 'utf-8'), 'mine');
    assert.deepEqual(fs.readdirSync(tmp), ['hello.tass']);
    copyTemplate(presets, platform, template, tmp, { force: true });
    assert.notEqual(fs.readFileSync(path.join(tmp, 'hello.tass'), 'utf-8'), 'mine');
  });
});
