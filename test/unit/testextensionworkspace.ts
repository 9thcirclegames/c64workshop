import assert from 'assert';
import { describe, it } from 'mocha';
import { Builder, ProjectFileProvider } from '../../extension/src/buildcore';

describe('extension workspace builds', function () {
  this.timeout(60000);
  const builder = new Builder(process.cwd());

  function request(config: string | null, source: string) {
    const files: { [key: string]: string } = { 'main.dasm': source };
    if (config != null) files['c64workspace.json'] = config;
    const read = async (name: string) => name in files ? new TextEncoder().encode(files[name]) : null;
    return { platform: 'c64', mainPath: 'main.dasm', mainText: source,
      files: new ProjectFileProvider(read, process.cwd(), 'c64') };
  }

  it('uses the manifest tool and defines, including for a differently named source', async function () {
    const config = JSON.stringify({ main: 'main.dasm', assembler: '64tass', defines: ['BORDER_COLOR=7'], flags: [] });
    const result = await builder.build(request(config, '* = $0801\n lda #BORDER_COLOR\n rts\n'));
    assert.ok(result.success, JSON.stringify(result.diagnostics));
    assert.strictEqual(result.tool, '64tass');
    assert.ok(result.paths.includes('c64workspace.json'));
    assert.deepStrictEqual(Array.from(result.output.slice(0, 5)), [1, 8, 0xa9, 7, 0x60]);
  });

  it('passes manifest flags to the tool and reports malformed manifests', async function () {
    const source = '* = $0801\n rts\n';
    const flags = JSON.stringify({ assembler: '64tass', flags: ['--no-such-workspace-flag'] });
    const badFlag = await builder.build(request(flags, source));
    assert.strictEqual(badFlag.success, false);
    const badJson = await builder.build(request('{', source));
    assert.strictEqual(badJson.success, false);
    assert.strictEqual(badJson.diagnostics[0].path, 'c64workspace.json');
  });

  it('retains filename-based tool selection without a manifest', async function () {
    const result = await builder.build(request(null, ' processor 6502\n org $0801\n rts\n'));
    assert.strictEqual(result.tool, 'dasm');
    assert.ok(result.success, JSON.stringify(result.diagnostics));
  });

  it('includes files specified only in disk metadata', async function () {
    const source = '* = $0801\n rts\n';
    const files: Record<string, string> = {
      'c64workspace.json': JSON.stringify({ assembler: '64tass', disk: { enabled: true, files: ['assets/data.bin'] } }),
      'assets/data.bin': 'disk data',
    };
    const provider = new ProjectFileProvider(async name => name in files ? new TextEncoder().encode(files[name]) : null,
      process.cwd(), 'c64');
    const result = await builder.build({ platform: 'c64', mainPath: 'main.tass', mainText: source, files: provider });
    assert.ok(result.success, JSON.stringify(result.diagnostics));
    assert.ok(result.paths.includes('assets/data.bin'));
  });

  it('accepts a source assembler directive even if the manifest names a remote tool', async function () {
    const config = JSON.stringify({ assembler: 'remote:llvm-mos' });
    const result = await builder.build(request(config, ';#assembler 64tass\n* = $0801\n rts\n'));
    assert.ok(result.success, JSON.stringify(result.diagnostics));
    assert.strictEqual(result.tool, '64tass');
  });
});
