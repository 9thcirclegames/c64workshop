// [c64lp] Decoded probe event stream, one frame at a time. This is the only
// place that turns the raw WASM probe buffer into structured events; 2B.2
// (raster), 2B.6 (interrupts) and 2B.7 (watchpoints) all read from here.
//
// Cost rule (principle 5): the probe is attached only while at least one
// panel is subscribed (attach/detach), and a full decode is O(events in frame)
// (~60-100k words), so it happens once per frame, only when asked for.

import { C64CoreHost } from "./host";
import { ProbeAll } from "../../src/common/devices";
import { ProbeFlags } from "../../src/common/probe";
import { Timestamp, timestamp } from "../../src/common/timeline";

export interface IrqEvent { line: number; cycle: number; flags: number; }

export interface BusEvent {
  kind: 'write' | 'ioWrite' | 'read' | 'ioRead' | 'dmaRead';
  addr: number; value: number;
  pc: number;        // last executed instruction (OP_EXECUTE) before the event
  line: number; cycle: number;
}

export interface FrameSummary {
  /** timeline frame number this summary belongs to (core.now().frame when it ended) */
  frame: number;
  scanlines: number;
  cycles: number;
  irqs: IrqEvent[];
  /** lines that had VIC DMA reads (bad line + sprite fetches) */
  dmaLines: number[];
  dmaReads: number;
  reads: number;
  writes: BusEvent[];     // mem + io writes, capped
  all: BusEvent[];        // everything, capped
}

const MAX_EVENTS = 100000; // per frame, per list

export class C64ProbeLog implements ProbeAll {
  private attached = false;
  private cur: FrameSummary | null = null;
  private clock = 0;   // cycles into the current frame
  private line = 0;    // current scanline
  private lastPC = 0;
  private listeners: ((s: FrameSummary) => void)[] = [];
  private frames: FrameSummary[] = [];
  private maxFrames = 120; // ring of recent frames
  // raw words of the last delivered frame; decoded lazily (decoding ~100k
  // events per frame is the expensive part, so it happens only on demand)
  private raw: Uint32Array | null = null;
  private rawFrameNo = 0;
  private rawDecoded: FrameSummary | null = null;
  /** decode every frame at delivery (tests, getFrames()); default lazy */
  eager = false;

