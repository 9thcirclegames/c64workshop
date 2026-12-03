import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'mocha';
import { ServerBuildEnv } from '../../src/worker/server/buildenv';
import { isErrorResult, isOutputResult } from '../../src/common/workertypes';

describe('server build execution', function () {
  it('passes filenames as literal arguments and returns sanitized stdio', async function () {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c64-server-test-'));
    try {
      fs.mkdirSync(path.join(root, 'bin'));
      fs.symlinkSync(process.execPath, path.join(root, 'bin', 'node'));
      const code = "require('fs').writeFileSync(process.argv[1], process.argv[2]); console.log('built'); console.error('warning');";
      const tool = {
        name: 'test', version: '', extensions: ['.c'], archs: ['6502'], platforms: ['c64'],
        platform_configs: {
          default: { binpath: 'bin', command: 'node', args: ['-e', code, '$OUTFILE', '$INFILES'] },
          c64: {},
        },
        processErrors: async () => ({ errors: [] }),
        processOutput: async (_step, outfile) => ({ output: await fs.promises.readFile(outfile, 'utf8') }),
      };
      const env = new ServerBuildEnv(root, 'test', tool);
      const filename = 'file;printf INJECTED.c';
      const result = await env.compileAndLink({ tool: 'test', platform: 'c64', files: [filename] }, [{ path: filename, data: 'test' }]);
      assert.ok(isOutputResult(result));
      assert.strictEqual(result.output, path.join(env.sessionDir, filename));
      assert.strictEqual(result.stdio[0].stdout, 'built');
      assert.strictEqual(result.stdio[0].stderr, 'warning');
      assert.ok(!result.stdio[0].command.includes(root));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('rejects unsafe input paths and reports an unavailable executable', async function () {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c64-server-test-'));
    try {
      const tool = {
        name: 'test', version: '', extensions: ['.c'], archs: ['6502'], platforms: ['c64'],
        platform_configs: { default: { binpath: 'missing', command: 'compiler', args: ['$INFILES'] }, c64: {} },
        processErrors: async () => ({ errors: [] }),
        processOutput: async () => ({ output: '' }),
      };
      const env = new ServerBuildEnv(root, 'test', tool);
      await assert.rejects(() => env.addFileUpdate({ path: '../escape', data: '' }), /Invalid file path/);
      await assert.rejects(() => env.addFileUpdate({ path: 'file\nother.c', data: '' }), /Invalid file path/);
      const result = await env.compileAndLink({ tool: 'test', platform: 'c64', files: ['test.c'] }, []);
      assert.ok(isErrorResult(result));
      assert.ok(result.errors.length);
      assert.ok(!result.errors[0].msg.includes(root));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('captures and parses debug output without shell redirection', async function () {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c64-server-test-'));
    try {
      fs.mkdirSync(path.join(root, 'bin'));
      fs.symlinkSync(process.execPath, path.join(root, 'bin', 'node'));
      const tool = {
        name: 'test', version: '', extensions: ['.c'], archs: ['6502'], platforms: ['c64'],
        platform_configs: {
          default: { binpath: 'bin', command: 'node', args: [] },
          debug: { args: ['-e', "console.log('00000801 g F .text start')"] },
        },
        processErrors: async () => ({ errors: [] }),
        processOutput: async () => ({ output: '' }),
      };
      const env = new ServerBuildEnv(root, 'test', tool);
      const result = await env.build({ tool: 'test', platform: 'c64', files: [] }, 'debug');
      assert.ok(isOutputResult(result));
      assert.strictEqual(result.symbolmap.start, 0x0801);
      assert.strictEqual(result.stdio[0].stdout, '00000801 g F .text start');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
