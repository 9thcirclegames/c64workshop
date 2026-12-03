// [c64lp] unit tests for the pure paint-tool rasterizers

import assert from "assert";
import { describe, it } from "mocha";
import { diamondPixels, ellipsePixels, floodFillPixels, linePixels, rectPixels, shapePixels } from "../../src/ide/painttools";

describe("paint tools", () => {
  it("Bresenham line is inclusive and symmetric", () => {
    assert.deepStrictEqual(linePixels(0, 0, 3, 0), [[0, 0], [1, 0], [2, 0], [3, 0]]);
    const a = linePixels(0, 0, 3, 3);
    const b = linePixels(3, 3, 0, 0);
    assert.deepStrictEqual(a, [[0, 0], [1, 1], [2, 2], [3, 3]]);
    assert.deepStrictEqual([...b].reverse(), a);
    // steep line
    assert.deepStrictEqual(linePixels(0, 0, 1, 3).length, 4);
  });

  it("rect outline has only the border, fill is solid", () => {
    const o = rectPixels(0, 0, 2, 2, false);
    assert.strictEqual(o.length, 8); // 3x3 border
    const f = rectPixels(0, 0, 2, 2, true);
    assert.strictEqual(f.length, 9);
    // normalized regardless of drag direction
    assert.deepStrictEqual(rectPixels(2, 2, 0, 0, true), f);
  });

  it("ellipse outline is hollow, fill is solid, circle when square box", () => {
    const f = ellipsePixels(0, 0, 4, 4, true);
    assert.ok(f.length > 8 && f.length < 25, `filled circle area ${f.length}`);
    assert.ok(f.some(([x, y]) => x === 2 && y === 2), "center filled");
    const o = ellipsePixels(0, 0, 4, 4, false);
    assert.ok(!o.some(([x, y]) => x === 2 && y === 2), "center hollow");
    assert.ok(o.every(([x, y]) => x >= 0 && x <= 4 && y >= 0 && y <= 4));
  });

  it("diamond outline is hollow, fill is solid", () => {
    const f = diamondPixels(0, 0, 4, 4, true);
    assert.ok(f.some(([x, y]) => x === 2 && y === 2), "center filled");
    assert.ok(f.some(([x, y]) => x === 2 && y === 0), "top vertex");
    const o = diamondPixels(0, 0, 6, 6, false);
    assert.ok(!o.some(([x, y]) => x === 3 && y === 3), "center hollow");
  });

  it("flood fill is 4-connected, respects color and blocked pixels", () => {
    // 4x3 grid: left half color 1, right half color 2, art column at x=2 blocked
    const w = 4, h = 3;
    const img = new Uint8Array(w * h).fill(1);
    for (let y = 0; y < h; y++) { img[y * w + 1] = 2; img[y * w + 3] = 2; }
    const get = (x: number, y: number) => img[y * w + x];
    const blocked = (x: number, y: number) => x === 2;
    const pts = floodFillPixels(get, w, h, 0, 0, blocked);
    assert.strictEqual(pts.length, 3); // column 0 only, x=2 blocked, x=3 different color
    assert.ok(pts.every(([x]) => x === 0));
    // from the right side
    const pts2 = floodFillPixels(get, w, h, 3, 1, blocked);
    assert.strictEqual(pts2.length, 3);
  });

  it("shapePixels dispatches by tool", () => {
    assert.strictEqual(shapePixels('line', 0, 0, 2, 0).length, 3);
    assert.strictEqual(shapePixels('rect', 0, 0, 1, 1).length, 4);
    assert.strictEqual(shapePixels('rectfill', 0, 0, 1, 1).length, 4);
    assert.strictEqual(shapePixels('pencil', 0, 0, 9, 9).length, 0);
  });
});
