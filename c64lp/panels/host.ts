// [c64lp] Host interface for C64StateProvider. EmuCore (CLI/DAP/headless)
// satisfies C64CoreHost structurally; platformHost() adapts the web IDE's bare
// Platform, where rewind is not timeline-based (panels degrade to live,
// frame-granular views there — see capabilities).

import { ProbeAll } from "../../src/common/devices";
import { timestamp, Timestamp } from "../../src/common/timeline";

export interface C64CoreHost {
  id: string;
  readonly machine: any | null;
  now(): Timestamp;
  seek(t: Timestamp): void;
  isInPast(): boolean;
  read(addr: number): number;
  getCPUState(): any;
  getPC(): number | null;
  advanceFrame(trap?: (() => boolean) | null): boolean;
  connectProbe(probe: ProbeAll | null): boolean;
  readonly supportsRewind: boolean;
  readonly history: { first(): Timestamp; last(): Timestamp; core: { granularity: string } } | null;
}

/**
 * Adapt a bare IDE Platform (src/ide/ui.ts `platform`) to C64CoreHost.
 * When the IDE's StateRecorder is passed, the host gets a real rewind timeline
 * (the same one the replay slider uses): seek() = recorder.loadFrame(frame, step).
 */
export function platformHost(id: string, p: any, rec?: any): C64CoreHost {
  const host: C64CoreHost = {
    id,
    get machine() {
      const m = p?.machine;
      return m && typeof m.advanceFrame === 'function' ? m : null;
    },
    now() {
      // while recording, the recorder's counters are authoritative (the replay
      // slider seeks with them); otherwise the platform's frame counter drives
      // live updates — without this the panels would never see a new frame
      if (rec && rec.numFrames() > 0) return timestamp(rec.currentFrame() | 0, rec.currentStep() | 0);
      return timestamp(p?.frameCount | 0, p?.debugClock | 0);
    },
    seek(t: Timestamp): void {
      if (!rec || typeof rec.loadFrame !== 'function' || rec.numFrames() === 0) {
        throw new Error(`c64lp: '${id}' has no recorded timeline to seek (start recording first)`);
      }
      rec.loadFrame(t.frame, t.step);
    },
    isInPast() { return !!(rec && rec.numFrames() > 0 && rec.currentFrame() < rec.numFrames()); },
    read(a: number) { return p.readAddress ? p.readAddress(a) : p.machine.readConst(a); },
    getCPUState() { try { return p.getCPUState ? p.getCPUState() : null; } catch (e) { return null; } },
    getPC() { try { if (p.getPC) return p.getPC(); const s = host.getCPUState(); return s ? s.PC : null; } catch (e) { return null; } },
    advanceFrame(_trap?: (() => boolean) | null) { if (p.nextFrame) p.nextFrame(true); else p.advance(true); return false; },
    connectProbe(probe: ProbeAll | null) {
      const m = host.machine;
      if (!m || typeof m.connectProbe !== 'function') return false;
      m.connectProbe(probe);
      return true;
    },
    get supportsRewind() { return !!(rec && p.loadState && rec.numFrames() > 0); },
    get history() {
      if (!rec) return null;
      return {
        first: () => timestamp(0, 0),
        last: () => timestamp(rec.numFrames() | 0, 0),
        core: { granularity: 'clock' },
      };
    },
  };
  return host;
}
