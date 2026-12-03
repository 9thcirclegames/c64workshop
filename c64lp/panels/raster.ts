// [c64lp] 2B.2 — raster & timing model: where we are inside the frame, which
// lines fired IRQs, which were bad lines. PAL only (the Chips C64 is PAL:
// 312 lines x 63 cycles).

import { C64StateProvider } from "./state/provider";
import { C64Snapshot } from "./state/types";
import { FrameSummary } from "./probeEvents";

export const PAL_LINES = 312;
export const PAL_CYCLES_PER_LINE = 63;

export interface RasterFrameModel {
  /** current position from the snapshot */
  current: { line: number | null; cycle: number | null; source: string };
  /** raster compare line ($D012 + bit 8 of $D011) */
  compareLine: number;
  /** lines x cycles of the last probed frame */
  lines: number;
  cyclesPerLine: number;
  /** IRQ events of the last probed frame, with the line they fired on */
  irqs: { line: number; cycle: number; flags: number }[];
  /** of those, the ones on the compare line = raster IRQs */
  rasterIrqs: { line: number; cycle: number }[];
  /** bad lines / sprite-DMA lines of the last probed frame */
  dmaLines: number[];
  frame: FrameSummary | null;
}

export function rasterModel(snap: C64Snapshot, frame: FrameSummary | null): RasterFrameModel {
  const rasterIrqs = frame ? frame.irqs.filter(i => i.line === snap.vic.rasterCompare) : [];
  return {
    current: {
      line: snap.vic.rasterY,
      cycle: snap.vic.rasterX,
      source: snap.vic.source.raster,
    },
    compareLine: snap.vic.rasterCompare,
    lines: frame ? frame.scanlines : PAL_LINES,
    cyclesPerLine: PAL_CYCLES_PER_LINE,
    irqs: frame ? frame.irqs : [],
    rasterIrqs: rasterIrqs.map(i => ({ line: i.line, cycle: i.cycle })),
    dmaLines: frame ? frame.dmaLines : [],
    frame,
  };
}