  constructor(private core: C64CoreHost) { }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    this.core.connectProbe(this);
  }
  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    this.core.connectProbe(null);
    if (this.raw) { void this.lastFrame; } // flush the pending frame into frames[]
    this.raw = null;
    this.rawDecoded = null;
  }
  get isAttached(): boolean { return this.attached; }

  onFrame(cb: (s: FrameSummary) => void): () => void {
    this.listeners.push(cb);
    return () => { const i = this.listeners.indexOf(cb); if (i >= 0) this.listeners.splice(i, 1); };
  }
  /** Recent frame summaries, oldest first. */
  getFrames(): FrameSummary[] { return this.frames; }
  /** Last frame summary, decoding the stored raw words on first access. */
  get lastFrame(): FrameSummary | null {
    if (this.raw && !this.rawDecoded) this.rawDecoded = this.decode(this.raw);
    if (this.rawDecoded) return this.rawDecoded;
    return this.frames.length ? this.frames[this.frames.length - 1] : null;
  }

  /** Force-decode the stored raw frame now (used by watchpoint searches). */
  decodeNow(): FrameSummary | null { return this.lastFrame; }

  /** Timeline position of an event: step = cycles into the frame (clock granularity). */
  eventTimestamp(summary: FrameSummary, cycle: number): Timestamp {
    return timestamp(summary.frame, cycle);
  }

  //// ProbeAll — the WASM core delivers whole frames via addLogBuffer

  addLogBuffer(src: Uint32Array): void {
    // one call delivers exactly one frame; at delivery time the core has
    // already moved past it (now = (frame+1, 0) for a full frame, or
    // (frame, step) when a trap stopped mid-frame). Copy the words (the WASM
    // buffer is reset next frame) but do NOT decode yet: decoding is lazy,
    // via lastFrame, so an idle panel pays only the memcpy.
    const now = this.core.now();
    this.rawFrameNo = now.frame - (now.step === 0 ? 1 : 0);
    this.raw = src.slice();
    this.rawDecoded = null;
    if (this.eager || this.listeners.length) {
      const s = this.lastFrame;
      if (s && this.listeners.length) for (const cb of this.listeners.slice()) cb(s);
    }
  }

  /** Decode one frame's raw words into a FrameSummary. One addLogBuffer call
   *  delivers exactly one frame (19656 ticks); the OP_FRAME marker sits at the
   *  raster wrap, not necessarily at the start, so the absolute line of the
   *  first event is derived from the scanline count before the marker. */
  private decode(src: Uint32Array): FrameSummary {
    const frameNo = this.rawFrameNo;
    const PAL_LINES = 312;
    let before = 0, seenFrame = false;
    for (let i = 0; i < src.length; i++) {
      const op = src[i] & 0xff000000;
      if (op === ProbeFlags.FRAME) { seenFrame = true; break; }
      if (op === ProbeFlags.SCANLINE) before++;
    }
    const startLine = seenFrame ? (PAL_LINES - before) % PAL_LINES : 0;
    this.startFrame(frameNo);
    this.clock = 0;
    this.line = startLine;
    for (let i = 0; i < src.length; i++) {
      const w = src[i];
      const op = w & 0xff000000;
      const addr = w & 0xffffff;
      const value = (w >> 16) & 0xff;
      switch (op) {
        case ProbeFlags.FRAME: this.line = 0; break;
        case ProbeFlags.SCANLINE: this.line = (this.line + 1) % PAL_LINES; if (this.cur) this.cur.scanlines++; break;
        case ProbeFlags.CLOCKS: this.clock += addr; if (this.cur) this.cur.cycles += addr; break;
        case ProbeFlags.EXECUTE: this.lastPC = addr; break;
        case ProbeFlags.INTERRUPT: this.cur?.irqs.push({ line: this.line, cycle: this.clock, flags: addr }); break;
        case ProbeFlags.MEM_WRITE:
        case ProbeFlags.IO_WRITE:
          this.push({ kind: op === ProbeFlags.IO_WRITE ? 'ioWrite' : 'write', addr, value, pc: this.lastPC, line: this.line, cycle: this.clock });
          break;
        case ProbeFlags.MEM_READ:
        case ProbeFlags.IO_READ:
          if (this.cur) this.cur.reads++;
          this.push({ kind: op === ProbeFlags.IO_READ ? 'ioRead' : 'read', addr, value, pc: this.lastPC, line: this.line, cycle: this.clock }, true);
          break;
        case ProbeFlags.DMA_READ:
        case ProbeFlags.DMA_WRITE:
          if (this.cur) {
            this.cur.dmaReads++;
            if (this.cur.dmaLines.indexOf(this.line) < 0) this.cur.dmaLines.push(this.line);
          }
          break;
        default: break; // SP push/pop, VRAM, illegal, wait: not needed by the panels yet
      }
    }
    this.finishFrame();
    return this.frames.length ? this.frames[this.frames.length - 1] : null;
  }

  private push(ev: BusEvent, readOnly = false): void {
    if (!this.cur) return;
    if (this.cur.all.length < MAX_EVENTS) this.cur.all.push(ev);
    if (!readOnly && this.cur.writes.length < MAX_EVENTS) this.cur.writes.push(ev);
  }

  private startFrame(frameNo: number): void {
    this.cur = { frame: frameNo, scanlines: 0, cycles: 0, irqs: [], dmaLines: [], dmaReads: 0, reads: 0, writes: [], all: [] };
    this.clock = 0;
    this.line = 0;
  }

  private finishFrame(): void {
    if (!this.cur) return;
    this.frames.push(this.cur);
    if (this.frames.length > this.maxFrames) this.frames.shift();
    const cbs = this.listeners.slice();
    for (const cb of cbs) cb(this.cur);
    this.cur = null;
  }

  //// ProbeAll methods the WASM path does not use (kept for JS machines)

  logClocks(clocks: number): void { this.clock += clocks; if (this.cur) this.cur.cycles += clocks; }
  logNewScanline(): void { this.line++; if (this.cur) this.cur.scanlines++; }
  logNewFrame(): void { /* frame boundaries come from OP_FRAME in the buffer */ }
  logExecute(address: number): void { this.lastPC = address; }
  logInterrupt(type: number): void { this.cur?.irqs.push({ line: this.line, cycle: this.clock, flags: type }); }
  logRead(address: number, value: number): void { if (this.cur) this.cur.reads++; this.push({ kind: 'read', addr: address, value, pc: this.lastPC, line: this.line, cycle: this.clock }, true); }
  logWrite(address: number, value: number): void { this.push({ kind: 'write', addr: address, value, pc: this.lastPC, line: this.line, cycle: this.clock }); }
  logIORead(address: number, value: number): void { this.push({ kind: 'ioRead', addr: address, value, pc: this.lastPC, line: this.line, cycle: this.clock }, true); }
  logIOWrite(address: number, value: number): void { this.push({ kind: 'ioWrite', addr: address, value, pc: this.lastPC, line: this.line, cycle: this.clock }); }
  logDMARead(address: number, value: number): void {
    if (this.cur) { this.cur.dmaReads++; if (this.cur.dmaLines.indexOf(this.line) < 0) this.cur.dmaLines.push(this.line); }
  }
  logDMAWrite(): void { }
  logVRAMRead(): void { }
  logVRAMWrite(): void { }
  logIllegal(): void { }
  logWait(): void { }
  logData(data: number): void { this.addLogBuffer(new Uint32Array([data])); }
}

/** Writes to an address (or range) in a frame summary. */
export function writesTo(frame: FrameSummary, addr: number, mask = 0xffff): BusEvent[] {
  return frame.writes.filter(w => (w.addr & mask) === (addr & mask) && (w.kind === 'write' || w.kind === 'ioWrite'));
}
