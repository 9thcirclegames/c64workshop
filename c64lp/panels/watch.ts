// [c64lp] 2B.7 — watchpoints on memory and I/O, built on the probe stream.
//
// The WASM probe buffer reaches JS only at frame boundaries, so a watchpoint
// cannot stop the CPU mid-frame from JS. Instead: run frame by frame with the
// probe attached, scan the frame's events, and when one matches, seek back to
// its exact (frame, cycle) — deterministic replay lands on the same step.
// That gives both "stop when it happens" (runUntilHit) and "find the last
// write" (findLast), with no slowdown when no watchpoint is armed (the probe
// stays detached).

import { C64CoreHost } from "./host";
import { compareTimestamps, Timestamp, timestamp } from "../../src/common/timeline";
import { C64ProbeLog, FrameSummary } from "./probeEvents";

export type WatchKind = 'read' | 'write' | 'both';

export interface Watchpoint {
  id: number;
  addr: number;       // compared with mask
  mask: number;       // default 0xffff (exact address)
  kind: WatchKind;
  value?: number;     // if set, only events with this value
  enabled: boolean;
}

export interface WatchHit {
  wp: Watchpoint;
  frame: number;
  cycle: number;
  line: number;
  pc: number;         // instruction that performed the access
  addr: number;
  value: number;
  kind: string;
}

export function watchpointMatches(wp: Watchpoint, frame: FrameSummary): WatchHit | null {
  let hit: WatchHit | null = null;
  for (const ev of frame.all) {
    const isRead = ev.kind === 'read' || ev.kind === 'ioRead' || ev.kind === 'dmaRead';
    const isWrite = ev.kind === 'write' || ev.kind === 'ioWrite';
    if (wp.kind === 'read' && !isRead) continue;
    if (wp.kind === 'write' && !isWrite) continue;
    if ((ev.addr & wp.mask) !== (wp.addr & wp.mask)) continue;
    if (wp.value !== undefined && ev.value !== wp.value) continue;
    hit = { wp, frame: frame.frame, cycle: ev.cycle, line: ev.line, pc: ev.pc, addr: ev.addr, value: ev.value, kind: ev.kind };
  }
  return hit;
}

export class WatchpointSearch {
  constructor(private core: C64CoreHost, private probe: C64ProbeLog) { }

  /**
   * Run forward frame by frame (with the probe attached) until a watchpoint
   * hits; on hit, seek to the exact position and return it. Returns null after
   * maxFrames without a hit.
   */
  runUntilHit(wp: Watchpoint, maxFrames = 60): WatchHit | null {
    this.probe.attach();
    try {
      for (let i = 0; i < maxFrames; i++) {
        this.core.advanceFrame();
        const f = this.probe.lastFrame;
        if (!f) continue;
        const hit = watchpointMatches(wp, f);
        if (hit) {
          this.core.seek(timestamp(hit.frame, hit.cycle));
          return hit;
        }
      }
      return null;
    } finally {
      this.probe.detach();
    }
  }

  /**
   * Find the last matching event in the recorded window [from, to): scan
   * frames backwards, replaying each one with the probe, and park the core on
   * the hit. Bounded by maxFramesScanned frames.
   */
  findLast(wp: Watchpoint, from?: Timestamp, to?: Timestamp, maxFramesScanned = 300): WatchHit | null {
    const h = this.core.history;
    if (!h) return null;
    from = from ?? h.first();
    to = to ?? h.last();
    this.probe.attach();
    try {
      const firstF = Math.max(from.frame, h.first().frame);
      const lastF = Math.min(to.frame, h.last().frame); // exclusive: events in frames [firstF, lastF)
      for (let f = lastF - 1; f >= firstF && f > lastF - maxFramesScanned; f--) {
        this.core.seek(timestamp(f, 0));
        this.core.advanceFrame();
        // the frame that just ran is f; the summary label can be off by one in
        // the unmetered whole-frame path, so don't gate on it
        const summary = this.probe.lastFrame;
        if (!summary) continue;
        const hit = watchpointMatches(wp, summary);
        if (hit) {
          hit.frame = f;
          this.core.seek(timestamp(f, hit.cycle));
          return hit;
        }
      }
      return null;
    } finally {
      this.probe.detach();
    }
  }
}
