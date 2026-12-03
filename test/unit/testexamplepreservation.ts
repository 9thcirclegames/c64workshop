import assert from 'assert';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { describe, it } from 'mocha';
import { buildAllPresets, buildPreset, listPresets } from '../../src/tools/buildpresets';
import { buildSourceFileMessage } from '../../src/tools/testlib';
import { PLATFORMS } from '../../src/common/emu';

const restoredSlugs = new Set(['eliza', 'joystick-game', 'mandelbrot', 'scrolling-map', 'border-sprites-legacy',
  'sprite-multiplexing-legacy', 'sid-tune', 'bad-space-robots', 'dasm-grammar']);

// SHA-256 of the corresponding tracked presets/c64 files before migration.
// These hashes also check that binary assets remain byte-for-byte intact.
const originals: { [file: string]: string } = {
  'bad-space-robots/badspacerobots-c64.multi.bin': '19fc5e968490799cee19c96fd634b12b005d16b27dcb5a077d4350a36808b48b',
  'bad-space-robots/basicheader.dasm': 'f0ceb094bba371655c41e34b0ce84f0f9e42b752a22d12f0b25e64f20c429da1',
  'eliza/eliza.c': '3e0432571c61d885872629d534d1e9ae27c932bbef5f3e48d0e1f1a452474b78',
  'joystick-game/joygame.c': '676877ff1c6930232cd173bdadd942d3a902eef6936ef7624bec4e6fcedf4f8f',
  'dasm-grammar/kitchensink.dasm': '0825bac925687eef13f744fcfe97bc7acd12c7e964d7dd6dc967c8ebb240d5d8',
  'dasm-grammar/kitchensink/kitchensink.bin': '1399bcdf84811d7a264d1b3498a99800d0d7b47144de0270db85db996315b75b',
  'dasm-grammar/kitchensink2.dasm': '7a4d2e877efda675f8f2db17cf451bd55326f4ff6f8e1a14ef78cea3fa5318c6',
  'fullscroll-game/level2.s': 'a702b924872e934a07a71037183446cc5c1e1c0375194266623cf0e9ba7e5827',
  'mandelbrot/mandel.c': '421d60517954ab3cee6f2576e4ec78ab612a5f55a438ba957e21c953fcaf61f7',
  'scrolling-map/scrollingmap1.c': '335252d0f2bd5fd26cd4b5b26db55861f1ec488db8792d8a66caa77c4d0631de',
  'sid-tune/sidtune.dasm': '41d24c5cda34a8fc0a43e4b6d3378b8077b386e9bf35a27f97cb3812c8e32f08',
  'border-sprites-legacy/spritesinborder.c': '7628bf25ff1b55eb298c042edb628f1d97020d703cf6ac19c564ab6673257998',
  'sprite-multiplexing-legacy/testmultispritelib.c': 'edeb8a4180b1cf6f49303dfab95527fd978b0be71158f91dde7cf97f79a80024',
  'bad-space-robots/viewer-badspacerobots-c64.multi.asm': 'abf760154d1f20733d890685fa5a6e424460218ad17596db12b528810950a7e1',
};

describe('preserved original C64 example files', function () {
  it('retains the original source and binary bytes in their workspaces', function () {
    for (const [file, hash] of Object.entries(originals)) {
      const full = path.join('examples', file);
      assert.ok(fs.existsSync(full), `missing ${full}`);
      assert.strictEqual(createHash('sha256').update(fs.readFileSync(full)).digest('hex'), hash, full);
    }
  });

  it('passes the bitmap viewer its original binary and assembly header', async function () {
    const msg = await buildSourceFileMessage(null, 'c64', 'examples/bad-space-robots/viewer-badspacerobots-c64.multi.asm');
    const binary = msg.updates.find(u => u.path === 'badspacerobots-c64.multi.bin');
    assert.ok(binary && binary.data instanceof Uint8Array);
    assert.strictEqual(binary.data.length, 10002);
    assert.ok(msg.updates.some(u => u.path === 'basicheader.dasm'));
  });

  it('advertises restored workspace entry points with matching metadata', async function () {
    await listPresets(undefined, 'c64');
    const presets = new PLATFORMS.c64(null).getPresets();
    let category = '';
    const seen = new Set<string>();
    for (const preset of presets) {
      category = preset.category || category;
      const [slug, ...parts] = preset.id.split('/');
      if (!restoredSlugs.has(slug)) continue;
      const config = JSON.parse(fs.readFileSync(path.join('examples', slug, 'c64workspace.json'), 'utf8'));
      assert.strictEqual(config.main, parts.join('/'), slug);
      assert.strictEqual(config.name, preset.name, slug);
      assert.strictEqual(config.category, category, slug);
      assert.ok(fs.existsSync(path.join('examples', slug, config.main)), slug);
      seen.add(slug);
    }
    assert.deepStrictEqual(seen, restoredSlugs);
  });

  it('links the original CharPad level data into the scrolling-map build', async function () {
    const msg = await buildSourceFileMessage(null, 'c64', 'examples/scrolling-map/scrollingmap1.c');
    assert.ok(msg.buildsteps.some(step => step.path === 'level2.s'));
  });

  it('assembles and starts the original DASM grammar fixture', async function () {
    this.timeout(120000);
    const result = await buildPreset('dasm-grammar/kitchensink.dasm', 'c64', 'dasm', { strict: true, run: true, frames: 180 });
    assert.ok(result.ok, (result.errors || []).join('\n'));
    assert.ok(result.size > 2, `no executable output for the grammar fixture: ${result.size}`);
    assert.ok(result.run?.ok, `fixture failed to start: ${result.run?.error}`);
  });

  it('starts the restored workspace programs in the C64 emulator', async function () {
    this.timeout(300000);
    const entries = (await listPresets(undefined, 'c64')).filter(e => restoredSlugs.has(e.preset.split('/')[0]));
    assert.strictEqual(entries.length, restoredSlugs.size);
    const results = await buildAllPresets({ presets: entries, strict: true, run: true, frames: 180 });
    const failures = results.filter(r => !r.ok || !r.run?.ok || r.run.verdict === 'blank' || r.run.verdict === 'solid')
      .map(r => `${r.preset}: ${r.errors?.join('; ') || r.run?.verdict} ${r.run?.error || ''}`);
    assert.deepStrictEqual(failures, []);
  });
});
