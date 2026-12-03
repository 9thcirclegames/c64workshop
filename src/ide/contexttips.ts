import { hex } from '../common/util';

/** Tips describe the actual row or action, not the sidebar view summary. */
export function memoryRangeTip(start: number, length: number): string {
  if (!Number.isFinite(start) || !Number.isFinite(length) || length <= 0) return '';
  const end = start + length - 1;
  return `$${hex(start, 4)}–$${hex(end, 4)}: ${length} ${length === 1 ? 'byte' : 'bytes'} in hexadecimal.`;
}

export function disassemblyLineTip(text: string): string {
  const match = /^\s*([0-9a-f]{4,8})\s+/i.exec(text);
  return match ? `Address $${match[1].toUpperCase()}. Select this line and use Run To Line to stop here.` : '';
}

export function probeLogTip(row: number, cycle: number, instruction: string, events: string[]): string {
  const detail = [instruction && `Instruction: ${instruction}`, ...events].filter(Boolean).join('; ');
  return `Scanline ${row}, cycle ${cycle}.${detail ? ' ' + detail + '.' : ''}`;
}

export function symbolActivityTip(name: string, reads: number, writes: number): string {
  return `${name}: ${reads} recorded ${reads === 1 ? 'read' : 'reads'}, ${writes} recorded ${writes === 1 ? 'write' : 'writes'}.`;
}
