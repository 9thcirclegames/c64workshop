// [c64lp] Wave 2B panel views, disaggregated: one project window per module,
// registered in the IDE's Probes menu (see ui.ts // [c64lp] hooks). All views
// share one C64PanelContext (provider + probe + overlay state), so state is
// read once per frame and the probe is attached only while a view is visible.
//
// Read-only; addresses open the Memory Browser, PCs open the source line.
// Refresh rule (principle 5): a rAF loop calls provider.refresh(), a no-op
// unless the timeline position moved — at most once per frame while running,
// every step while paused.

import type { ProjectView } from "../../src/ide/views/baseviews";
import { hex } from "../../src/common/util";
import { t, onLocaleChange } from "../i18n";
import { C64CoreHost } from "./host";
import { C64StateProvider } from "./state/provider";
import { C64Snapshot } from "./state/types";
import { cpuBlocks, vicLayout, formatWarning, hex4 } from "./memory";
import { rasterModel } from "./raster";
import { spriteInfo, spriteCollisions, SpriteInfo } from "./sprites";
import { screenModel } from "./screen";
import { sidModel } from "./sid";
import { ciaModel, interruptModel } from "./cia";
import { C64ProbeLog } from "./probeEvents";
import { Watchpoint, WatchpointSearch } from "./watch";
import { C64_PALETTE_RGB, decodeSprite, readSpriteData } from "./gfx";
import { renderScreen, renderSpritePixels, SCREEN_W, SCREEN_H } from "../gfx";
import { rasterCycleX, rasterLineY, spriteBox } from "./overlay";

function el(tag: string, cls: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function hex2(v: number): string { return '$' + hex(v & 0xff, 2).toUpperCase(); }

/** Put a 0xRRGGBB pixel buffer into a canvas element. */
function blit(canvas: HTMLCanvasElement, px: Uint32Array, w: number, h: number): void {
  canvas.width = w;
  canvas.height = h;
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = canvas.getContext('2d'); } catch (e) { return; } // jsdom: no 2d context
  if (!ctx) return;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const c = px[i];
    img.data[i * 4 + 0] = (c >> 16) & 0xff;
    img.data[i * 4 + 1] = (c >> 8) & 0xff;
    img.data[i * 4 + 2] = c & 0xff;
    img.data[i * 4 + 3] = 0xff;
  }
  ctx.putImageData(img, 0, 0);
}

export interface C64ViewHooks {
  openPC(pc: number): void;
  openMemory(addr: number): void;
  /** Raw machine debug info (categories like CPU/CIA/VIC/SID), when the
   *  platform exposes it — used by the "Stato interno" sond panel. */
  debugCategories?(): string[];
  debugInfo?(category: string, state: any): string | null;
  saveState?(): any;
}

/** Shared state for all C64 panel views + the emulator-frame overlay. */
export class C64PanelContext {
  readonly provider: C64StateProvider;
  readonly probe: C64ProbeLog;
  overlayOn = false; // toggled from the top toolbar (// [c64lp] uitoolbar button)
  /** [c64lp] flips the emulator-frame overlay from a panel toolbar; set by the
   *  IDE so the platform flag (the per-frame draw gate) and the top-toolbar
   *  toggle button stay in sync */
  overlayToggle?: () => void;
  private probeRefs = 0;

  constructor(readonly host: C64CoreHost, readonly hooks: C64ViewHooks) {
    this.provider = new C64StateProvider(host);
    this.probe = new C64ProbeLog(host);
  }

  /** Attach the probe only while at least one probe-consuming view is visible
   *  (principle 5: with no ref the probe is detached and costs nothing). */
  acquireProbe(): void {
    if (++this.probeRefs === 1 && this.provider.capabilities.probe) this.probe.attach();
  }
  releaseProbe(): void {
    if (this.probeRefs > 0 && --this.probeRefs === 0) this.probe.detach();
  }

