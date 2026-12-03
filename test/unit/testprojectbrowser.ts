import assert from 'assert';
import { describe, it } from 'mocha';
import { createProjectBrowser } from '../../src/ide/projectbrowser';
import { addArchiveFiles, archivePath, uniqueArchivePath } from '../../src/ide/projectfiles';
import { viewTip } from '../../src/ide/viewtips';
import { CodeProject } from '../../src/ide/project';
import JSZip from 'jszip';
import { disassemblyLineTip, memoryRangeTip, probeLogTip, symbolActivityTip } from '../../src/ide/contexttips';
import { setVirtualLineTitle } from '../../src/common/vtextscroller';

const { JSDOM } = require('jsdom');

describe('Project and workspace navigation', function () {
  it('loads empty text files from the filesystem and from the project cache', async function () {
    let reads = 0;
    const filesystem = {
      async getFileData(_path: string) { reads++; return ''; },
      async setFileData(_path: string, _data: any) {},
      onFileSystemUpdate(_callback: any) {},
    };
    const project = new CodeProject({}, 'c64', {}, filesystem);
    assert.strictEqual((await project.loadFiles(['empty.h']))[0].data, '');
    assert.strictEqual((await project.loadFiles(['empty.h']))[0].data, '');
    assert.strictEqual(reads, 1);
  });

  it('only updates the project after an imported file is saved', async function () {
    let fail = true;
    let writes = 0;
    const filesystem = {
      async getFileData(_path: string) { return null; },
      async setFileData(_path: string, _data: any) {
        writes++;
        if (fail) throw new Error('storage unavailable');
      },
      onFileSystemUpdate(_callback: any) {},
    };
    const project = new CodeProject({}, 'c64', {}, filesystem);
    project.filedata['file.c'] = 'old';
    await assert.rejects(project.updateFilePersisted('file.c', 'new'), /storage unavailable/);
    assert.strictEqual(project.getFile('file.c'), 'old');
    fail = false;
    await project.updateFilePersisted('file.c', 'new');
    assert.strictEqual(project.getFile('file.c'), 'new');
    assert.strictEqual(writes, 2);
    await project.updateFilePersisted('file.c', 'new');
    assert.strictEqual(writes, 3, 'an unchanged built-in file must still be copied to the workspace');
  });
  it('filters paths, separates loaded files and opens the requested scope', function () {
    const dom = new JSDOM('<!doctype html>');
    const previous = global.document;
    global.document = dom.window.document;
    try {
      const opened: string[] = [];
      const root = createProjectBrowser([
        { path: 'src/main.c', main: true },
        { path: 'src/empty.h', main: false },
      ], ['src/main.c', 'other/demo.c', 'other/demo.c'], {
        openProjectFile: path => opened.push('file:' + path),
        openWorkspaceFile: path => opened.push('project:' + path),
      });
      assert.match(root.textContent, /Current project \(2\)/);
      assert.match(root.textContent, /Other workspace files \(1\)/);
      const search = root.querySelector('input');
      search.value = 'DEMO';
      search.dispatchEvent(new dom.window.Event('input'));
      assert.match(root.textContent, /Current project \(0\)/);
      assert.match(root.textContent, /other\/demo\.c/);
      root.querySelector<HTMLButtonElement>('.project-browser-file').click();
      assert.deepStrictEqual(opened, ['project:other/demo.c']);
      search.value = 'empty';
      search.dispatchEvent(new dom.window.Event('input'));
      root.querySelector<HTMLButtonElement>('.project-browser-file').click();
      assert.deepStrictEqual(opened, ['project:other/demo.c', 'file:src/empty.h']);
    } finally {
      global.document = previous;
      dom.window.close();
    }
  });

  it('renders imported paths as text rather than markup', function () {
    const dom = new JSDOM('<!doctype html>');
    const previous = global.document;
    global.document = dom.window.document;
    try {
      const root = createProjectBrowser([{ path: '<img src=x>.c', main: true }], [], {
        openProjectFile() {}, openWorkspaceFile() {},
      });
      assert.strictEqual(root.querySelector('img'), null);
      assert.ok(root.textContent.includes('<img src=x>.c'));
    } finally {
      global.document = previous;
      dom.window.close();
    }
  });
});

