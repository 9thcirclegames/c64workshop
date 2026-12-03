// [c64lp] Pure coordinate mapping for the emulator-frame overlay (2B.2/2B.3).
// Derived from the Chips VIC-II geometry (chips/chips/m6569.h, systems/c64.h):
//   - the visible canvas (392x272 PAL) starts at h_count = vis_x/8 = 8 and
//     v_count = vis_y = 24, and each tick paints 8 pixels:
//       canvasX = (h_count - 8) * 8,  canvasY = v_count - 24
//   - a sprite's left edge is painted from h_first = xpos/8 + 13 plus the
//     sub-tick offset (xpos & 7), i.e. canvasX = xpos + 40
//   - sprite display turns on at v_count == Y, so canvasY = Y - 24
// The old crosshair map (rasterX * 392/63) ignores the vis_x0 window and is
// what made the boxes look shifted.

export const VIC_CYCLES_PER_LINE = 63;
export const VIC_FRAME_LINES = 312;
export const VIS_X0_CYCLES = 8;    // _C64_DISPLAY_X / 8
export const VIS_Y0_LINE = 24;     // _C64_DISPLAY_Y
export const CANVAS_W = 392;       // _C64_STD_DISPLAY_WIDTH
export const CANVAS_H = 272;       // _C64_STD_DISPLAY_HEIGHT
export const SPRITE_X_PX_OFFSET = 40; // (13 - VIS_X0_CYCLES) * 8

export interface Box { x: number; y: number; w: number; h: number; }

/** Canvas x of a raster cycle (scaled to the actual canvas width). */
export function rasterCycleX(cycle: number, canvasW: number): number {
  return (cycle - VIS_X0_CYCLES) * 8 * (canvasW / CANVAS_W);
}

/** Canvas y of a raster line (scaled to the actual canvas height). */
export function rasterLineY(line: number, canvasH: number): number {
  return (line - VIS_Y0_LINE) * (canvasH / CANVAS_H);
}

/** Sprite box in canvas pixels. sprX includes bit 9 from $D010. */
export function spriteBox(sprX: number, sprY: number, expandX: boolean, expandY: boolean, canvasW: number, canvasH: number): Box {
  const sx = canvasW / CANVAS_W, sy = canvasH / CANVAS_H;
  return {
    x: (sprX + SPRITE_X_PX_OFFSET) * sx,
    y: (sprY - VIS_Y0_LINE) * sy,
    w: (expandX ? 48 : 24) * sx,
    h: (expandY ? 42 : 21) * sy,
  };
}