  /** Raster line + sprite boxes over the emulator frame (c64lpOverlay hook). */
  drawOverlay = (ctx: CanvasRenderingContext2D, canvasW: number, canvasH: number): void => {
    if (!this.overlayOn || !this.provider.capabilities.rasterPos) return;
    const snap = this.provider.refresh();
    const m = rasterModel(snap, null);
    if (m.current.line !== null && m.current.cycle !== null) {
      const y = rasterLineY(m.current.line, canvasH);
      if (y >= 0 && y < canvasH) {
        ctx.strokeStyle = 'rgba(255,255,0,0.55)';
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvasW, y); ctx.stroke();
        const x = rasterCycleX(m.current.cycle, canvasW);
        ctx.beginPath(); ctx.moveTo(x, Math.max(0, y - 6)); ctx.lineTo(x, Math.min(canvasH, y + 6)); ctx.stroke();
      }
    }
    for (const s of spriteInfo(this.provider, snap)) {
      if (!s.enabled) continue;
      const b = spriteBox(s.x, s.y, s.expandX, s.expandY, canvasW, canvasH);
      const rgb = C64_PALETTE_RGB[s.color] ?? 0xffffff;
      ctx.strokeStyle = '#' + rgb.toString(16).padStart(6, '0');
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(String(s.n), b.x + 2, b.y + 10);
    }
  }
}

/** Base class: rAF refresh loop + probe attach only while visible. */

/** [c64lp] one pertinent command of a panel's standard secondary toolbar */
export interface PanelToolbarAction {
  action: string;
  label: string;
  title?: string;
  pressed?: boolean;
}

/** [c64lp] emulator-overlay toggle shared by the raster and sprites panels */
function overlayToolbarActions(ctx: C64PanelContext): PanelToolbarAction[] {
  return [{
    action: 'overlay',
    label: t('panel.action.overlay'),
    title: t('panel.action.overlay.hint'),
    pressed: ctx.overlayOn,
  }];
}
function runOverlayToolbarAction(ctx: C64PanelContext, action: string): void {
  if (action !== 'overlay') return;
  if (ctx.overlayToggle) ctx.overlayToggle();
  else ctx.overlayOn = !ctx.overlayOn;
}

export abstract class C64PanelViewBase implements ProjectView {
  protected root: HTMLElement | null = null;
  private visible = false;
  private lastKey = '';
  private lastRenderAt = 0;
  private raf = 0;
  /** whether this view needs the bus probe while visible */
  protected needsProbe = false;

  constructor(protected ctx: C64PanelContext) { }

  protected abstract sectionTitle(): string;
  protected abstract renderSection(snap: C64Snapshot): HTMLElement;

