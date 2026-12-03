import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { ASSET_DIRS, makePack, packForFile } from '../../src/tools/assetpacks';
import { copyTemplate, findTemplate, readPresetIndex } from '../../src/tools/presets';
import { findRootDir } from '../src/projectinfo';
import { listPackFiles } from '../scripts/assetpack';
import { Builder, ProjectFileProvider } from '../src/buildcore';

describe('workspace example index and assets', function () {
  const index = readPresetIndex(path.join(__dirname, '..', 'presets.json'));
  const root = findRootDir(__dirname);

  it('indexes real C64 workspaces and self-contained blank templates', function () {
    const c64 = index.platforms.find(p => p.id === 'c64');
    assert.ok(c64);
    assert.equal(c64.dir, '');
    assert.ok(c64.templates.length >= 42);
    for (const id of ['skeleton.cc65', 'skeleton.64tass', 'skeleton.sdcc', 'skeleton.wiz'])
      assert.ok(findTemplate(index, `c64/${id}`));
    const template = findTemplate(index, 'c64/lz4-bitmap/testlz4.c').template;
    assert.ok(template.files.includes('lz4-bitmap/c64workspace.json'));
    assert.ok(template.files.includes('lz4-bitmap/image-c64.multi.lz4'));
  });

  it('copies the workspace and its binary dependencies into the project root', function () {
    const { platform, template } = findTemplate(index, 'c64/testlz4');
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), '8bws-workspace-'));
    try {
      const copied = copyTemplate(path.join(root, 'examples'), platform, template, dest);
      assert.equal(copied[0], 'testlz4.c');
      assert.ok(copied.includes('c64workspace.json'));
      assert.deepEqual(fs.readFileSync(path.join(dest, 'image-c64.multi.lz4')),
        fs.readFileSync(path.join(root, 'examples/lz4-bitmap/image-c64.multi.lz4')));
    } finally { fs.rmSync(dest, { recursive: true, force: true }); }
  });

  it('packages the new example tree in the base pack', function () {
    assert.ok(ASSET_DIRS.includes('examples'));
    assert.ok(!ASSET_DIRS.includes('presets'));
    assert.equal(packForFile('examples/lz4-bitmap/image-c64.multi.lz4'), 'base');
  });

  it('includes tracked examples and hidden blank templates in the real pack file list', function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), '8bws-pack-list-'));
    try {
      execFileSync('git', ['init', '-q', dir]);
      fs.mkdirSync(path.join(dir, 'examples', 'demo'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'examples', '.templates'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'examples', 'demo', 'main.c'), 'int main(void) {}');
      fs.writeFileSync(path.join(dir, 'examples', '.templates', 'skeleton.wiz'), '');
      execFileSync('git', ['add', '--', 'examples'], { cwd: dir });
      fs.writeFileSync(path.join(dir, 'examples', 'demo', 'untracked.txt'), 'not shipped');
      const base = listPackFiles(dir).base;
      assert.ok(base.includes('examples/demo/main.c'));
      assert.ok(base.includes('examples/.templates/skeleton.wiz'));
      assert.ok(!base.includes('examples/demo/untracked.txt'));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('builds a manifest-configured example using its tool, defines and flags', async function () {
    this.timeout(60000);
    const source = '* = $0801\n lda #BORDER_COLOR\n rts\n';
    const config = JSON.stringify({ main: 'main.dasm', assembler: '64tass', defines: ['BORDER_COLOR=7'], flags: [] });
    const read = async (name: string) => name === 'c64workspace.json' ? new TextEncoder().encode(config) : null;
    const builder = new Builder(root);
    const result = await builder.build({ platform: 'c64', mainPath: 'main.dasm', mainText: source,
      files: new ProjectFileProvider(read, root, 'c64') });
    assert.ok(result.success, JSON.stringify(result.diagnostics));
    assert.equal(result.tool, '64tass');
    assert.ok(result.paths.includes('c64workspace.json'));
    assert.deepEqual(Array.from(result.output.slice(0, 5)), [1, 8, 0xa9, 7, 0x60]);

    const badConfig = JSON.stringify({ assembler: '64tass', defines: ['BORDER_COLOR=7'], flags: ['--no-such-workspace-flag'] });
    const bad = await builder.build({ platform: 'c64', mainPath: 'main.dasm', mainText: source,
      files: new ProjectFileProvider(async name => name === 'c64workspace.json' ? new TextEncoder().encode(badConfig) : null, root, 'c64') });
    assert.equal(bad.success, false);
    assert.ok(bad.diagnostics.length);
  });

  it('copies a workspace from an unpacked base pack in a fresh CLI cache', async function () {
    this.timeout(60000);
    const { template } = findTemplate(index, 'c64/lz4-bitmap/testlz4.c');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), '8bws-workspace-pack-'));
    try {
      const pkg = path.join(dir, 'pkg');
      const assets = path.join(dir, 'assets');
      const dest = path.join(dir, 'project');
      fs.mkdirSync(pkg);
      fs.mkdirSync(assets);
      const sourceFiles = [template.id, ...template.files, ...template.shared];
      const pack = await makePack(sourceFiles.map(f => ({ path: `examples/${f}`, data: fs.readFileSync(path.join(root, 'examples', f)) })), 1);
      const hash = createHash('sha256').update(pack).digest('hex');
      fs.writeFileSync(path.join(assets, 'base.tar.br'), pack);
      fs.writeFileSync(path.join(pkg, 'assets.json'), JSON.stringify({ ideVersion: '4.0.0', version: 'test',
        packs: { base: { file: 'base.tar.br', size: pack.length, sha256: hash, count: sourceFiles.length } } }));
      fs.copyFileSync(path.join(__dirname, '..', 'presets.json'), path.join(pkg, 'presets.json'));
      fs.copyFileSync(path.join(__dirname, '..', '8bws.js'), path.join(pkg, '8bws.js'));
      const env: NodeJS.ProcessEnv = { ...process.env, HOME: dir, EIGHTBITWORKSHOP_TOOLCHAINS: path.join(dir, 'cache'), EIGHTBITWORKSHOP_ASSETS: assets };
      delete env.EIGHTBITWORKSHOP_ROOT;
      const result = JSON.parse(execFileSync(process.execPath,
        [path.join(pkg, '8bws.js'), 'new', 'c64/lz4-bitmap/testlz4.c', dest, '--json'],
        { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
      assert.equal(result.data.main, 'testlz4.c');
      assert.ok(fs.existsSync(path.join(dest, 'c64workspace.json')));
      assert.deepEqual(fs.readFileSync(path.join(dest, 'image-c64.multi.lz4')),
        fs.readFileSync(path.join(root, 'examples/lz4-bitmap/image-c64.multi.lz4')));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
