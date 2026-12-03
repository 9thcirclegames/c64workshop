import assert from 'assert';
import { describe, it } from 'mocha';
import { buildPipelineArtifacts } from '../../src/common/pipeline/artifacts';
import { parseWorkspaceConfig } from '../../src/common/pipeline/workspaceconfig';
import { ArtifactsView } from '../../src/ide/views/artifactsview';

const { JSDOM } = require('jsdom');

describe('ArtifactsView dock below C64 screen', function () {
  it('shows empty state before first build and collapses cleanly', function () {
    const dom = new JSDOM('<!doctype html><body><div class="emulator"><div id="dock" class="emulator-artifacts-dock"></div></div></body>');
    const prevDoc = global.document;
    global.document = dom.window.document;
    try {
      const emulator: HTMLElement = dom.window.document.querySelector('.emulator');
      const host: HTMLElement = dom.window.document.getElementById('dock');
      const view = new ArtifactsView({
        getArtifacts: () => null,
        hasWorkspaceConfig: () => false,
      });
      view.createDiv(host);
      assert.ok(host.textContent?.includes('Nessun artefatto disponibile'));
      assert.ok(host.textContent?.includes('+ c64workspace.json'));
      assert.strictEqual(host.classList.contains('is-collapsed'), false);
      assert.strictEqual(emulator.classList.contains('is-dock-collapsed'), false);

      const toggle = host.querySelector<HTMLButtonElement>('.artifacts-dock-toggle')!;
      assert.strictEqual(toggle.getAttribute('aria-expanded'), 'true');
      toggle.click();
      assert.strictEqual(host.querySelector('.artifacts-dock-toggle')!.getAttribute('aria-expanded'), 'false');
      assert.strictEqual(host.querySelector('.artifacts-dock-body'), null);
      assert.strictEqual(host.classList.contains('is-collapsed'), true);
      assert.strictEqual(emulator.classList.contains('is-dock-collapsed'), true);
    } finally {
      global.document = prevDoc;
      dom.window.close();
    }
  });

  it('renders PRG metadata, D64 BAM usage, expandable 1541 directory, and file open callback', function () {
    const dom = new JSDOM('<!doctype html><body><div id="dock"></div></body>');
    const prevDoc = global.document;
    global.document = dom.window.document;
    try {
      const prg = new Uint8Array([
        0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0x60,
      ]);
      const artifacts = buildPipelineArtifacts({
        basename: 'climber',
        mainPath: 'climber.tass',
        assembler: '64tass',
        rawOutput: prg,
        symbolmap: { start: 0x080d },
        crunch: {
          tool: 'exomizer',
          mode: 'sfx',
          originalSize: 2048,
          crunchedSize: 912,
          savedBytes: 1136,
          ratio: 0.445,
          startAddress: 0x080d,
          loadAddress: 0x0801,
          summary: 'Exomizer sfx $080D: 2048 B -> 912 B (-55%)',
        },
        diskConfig: {
          enabled: true,
          name: 'CLIMBER DISK',
          id: '9C',
          prgName: 'CLIMBER',
          tracks: 35,
          files: [],
        },
      });

      const openedFiles: string[] = [];
      const downloadedFiles: string[] = [];
      const verifiedDisks: string[] = [];
      let wsConfigClicks = 0;
      const host: HTMLElement = dom.window.document.getElementById('dock');
      const view = new ArtifactsView({
        getArtifacts: () => artifacts,
        hasWorkspaceConfig: () => true,
        onOpenWorkspaceConfig: () => { wsConfigClicks++; },
        onOpenGeneratedFile: (path) => openedFiles.push(path),
        onDownloadEntry: (entry) => downloadedFiles.push(entry.filename),
        onVerifyD64WithC1541: (entry) => { verifiedDisks.push(entry.filename); },
      });
      view.createDiv(host);

      // Header pills show count, assembler, and D64 free blocks
      assert.ok(host.textContent?.includes('64tass'));
      assert.ok(host.textContent?.includes('D64 · 663 free'));
      assert.ok(host.textContent?.includes('Exomizer sfx $080D: 2048 B -> 912 B (-55%)'));

      // PRG card shows load range + BASIC SYS
      const prgCard = host.querySelector<HTMLElement>('.artifact-card[data-format="prg"]')!;
      assert.ok(prgCard);
      assert.ok(prgCard.textContent?.includes('build/climber.prg'));
      assert.ok(prgCard.textContent?.includes('BASIC SYS 2061'));

      // Clicking file link invokes onOpenGeneratedFile with build/ path
      prgCard.querySelector<HTMLButtonElement>('.artifact-file-link')!.click();
      assert.deepStrictEqual(openedFiles, ['build/climber.prg']);

      // D64 card shows structured BAM row and expands 1541 directory on click
      const d64Card = host.querySelector<HTMLElement>('.artifact-card[data-format="d64"]')!;
      assert.ok(d64Card);
      assert.ok(d64Card.textContent?.includes('BAM 35T · ID 9C 2A · 1 usati / 663 liberi'));
      assert.strictEqual(d64Card.querySelector('.artifact-preview'), null);

      const inspectBtn = Array.from(d64Card.querySelectorAll('button')).find(b => b.textContent?.includes('BAM & Dir'))!;
      assert.ok(inspectBtn);
      const bodyBefore = host.querySelector<HTMLElement>('.artifacts-dock-body')!;
      bodyBefore.scrollTop = 128;
      inspectBtn.click();

      const bodyAfter = host.querySelector<HTMLElement>('.artifacts-dock-body')!;
      assert.strictEqual(bodyAfter.scrollTop, 128, 'internal dock scroll position must persist across re-renders');

      const expandedD64Card = host.querySelector<HTMLElement>('.artifact-card[data-format="d64"]')!;
      const preview = expandedD64Card.querySelector('.artifact-preview');
      assert.ok(preview);
      assert.ok(preview!.textContent?.includes('0 "CLIMBER DISK    " 9C 2A'));
      assert.ok(preview!.textContent?.includes('"CLIMBER"'));
      assert.ok(preview!.textContent?.includes('663 BLOCKS FREE.'));

      // Download buttons exist for every artifact + ZIP, and dispatch download
      assert.strictEqual(host.querySelectorAll('.artifact-download-btn').length, 4);
      expandedD64Card.querySelector<HTMLButtonElement>('.artifact-download-btn')!.click();
      assert.deepStrictEqual(downloadedFiles, ['climber.d64']);
      assert.ok(host.querySelector('.artifacts-zip-btn'));

      // Explicit c1541 verification button exists only on .d64 card and keeps accessible label aligned
      assert.strictEqual(host.querySelectorAll('.artifact-c1541-btn').length, 1);
      const c1541Btn = expandedD64Card.querySelector<HTMLButtonElement>('.artifact-c1541-btn')!;
      assert.ok(c1541Btn.getAttribute('aria-label')?.startsWith(c1541Btn.textContent || ''));
      c1541Btn.click();
      assert.deepStrictEqual(verifiedDisks, ['climber.d64']);

      // Workspace config button triggers callback
      const wsBtn = Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'c64workspace.json')!;
      wsBtn.click();
      assert.strictEqual(wsConfigClicks, 1);
    } finally {
      global.document = prevDoc;
      dom.window.close();
    }
  });

  it('accounts BAM blocks consistently on 40-track D64 images and rejects path separators in output.basename', function () {
    assert.throws(
      () => parseWorkspaceConfig({ output: { basename: '../outside' } }),
      /invalid output\.basename/
    );
    const dom = new JSDOM('<!doctype html><body><div id="dock"></div></body>');
    const prevDoc = global.document;
    global.document = dom.window.document;
    try {
      const prg = new Uint8Array([0x01, 0x08, 0x60]);
      const artifacts = buildPipelineArtifacts({
        basename: '../climber',
        mainPath: 'climber.tass',
        assembler: '64tass',
        rawOutput: prg,
        diskConfig: { enabled: true, name: 'DISK40', id: '40', tracks: 40, files: [] },
      });
      assert.strictEqual(artifacts.basename, 'climber');
      const host: HTMLElement = dom.window.document.getElementById('dock');
      const view = new ArtifactsView({ getArtifacts: () => artifacts });
      view.createDiv(host);
      assert.ok(host.textContent?.includes('BAM 40T · ID 40 2A · 1 usati / 663 liberi'));
    } finally {
      global.document = prevDoc;
      dom.window.close();
    }
  });
});
