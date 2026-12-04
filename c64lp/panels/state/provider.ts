// [c64lp] 2B.0 — C64StateProvider: the single typed source of C64 machine state
// for panels (2B.1-2B.7), and later the bridge (4.1) and the tutor (5.2).
//
// It reads through EmuCore, never through chips directly. On the Chips WASM
// C64 ('c64'/'c64.wasm') it uses the machine's saveState() slices plus the
// raster/debug accessors (source: 'internal'/'register'). On platforms without
// a machine (e.g. 'c64.vc64', VirtualC64 in an iframe) it falls back to
// peeking registers through the CPU bus, and reports what it can't provide
// through C64Capabilities and the per-field `source` flags.
//
// Panels subscribe with subscribe(panelId, selector, cb); the host calls
// refresh() at most once per frame while running and after every step while
// paused (principle 5: closed panels cost nothing — an unsubscribed panel has
// no entry here at all).

import { C64CoreHost } from "../host";
import { hasProbe } from "../../../src/common/baseplatform";
import { compareTimestamps, Timestamp } from "../../../src/common/timeline";
import { hex } from "../../../src/common/util";
import { t } from "../../i18n";
import {
  BankingSnapshot, C64Capabilities, C64Snapshot, CiaSnapshot, CpuSnapshot,
  DataSource, MemoryRegion, Port01Snapshot, SidSnapshot, VicSnapshot, VectorsSnapshot,
} from "./types";

interface Subscription<T> {
  selector: (snap: C64Snapshot) => T;
  cb: (value: T, snap: C64Snapshot) => void;
  last: T;
  has: boolean;
}

export class C64StateProvider {
  private subs = new Map<string, Subscription<any>>();
  private lastAt: Timestamp | null = null;
  private cached: C64Snapshot | null = null;

  constructor(readonly core: C64CoreHost) { }

  /** The Chips WASM machine, if this core has one (it exposes debug pointers). */
  private get chipsMachine(): any {
    const m: any = this.core.machine;
    return m && typeof m.getDebugStateOffset === 'function' && typeof m.getRasterY === 'function' ? m : null;
  }

  get capabilities(): C64Capabilities {
    const chips = !!this.chipsMachine;
    const machine = this.core.machine;
    return {
      platform: this.core.id,
      rewind: this.core.supportsRewind,
      probe: !!machine && hasProbe(machine),
      // [c64lp] VirtualC64 iframe exposes no chip internals, but the iframe host
      // reports the raster position derived from the CPU cycle counter
      rasterPos: chips || typeof this.core.getRasterPos === 'function',
      internal: chips,
      granularity: (this.core.history ? this.core.history.core.granularity : 'none') as C64Capabilities['granularity'],
    };
  }

  /**
   * Read the machine state, optionally at a recorded timeline position.
   * snapshot(at) moves the core to `at` (seek), so the panels and the
   * timeline cursor always show the same moment; it requires rewind.
   */
  snapshot(at?: Timestamp): C64Snapshot {
    if (at !== undefined) {
      const cap = this.capabilities;
      if (!cap.rewind) throw new Error(`c64lp: snapshot(at) requires rewind, '${cap.platform}' cannot`);
      if (compareTimestamps(at, this.core.now()) !== 0) this.core.seek(at);
    }
    return this.chipsMachine ? this.snapshotChips() : this.snapshotPeek();
  }

  /**
   * Register a panel. `cb` fires when the selected value changes between
   * refreshes. Returns the unsubscribe function (closed panel = zero cost).
   */
  subscribe<T>(panelId: string, selector: (snap: C64Snapshot) => T, cb: (value: T, snap: C64Snapshot) => void): () => void {
    const sub: Subscription<T> = { selector, cb, last: undefined as any, has: false };
    this.subs.set(panelId, sub);
    return () => { if (this.subs.get(panelId) === sub) this.subs.delete(panelId); };
  }

  /**
   * Re-read the state and notify subscribers. Skipped when the core hasn't
   * moved since the last call, so calling it more than once per frame is free.
   */
  refresh(force = false): C64Snapshot {
    const now = this.core.now();
    if (!force && this.cached && this.lastAt && compareTimestamps(now, this.lastAt) === 0) return this.cached;
    const snap = this.snapshot();
    this.cached = snap;
    this.lastAt = now;
    for (const sub of this.subs.values()) {
      const v = sub.selector(snap);
      if (!sub.has || !shallowEqual(v, sub.last)) {
        sub.has = true;
        sub.last = v;
        sub.cb(v, snap);
      }
    }
    return snap;
  }

