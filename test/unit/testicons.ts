import assert from 'assert';
import { describe, it } from 'mocha';
import { createUiIcon, renderGlyphIcons, UiIconName } from '../../src/ide/icons';

const { JSDOM } = require('jsdom');

describe('Lucide toolbar icons', function () {
  it('updates glyphs in place without replacing their controls or duplicating icons', function () {
    const dom = new JSDOM('<button id="mute"><span class="glyphicon glyphicon-volume-up"></span></button>');
    const oldDocument = global.document;
    global.document = dom.window.document;
    try {
      const button = dom.window.document.querySelector('#mute');
      const glyph = button.querySelector('.glyphicon');
      renderGlyphIcons(button);
      assert.strictEqual(button.querySelectorAll('svg').length, 1);
      assert.strictEqual(button.querySelector('svg').getAttribute('aria-hidden'), 'true');
      const before = button.querySelector('svg').innerHTML;
      glyph.classList.replace('glyphicon-volume-up', 'glyphicon-volume-off');
      renderGlyphIcons(button);
      assert.strictEqual(button.querySelectorAll('svg').length, 1);
      assert.notStrictEqual(button.querySelector('svg').innerHTML, before);
      assert.strictEqual(button.querySelector('.glyphicon'), glyph);
    } finally {
      global.document = oldDocument;
      dom.window.close();
    }
  });

  it('creates crisp SVG pictograms for every IDE tool and explorer icon', function () {
    const dom = new JSDOM('<!doctype html>');
    const oldDocument = global.document;
    global.document = dom.window.document;
    try {
      const names: UiIconName[] = [
        'icon-tool-editor', 'icon-tool-assets', 'icon-tool-disasm', 'icon-tool-memory',
        'icon-tool-memmap', 'icon-tool-vram', 'icon-tool-breakpoints', 'icon-tool-debugtree',
        'icon-tool-probes', 'icon-tool-c64screen', 'icon-tool-reference', 'icon-tool-wiki',
        'icon-tool-help', 'icon-tool-artifacts', 'icon-tool-disk',
        'icon-folder', 'icon-folder-open', 'icon-file-code', 'icon-file-text', 'icon-file-binary',
        'icon-chevron-right', 'icon-chevron-down', 'icon-chevron-up', 'icon-eye',
        'icon-terminal', 'icon-problem-error', 'icon-problem-warning', 'icon-clear', 'icon-verify-disk',
        'icon-file-plus', 'icon-folder-plus', 'icon-upload', 'icon-settings', 'icon-git', 'icon-duplicate',
      ];
      for (const name of names) {
        const svg = createUiIcon(name);
        assert.strictEqual(svg.tagName.toLowerCase(), 'svg', name);
        assert.strictEqual(svg.getAttribute('aria-hidden'), 'true', name);
        assert.ok(svg.classList.contains('ui-icon'), name);
      }
    } finally {
      global.document = oldDocument;
      dom.window.close();
    }
  });
});
