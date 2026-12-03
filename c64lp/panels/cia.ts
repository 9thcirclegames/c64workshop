// [c64lp] 2B.6 — CIA & interrupt model: who raised the interrupt, where it goes,
// and whether the handler acknowledged it (from the probe's frame events).

import { t } from "../i18n";
import { C64Snapshot } from "./state/types";
import { FrameSummary, writesTo } from "./probeEvents";

export interface CiaTimerModel {
  latch: number;        // $xC04/$xC05 (or $xC06/$xC07 for B)
  running: boolean;     // CRA/CRB bit 0
  oneshot: boolean;      // CRA/CRB bit 3
  /** current count is internal to the chip; only the latch is CPU-visible */
  valueSource: 'unavailable' | 'internal';
}

export interface CiaModel {
  portA: { data: number; ddr: number };
  portB: { data: number; ddr: number };
  timerA: CiaTimerModel;
  timerB: CiaTimerModel;
  icr: number;          // pending sources (read of $xC0D)
  irqLine: boolean;     // ICR bit 7
}

export function ciaModel(registers: number[]): CiaModel {
  const cra = registers[14], crb = registers[15];
  const timer = (lo: number, hi: number, cr: number): CiaTimerModel => ({
    latch: registers[lo] | (registers[hi] << 8),
    running: !!(cr & 1),
    oneshot: !!(cr & 8),
    valueSource: 'unavailable',
  });
  return {
    portA: { data: registers[0], ddr: registers[2] },
    portB: { data: registers[1], ddr: registers[3] },
    timerA: timer(4, 5, cra),
    timerB: timer(6, 7, crb),
    icr: registers[13],
    irqLine: !!(registers[13] & 0x80),
  };
}

export interface InterruptModel {
  cpuI: boolean | null;          // CPU flag I (interrupts disabled)
  sources: {
    vic: { pending: number; irq: boolean };   // $D019
    cia1: { pending: number; irq: boolean };  // $DC0D
    cia2: { pending: number; irq: boolean };  // $DD0D (NMI on the C64)
  };
  vectors: C64Snapshot['vectors'];
  /** IRQ events of the last probed frame */
  frameIrqs: { line: number; cycle: number; flags: number }[];
  /** writes to $D019 in the frame = acknowledges */
  vicAcks: { value: number; line: number; cycle: number; pc: number }[];
  /** reads of the CIA ICRs in the frame = acknowledges */
  ciaAcks: { which: 1 | 2; line: number; cycle: number; pc: number }[];
  /** didactic warning: IRQ fired but no acknowledge in the same frame */
  unackedWarning: boolean;
}

export function interruptModel(snap: C64Snapshot, frame: FrameSummary | null): InterruptModel {
  const vic = snap.vic.registers[0x19];
  const vicAcks = frame ? writesTo(frame, 0xd019).map(w => ({ value: w.value, line: w.line, cycle: w.cycle, pc: w.pc })) : [];
  const ciaAcks = frame
    ? frame.all.filter(e => e.kind === 'read' || e.kind === 'ioRead')
      .filter(e => e.addr === 0xdc0d || e.addr === 0xdd0d)
      .map(e => ({ which: (e.addr === 0xdc0d ? 1 : 2) as 1 | 2, line: e.line, cycle: e.cycle, pc: e.pc }))
    : [];
  const frameIrqs = frame ? frame.irqs : [];
  const unacked = frameIrqs.length > 0 && vicAcks.length === 0 && ciaAcks.length === 0;
  return {
    cpuI: snap.cpu ? !!snap.cpu.I : null,
    sources: {
      vic: { pending: vic & 0x0f, irq: !!(vic & 0x80) },
      cia1: { pending: snap.cia1.icr & 0x1f, irq: snap.cia1.irqLine },
      cia2: { pending: snap.cia2.icr & 0x1f, irq: snap.cia2.irqLine },
    },
    vectors: snap.vectors,
    frameIrqs,
    vicAcks,
    ciaAcks,
    unackedWarning: unacked,
  };
}

export function formatUnackedWarning(): string {
  return t('warn.irq.unacked');
}
