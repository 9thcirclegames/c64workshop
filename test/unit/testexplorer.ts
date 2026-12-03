import assert from 'assert';
import { describe, it } from 'mocha';
import { createProjectExplorer, syncExplorerActiveItem } from '../../src/ide/explorer';
import { TAB_LAYOUT_MAX_WIDTH } from '../../src/ide/layout';
import { CodeProject } from '../../src/ide/project';
import { buildPipelineArtifacts } from '../../src/common/pipeline/artifacts';

const { JSDOM } = require('jsdom');

describe('ProjectExplorer tree and build/ output separation', function () {
  it('renders hierarchical source folders, main badge, build/ output folder and header section', function () {
    const dom = new JSDOM('<!doctype html>');
    const previous = global.document;
    global.document = dom.window.document;
    try {
      const selected: string[] = [];
      const collapsed = new Set<string>();
      const root = createProjectExplorer({
        entries: [
          { id: 'main.tass', path: 'main.tass', kind: 'source', main: true },
          { id: 'gfx/sprites.bin', path: 'gfx/sprites.bin', kind: 'binary' },
          { id: 'build/main.prg', path: 'build/main.prg', kind: 'generated', badge: '.prg' },
          { id: 'build/main.d64', path: 'build/main.d64', kind: 'generated', badge: '.d64' },
          { id: '#headerview/c64.h', path: 'c64.h', kind: 'header' },
        ],
        activeId: 'main.tass',
        collapsedFolders: collapsed,
        onSelect: (id) => selected.push(id),
      });

      const buildFolder = root.querySelector<HTMLButtonElement>('button[data-folder-path="build"]');
      assert.ok(buildFolder, 'build/ folder must appear in Explorer');
      assert.ok(buildFolder.classList.contains('is-generated-folder'));
      assert.strictEqual(buildFolder.querySelector('.explorer-badge-output')?.textContent, '2');

      const gfxFolder = root.querySelector<HTMLButtonElement>('button[data-folder-path="gfx"]');
      assert.ok(gfxFolder, 'source subfolder gfx/ must appear');

      const mainLink = root.querySelector<HTMLAnchorElement>('a[data-view-id="main.tass"]');
      assert.ok(mainLink);
      assert.strictEqual(mainLink.getAttribute('aria-current'), 'page');
      assert.strictEqual(mainLink.querySelector('.explorer-badge-main')?.textContent, 'main');

      const hdrFolder = root.querySelector<HTMLButtonElement>('button[data-folder-path="__headers__"]');
      assert.ok(hdrFolder, 'opened toolchain headers appear in their own tree');

      // Collapse build/ folder and verify group hides
      buildFolder.click();
      assert.strictEqual(buildFolder.getAttribute('aria-expanded'), 'false');
      assert.ok(collapsed.has('build'));
      const buildGroup = buildFolder.parentElement?.querySelector<HTMLElement>('.explorer-group');
      assert.strictEqual(buildGroup?.hidden, true);

      // Expand build/ again and click build/main.d64
      buildFolder.click();
      assert.strictEqual(buildGroup?.hidden, false);
      const d64Link = root.querySelector<HTMLAnchorElement>('a[data-view-id="build/main.d64"]');
      assert.ok(d64Link);
      d64Link.click();
      assert.deepStrictEqual(selected, ['build/main.d64']);

      // Sync active item without rebuilding DOM
      syncExplorerActiveItem(root, 'build/main.d64');
      assert.strictEqual(mainLink.hasAttribute('aria-current'), false);
      assert.strictEqual(d64Link.getAttribute('aria-current'), 'page');
    } finally {
      global.document = previous;
      dom.window.close();
    }
  });

  it('renders malicious folder and file names strictly as text', function () {
    const dom = new JSDOM('<!doctype html>');
    const previous = global.document;
    global.document = dom.window.document;
    try {
      const root = createProjectExplorer({
        entries: [
          { id: '<script>alert(1)</script>/<img src=x onerror=alert(2)>.asm', path: '<script>alert(1)</script>/<img src=x onerror=alert(2)>.asm', kind: 'source', main: true },
        ],
        collapsedFolders: new Set(),
        onSelect: () => {},
      });
      assert.strictEqual(root.querySelector('script'), null);
      assert.strictEqual(root.querySelector('img'), null);
      assert.ok(root.textContent?.includes('<img src=x onerror=alert(2)>.asm'));
    } finally {
      global.document = previous;
      dom.window.close();
    }
  });

  it('materializes generated artifacts and listings into build/ without polluting project filedata or storage', function () {
    let storageWrites = 0;
    const filesystem = {
      async getFileData(_path: string) { return null; },
      async setFileData(_path: string, _data: any) { storageWrites++; },
      onFileSystemUpdate(_cb: any) {},
    };
    const project = new CodeProject({ onmessage: null, onerror: null, postMessage() {} }, 'c64', { getMemoryMap: () => ({ main: [] }) }, filesystem);
    project.filedata['hello.tass'] = '* = $0801\n  rts\n';

    const prg = new Uint8Array([0x01, 0x08, 0x60]);
    const artifacts = buildPipelineArtifacts({
      basename: 'hello',
      mainPath: 'hello.tass',
      assembler: '64tass',
      rawOutput: prg,
      diskConfig: { enabled: true, name: 'TEST DISK', id: '64', tracks: 35, files: [] },
    });

    project.processBuildResult({
      output: prg,
      artifacts,
      listings: {
        'hello.tass': { lines: [], text: '0801 60 RTS' },
      },
    });

    assert.strictEqual(storageWrites, 0, 'generated build outputs must not write to persistent storage');
    assert.strictEqual(project.filedata['build/hello.prg'], undefined, 'source filedata stays clean');

    const genPaths: string[] = [];
    project.iterateGeneratedFiles((gf) => genPaths.push(gf.path));
    assert.deepStrictEqual(genPaths.sort(), [
      'build/hello.d64',
      'build/hello.dbg',
      'build/hello.lst',
      'build/hello.prg',
      'build/hello.vs',
    ]);
    assert.strictEqual(project.getGeneratedFile('build/hello.lst')?.listingKey, 'hello.tass');
    assert.ok(project.getGeneratedFile('build/hello.d64')?.data instanceof Uint8Array);
    assert.strictEqual(TAB_LAYOUT_MAX_WIDTH, 860);
  });

  it('renders empty chrooted folders, folder selection, read-only banner, and closed-workspace empty state', function () {
    const dom = new JSDOM('<!doctype html>');
    const previous = global.document;
    global.document = dom.window.document;
    try {
      const selectedFolders: string[] = [];
      let duplicated = 0;
      const root = createProjectExplorer({
        entries: [
          { id: 'main.tass', path: 'main.tass', kind: 'source', main: true },
        ],
        folders: ['assets/sprites', 'src/empty'],
        selectedFolder: 'assets/sprites',
        collapsedFolders: new Set(),
        workspaceBanner: {
          readOnly: true,
          modifiedInMemory: true,
          onDuplicate: () => { duplicated++; },
        },
        onSelect: () => {},
        onSelectFolder: (f) => selectedFolders.push(f),
      });

      const emptyDirBtn = root.querySelector<HTMLButtonElement>('button[data-folder-path="src/empty"]');
      assert.ok(emptyDirBtn, 'empty folder must render in Explorer tree');
      assert.strictEqual(emptyDirBtn.classList.contains('is-generated-folder'), false);

      const selectedDirBtn = root.querySelector<HTMLButtonElement>('button[data-folder-path="assets/sprites"]');
      assert.ok(selectedDirBtn?.classList.contains('is-selected-folder'));
      emptyDirBtn.click();
      assert.deepStrictEqual(selectedFolders, ['src/empty']);

      const dupBtn = root.querySelector<HTMLButtonElement>('.explorer-dup-btn');
      assert.ok(dupBtn);
      dupBtn.click();
      assert.strictEqual(duplicated, 1);

      let openedModal = false;
      const closedRoot = createProjectExplorer({
        entries: [],
        collapsedFolders: new Set(),
        emptyState: {
          title: 'No workspace open',
          detail: 'Create a new workspace or open an existing folder.',
          onOpenWorkspace: () => { openedModal = true; },
        },
        onSelect: () => {},
      });
      assert.ok(closedRoot.querySelector('.explorer-empty-state'));
      closedRoot.querySelector<HTMLButtonElement>('button')?.click();
      assert.strictEqual(openedModal, true);
    } finally {
      global.document = previous;
      dom.window.close();
    }
  });
});
