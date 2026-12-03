// [c64lp] 2B.1 — memory & banking model: what the CPU sees (from $01) and what
// the VIC-II sees (bank from $DD00, layout from $D018/$D011). Pure functions
// over a C64Snapshot; the panel view renders these. Every address is meant to
// be clickable in the UI (link to the memory view at that address).

import { t } from "../i18n";
import { C64Snapshot, MemoryRegion } from "./state/types";
import { cpuRegionsFromPort, vicBankFromCia2 } from "./state/provider";

export { cpuRegionsFromPort, vicBankFromCia2 };

export interface Warning {
  /** i18n key, rendered with t(warn.key, warn.params) */
  key: string;
  params?: Record<string, string | number>;
}

export interface VicLayout {
  bank: number;          // 0-3, from $DD00 bits 0-1 (inverted)
  bankBase: number;      // bank * 0x4000
  screenAddr: number;    // $D018 bits 4-7, relative to bankBase
  charsetAddr: number;   // $D018 bits 1-3 (text modes)
  bitmapAddr: number;    // $D018 bit 3 (bitmap modes: bankBase + 0x2000)
  spritePtrTable: number; // screenAddr + 0x3F8
  spriteData: number[];  // 8 data addresses: bankBase + ptr[n] * 64
  bitmapMode: boolean;   // $D011 bit 5
  multicolor: boolean;   // $D016 bit 4
  warnings: Warning[];
}

/** The CPU's 64K map, as regions (from the snapshot's banking). */
export function cpuBlocks(snap: C64Snapshot): MemoryRegion[] {
  return snap.banking.cpu;
}

/** True if `addr` (absolute) is a CHAR ROM window as the VIC sees it. */
export function vicSeesCharRom(addr: number): boolean {
  return (addr >= 0x1000 && addr <= 0x1fff) || (addr >= 0x9000 && addr <= 0x9fff);
}

/**
 * The VIC-II's current layout. `readVic` reads one byte as the VIC sees it
 * (C64StateProvider.readMemory(addr, 'vic')).
 */
export function vicLayout(snap: C64Snapshot, readVic: (addr: number) => number): VicLayout {
  const regs = snap.vic.registers;
  const d018 = regs[0x18], d011 = regs[0x11], d016 = regs[0x16];
  const bank = snap.banking.vicBank;
  const bankBase = snap.banking.vicBankBase;
  const screenAddr = bankBase + (d018 >> 4) * 0x400;
  const charsetAddr = bankBase + (d018 & 14) * 0x400;
  const bitmapMode = !!(d011 & 0x20);
  const bitmapAddr = bankBase + (d018 & 8) * 0x800;
  const spritePtrTable = screenAddr + 0x3f8;
  const spriteData: number[] = [];
  for (let i = 0; i < 8; i++) spriteData.push(bankBase + readVic(spritePtrTable + i) * 64);
  const warnings: Warning[] = [];
  if (vicSeesCharRom(charsetAddr)) warnings.push({ key: 'warn.charset.charrom', params: { addr: hex4(charsetAddr) } });
  if (vicSeesCharRom(screenAddr)) warnings.push({ key: 'warn.screen.charrom', params: { addr: hex4(screenAddr) } });
  spriteData.forEach((a, n) => {
    if (vicSeesCharRom(a)) warnings.push({ key: 'warn.sprite.charrom', params: { n, addr: hex4(a) } });
  });
  return {
    bank, bankBase, screenAddr, charsetAddr, bitmapAddr, spritePtrTable, spriteData,
    bitmapMode, multicolor: !!(d016 & 0x10),
    warnings,
  };
}

/** Render a warning through i18n. */
export function formatWarning(w: Warning): string {
  return t(w.key, w.params);
}

export function hex4(a: number): string {
  return '$' + a.toString(16).toUpperCase().padStart(4, '0');
}
