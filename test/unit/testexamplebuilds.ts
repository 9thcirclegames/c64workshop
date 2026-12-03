import assert from 'assert';
import { describe, it } from 'mocha';
import { buildAllPresets, listPresets } from '../../src/tools/buildpresets';

describe('built-in workspace builds', function () {
  this.timeout(300000);

  it('builds every advertised example and blank template', async function () {
    const errors: string[] = [];
    const entries = await listPresets(undefined, 'c64', undefined, e => errors.push(e));
    assert.deepStrictEqual(errors, []);
    assert.ok(entries.length >= 42, `only ${entries.length} examples and templates`);
    const results = await buildAllPresets({ presets: entries, strict: true });
    const failures = results.filter(r => !r.ok).map(r => `${r.preset} [${r.tool}]: ${(r.errors || []).join('; ')}`);
    assert.deepStrictEqual(failures, []);
  });
});
