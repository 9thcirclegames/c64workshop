// [c64lp] Types for the C64 state snapshot (2B.0). Every field says where its
// value came from, so a panel (or the tutor) can tell a register read apart
// from an internal chip state.

import { Granularity, Timestamp } from "../../../src/common/timeline";

/** Where a snapshot field's value comes from. */
export type DataSource =
  | 'register'    // visible to the CPU at an address (or via saveState register slice)
  | 'internal'    // chip internal state, exposed by the emulator core (Chips debug pointers)
  | 'derived'     // computed from registers (banking, decoded bits)
  | 'unavailable' // the emulator environment cannot provide it (e.g. VirtualC64 iframe)
  ;

export interface CpuSnapshot {
  PC: number; SP: number; A: number; X: number; Y: number;
  C: number; Z: number; I: number; D: number; V: number; N: number;
  /** RDY line seen by the CPU (sprite DMA / bad line can hold it) */
  R: boolean;
  source: DataSource;
}

/** The $01 CPU port and the memory configuration it selects. */
export interface Port01Snapshot {
  value: number;
  loram: boolean; hiram: boolean; charen: boolean;
  ioMapped: boolean; // $D000-$DFFF shows I/O
  source: DataSource;
}

export interface MemoryRegion {
  start: number; end: number;
  /** 'ram' | 'basic' | 'kernal' | 'io' | 'charrom' | 'rom' (cartridge, if ever emulated) */
  what: string;
}

export interface BankingSnapshot {
  /** what the CPU sees in each region, from $01 */
  cpu: MemoryRegion[];
  /** VIC-II bank: 0-3, base address = bank * 0x4000, from $DD00 (CIA2 PRA) */
  vicBank: number;
  vicBankBase: number;
  source: DataSource;
}

export interface VicSnapshot {
  /** $D000-$D03F, 64 bytes */
  registers: number[];
  rasterX: number | null;
  rasterY: number | null;
  /** raster compare line, $D012 plus bit 8 from $D011 */
  rasterCompare: number;
  /** bad line active right now; null if the core does not expose it */
  badline: boolean | null;
  source: { registers: DataSource; raster: DataSource; badline: DataSource };
}

export interface SidSnapshot {
  /** $D400-$D41F, 32 bytes */
  registers: number[];
  source: DataSource;
}

export interface CiaSnapshot {
  /** $DC00-$DC0F (CIA1) / $DD00-$DD0F (CIA2), the CPU-visible registers */
  registers: number[];
  timerA: number; timerB: number;
  /** ICR read ($xC0D): sources pending in bit 0-4, bit 7 = any IRQ */
  icr: number;
  irqLine: boolean; // ICR bit 7
  source: DataSource;
}

export interface VectorsSnapshot {
  /** $0314/$0315 (RAM, KERNAL-installed IRQ), $0316 NMI, $0318 BRK */
  irq: number; nmi: number; brk: number;
  /** $FFFA-$FFFF, read through the CPU bus: valid only if KERNAL is mapped */
  romIrq: number; romNmi: number; romBrk: number;
  kernalMapped: boolean;
  source: DataSource;
}

export interface C64Snapshot {
  at: Timestamp;
  inPast: boolean;
  /** raw 64K RAM (chips path only; null on peek-only cores) */
  ram: Uint8Array | null;
  /** color RAM, 1K, 4 bits per cell (chips path: from the core state; else via CPU bus) */
  colorRam: Uint8Array | null;
  cpu: CpuSnapshot | null;
  port01: Port01Snapshot;
  banking: BankingSnapshot;
  vic: VicSnapshot;
  sid: SidSnapshot;
  cia1: CiaSnapshot;
  cia2: CiaSnapshot;
  vectors: VectorsSnapshot;
}

/** What this emulator environment can do. Panels degrade along these flags. */
export interface C64Capabilities {
  /** platform id, e.g. 'c64' (Chips WASM) or 'c64.vc64' (VirtualC64 iframe) */
  platform: string;
  /** timeline recording: snapshot(at) and following the cursor work */
  rewind: boolean;
  /** bus probe: read/write/IO/interrupt event logs are available */
  probe: boolean;
  /** raster position (line + cycle) is exposed */
  rasterPos: boolean;
  /** chip internals (debug pointers into the core state) are exposed */
  internal: boolean;
  /** time granularity of steps: 'clock' on the Chips C64, 'none' without a machine */
  granularity: Granularity | 'none';
}
