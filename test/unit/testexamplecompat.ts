import assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it } from 'mocha';
import { listPresets } from '../../src/tools/buildpresets';
import { copyTemplate, findTemplate, templateFiles } from '../../src/tools/presets';
import { buildSourceFileMessage } from '../../src/tools/testlib';
import type { PlatformInfo, PresetIndex, TemplateInfo } from '../../src/tools/presettypes';

describe('workspace example compatibility', function () {
  it('lists every workspace and honors the requested platform variant', async function () {
    const errors: string[] = [];
    const entries = await listPresets(undefined, 'c64.wasm', undefined, e => errors.push(e));
    assert.deepStrictEqual(errors, []);
    const workspaces = fs.readdirSync('examples', { withFileTypes: true })
      .filter(e => e.isDirectory() && !e.name.startsWith('.') && fs.existsSync(path.join('examples', e.name, 'c64workspace.json')));
    const examples = entries.filter(e => !e.preset.startsWith('.templates/'));
    assert.strictEqual(examples.length, workspaces.length);
    assert.ok(entries.every(e => e.platform === 'c64.wasm'));
    assert.strictEqual(examples.find(e => e.preset === 'hello-sdcc/hello-sdcc.c')?.tool, 'sdcc');
    assert.ok(entries.some(e => e.preset === '.templates/skeleton.cc65'));
  });

  it('builds a worker request with local source dependencies and workspace config', async function () {
    const msg = await buildSourceFileMessage(null, 'c64', 'examples/lz4-bitmap/testlz4.c');
    for (const file of ['testlz4.c', 'c64workspace.json', 'mcbitmap.h', 'mcbitmap.c', 'image-c64.multi.lz4'])
      assert.ok(msg.updates.some(u => u.path === file), file);
    assert.ok(msg.updates.find(u => u.path === 'image-c64.multi.lz4')?.data instanceof Uint8Array);
    assert.strictEqual(msg.buildsteps[0].tool, 'cc65');
  });

  it('copies a workspace without its slug and never silently drops missing files', function () {
    const template: TemplateInfo = {
      id: 'lz4-bitmap/testlz4.c', name: 'LZ4', category: 'Examples', tool: 'cc65', saveAs: 'testlz4.c',
      files: ['lz4-bitmap/c64workspace.json', 'lz4-bitmap/image-c64.multi.lz4'], shared: [],
    };
    const platform: PlatformInfo = { id: 'c64', name: 'C64', family: 'Computers', dir: '', templates: [template] };
    const index: PresetIndex = { version: 1, platforms: [platform], headers: {} };
    assert.strictEqual(findTemplate(index, 'c64/testlz4').template, template);
    assert.deepStrictEqual(templateFiles(template, false), [
      ['lz4-bitmap/testlz4.c', 'testlz4.c'], ['lz4-bitmap/c64workspace.json', 'c64workspace.json'],
      ['lz4-bitmap/image-c64.multi.lz4', 'image-c64.multi.lz4'],
    ]);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'example-compat-'));
    try {
      const dest = path.join(dir, 'project');
      assert.deepStrictEqual(copyTemplate('examples', platform, template, dest), ['testlz4.c', 'c64workspace.json', 'image-c64.multi.lz4']);
      assert.deepStrictEqual(fs.readFileSync(path.join(dest, 'image-c64.multi.lz4')), fs.readFileSync('examples/lz4-bitmap/image-c64.multi.lz4'));
      assert.throws(() => copyTemplate('examples', platform, { ...template, files: ['lz4-bitmap/missing'] }, path.join(dir, 'bad')), /isn't in/);
      assert.ok(!fs.existsSync(path.join(dir, 'bad')));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