describe('Project archive paths', function () {
  it('keeps relative directory structure and rejects unsafe paths', function () {
    assert.strictEqual(archivePath('./src/main.c'), 'src/main.c');
    assert.strictEqual(archivePath('assets\\sprite.bin'), 'assets/sprite.bin');
    for (const path of ['../main.c', '/main.c', 'C:\\main.c', 'src/../../main.c', '', 'a\0b'])
      assert.throws(() => archivePath(path));
  });

  it('does not silently overwrite duplicate normalized paths', function () {
    const used = new Set<string>();
    assert.strictEqual(uniqueArchivePath('src/main.c', used), 'src/main.c');
    assert.throws(() => uniqueArchivePath('./src/main.c', used), /duplicate/);
    assert.strictEqual(uniqueArchivePath('other/main.c', used), 'other/main.c');
  });

  it('exports nested and empty project files without flattening them', async function () {
    const zip = new JSZip();
    addArchiveFiles(zip, [
      { path: 'src/main.c', data: 'main' },
      { path: 'other/main.c', data: '' },
      { path: 'assets/sprite.bin', data: new Uint8Array([0, 255]) },
    ]);
    const restored = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
    assert.strictEqual(await restored.file('src/main.c').async('string'), 'main');
    assert.strictEqual(await restored.file('other/main.c').async('string'), '');
    assert.deepStrictEqual(Array.from(await restored.file('assets/sprite.bin').async('uint8array')), [0, 255]);
    assert.strictEqual(restored.file('main.c'), null);
  });
});

describe('Contextual learning hints', function () {
  it('explains each C64 tool and links to the matching guide', function () {
    for (const id of ['#disasm', '#memory', '#memmap', '#memprobe', '#crtprobe', '#probelog',
      '#scanlineio', '#symbols', '#callgraph', '#debugtree', '#breakpoints', '#asseteditor', '#artifacts', '#help']) {
      const tip = viewTip(id);
      assert.ok(tip.summary && tip.topic, id);
      assert.notStrictEqual(tip.title, 'Project file', id);
    }
    assert.strictEqual(viewTip('#memory').topic, 'memory');
    assert.strictEqual(viewTip('src/main.c', 'src/main.c').title, 'Main source');
    assert.strictEqual(viewTip('src/lib.h', 'src/main.c').title, 'Project file');
    assert.strictEqual(viewTip('asset.bin', 'main.c', true).title, 'Binary file');
    assert.strictEqual(viewTip('main.lst').title, 'Build listing');
  });

  it('explains the specific address, instruction and recorded activity', function () {
    assert.strictEqual(memoryRangeTip(0x400, 16), '$0400–$040F: 16 bytes in hexadecimal.');
    assert.strictEqual(memoryRangeTip(0x40f, 1), '$040F–$040F: 1 byte in hexadecimal.');
    assert.strictEqual(memoryRangeTip(0, 0), '');
    assert.match(disassemblyLineTip('080D\tA9 00\tLDA #$00'), /\$080D.*Run To Line/);
    assert.strictEqual(disassemblyLineTip('; source comment'), '');
    assert.strictEqual(probeLogTip(42, 17, 'LDA #$01', ['Write $D020 = $01']),
      'Scanline 42, cycle 17. Instruction: LDA #$01; Write $D020 = $01.');
    assert.strictEqual(symbolActivityTip('score', 3, 1), 'score: 3 recorded reads, 1 recorded write.');
  });

  it('updates and clears a virtual row tooltip even if its text is unchanged', function () {
    const dom = new JSDOM('<div></div>');
    try {
      const row = dom.window.document.querySelector('div');
      setVirtualLineTitle(row, { text: 'row', title: 'Address $0400' });
      assert.strictEqual(row.title, 'Address $0400');
      setVirtualLineTitle(row, { text: 'row', title: 'Address $0410' });
      assert.strictEqual(row.title, 'Address $0410');
      setVirtualLineTitle(row, { text: 'row' });
      assert.strictEqual(row.hasAttribute('title'), false);
    } finally {
      dom.window.close();
    }
  });
});