  createDiv(parent: HTMLElement): HTMLElement {
    const div = el('div', 'c64lp-panels');
    parent.appendChild(div);
    this.root = div;
    onLocaleChange(() => this.refresh(true)); // [c64lp] re-render on language change
    // [c64lp] event delegation: links keep working even when a re-render
    // replaces the nodes between mousedown and click
    div.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const addr = t.closest('[data-c64addr]') as HTMLElement | null;
      if (addr) { e.preventDefault(); this.ctx.hooks.openMemory(parseInt(addr.dataset.c64addr!, 10)); return; }
      const pc = t.closest('[data-c64pc]') as HTMLElement | null;
      if (pc) { e.preventDefault(); this.ctx.hooks.openPC(parseInt(pc.dataset.c64pc!, 10)); return; }
    });
    this.render(this.ctx.provider.snapshot());
    this.startLoop();
    return div;
  }

  private startLoop(): void {
    const loop = () => {
      const snap = this.ctx.provider.refresh();
      const key = snap.at.frame + ':' + snap.at.step;
      const now = Date.now();
      // while the machine runs (frame advances) throttle renders to ~8/s;
      // while paused, every step re-renders immediately (principle 5)
      const running = this.lastKey.split(':')[0] !== String(snap.at.frame);
      if (key !== this.lastKey && (!running || now - this.lastRenderAt >= 120)) {
        this.lastKey = key;
        this.lastRenderAt = now;
        this.render(snap);
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  setVisible(showing: boolean): void {
    this.visible = showing;
    if (!showing && this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    else if (showing && !this.raf && this.root) this.startLoop();
    // probe only while a probe-consuming view is visible
    if (this.needsProbe) {
      if (showing) this.ctx.acquireProbe(); else this.ctx.releaseProbe();
    }
  }

  refresh(_moveCursor: boolean): void {
    const snap = this.ctx.provider.refresh(true);
    this.lastKey = snap.at.frame + ':' + snap.at.step;
    this.render(snap);
  }

  tick(): void { }

  /** [c64lp] pertinent commands of this panel, shown in the shared secondary
   *  toolbar slot (same position and look as the IDE editor bar) */
  protected toolbarActions(): PanelToolbarAction[] { return []; }
  protected onToolbarAction(_action: string): void { }
  private slotButtons = new Map<string, HTMLButtonElement>();

  panelToolbarLabel(): string { return this.sectionTitle(); }

  /** [c64lp] build this panel's commands into the shared slot host. The host
   *  outlives the ~8/s re-render, so buttons get direct listeners and their
   *  pressed state is re-synced by render(). */
  buildPanelToolbar(host: HTMLElement): void {
    this.slotButtons.clear();
    const cap = this.ctx.provider.capabilities;
    host.appendChild(el('span', 'c64lp-plat', cap.platform));
    for (const a of this.toolbarActions()) {
      const b = el('button', 'btn', a.label) as HTMLButtonElement;
      b.type = 'button';
      if (a.title) b.title = a.title;
      b.setAttribute('aria-pressed', a.pressed ? 'true' : 'false');
      if (a.pressed) b.classList.add('is-active');
      b.addEventListener('click', () => {
        this.onToolbarAction(a.action);
        this.refresh(true);
      });
      this.slotButtons.set(a.action, b);
      host.appendChild(b);
    }
  }

  private render(snap: C64Snapshot): void {
    if (!this.root) return;
    const cap = this.ctx.provider.capabilities;
    this.root.replaceChildren();
    // [c64lp] the panel title + actions live in the shared secondary toolbar
    // slot (see buildPanelToolbar); here only the capability warnings remain
    if (!cap.rewind) this.root.appendChild(el('div', 'c64lp-capwarn', t('cap.rewind.off')));
    if (!cap.probe) this.root.appendChild(el('div', 'c64lp-capwarn', t('cap.probe.off')));
    if (!cap.rasterPos) this.root.appendChild(el('div', 'c64lp-capwarn', t('cap.raster.off')));
    this.root.appendChild(this.renderSection(snap));
    this.syncSlotButtons();
  }

  /** keep the shared-slot buttons in step with the panel state */
  private syncSlotButtons(): void {
    for (const a of this.toolbarActions()) {
      const b = this.slotButtons.get(a.action);
      if (!b) continue;
      b.setAttribute('aria-pressed', a.pressed ? 'true' : 'false');
      b.classList.toggle('is-active', Boolean(a.pressed));
    }
  }

  protected section(title: string, hintKey?: string): HTMLElement {
    const s = el('div', 'c64lp-section');
    s.appendChild(el('h3', 'c64lp-section-title', title));
    if (hintKey) s.appendChild(el('div', 'c64lp-hint', t(hintKey)));
    return s;
  }

  protected addrLink(addr: number, text?: string): HTMLAnchorElement {
    const a = el('a', 'c64lp-addr', text || hex4(addr)) as HTMLAnchorElement;
    a.href = '#';
    a.dataset.c64addr = String(addr); // handled by delegation on the root
    return a;
  }
}

//// the panels

export class C64MemoryPanel extends C64PanelViewBase {
  protected sectionTitle() { return t('panel.memory.title'); }
  protected renderSection(snap: C64Snapshot): HTMLElement {
    const s = this.section(t('panel.memory.title'), 'hint.memory');
    const readVic = (a: number) => this.ctx.provider.readMemory(a, 'vic');
    const tbl = el('table', 'c64lp-table');
    for (const r of cpuBlocks(snap)) {
      const tr = el('tr', '');
      const td = el('td', '');
      td.appendChild(this.addrLink(r.start, hex4(r.start) + '-' + hex4(r.end)));
      tr.appendChild(td);
      tr.appendChild(el('td', '', t('vis.' + r.what)));
      tbl.appendChild(tr);
    }
    s.appendChild(el('div', '', t('panel.memory.cpu', { port: hex2(snap.port01.value) })));
    s.appendChild(tbl);
    const lay = vicLayout(snap, readVic);
    const v = el('div', '');
    v.appendChild(el('div', '', t('panel.memory.vic', { bank: lay.bank, bankBase: hex4(lay.bankBase) })));
    const row = el('div', '');
    row.appendChild(el('span', '', `$D018=${hex2(snap.vic.registers[0x18])}: screen `));
    row.appendChild(this.addrLink(lay.screenAddr));
    row.appendChild(el('span', '', `, charset `));
    row.appendChild(this.addrLink(lay.charsetAddr));
    row.appendChild(el('span', '', `, bitmap `));
    row.appendChild(this.addrLink(lay.bitmapAddr));
    row.appendChild(el('span', '', `, sprite ptrs `));
    row.appendChild(this.addrLink(lay.spritePtrTable));
    v.appendChild(row);
    for (const w of lay.warnings) v.appendChild(el('div', 'c64lp-warn', formatWarning(w)));
    s.appendChild(v);
    return s;
  }
}

export class C64RasterPanel extends C64PanelViewBase {
  protected needsProbe = true;
  protected sectionTitle() { return t('panel.raster.title'); }
  protected toolbarActions() { return overlayToolbarActions(this.ctx); }
  protected onToolbarAction(action: string) {
    runOverlayToolbarAction(this.ctx, action);
    this.refresh(true);
  }
  protected renderSection(snap: C64Snapshot): HTMLElement {
    const s = this.section(t('panel.raster.title'), 'hint.raster');
    const model = rasterModel(snap, this.ctx.probe.lastFrame);
    const cur = model.current.line !== null ? `${model.current.line}:${model.current.cycle}` : '-';
    s.appendChild(el('div', '', `raster ${cur} / compare ${model.compareLine} — ${model.lines} lines x ${model.cyclesPerLine} cycles (PAL)`));
    if (model.frame) {
      const lines = [...new Set(model.irqs.map(i => i.line))].sort((a, b) => a - b);
      s.appendChild(el('div', '', t('raster.irq', { line: lines.join(', ') || '-', cycle: '' })));
      s.appendChild(el('div', '', 'bad/DMA lines: ' + model.dmaLines.length + ' (first: ' + model.dmaLines.slice(0, 8).join(', ') + ')'));
      // frame bar: 312 lines, IRQ markers + DMA lines + current position
      const bar = el('div', 'c64lp-framebar');
      for (let l = 0; l < 312; l++) {
        const m = el('span', 'c64lp-fb-line');
        if (model.irqs.some(i => i.line === l)) m.classList.add('c64lp-fb-irq');
        if (model.dmaLines.indexOf(l) >= 0) m.classList.add('c64lp-fb-dma');
        if (l === model.current.line) m.classList.add('c64lp-fb-cur');
        bar.appendChild(m);
      }
      s.appendChild(bar);
    }
    return s;
  }
}

export class C64SpritesPanel extends C64PanelViewBase {
  protected sectionTitle() { return t('panel.sprites.title'); }
  protected toolbarActions() { return overlayToolbarActions(this.ctx); }
  protected onToolbarAction(action: string) {
    runOverlayToolbarAction(this.ctx, action);
    this.refresh(true);
  }
  protected renderSection(snap: C64Snapshot): HTMLElement {
    const s = this.section(t('panel.sprites.title'), 'hint.sprites');
    const readVic = (a: number) => this.ctx.provider.readMemory(a, 'vic');
    const infos = spriteInfo(this.ctx.provider, snap, undefined, true);
    // graphic previews first: each enabled sprite rendered from its 63 bytes
    const prev = el('div', 'c64lp-spriteprev');
    for (const i of infos) {
      if (!i.enabled || !i.pixels) continue;
      const c = el('canvas', 'c64lp-sprite') as HTMLCanvasElement;
      c.title = `sprite ${i.n} @ ${hex4(i.dataAddr)}`;
      blit(c, renderSpritePixels(i.pixels, snap.vic.registers[0x21] & 15), 24, 21);
      c.style.width = '48px';
      c.style.height = '42px';
      const lab = el('div', 'c64lp-spritelab', `${i.n}: ${hex(i.x, i.x > 0xff ? 3 : 2).toUpperCase()},${hex2(i.y)}`);
      const wrap = el('div', 'c64lp-spritewrap');
      wrap.appendChild(c); wrap.appendChild(lab);
      prev.appendChild(wrap);
    }
    if (prev.children.length) s.appendChild(prev);
    const tbl = el('table', 'c64lp-table');
    const head = el('tr', '');
    for (const h of ['#', 'en', 'x', 'y', 'color', 'mc', 'exp', 'prio', 'data']) head.appendChild(el('th', '', h));
    tbl.appendChild(head);
    for (const i of infos) {
      const tr = el('tr', '');
      tr.appendChild(el('td', '', String(i.n)));
      tr.appendChild(el('td', '', i.enabled ? '1' : '0'));
      tr.appendChild(el('td', '', hex(i.x, i.x > 0xff ? 3 : 2).toUpperCase()));
      tr.appendChild(el('td', '', hex2(i.y)));
      tr.appendChild(el('td', '', hex2(i.color)));
      tr.appendChild(el('td', '', i.multicolor ? 'mc' : ''));
      tr.appendChild(el('td', '', (i.expandX ? 'X' : '') + (i.expandY ? 'Y' : '')));
      tr.appendChild(el('td', '', i.behindBackground ? 'bg' : 'fg'));
      const tdData = el('td', '');
      tdData.appendChild(this.addrLink(i.dataAddr));
      tr.appendChild(tdData);
      tbl.appendChild(tr);
    }
    s.appendChild(tbl);
    const col = spriteCollisions(snap);
    s.appendChild(el('div', '', `$D01E=${hex2(snap.vic.registers[0x1e])} sprite-sprite: [${col.spriteSprite.join(',')}]  $D01F=${hex2(snap.vic.registers[0x1f])} sprite-bg: [${col.spriteBg.join(',')}]`));
    return s;
  }
}

export class C64ScreenPanel extends C64PanelViewBase {
  protected sectionTitle() { return t('panel.screen.title'); }
  protected renderSection(snap: C64Snapshot): HTMLElement {
    const s = this.section(t('panel.screen.title'), 'hint.screen');
    const readVic = (a: number) => this.ctx.provider.readMemory(a, 'vic');
    const model = screenModel(this.ctx.provider, snap);
    const headRow = el('div', '');
    headRow.appendChild(el('span', '', 'mode: ' + t('mode.' + model.mode.kind) + '  screen '));
    headRow.appendChild(this.addrLink(model.layout.screenAddr));
    headRow.appendChild(el('span', '', ' charset '));
    headRow.appendChild(this.addrLink(model.layout.charsetAddr));
    s.appendChild(headRow);
    // rendered screen as a canvas (what the VIC shows), via the shared 3A renderer
    const canvas = el('canvas', 'c64lp-screencanvas') as HTMLCanvasElement;
    const px = renderScreen(
      readVic, snap.vic.registers[0x11], snap.vic.registers[0x16],
      model.layout.screenAddr, model.layout.charsetAddr, model.layout.bitmapAddr,
      model.chars, model.colors, model.bitmap, snap.vic.registers
    );
    blit(canvas, px, SCREEN_W, SCREEN_H);
    canvas.style.width = '320px';
    canvas.style.height = '200px';
    s.appendChild(canvas);
    // clickable 40x25 cell grid
    const grid = el('table', 'c64lp-screen');
    for (let r = 0; r < 25; r++) {
      const tr = el('tr', '');
      for (let c = 0; c < 40; c++) {
        const cell = model.cell(c, r);
        const td = el('td', 'c64lp-cell') as HTMLTableCellElement;
        const code = cell.charCode & 0x3f;
        td.textContent = code >= 32 && code < 64 ? String.fromCharCode(code + 64) : (code === 0 ? ' ' : '.');
        td.style.color = '#' + (C64_PALETTE_RGB[cell.color] ?? 0).toString(16).padStart(6, '0');
        td.title = `${hex4(cell.screenAddr)} code=${hex2(cell.charCode)} glyph=${hex4(cell.charsetAddr)} color=${hex4(cell.colorAddr)}=${hex2(cell.color)}`;
        td.dataset.c64addr = String(cell.screenAddr); // delegation on the root
        tr.appendChild(td);
      }
      grid.appendChild(tr);
    }
    s.appendChild(grid);
    return s;
  }
}

export class C64SidPanel extends C64PanelViewBase {
  protected needsProbe = true;
  protected sectionTitle() { return t('panel.sid.title'); }
  protected renderSection(snap: C64Snapshot): HTMLElement {
    const s = this.section(t('panel.sid.title'), 'hint.sid');
    const model = sidModel(snap, this.ctx.probe.lastFrame);
    const tbl = el('table', 'c64lp-table');
    model.voices.forEach((v, n) => {
      const tr = el('tr', '');
      tr.appendChild(el('td', '', 'v' + (n + 1)));
      tr.appendChild(el('td', '', `${hex(v.freq, 4).toUpperCase()} = ${t('sid.note', { note: v.note, freq: v.freqHz.toFixed(1), cents: v.cents })}`));
      tr.appendChild(el('td', '', t('sid.wave.' + v.waveform) + (v.gate ? ' gate' : '')));
      tr.appendChild(el('td', '', `ADSR ${v.adsr.attack.toString(16)}${v.adsr.decay.toString(16)}${v.adsr.sustain.toString(16)}${v.adsr.release.toString(16)}`));
      tbl.appendChild(tr);
    });
    s.appendChild(tbl);
    if (model.writes.length) {
      const w = el('div', 'c64lp-writes');
      w.appendChild(el('div', '', 'last frame writes to $D400-$D41F:'));
      for (const wr of model.writes.slice(-12)) {
        const a = el('a', 'c64lp-pc', `$${hex(wr.pc, 4).toUpperCase()}`) as HTMLAnchorElement;
        a.href = '#';
        a.dataset.c64pc = String(wr.pc); // handled by delegation on the root
        const row = el('div', '');
        row.appendChild(el('span', '', ` $D${hex(wr.reg + 0x400, 3).toUpperCase()} = ${hex2(wr.value)} @line ${wr.line} `));
        row.appendChild(a);
        w.appendChild(row);
      }
      s.appendChild(w);
    }
    return s;
  }
}

/** "Stato interno" sond: the machine's own debug categories (CPU, ZPRAM,
 *  Stack, PLA, CIA, VIC, SID) as a proper panel in the Sonde menu — formatted
 *  like the other panels, with clickable category tabs, instead of the raw
 *  mem_info text blob. */
export class C64StatePanel extends C64PanelViewBase {
  private cat = '';

  protected sectionTitle() { return t('panel.state.title'); }

  createDiv(parent: HTMLElement): HTMLElement {
    const div = super.createDiv(parent);
    // category tabs survive re-renders via delegation on the root
    div.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-c64cat]') as HTMLElement | null;
      if (b && b.dataset.c64cat) { this.cat = b.dataset.c64cat; this.refresh(true); }
    });
    return div;
  }

  protected renderSection(_snap: C64Snapshot): HTMLElement {
    const s = this.section(t('panel.state.title'), 'hint.state');
    const hooks = this.ctx.hooks;
    const cats = hooks.debugCategories ? hooks.debugCategories() : [];
    if (!cats.length || !hooks.debugInfo || !hooks.saveState) {
      s.appendChild(el('div', 'c64lp-capwarn', t('cap.state.off')));
      return s;
    }
    if (!this.cat || cats.indexOf(this.cat) < 0) this.cat = cats[0];
    const tabs = el('div', 'c64lp-tabs');
    for (const c of cats) {
      const b = el('button', 'c64lp-tab' + (c === this.cat ? ' selected' : ''), c) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.c64cat = c;
      tabs.appendChild(b);
    }
    s.appendChild(tabs);
    let text = '';
    try { text = hooks.debugInfo(this.cat, hooks.saveState()) || ''; } catch (e) { text = String(e); }
    s.appendChild(el('pre', 'c64lp-debuginfo', text));
    return s;
  }
}