  /**
   * Short human-readable decoding of a register value, e.g.
   * explain('$D011', 0x1B) -> "$D011 = $1B (ctrl 1): screen on, 25 rows, ...".
   * Strings come from the i18n dictionaries so the tutor can reuse them.
   */
  explain(register: string, value: number): string {
    const reg = register.replace(/^\$/, '').toLowerCase();
    const v = value & 0xff;
    const hexv = '$' + hex(v, 2).toUpperCase();
    switch (reg) {
      case '01': {
        const p = v;
        return t('reg.0001', {
          value: hexv,
          loram: t(p & 1 ? 'bit.on' : 'bit.off'),
          hiram: t(p & 2 ? 'bit.on' : 'bit.off'),
          charen: t(p & 4 ? 'bit.on' : 'bit.off'),
          basic: (p & 3) === 3 ? t('vis.basic') : t('vis.ram'),
          io: ioMappedOf(p) ? t('vis.io') : ((p & 3) !== 0 ? t('vis.charrom') : t('vis.ram')),
          kernal: (p & 2) ? t('vis.kernal') : t('vis.ram'),
        });
      }
      case 'd011': {
        const mode = v & 0x40 ? t('mode.extbg') : v & 0x20 ? t('mode.bitmap') : t('mode.text');
        return t('reg.d011', {
          value: hexv,
          screen: t(v & 0x10 ? 'bit.on' : 'bit.off'),
          rows: v & 0x08 ? '25' : '24',
          scrollY: v & 7,
          bit8: (v >> 7) & 1,
          mode,
        });
      }
      case 'd012':
        return t('reg.d012', { value: hexv, line: v });
      case 'd016':
        return t('reg.d016', {
          value: hexv,
          multicolor: t(v & 0x10 ? 'bit.on' : 'bit.off'),
          cols: v & 0x08 ? '40' : '38',
          scrollX: v & 7,
        });
      case 'd018':
        return t('reg.d018', {
          value: hexv,
          screen: '$' + hex((v >> 4) * 0x400, 4).toUpperCase(),
          charset: '$' + hex((v & 14) * 0x400, 4).toUpperCase(),
          sprites: 'screen+$3F8',
        });
      case 'd019': {
        const bits = [v & 1, v & 2, v & 4, v & 8].map((b, i) => b ? ['raster', 'spriteBg', 'spriteSprite', 'pen'][i] : null).filter(Boolean);
        return t('reg.d019', {
          value: hexv,
          raster: t(v & 1 ? 'bit.on' : 'bit.off'),
          spriteBg: t(v & 2 ? 'bit.on' : 'bit.off'),
          spriteSprite: t(v & 4 ? 'bit.on' : 'bit.off'),
          ack: t(v & 0x80 ? 'bit.on' : 'bit.off'),
        });
      }
      case 'd01e':
      case 'd01f':
        return t('reg.' + reg, { value: hexv, sprites: spriteList(v) });
      case 'd020':
      case 'd021':
        return t('reg.' + reg, { value: hexv, color: t('color.' + (v & 15)) });
      case 'dd00': {
        const bank = 3 - (v & 3);
        return t('reg.dd00', { value: hexv, bank, bankAddr: '$' + hex(bank * 0x4000, 4).toUpperCase() });
      }
      case 'dc0d':
      case 'dd0d':
        return t('reg.' + reg, { value: hexv, sources: ciaSources(v), irq: t(v & 0x80 ? 'bit.on' : 'bit.off') });
      default:
        return t('reg.unknown', { register: '$' + reg.toUpperCase(), value: hexv });
    }
  }

  //// snapshot readers

