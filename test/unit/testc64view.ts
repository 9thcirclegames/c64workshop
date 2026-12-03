// [c64lp] view-level tests: the disaggregated C64 probe views render and
// re-render as the host position advances (the "content never changes"
// regression), in jsdom.

import assert from "assert";
import { before, describe, it } from "mocha";
import { C64_PANEL_DEFS, C64PanelContext, C64MemoryPanel, C64ScreenPanel, C64SpritesPanel, C64StatePanel } from "../../c64lp/panels/ui";
import { C64CoreHost } from "../../c64lp/panels/host";
import { timestamp } from "../../src/common/timeline";
import { setLocale } from "../../c64lp/i18n";

const { JSDOM } = require("jsdom");

function fakeHost(): C64CoreHost & { setFrame(f: number, s: number): void } {
  let frame = 0, step = 0;
  const mem = new Uint8Array(0x10000);
  mem[1] = 0x37; mem[0xd011] = 0x1b; mem[0xd018] = 0x14; mem[0xd020] = 6;
  return {
    id: 'c64',
    machine: null,
    now: () => timestamp(frame, step),
    seek: () => { throw new Error('no rewind'); },
    isInPast: () => false,
    read: (a: number) => mem[a & 0xffff],
    getCPUState: () => null,
    getPC: () => null,
    advanceFrame: () => false,
    connectProbe: () => false,
    supportsRewind: false,
    history: null,
    setFrame(f: number, s: number) { frame = f; step = s; },
  };
}

function makeCtx(host: C64CoreHost): C64PanelContext {
  return new C64PanelContext(host, { openPC: () => { }, openMemory: () => { } });
}

describe('C64 probe views (jsdom)', function () {
  this.timeout(30000);

  before(() => {
    setLocale('en');
    const dom = new JSDOM('<!doctype html><body><div id="host"></div></body>');
    (global as any).document = dom.window.document;
    (global as any).window = dom.window;
    (global as any).requestAnimationFrame = () => 0; // don't spin the loop in tests
    (global as any).cancelAnimationFrame = () => { };
  });

  it('registers one view per module (Probes menu entries)', function () {
    const ids = C64_PANEL_DEFS.map(d => d.id);
    assert.deepStrictEqual(ids, ['#c64state', '#c64mem', '#c64raster', '#c64sprites', '#c64screen', '#c64sid', '#c64cia', '#c64watch']);
    const ctx = makeCtx(fakeHost());
    for (const def of C64_PANEL_DEFS) {
      const v = def.make(ctx);
      assert.ok(v && typeof v.createDiv === 'function', def.id);
    }
  });

  it('memory view decodes banking and re-renders when the position advances', function () {
    const host = fakeHost();
    const view = new C64MemoryPanel(makeCtx(host));
    const parent = (global as any).document.getElementById('host');
    const div = view.createDiv(parent);
    const text1 = div.textContent;
    assert.ok(text1.includes('Memory & banking'), text1.slice(0, 200));
    assert.ok(text1.includes('KERNAL ROM') && text1.includes('I/O'), text1.slice(0, 400));
    // advance the timeline position AND change a visible register: content must update
    const origRead = host.read;
    (host as any).read = (a: number) => (a === 1 ? 0x30 : origRead(a)); // $01 -> all RAM
    host.setFrame(3, 0);
    view.refresh(true);
    const text3 = div.textContent;
    assert.ok(!text3.includes('KERNAL ROM'), 'banking should follow $01=0x30: ' + text3.slice(0, 400));
    assert.notStrictEqual(text3, text1, 'content did not change after position+state change');
  });

  it('screen view follows the graphics mode ($D011 BMM -> bitmap)', function () {
    const host = fakeHost();
    const view = new C64ScreenPanel(makeCtx(host));
    const parent = (global as any).document.createElement('div');
    (global as any).document.body.appendChild(parent);
    const div = view.createDiv(parent);
    assert.ok(/mode: text/.test(div.textContent), div.textContent.match(/mode:[^\n]*/)?.[0]);
    const origRead = host.read;
    (host as any).read = (a: number) => (a === 0xd011 ? 0x3b : origRead(a)); // BMM on
    host.setFrame(4, 0);
    view.refresh(true);
    assert.ok(/mode: bitmap/.test(div.textContent), div.textContent.match(/mode:[^\n]*/)?.[0]);
    // the rendered screen canvas is present (jsdom has no 2d ctx, but the element exists)
    assert.ok(div.querySelector('canvas.c64lp-screencanvas'), 'screen canvas missing');
  });

  it('sprites view renders a preview canvas per enabled sprite', function () {
    const host = fakeHost();
    const origRead = host.read;
    (host as any).read = (a: number) => (a === 0xd015 ? 0x03 : origRead(a)); // sprites 0,1 enabled
    const view = new C64SpritesPanel(makeCtx(host));
    const parent = (global as any).document.createElement('div');
    (global as any).document.body.appendChild(parent);
    const div = view.createDiv(parent);
    assert.strictEqual(div.querySelectorAll('canvas.c64lp-sprite').length, 2);
  });

  it('re-renders in Italian on locale change (no F5)', function () {
    const host = fakeHost();
    const view = new C64MemoryPanel(makeCtx(host));
    const parent = (global as any).document.createElement('div');
    (global as any).document.body.appendChild(parent);
    const div = view.createDiv(parent);
    assert.ok(div.textContent.includes('Memory & banking'));
    setLocale('it'); // fires onLocaleChange -> view.refresh(true)
    assert.ok(div.textContent.includes('Memoria e banking'), div.textContent.slice(0, 200));
    setLocale('en');
    assert.ok(div.textContent.includes('Memory & banking'));
  });

  it('internal-state view renders debug categories as tabs and switches on click', function () {
    const host = fakeHost();
    const ctx = new C64PanelContext(host, {
      openPC: () => { }, openMemory: () => { },
      debugCategories: () => ['CPU', 'CIA', 'VIC'],
      debugInfo: (cat: string) => cat === 'CPU' ? 'A=$00 X=$11 PC=$C000' : cat + ' regs',
      saveState: () => ({}),
    });
    const view = new C64StatePanel(ctx);
    const parent = (global as any).document.createElement('div');
    (global as any).document.body.appendChild(parent);
    const div = view.createDiv(parent);
    assert.ok(div.textContent.includes('Internal state'), div.textContent.slice(0, 200));
    assert.ok(div.textContent.includes('A=$00 X=$11 PC=$C000'), 'first category shown by default');
    const tabs = div.querySelectorAll('[data-c64cat]');
    assert.strictEqual(tabs.length, 3);
    // click the CIA tab: delegation on the root survives re-renders
    (tabs[1] as HTMLElement).dispatchEvent(new (global as any).window.MouseEvent('click', { bubbles: true }));
    assert.ok(div.textContent.includes('CIA regs'), div.textContent.slice(-200));
    // no debug hooks -> capability warning instead of a crash
    const bare = new C64StatePanel(makeCtx(fakeHost()));
    const div2 = bare.createDiv((global as any).document.createElement('div'));
    assert.ok(div2.textContent.includes('no internal debug state'), div2.textContent.slice(0, 300));
  });
});