export class C64CiaPanel extends C64PanelViewBase {
  protected needsProbe = true;
  protected sectionTitle() { return t('panel.cia.title'); }
  protected renderSection(snap: C64Snapshot): HTMLElement {
    const s = this.section(t('panel.cia.title'), 'hint.cia');
    const m = interruptModel(snap, this.ctx.probe.lastFrame);
    const c1 = ciaModel(snap.cia1.registers), c2 = ciaModel(snap.cia2.registers);
    s.appendChild(el('div', '', `CIA1 TA latch ${hex(c1.timerA.latch, 4).toUpperCase()} run=${c1.timerA.running} ICR=${hex2(snap.cia1.icr)}  CIA2 TA latch ${hex(c2.timerA.latch, 4).toUpperCase()} run=${c2.timerA.running} ICR=${hex2(snap.cia2.icr)}`));
    s.appendChild(el('div', '', `IRQ vec $${hex(snap.vectors.irq, 4).toUpperCase()} (KERNAL $${hex(snap.vectors.romIrq, 4).toUpperCase()}), NMI $${hex(snap.vectors.nmi, 4).toUpperCase()}, BRK $${hex(snap.vectors.brk, 4).toUpperCase()} — CPU I=${m.cpuI === null ? '?' : m.cpuI ? '1' : '0'}`));
    if (m.unackedWarning) s.appendChild(el('div', 'c64lp-warn', t('warn.irq.unacked')));
    if (m.frameIrqs.length) {
      const lines = [...new Set(m.frameIrqs.map(i => i.line))].sort((a, b) => a - b);
      s.appendChild(el('div', '', 'frame IRQs at lines: ' + lines.join(', ')));
    }
    return s;
  }
}

