// [c64lp] Pure paint-tool rasterizers for the pixel editor: Bresenham lines,
// rects, ellipses, diamonds and flood fill. All return pixel coordinates, so
// they are unit-testable without a canvas. Callers skip "art" columns (the
// artifact bit columns of packed formats) when applying the pixels.

export type Pt = [number, number];

function pushUnique(out: Pt[], seen: Set<number>, w: number, x: number, y: number): void {
  const k = y * w + x;
  if (!seen.has(k)) { seen.add(k); out.push([x, y]); }
}

/** Bresenham line from (x0,y0) to (x1,y1), inclusive. */
export function linePixels(x0: number, y0: number, x1: number, y1: number): Pt[] {
  const out: Pt[] = [];
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return out;
}

/** Rectangle (outline or filled) with corners (x0,y0)-(x1,y1), normalized. */
export function rectPixels(x0: number, y0: number, x1: number, y1: number, filled: boolean): Pt[] {
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1);
  const ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const out: Pt[] = [];
  if (filled) {
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) out.push([x, y]);
  } else {
    for (let x = xa; x <= xb; x++) { out.push([x, ya]); out.push([x, yb]); }
    for (let y = ya + 1; y < yb; y++) { out.push([xa, y]); out.push([xb, y]); }
  }
  return out;
}

/** Ellipse (outline or filled) inside the bounding box (x0,y0)-(x1,y1). */
export function ellipsePixels(x0: number, y0: number, x1: number, y1: number, filled: boolean): Pt[] {
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1);
  const ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const cx = (xa + xb) / 2, cy = (ya + yb) / 2;
  const rx = Math.max((xb - xa) / 2, 0.5), ry = Math.max((yb - ya) / 2, 0.5);
  const out: Pt[] = [];
  if (filled) {
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1) out.push([x, y]);
      }
    }
  } else {
    // midpoint ellipse, outline only
    const rx2 = rx * rx, ry2 = ry * ry;
    let x = 0, y = Math.round(ry);
    let p = ry2 - rx2 * ry + 0.25 * rx2;
    const plot = (px: number, py: number) => {
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const)
        out.push([Math.round(cx + sx * px), Math.round(cy + sy * py)]);
    };
    while (rx2 * y > ry2 * x) {
      plot(x, y);
      x++;
      if (p < 0) p += ry2 * (2 * x + 1);
      else { y--; p += ry2 * (2 * x + 1) - rx2 * (2 * y); }
    }
    p = ry2 * (x + 0.5) * (x + 0.5) + rx2 * (y - 1) * (y - 1) - rx2 * ry2;
    while (y >= 0) {
      plot(x, y);
      y--;
      if (p > 0) p += rx2 * (-2 * y + 1);
      else { x++; p += ry2 * (2 * x) + rx2 * (-2 * y + 1); }
    }
  }
  return out;
}

/** Diamond (outline or filled) inscribed in the bounding box. */
export function diamondPixels(x0: number, y0: number, x1: number, y1: number, filled: boolean): Pt[] {
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1);
  const ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  const cx = (xa + xb) / 2, cy = (ya + yb) / 2;
  const rx = (xb - xa) / 2, ry = (yb - ya) / 2;
  const out: Pt[] = [];
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const d = Math.abs(x - cx) / (rx || 0.5) + Math.abs(y - cy) / (ry || 0.5);
      if (filled ? d <= 1 : d <= 1 && d > 1 - 2 / Math.max(rx, ry, 1)) out.push([x, y]);
    }
  }
  return out;
}

/**
 * Flood fill: all pixels 4-connected to (x0,y0) whose color equals the start
 * pixel's color. `get(x,y)` returns the pixel color; `isBlocked(x,y)` marks
 * unpaintable pixels (art columns, out of range) which also stop the fill.
 */
export function floodFillPixels(
  get: (x: number, y: number) => number,
  w: number, h: number,
  x0: number, y0: number,
  isBlocked: (x: number, y: number) => boolean
): Pt[] {
  x0 = Math.round(x0); y0 = Math.round(y0);
  if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h || isBlocked(x0, y0)) return [];
  const target = get(x0, y0);
  const out: Pt[] = [];
  const seen = new Set<number>();
  const stack: Pt[] = [[x0, y0]];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    const k = y * w + x;
    if (seen.has(k) || x < 0 || y < 0 || x >= w || y >= h || isBlocked(x, y)) continue;
    if (get(x, y) !== target) continue;
    seen.add(k);
    out.push([x, y]);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return out;
}

export type PaintTool = 'pencil' | 'line' | 'rect' | 'rectfill' | 'ellipse' | 'diamond' | 'fill' | 'eyedropper' | 'select';

/** Rasterize a drag-shape tool from start to current point. */
export function shapePixels(tool: PaintTool, x0: number, y0: number, x1: number, y1: number): Pt[] {
  switch (tool) {
    case 'line': return linePixels(x0, y0, x1, y1);
    case 'rect': return rectPixels(x0, y0, x1, y1, false);
    case 'rectfill': return rectPixels(x0, y0, x1, y1, true);
    case 'ellipse': return ellipsePixels(x0, y0, x1, y1, false);
    case 'diamond': return diamondPixels(x0, y0, x1, y1, false);
    default: return [];
  }
}
