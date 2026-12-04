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
  /** [c64lp] raster position (line/cycle) when the core exposes a cycle
   *  counter even without a Chips machine (VirtualC64 iframe) */
  getRasterPos?(): { frame: number; line: number; cycle: number } | null;
}

/**
 * Adapt a bare IDE Platform (src/ide/ui.ts `platform`) to C64CoreHost.
 * When the IDE's StateRecorder is passed, the host gets a real rewind timeline
 * (the same one the replay slider uses): seek() = recorder.loadFrame(frame, step).
 */
export function platformHost(id: string, p: any, rec?: any): C64CoreHost {
  // [c64lp] VirtualC64 iframe platform: no Chips machine, but the iframe host
  // (res/vc64/runner.html) exposes the CPU cycle counter and full machine
  // snapshots. now() is derived from the cycle count, and a frame-granular
  // rewind timeline is kept from one snapshot per frame (ring buffer).
  const vc64 = Boolean(
    p && typeof p.getCpuCycles === 'function' &&
    typeof p.takeSnapshotBytes === 'function' &&
    typeof p.loadSnapshotBytes === 'function'
  );
  const MAX_SNAP_FRAMES = 60; // ~1.2 s at 50 fps; snapshots are a few hundred KB each
  const snapFrames: { frame: number; bytes: Uint8Array }[] = [];
  let lastRecordedFrame = -1;
  let seekedFrame: number | null = null;

  // PAL: 312 lines x 63 cycles; NTSC: 263 x 65 (same map the runner uses)
  const videoTiming = () => {
    const std = String(p?.getRuntimeConfig?.()?.videoStandard || 'PAL');
    return /^PAL/i.test(std) ? { lines: 312, cyclesPerLine: 63 } : { lines: 263, cyclesPerLine: 65 };
  };
  const frameStepNow = (): Timestamp => {
    const t = videoTiming();
    const cpf = t.lines * t.cyclesPerLine;
    const cyc = vc64 ? Math.max(0, Number(p.getCpuCycles()) || 0) : 0;
    return timestamp(Math.floor(cyc / cpf), cyc % cpf);
  };
  const recordSnapshot = () => {
    if (!vc64) return;
    const frame = frameStepNow().frame;
    if (frame <= 0) return;
    if (seekedFrame !== null) {
      if (frame > seekedFrame) {
        // resumed past the seek point: the old "future" is now overwritten
        while (snapFrames.length && snapFrames[snapFrames.length - 1].frame > seekedFrame) snapFrames.pop();
        lastRecordedFrame = seekedFrame;
        seekedFrame = null;
      } else {
        return; // still inspecting the past: do not record
      }
    }
    if (frame === lastRecordedFrame) return;
    lastRecordedFrame = frame;
    const bytes = p.takeSnapshotBytes();
    if (bytes && bytes.byteLength) {
      snapFrames.push({ frame, bytes });
      if (snapFrames.length > MAX_SNAP_FRAMES) snapFrames.shift();
    }
  };
  const vc64Seek = (t: Timestamp) => {
    let best: { frame: number; bytes: Uint8Array } | null = null;
    for (const s of snapFrames) {
      if (s.frame <= t.frame && (!best || s.frame > best.frame)) best = s;
    }
    if (!best) throw new Error(`c64lp: '${id}' has no recorded snapshot at frame ${t.frame} (let it run a moment first)`);
    if (typeof p.pause === 'function') p.pause();
    if (!p.loadSnapshotBytes(best.bytes)) {
      throw new Error(`c64lp: '${id}' failed to restore the snapshot for frame ${best.frame}`);
    }
    seekedFrame = best.frame;
  };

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
      if (vc64) {
        recordSnapshot();
        return frameStepNow();
      }
      if (rec && rec.numFrames() > 0) return timestamp(rec.currentFrame() | 0, rec.currentStep() | 0);
      return timestamp(p?.frameCount | 0, p?.debugClock | 0);
    },
    seek(t: Timestamp): void {
      if (vc64) { vc64Seek(t); return; }
      if (!rec || typeof rec.loadFrame !== 'function' || rec.numFrames() === 0) {
        throw new Error(`c64lp: '${id}' has no recorded timeline to seek (start recording first)`);
      }
      rec.loadFrame(t.frame, t.step);
    },
    isInPast() {
      if (vc64) return seekedFrame !== null && frameStepNow().frame <= seekedFrame;
      return !!(rec && rec.numFrames() > 0 && rec.currentFrame() < rec.numFrames());
    },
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
    get supportsRewind() { return vc64 || !!(rec && p.loadState && rec.numFrames() > 0); },
    get history() {
      if (vc64) {
        if (!snapFrames.length) return null;
        return {
          first: () => timestamp(snapFrames[0].frame, 0),
          last: () => timestamp(snapFrames[snapFrames.length - 1].frame, 0),
          core: { granularity: 'frame' },
        };
      }
      if (!rec) return null;
      return {
        first: () => timestamp(0, 0),
        last: () => timestamp(rec.numFrames() | 0, 0),
        core: { granularity: 'clock' },
      };
    },
  };
  if (typeof p?.getRasterPos === 'function') {
    host.getRasterPos = () => p.getRasterPos();
  }
  return host;
}