export class C64WatchPanel extends C64PanelViewBase {
  protected needsProbe = true;
  protected sectionTitle() { return t('panel.watch.title'); }
  protected renderSection(snap: C64Snapshot): HTMLElement {
    const s = this.section(t('panel.watch.title'), 'hint.watch');
    if (!this.ctx.provider.capabilities.probe || !this.ctx.provider.capabilities.rewind) {
      s.appendChild(el('div', 'c64lp-capwarn', t('cap.probe.off') + ' / ' + t('cap.rewind.off')));
      return s;
    }
    const row = el('div', 'c64lp-watchrow');
    const addr = el('input', 'c64lp-input') as HTMLInputElement;
    addr.placeholder = '$D020';
    addr.size = 8;
    const kind = el('select', 'c64lp-input') as HTMLSelectElement;
    for (const k of ['write', 'read', 'both']) {
      const o = document.createElement('option'); o.value = k; o.textContent = k; kind.appendChild(o);
    }
    const runBtn = el('button', 'c64lp-btn', 'run until hit') as HTMLButtonElement;
    const findBtn = el('button', 'c64lp-btn', 'find last') as HTMLButtonElement;
    row.appendChild(addr); row.appendChild(kind); row.appendChild(runBtn); row.appendChild(findBtn);
    s.appendChild(row);
    const out = el('div', 'c64lp-watchout');
    const parseAddr = () => {
      const v = parseInt(addr.value.replace(/^\$/, ''), 16);
      return isNaN(v) ? null : v;
    };
    const mkWp = (): Watchpoint | null => {
      const a = parseAddr();
      if (a === null) return null;
      return { id: 1, addr: a, mask: 0xffff, kind: kind.value as any, enabled: true };
    };
    const fmt = (hit: any) => t('watch.hit', { kind: hit.kind, addr: hex(hit.addr, 4).toUpperCase(), value: hex2(hit.value), line: hit.line, cycle: hit.cycle, pc: hex(hit.pc, 4).toUpperCase() });
    runBtn.onclick = () => {
      const wp = mkWp();
      if (!wp) return;
      const hit = new WatchpointSearch(this.ctx.host, this.ctx.probe).runUntilHit(wp, 120);
      out.textContent = hit ? fmt(hit) : 'no hit in 120 frames';
      this.refresh(true);
    };
    findBtn.onclick = () => {
      const wp = mkWp();
      if (!wp) return;
      const hit = new WatchpointSearch(this.ctx.host, this.ctx.probe).findLast(wp);
      out.textContent = hit ? fmt(hit) : 'not found in the recording';
      this.refresh(true);
    };
    s.appendChild(out);
    return s;
  }
}

/** Registry: one Probes-menu entry per module. */
export const C64_PANEL_DEFS: { id: string; titleKey: string; make: (ctx: C64PanelContext) => ProjectView }[] = [
  { id: '#c64state', titleKey: 'panel.state.title', make: (c) => new C64StatePanel(c) },
  { id: '#c64mem', titleKey: 'panel.memory.title', make: (c) => new C64MemoryPanel(c) },
  { id: '#c64raster', titleKey: 'panel.raster.title', make: (c) => new C64RasterPanel(c) },
  { id: '#c64sprites', titleKey: 'panel.sprites.title', make: (c) => new C64SpritesPanel(c) },
  { id: '#c64screen', titleKey: 'panel.screen.title', make: (c) => new C64ScreenPanel(c) },
  { id: '#c64sid', titleKey: 'panel.sid.title', make: (c) => new C64SidPanel(c) },
  { id: '#c64cia', titleKey: 'panel.cia.title', make: (c) => new C64CiaPanel(c) },
  { id: '#c64watch', titleKey: 'panel.watch.title', make: (c) => new C64WatchPanel(c) },
];