  private snapshotChips(): C64Snapshot {
    const m = this.chipsMachine;
    const st = m.saveState();
    const pla: Uint8Array = st.pla;
    const port01 = pla[3];
    const ioMapped = pla[0] !== 0;
    const vicRegs: number[] = Array.from(st.vic as Uint8Array);
    const cia1raw: number[] = Array.from(st.cia1 as Uint8Array);
    const cia2raw: number[] = Array.from(st.cia2 as Uint8Array);
    const sidRegs: number[] = Array.from(st.sid as Uint8Array);
    const c: any = st.c;
    const cpu: CpuSnapshot = {
      PC: c.PC, SP: c.SP, A: c.A, X: c.X, Y: c.Y,
      C: c.C, Z: c.Z, I: c.I, D: c.D, V: c.V, N: c.N, R: !!c.R,
      source: 'internal',
    };
    const crOfs = m.getDebugStateOffset(6);
    const colorRam = (m.statearr as Uint8Array).slice(crOfs, crOfs + 0x400);
    return {
      at: this.core.now(),
      inPast: this.core.isInPast(),
      ram: st.ram as Uint8Array,
      colorRam,
      cpu,
      port01: port01Snapshot(port01, ioMapped, 'register'),
      banking: bankingSnapshot(port01, ioMapped, cia2raw[0], 'derived'),
      vic: {
        registers: vicRegs,
        rasterX: m.getRasterX(),
        rasterY: m.getRasterY(),
        rasterCompare: vicRegs[0x12] | ((vicRegs[0x11] & 0x80) ? 0x100 : 0),
        badline: null, // not exposed as a single field; 2B.2 derives it from the probe
        source: { registers: 'register', raster: 'internal', badline: 'unavailable' },
      },
      sid: { registers: sidRegs, source: 'register' },
      cia1: ciaSnapshot(cia1raw, 'register'),
      cia2: ciaSnapshot(cia2raw, 'register'),
      vectors: this.vectorsSnapshot(port01),
    };
  }

  /** Degraded path for cores without a Chips machine (e.g. c64.vc64): peek
   *  registers through the CPU bus. On VirtualC64 the raster position is
   *  derived from the CPU cycle counter; internals and CPU registers stay
   *  unavailable (not exposed by the WASM shim). */
  private snapshotPeek(): C64Snapshot {
    const read = (a: number) => this.core.read(a);
    const regs = (base: number, n: number) => { const r: number[] = []; for (let i = 0; i < n; i++) r.push(read(base + i)); return r; };
    const port01 = read(1);
    const ioMapped = ioMappedOf(port01); // peek sees raw memory; banking is best-effort here
    const vicRegs = regs(0xd000, 0x40);
    const cia2regs = regs(0xdd00, 0x10);
    const c: any = this.core.getCPUState();
    const cpu: CpuSnapshot | null = c ? {
      PC: c.PC, SP: c.SP, A: c.A, X: c.X, Y: c.Y,
      C: c.C | 0, Z: c.Z | 0, I: c.I | 0, D: c.D | 0, V: c.V | 0, N: c.N | 0, R: !!c.R,
      source: 'register',
    } : null;
    const raster = typeof this.core.getRasterPos === 'function' ? this.core.getRasterPos() : null;
    const colorRam = new Uint8Array(0x400);
    for (let i = 0; i < 0x400; i++) colorRam[i] = read(0xd800 + i) & 0x0f;
    return {
      at: this.core.now(),
      inPast: this.core.isInPast(),
      ram: null,
      colorRam,
      cpu,
      port01: port01Snapshot(port01, ioMapped, 'register'),
      banking: bankingSnapshot(port01, ioMapped, cia2regs[0], 'derived'),
      vic: {
        registers: vicRegs,
        rasterX: raster ? raster.cycle : null,
        rasterY: raster ? raster.line : null,
        rasterCompare: vicRegs[0x12] | ((vicRegs[0x11] & 0x80) ? 0x100 : 0),
        badline: null,
        source: { registers: 'register', raster: raster ? 'derived' : 'unavailable', badline: 'unavailable' },
      },
      sid: { registers: regs(0xd400, 0x20), source: 'register' },
      cia1: ciaSnapshot(regs(0xdc00, 0x10), 'register'),
      cia2: ciaSnapshot(cia2regs, 'register'),
      vectors: this.vectorsSnapshot(port01),
    };
  }

