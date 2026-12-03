// [c64lp] 2B.5 — SID model: what is playing, from $D400-$D41F, plus the
// write history of the last probed frame (which instruction wrote which
// register, with a link to the source line via the pc).

import { t } from "../i18n";
import { C64Snapshot } from "./state/types";
import { BusEvent, FrameSummary } from "./probeEvents";

/** PAL C64 clock; SID frequency register f -> f * clock / 2^24 Hz */
export const C64_CLOCK_PAL = 985248;

export type Waveform = 'none' | 'triangle' | 'sawtooth' | 'pulse' | 'noise';

export interface SidVoice {
  freq: number;          // 16-bit register value
  freqHz: number;
  note: string;          // nearest note name, e.g. "A4"
  cents: number;         // deviation from that note
  pulseWidth: number;
  control: number;
  gate: boolean; sync: boolean; ring: boolean; test: boolean;
  waveform: Waveform;
  adsr: { attack: number; decay: number; sustain: number; release: number };
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Nearest note to a SID frequency value. */
export function freqToNote(freq: number): { note: string; cents: number; freqHz: number } {
  const hz = freq * C64_CLOCK_PAL / 0x1000000;
  if (freq === 0 || hz <= 0) return { note: '-', cents: 0, freqHz: hz };
  const midi = 69 + 12 * Math.log2(hz / 440);
  const m = Math.round(midi);
  const cents = Math.round((midi - m) * 100);
  const note = NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  return { note, cents, freqHz: hz };
}

function waveformOf(control: number): Waveform {
  const w = (control >> 4) & 15;
  switch (w) {
    case 1: return 'triangle';
    case 2: return 'sawtooth';
    case 4: return 'pulse';
    case 8: return 'noise';
    default: return 'none';
  }
}

export function sidVoice(registers: number[], n: number): SidVoice {
  const b = n * 7;
  const freq = registers[b] | (registers[b + 1] << 8);
  const control = registers[b + 4];
  const { note, cents, freqHz } = freqToNote(freq);
  return {
    freq, freqHz, note, cents,
    pulseWidth: registers[b + 2] | (registers[b + 3] << 8),
    control,
    gate: !!(control & 1), sync: !!(control & 2), ring: !!(control & 4), test: !!(control & 8),
    waveform: waveformOf(control),
    adsr: { attack: registers[b + 5] >> 4, decay: registers[b + 5] & 15, sustain: registers[b + 6] >> 4, release: registers[b + 6] & 15 },
  };
}

export interface SidWrite extends BusEvent { reg: number; } // reg = addr - $D400

export interface SidModel {
  voices: SidVoice[];
  volume: number;            // $D418 low nibble
  filterCutoff: number;      // $D415/$D416
  resonance: number;         // $D417 bits 4-7
  filterMode: number;        // $D417 bits 0-3 (lowpass bit0, bandpass bit1, highpass bit2)
  filterVoices: number;      // $D418 bits 0-2 (+ bit 3 = voice 3 off the filter... bit 4-6 ext)
  /** writes to $D400-$D41F in the last probed frame, oldest first */
  writes: SidWrite[];
}

export function sidModel(snap: C64Snapshot, frame: FrameSummary | null): SidModel {
  const r = snap.sid.registers;
  const writes: SidWrite[] = frame
    ? frame.writes.filter(w => w.addr >= 0xd400 && w.addr <= 0xd41f).map(w => ({ ...w, reg: w.addr - 0xd400 }))
    : [];
  return {
    voices: [0, 1, 2].map(n => sidVoice(r, n)),
    volume: r[0x18] & 15,
    filterCutoff: r[0x15] | ((r[0x16] & 7) << 8),
    resonance: (r[0x17] >> 4) & 15,
    filterMode: r[0x17] & 7,
    filterVoices: r[0x18] & 7,
    writes,
  };
}

export function formatWaveform(w: Waveform): string {
  return t('sid.wave.' + w);
}
