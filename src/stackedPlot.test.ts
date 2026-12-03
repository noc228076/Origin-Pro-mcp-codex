import { describe, expect, it } from "vitest";
import {
  computeStackedLayout,
  estimateLabelHalfWidthDeg,
  extractNumericXY,
  findCardLabelXY,
  findClearCurveLabelXY,
  normalizeSeriesList
} from "./stackedPlot.js";

describe("stackedPlot geometry & normalization", () => {
  it("extracts finite numeric XY pairs and applies xFilter bounds", () => {
    const rows = [
      ["2theta", "I"],
      [5, 10],
      [15, 100],
      [25, 800],
      [75, 50]
    ];
    const series = extractNumericXY(rows, 1, 2, { from: 10, to: 70 });
    expect(series.xs).toEqual([15, 25]);
    expect(series.ys).toEqual([100, 800]);
    expect(series.rawMin).toBe(100);
    expect(series.rawMax).toBe(800);
  });

  it("normalizes series under per_curve, global, and none modes", () => {
    const s1 = { xs: [10, 20], ys: [100, 300], rawMin: 100, rawMax: 300 };
    const s2 = { xs: [10, 20], ys: [100, 500], rawMin: 100, rawMax: 500 };

    expect(normalizeSeriesList([s1, s2], "per_curve")).toEqual([
      [0, 1],
      [0, 1]
    ]);
    expect(normalizeSeriesList([s1, s2], "global")).toEqual([
      [0, 0.5],
      [0, 1]
    ]);
    expect(normalizeSeriesList([s1, s2], "none")).toEqual([
      [100, 300],
      [100, 500]
    ]);
  });

  it("computes adjacent non-overlapping card strips and negative Y offset", () => {
    const layout2 = computeStackedLayout(4, 2, [
      [0, 1],
      [0, 1],
      [0, 1],
      [0, 1]
    ]);
    expect(layout2.yFrom).toBeLessThan(0);
    expect(layout2.cardStrips).toHaveLength(2);
    expect(layout2.cardStrips[0].hasTopDivider).toBe(false);
    expect(layout2.cardStrips[1].hasTopDivider).toBe(true);
    expect(layout2.cardStrips[1].topPct + layout2.cardStrips[1].heightPct).toBeCloseTo(
      layout2.cardStrips[0].topPct,
      3
    );

    const layout0 = computeStackedLayout(3, 0, [[0, 1], [0, 1], [0, 1]]);
    expect(layout0.cardStrips).toHaveLength(0);
  });

  it("places curve labels away from strong diffraction peaks and strictly inside X bounds", () => {
    const xs = Array.from({ length: 61 }, (_, i) => 10 + i);
    const ys = xs.map((x) => (Math.abs(x - 25) <= 2 ? 1 : 0.05));
    const halfW = estimateLabelHalfWidthDeg("Sample-B (x=0.5)", 22, 10.5, 74, 60);
    const pos = findClearCurveLabelXY(xs, ys, 1.15, 1.15, 10, 70, halfW);

    expect(pos.x).toBeGreaterThanOrEqual(10 + halfW);
    expect(pos.x).toBeLessThanOrEqual(70 - halfW);
    expect(Math.abs(pos.x - 25)).toBeGreaterThan(halfW);
    expect(pos.y).toBeGreaterThan(1.15);
    expect(pos.y).toBeLessThan(2.3);
  });

  it("places PDF card labels clear of tall sticks and strictly inside X bounds", () => {
    const cardXs = [15, 21, 25, 30, 55, 65];
    const cardYs = [25, 85, 100, 45, 5, 8];
    const halfW = estimateLabelHalfWidthDeg("CaCO\\-(3) PDF#05-0586", 22, 10.5, 74, 60);
    const pos = findCardLabelXY(cardXs, cardYs, 10, 70, halfW);

    expect(pos.x).toBeGreaterThanOrEqual(10 + halfW);
    expect(pos.x).toBeLessThanOrEqual(70 - halfW);
    expect(pos.x).toBeGreaterThan(35);
    expect(pos.y).toBeGreaterThan(50);
  });
});