  /**
   * Read one byte of memory. view 'cpu' goes through the CPU bus (banking,
   * I/O, ROMs as the 6510 sees them). view 'vic' is what the VIC-II fetches:
   * on Chips that is RAM everywhere except the CHAR ROM windows
   * ($1000-$1FFF and $9000-$9FFF), which come from the BIOS image the
   * glue loaded (`biosarr`); on peek-only cores it falls back to the CPU view.
   */
  readMemory(addr: number, view: 'cpu' | 'vic' = 'cpu'): number {
    addr &= 0xffff;
    if (view === 'cpu') return this.core.read(addr);
    const m = this.chipsMachine;
    if (!m) return this.core.read(addr);
    if ((addr >= 0x1000 && addr <= 0x1fff) || (addr >= 0x9000 && addr <= 0x9fff)) {
      const bios: Uint8Array = m.biosarr;
      return bios ? bios[0x2000 + (addr & 0xfff)] : 0;
    }
    const st = m.saveState();
    return (st.ram as Uint8Array)[addr];
  }

  private vectorsSnapshot(port01: number): VectorsSnapshot {
    const read16 = (a: number) => this.core.read(a) | (this.core.read(a + 1) << 8);
    return {
      irq: read16(0x0314), nmi: read16(0x0316), brk: read16(0x0318),
      romIrq: read16(0xfffa), romNmi: read16(0xfffc), romBrk: read16(0xfffe),
      kernalMapped: !!(port01 & 2),
      source: 'register',
    };
  }
}

//// helpers

function ioMappedOf(port01: number): boolean {
  // the PLA maps I/O at $D000-$DFFF unless both LORAM/HIRAM... on a real C64
  // I/O is visible when CHAREN=1 or LORAM=HIRAM=1; the emulator's io_mapped
  // flag is authoritative on Chips, here we approximate from the port bits
  return (port01 & 4) !== 0 || (port01 & 3) === 3;
}

function port01Snapshot(value: number, ioMapped: boolean, source: DataSource): Port01Snapshot {
  return {
    value,
    loram: !!(value & 1), hiram: !!(value & 2), charen: !!(value & 4),
    ioMapped,
    source,
  };
}

/** The 64K as the CPU sees it, from $01 (same rules as the PLA debug view). */
export function cpuRegionsFromPort(port01: number, ioMapped: boolean): MemoryRegion[] {
  const basic = (port01 & 3) === 3 ? 'basic' : 'ram';
  const d000 = ioMapped ? 'io' : ((port01 & 3) !== 0 ? 'charrom' : 'ram');
  const kernal = (port01 & 2) ? 'kernal' : 'ram';
  return [
    { start: 0x0000, end: 0x9fff, what: 'ram' },
    { start: 0xa000, end: 0xbfff, what: basic },
    { start: 0xc000, end: 0xcfff, what: 'ram' },
    { start: 0xd000, end: 0xdfff, what: d000 },
    { start: 0xe000, end: 0xffff, what: kernal },
  ];
}

/** VIC bank from $DD00 (CIA2 PRA) bits 0-1, inverted: 3->bank 0 ... 0->bank 3. */
export function vicBankFromCia2(pra: number): { bank: number, bankBase: number } {
  const bank = (pra & 3) ^ 3;
  return { bank, bankBase: bank * 0x4000 };
}

function bankingSnapshot(port01: number, ioMapped: boolean, cia2pra: number, source: DataSource): BankingSnapshot {
  const { bank, bankBase } = vicBankFromCia2(cia2pra);
  return {
    cpu: cpuRegionsFromPort(port01, ioMapped),
    vicBank: bank,
    vicBankBase: bankBase,
    source,
  };
}

function ciaSnapshot(regs: number[], source: DataSource): CiaSnapshot {
  return {
    registers: regs.slice(0, 16), // $xC00-$xC0F
    timerA: regs[4] | (regs[5] << 8),
    timerB: regs[6] | (regs[7] << 8),
    icr: regs[13],
    irqLine: !!(regs[13] & 0x80),
    source,
  };
}

function spriteList(v: number): string {
  const list: number[] = [];
  for (let i = 0; i < 8; i++) if (v & (1 << i)) list.push(i);
  return list.length ? list.join(', ') : '-';
}

const CIA_SOURCE_NAMES = ['TA', 'TB', 'TOD', 'SDR', 'FLAG'];
function ciaSources(v: number): string {
  const list: string[] = [];
  for (let i = 0; i < 5; i++) if (v & (1 << i)) list.push(CIA_SOURCE_NAMES[i]);
  return list.length ? list.join(', ') : '-';
}

/** Shallow equality: primitives, arrays and plain objects, compared by value. */
function shallowEqual(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!shallowEqual(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!shallowEqual(a[k], b[k])) return false;
  return true;
}
